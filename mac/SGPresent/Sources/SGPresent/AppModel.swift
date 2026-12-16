#if os(macOS)
import AppKit
import SGPresentCore
import SwiftUI
import UniformTypeIdentifiers

/// Everything the windows show, and every action the operator can take.
@MainActor
final class AppModel: ObservableObject {
    static weak var shared: AppModel?

    enum Tab: Hashable { case service, library, look }

    let store: LibraryStore
    let outputs = OutputWindows()

    @Published var tab: Tab = .service
    @Published var library: [Song] = []
    @Published var settings: LibraryStore.Settings
    @Published var backgroundImage: NSImage?

    // Planning Center
    @Published var paired: Bool
    @Published var plans: [PlanSummary] = []
    @Published var detail: PlanDetail?
    @Published var pcoMessage = ""
    @Published var syncing = false

    // The show
    @Published var run = ShowRun()
    @Published var selected: Int = -1

    // Library editor
    @Published var editingId: String?
    @Published var editorText = ""
    @Published var editorSaved = ""
    @Published var editorMessage = ""
    @Published var librarySearch = ""
    @Published var importReport: ImportResult?
    @Published var confirmDiscard = false
    var pendingAfterDiscard: (() -> Void)?

    @Published var dropTargeted = false
    @Published var toast: String?
    private var toastTask: Task<Void, Never>?
    private var keyMonitor: Any?

    var look: Look {
        get { settings.look }
        set {
            settings.look = newValue
            saveSettings()
        }
    }

    var editorDirty: Bool { editingId != nil && editorText != editorSaved }

    var windowTitle: String {
        switch tab {
        case .service: return detail.map { "SG Present — \($0.plan.title)" } ?? "SG Present"
        case .library: return "SG Present — Library"
        case .look: return "SG Present — Look"
        }
    }

    init() {
        let folder = LibraryStore.standardFolder()
        let store: LibraryStore
        do {
            store = try LibraryStore(folder: folder)
        } catch {
            // Fall back to a temporary folder rather than not starting at all.
            store = try! LibraryStore(folder: FileManager.default.temporaryDirectory.appendingPathComponent("SG Present"))
        }
        self.store = store
        settings = store.loadSettings()
        paired = !Keychain.token.isEmpty
        library = store.loadSongs()
        if let cached = store.loadPlan(), cached.plan.key == settings.planKey { detail = cached }
        loadBackground()
        AppModel.shared = self
        rebuildRundown()
        installKeys()
        Task { await loadPlans() }
    }

    // MARK: - Messages

    func showToast(_ text: String) {
        toast = text
        toastTask?.cancel()
        toastTask = Task { [weak self] in
            try? await Task.sleep(nanoseconds: 4_000_000_000)
            if !Task.isCancelled { self?.toast = nil }
        }
    }

    // MARK: - Keys: → Space PageDown next, ← PageUp previous, Esc clear, B black

    private func installKeys() {
        keyMonitor = NSEvent.addLocalMonitorForEvents(matching: .keyDown) { [weak self] event in
            guard let self else { return event }
            return MainActor.assumeIsolated { self.handleKey(event) ? nil : event }
        }
    }

    private func handleKey(_ event: NSEvent) -> Bool {
        let mods = event.modifierFlags.intersection([.command, .control, .option])
        guard mods.isEmpty else { return false }
        let window = event.window
        // Keys on the audience and stage screens always drive the show.
        let onOutput = window.map { outputs.isOutput($0) } ?? false
        if !onOutput {
            guard tab == .service else { return false }
            // Typing in a text field is typing, not a slide change.
            if window?.firstResponder is NSText { return false }
        }
        switch event.keyCode {
        case 124, 125, 121, 49: command(.next) // → ↓ PageDown Space
        case 123, 126, 116: command(.previous) // ← ↑ PageUp
        case 53: command(.clear) // Esc
        case 11: command(.toggleBlack) // B
        default:
            if event.charactersIgnoringModifiers?.lowercased() == "b" {
                command(.toggleBlack)
            } else {
                return false
            }
        }
        return true
    }

    // MARK: - The show

    func command(_ command: RemoteCommand) {
        run.apply(command, start: max(0, selected))
        if let live = run.live, live.item != selected { selected = live.item }
        outputs.keepAwake()
    }

    func goLive(item: Int, slide: Int) {
        command(.goTo(Position(item: item, slide: slide)))
    }

    func rebuildRundown() {
        guard let detail else {
            run.replaceRundown([])
            selected = -1
            return
        }
        run.replaceRundown(Rundown.build(detail, library: library, links: settings.links))
        if !run.rundown.indices.contains(selected) {
            selected = run.rundown.firstIndex { !$0.slides.isEmpty } ?? run.rundown.firstIndex { $0.kind != .header } ?? -1
        }
    }

    var selectedEntry: RundownEntry? { run.rundown.indices.contains(selected) ? run.rundown[selected] : nil }

    func setLink(_ entry: RundownEntry, _ value: String?) {
        settings.links[entry.key] = value
        saveSettings()
        rebuildRundown()
    }

    /// "Edit song", "Add lyrics" or "Save to library" for the selected item.
    func editSelected() {
        guard let entry = selectedEntry else { return }
        if let id = entry.songId {
            openEditor(id)
            return
        }
        let item = detail?.items.first { $0.id == entry.id }
        var song = entry.pcoSong ?? Song(
            title: item?.song?.title ?? entry.title, author: item?.song?.author ?? "", copyright: item?.song?.copyright ?? "",
            ccli: item?.song?.ccli ?? "", groups: [SlideGroup(name: "Verse 1", slides: [Slide(text: "")])])
        song.id = UUID().uuidString
        song.source = entry.pcoSong == nil ? "Typed in" : "Planning Center"
        song.updatedAt = Date()
        save([song])
        openEditor(song.id)
    }

    // MARK: - Planning Center

    var client: PlanningCenterClient {
        PlanningCenterClient(serviceAddress: settings.serviceAddress, token: Keychain.token)
    }

    func pair(code: String) async {
        guard !code.trimmingCharacters(in: .whitespaces).isEmpty else { return }
        do {
            Keychain.token = try await client.pair(code: code)
            paired = true
            pcoMessage = ""
            await loadPlans()
        } catch {
            pcoMessage = error.localizedDescription
        }
    }

    func unpair() {
        Keychain.token = ""
        paired = false
        plans = []
    }

    func setServiceAddress(_ address: String) {
        settings.serviceAddress = address.trimmingCharacters(in: .whitespacesAndNewlines)
        saveSettings()
        showToast("Service address saved.")
    }

    private func handle(_ error: Error) {
        if let e = error as? PlanningCenterClient.ServiceError, e.unpaired {
            unpair()
            pcoMessage = "Planning Center needs to be connected again."
        }
    }

    func loadPlans() async {
        guard paired else { return }
        syncing = true
        defer { syncing = false }
        do {
            pcoMessage = "Loading plans…"
            plans = try await client.upcomingPlans()
            pcoMessage = ""
        } catch {
            handle(error)
            pcoMessage = detail != nil ? "Offline: \(error.localizedDescription)" : error.localizedDescription
        }
        if settings.planKey.isEmpty, let first = plans.first { settings.planKey = first.key }
        if !settings.planKey.isEmpty { await loadPlan(settings.planKey) }
    }

    func refresh() async {
        if plans.isEmpty { await loadPlans() } else { await loadPlan(settings.planKey) }
    }

    func loadPlan(_ key: String) async {
        let parts = key.split(separator: ":").map(String.init)
        guard parts.count == 2 else { return }
        settings.planKey = key
        saveSettings()
        syncing = true
        defer { syncing = false }
        do {
            pcoMessage = "Syncing plan…"
            let fresh = try await client.plan(serviceTypeId: parts[0], planId: parts[1])
            if detail?.plan.key != fresh.plan.key {
                selected = -1
                run.live = nil
            }
            detail = fresh
            try? store.save(fresh)
            pcoMessage = ""
        } catch {
            handle(error)
            if let cached = store.loadPlan(), cached.plan.key == key {
                detail = cached
                let when = cached.syncedDate.map { $0.formatted(date: .abbreviated, time: .shortened) } ?? "earlier"
                pcoMessage = "Couldn’t reach Planning Center (\(error.localizedDescription)). Showing the copy saved \(when)."
            } else {
                pcoMessage = error.localizedDescription
            }
        }
        rebuildRundown()
    }

    /// Plans to choose from: the upcoming ones, plus the loaded one if it has passed.
    var planChoices: [PlanSummary] {
        var choices = plans
        if let d = detail, !choices.contains(where: { $0.key == d.plan.key }) { choices.insert(d.plan, at: 0) }
        return choices
    }

    static func planLabel(_ p: PlanSummary) -> String {
        let day = p.day.map { $0.formatted(.dateTime.weekday(.abbreviated).month(.abbreviated).day()) } ?? (p.dates ?? "")
        return [day, p.serviceType, p.title].filter { !$0.isEmpty }.joined(separator: " · ")
    }

    // MARK: - Library

    var filteredLibrary: [Song] {
        let query = SongText.titleKey(librarySearch)
        let words = librarySearch.lowercased().trimmingCharacters(in: .whitespaces)
        guard !words.isEmpty else { return library }
        return library.filter { song in
            (!query.isEmpty && SongText.titleKey(song.title).contains(query)) || song.ccli == words
                || (words.count > 3 && song.groups.contains { $0.slides.contains { $0.text.lowercased().contains(words) } })
        }
    }

    func save(_ songs: [Song]) {
        do {
            try store.save(songs)
        } catch {
            showToast("Couldn’t save: \(error.localizedDescription)")
        }
        for song in songs {
            if let index = library.firstIndex(where: { $0.id == song.id }) {
                library[index] = song
            } else {
                library.append(song)
            }
        }
        library.sort { $0.title.localizedCaseInsensitiveCompare($1.title) == .orderedAscending }
        rebuildRundown()
    }

    /// Asks before throwing away unsaved changes in the song editor.
    func whenEditorIsClean(_ action: @escaping () -> Void) {
        if editorDirty {
            pendingAfterDiscard = action
            confirmDiscard = true
        } else {
            action()
        }
    }

    func discardAndContinue() {
        editorText = editorSaved
        let action = pendingAfterDiscard
        pendingAfterDiscard = nil
        action?()
    }

    func openEditor(_ id: String?) {
        whenEditorIsClean { [self] in
            let song = id.flatMap { id in library.first { $0.id == id } }
            editingId = song?.id
            editorText = song.map(SongText.format) ?? ""
            editorSaved = editorText
            editorMessage = song.map { $0.source.isEmpty ? "" : "From \($0.source)." } ?? ""
            tab = .library
        }
    }

    func saveEditor() {
        guard let id = editingId, let existing = library.first(where: { $0.id == id }) else { return }
        var song = SongText.parse(editorText, fallbackTitle: existing.title, id: id)
        if song.source.isEmpty { song.source = existing.source }
        song.updatedAt = Date()
        save([song])
        editorText = SongText.format(song)
        editorSaved = editorText
        editorMessage = "Saved."
    }

    func newSong() {
        whenEditorIsClean { [self] in
            let song = Song(
                title: "New song", source: "Typed in",
                groups: [SlideGroup(name: "Verse 1", slides: [Slide(text: "First line\nSecond line")])])
            save([song])
            editorText = ""
            editorSaved = ""
            openEditor(song.id)
        }
    }

    func deleteEditing() {
        guard let id = editingId, let song = library.first(where: { $0.id == id }) else { return }
        let alert = NSAlert()
        alert.messageText = "Delete “\(song.title)” from the library?"
        alert.addButton(withTitle: "Delete")
        alert.addButton(withTitle: "Cancel")
        alert.buttons.first?.hasDestructiveAction = true
        guard alert.runModal() == .alertFirstButtonReturn else { return }
        try? store.delete(songId: id)
        library.removeAll { $0.id == id }
        editingId = nil
        editorText = ""
        editorSaved = ""
        editorMessage = ""
        rebuildRundown()
    }

    func exportEditing() {
        guard let id = editingId, let song = library.first(where: { $0.id == id }) else { return }
        let panel = NSSavePanel()
        panel.nameFieldStringValue = LibraryStore.exportFileName(song)
        panel.allowedContentTypes = [.plainText]
        guard panel.runModal() == .OK, let url = panel.url else { return }
        do {
            try Data(SongText.format(song).utf8).write(to: url, options: .atomic)
        } catch {
            showToast("Couldn’t export: \(error.localizedDescription)")
        }
    }

    func exportAll() {
        guard !library.isEmpty else { return showToast("The library is empty.") }
        let panel = NSSavePanel()
        panel.nameFieldStringValue = "SG Present Songs.zip"
        panel.allowedContentTypes = [.zip]
        guard panel.runModal() == .OK, let url = panel.url else { return }
        do {
            try Data(LibraryStore.exportZip(library)).write(to: url, options: .atomic)
            showToast("Exported \(library.count) songs.")
        } catch {
            showToast("Couldn’t export: \(error.localizedDescription)")
        }
    }

    // MARK: - Importing

    func chooseImportFiles() {
        let panel = NSOpenPanel()
        panel.allowsMultipleSelection = true
        panel.canChooseDirectories = true
        panel.canChooseFiles = true
        panel.treatsFilePackagesAsDirectories = false
        panel.message = "Choose ProPresenter files (.pro, .pro6, .probundle, playlists, a zip of your library or a folder) or song .txt files."
        guard panel.runModal() == .OK else { return }
        importFiles(panel.urls)
    }

    func importDropped(_ providers: [NSItemProvider]) {
        let group = DispatchGroup()
        let lock = NSLock()
        var urls: [URL] = []
        for provider in providers where provider.hasItemConformingToTypeIdentifier(UTType.fileURL.identifier) {
            group.enter()
            _ = provider.loadObject(ofClass: URL.self) { url, _ in
                if let url {
                    lock.lock()
                    urls.append(url)
                    lock.unlock()
                }
                group.leave()
            }
        }
        group.notify(queue: .main) { [weak self] in
            guard let self, !urls.isEmpty else { return }
            MainActor.assumeIsolated {
                self.tab = .library
                self.importFiles(urls)
            }
        }
    }

    /// Files to read: folders are searched for presentations and song files.
    nonisolated static func collectFiles(_ urls: [URL]) -> [(name: String, bytes: [UInt8])] {
        let wanted: Set<String> = ["pro", "pro4", "pro5", "pro6", "probundle", "proplaylist", "pro6plx", "zip", "txt"]
        var files: [(String, [UInt8])] = []
        let fm = FileManager.default
        for url in urls {
            var isDir: ObjCBool = false
            fm.fileExists(atPath: url.path, isDirectory: &isDir)
            if isDir.boolValue {
                let walker = fm.enumerator(at: url, includingPropertiesForKeys: nil, options: [.skipsHiddenFiles])
                while let file = walker?.nextObject() as? URL {
                    if wanted.contains(file.pathExtension.lowercased()), let data = try? Data(contentsOf: file) {
                        files.append((file.lastPathComponent, [UInt8](data)))
                    }
                }
            } else if let data = try? Data(contentsOf: url) {
                files.append((url.lastPathComponent, [UInt8](data)))
            }
        }
        return files
    }

    func importFiles(_ urls: [URL]) {
        let library = self.library
        editorMessage = ""
        importReport = nil
        showToast("Importing…")
        Task.detached(priority: .userInitiated) {
            let files = AppModel.collectFiles(urls)
            let result = Importer.importFiles(files, into: library)
            await MainActor.run {
                if !result.songs.isEmpty { self.save(result.songs) }
                self.importReport = result
                self.showToast("\(result.songs.count) song\(result.songs.count == 1 ? "" : "s") imported.")
            }
        }
    }

    // MARK: - Look

    func loadBackground() {
        let name = settings.look.image
        backgroundImage = name.isEmpty ? nil : NSImage(contentsOf: store.backgroundsFolder.appendingPathComponent(name))
    }

    func chooseBackground() {
        let panel = NSOpenPanel()
        panel.allowedContentTypes = [.image]
        guard panel.runModal() == .OK, let url = panel.url else { return }
        let name = UUID().uuidString + "." + (url.pathExtension.isEmpty ? "jpg" : url.pathExtension.lowercased())
        do {
            try FileManager.default.copyItem(at: url, to: store.backgroundsFolder.appendingPathComponent(name))
            removeBackgroundFile()
            look.image = name
            loadBackground()
        } catch {
            showToast("Couldn’t use that picture: \(error.localizedDescription)")
        }
    }

    func clearBackground() {
        removeBackgroundFile()
        look.image = ""
        loadBackground()
    }

    func resetLook() {
        removeBackgroundFile()
        look = Look()
        loadBackground()
    }

    private func removeBackgroundFile() {
        let name = settings.look.image
        if !name.isEmpty { try? FileManager.default.removeItem(at: store.backgroundsFolder.appendingPathComponent(name)) }
    }

    func saveSettings() {
        try? store.save(settings)
    }

    // MARK: - Quitting

    func confirmQuit() -> NSApplication.TerminateReply {
        guard editorDirty else { return .terminateNow }
        let alert = NSAlert()
        alert.messageText = "Save your changes to this song before quitting?"
        alert.addButton(withTitle: "Save")
        alert.addButton(withTitle: "Don’t Save")
        alert.addButton(withTitle: "Cancel")
        switch alert.runModal() {
        case .alertFirstButtonReturn:
            saveEditor()
            return .terminateNow
        case .alertSecondButtonReturn: return .terminateNow
        default: return .terminateCancel
        }
    }
}

/// The Planning Center device token, kept in the login keychain.
enum Keychain {
    static let service = "SG Present"
    static let account = "planning-center-device-token"

    static var token: String {
        get {
            let query: [String: Any] = [
                kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service,
                kSecAttrAccount as String: account, kSecReturnData as String: true, kSecMatchLimit as String: kSecMatchLimitOne,
            ]
            var item: CFTypeRef?
            guard SecItemCopyMatching(query as CFDictionary, &item) == errSecSuccess, let data = item as? Data else { return "" }
            return String(decoding: data, as: UTF8.self)
        }
        set {
            let base: [String: Any] = [
                kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service, kSecAttrAccount as String: account,
            ]
            SecItemDelete(base as CFDictionary)
            guard !newValue.isEmpty else { return }
            var add = base
            add[kSecValueData as String] = Data(newValue.utf8)
            SecItemAdd(add as CFDictionary, nil)
        }
    }
}
#endif
