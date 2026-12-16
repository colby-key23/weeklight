#if os(macOS)
import AppKit
import SGPresentCore
import SwiftUI

/// Running the service: the plan on the left, the selected item's slides in the middle, and what's
/// live on the right.
struct ServiceView: View {
    @EnvironmentObject var model: AppModel

    var body: some View {
        HSplitView {
            RundownPane()
                .frame(minWidth: 240, idealWidth: 300, maxWidth: 420)
            SlidesPane()
                .frame(minWidth: 420, maxWidth: .infinity)
            LivePane()
                .frame(minWidth: 280, idealWidth: 330, maxWidth: 460)
        }
    }
}

// MARK: - Plan and rundown

struct RundownPane: View {
    @EnvironmentObject var model: AppModel

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            PlanningCenterBox()
                .padding(12)
            Divider()
            if model.run.rundown.isEmpty {
                Text(model.detail == nil ? "No plan loaded." : "This plan has no items.")
                    .foregroundStyle(.secondary)
                    .padding()
                Spacer()
            } else {
                ScrollViewReader { proxy in
                    List(selection: selection) {
                        ForEach(Array(model.run.rundown.enumerated()), id: \.offset) { index, entry in
                            RundownRow(entry: entry, live: model.run.live?.item == index)
                                .tag(index)
                                .id(index)
                        }
                    }
                    // Double-click an item to show its first slide.
                    .contextMenu(forSelectionType: Int.self, menu: { _ in }, primaryAction: { items in
                        if let index = items.first, model.run.rundown.indices.contains(index), !model.run.rundown[index].slides.isEmpty {
                            model.goLive(item: index, slide: 0)
                        }
                    })
                    .listStyle(.sidebar)
                    .onChange(of: model.run.live?.item) { item in
                        if let item { withAnimation { proxy.scrollTo(item) } }
                    }
                }
            }
        }
    }

    private var selection: Binding<Int?> {
        Binding(
            get: { model.selected >= 0 ? model.selected : nil },
            set: { value in
                if let value, model.run.rundown.indices.contains(value), model.run.rundown[value].kind != .header { model.selected = value }
            })
    }
}

struct RundownRow: View {
    var entry: RundownEntry
    var live: Bool

    var body: some View {
        if entry.kind == .header {
            Text(entry.title.uppercased())
                .font(.caption.weight(.semibold))
                .foregroundStyle(.secondary)
                .padding(.top, 6)
        } else {
            HStack(spacing: 8) {
                Circle().fill(dotColor).frame(width: 8, height: 8)
                VStack(alignment: .leading, spacing: 1) {
                    Text(entry.title).lineLimit(1)
                    if !entry.keyName.isEmpty {
                        Text(entry.keyName).font(.caption2).foregroundStyle(.secondary)
                    }
                }
                Spacer()
                if live {
                    Text("LIVE").font(.caption2.weight(.bold)).foregroundColor(.red)
                } else if !entry.slides.isEmpty {
                    Text("\(entry.slides.count)").font(.caption).foregroundStyle(.secondary)
                }
            }
            .help(statusText)
        }
    }

    private var dotColor: Color {
        switch entry.status {
        case .ready: return .green
        case .pco: return .yellow
        case .missing: return .red
        case .empty, .header: return .gray.opacity(0.5)
        }
    }

    private var statusText: String {
        switch entry.status {
        case .ready: return "Slides ready"
        case .pco: return "Lyrics from Planning Center"
        case .missing: return "No lyrics found"
        case .empty, .header: return "No slides"
        }
    }
}

struct PlanningCenterBox: View {
    @EnvironmentObject var model: AppModel
    @State private var code = ""

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            if model.paired {
                HStack {
                    Picker("Plan", selection: planBinding) {
                        if model.planChoices.isEmpty { Text("No upcoming plans").tag("") }
                        ForEach(model.planChoices, id: \.key) { plan in
                            Text(AppModel.planLabel(plan)).tag(plan.key)
                        }
                    }
                    .labelsHidden()
                    Button {
                        Task { await model.refresh() }
                    } label: {
                        Image(systemName: "arrow.clockwise")
                    }
                    .help("Sync with Planning Center (⌘R)")
                    .disabled(model.syncing)
                }
                if let detail = model.detail {
                    HStack(spacing: 4) {
                        Text([detail.plan.serviceType, detail.plan.dates ?? "", detail.syncedDate.map { "synced \($0.formatted(date: .omitted, time: .shortened))" } ?? ""]
                            .filter { !$0.isEmpty }.joined(separator: " · "))
                        if let url = planURL(detail) {
                            Link("Open", destination: url)
                        }
                    }
                    .font(.caption)
                    .foregroundStyle(.secondary)
                }
            } else {
                Text("Connect Planning Center to load your service plans.")
                    .font(.callout)
                    .foregroundStyle(.secondary)
                Button("Connect Planning Center") {
                    if let url = model.client.connectURL { NSWorkspace.shared.open(url) }
                }
                .buttonStyle(.borderedProminent)
                Text("Sign in, then type the one-time code here.")
                    .font(.caption)
                    .foregroundStyle(.secondary)
                HStack {
                    TextField("One-time code", text: $code)
                        .onSubmit { pair() }
                    Button("Pair") { pair() }
                }
            }
            if !model.pcoMessage.isEmpty {
                Text(model.pcoMessage)
                    .font(.caption)
                    .foregroundStyle(.secondary)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
    }

    private func pair() {
        let entered = code
        Task {
            await model.pair(code: entered)
            if model.paired { code = "" }
        }
    }

    private var planBinding: Binding<String> {
        Binding(get: { model.settings.planKey }, set: { key in Task { await model.loadPlan(key) } })
    }

    private func planURL(_ detail: PlanDetail) -> URL? {
        guard let text = detail.plan.url, let url = URL(string: text), url.scheme == "https",
            url.host?.hasSuffix("planningcenteronline.com") == true
        else { return URL(string: "https://services.planningcenteronline.com/") }
        return url
    }
}

// MARK: - The selected item's slides

struct SlidesPane: View {
    @EnvironmentObject var model: AppModel
    @State private var choosing = false

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            if let entry = model.selectedEntry {
                header(entry)
                if let note = note(entry) {
                    Text(note).font(.callout).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
                }
                ScrollViewReader { proxy in
                    ScrollView {
                        LazyVGrid(columns: [GridItem(.adaptive(minimum: 200, maximum: 320), spacing: 14)], spacing: 14) {
                            ForEach(Array(entry.slides.enumerated()), id: \.offset) { index, slide in
                                SlideThumbnail(
                                    slide: slide, index: index, look: model.look, background: model.backgroundImage,
                                    live: model.run.live == Position(item: model.selected, slide: index)
                                )
                                .id(index)
                                .onTapGesture { model.goLive(item: model.selected, slide: index) }
                            }
                        }
                        .padding(.vertical, 4)
                    }
                    .onChange(of: model.run.live) { live in
                        if let live, live.item == model.selected { withAnimation { proxy.scrollTo(live.slide) } }
                    }
                }
            } else {
                Text(model.detail == nil ? "Choose a plan" : "Choose an item").font(.title2).foregroundStyle(.secondary)
                Spacer()
            }
        }
        .padding(16)
    }

    @ViewBuilder private func header(_ entry: RundownEntry) -> some View {
        HStack(alignment: .top) {
            VStack(alignment: .leading, spacing: 2) {
                Text(entry.kind == .song ? (entry.keyName.isEmpty ? "SONG" : "SONG · \(entry.keyName)") : "ITEM")
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(.secondary)
                Text(entry.title).font(.title2.weight(.semibold))
            }
            Spacer()
            HStack(spacing: 6) {
                Button(linkedTitle(entry) ?? "Choose slides…") { choosing = true }
                    .help("Choose a song or presentation from the library for this item")
                    .popover(isPresented: $choosing, arrowEdge: .bottom) {
                        SongPicker { id in
                            choosing = false
                            model.setLink(entry, id)
                        }
                        .environmentObject(model)
                    }
                Menu {
                    Button("Automatic") { model.setLink(entry, nil) }
                    if !entry.description.isEmpty {
                        Button("Use the Planning Center description") { model.setLink(entry, LinkChoice.description) }
                    }
                    Button("No slides") { model.setLink(entry, LinkChoice.none) }
                } label: {
                    Text("Slides from")
                }
                .fixedSize()
                if entry.kind == .song || entry.songId != nil {
                    Button(entry.songId != nil ? "Edit song" : entry.source == .pco ? "Save to library" : "Add lyrics") {
                        model.editSelected()
                    }
                }
            }
        }
    }

    private func linkedTitle(_ entry: RundownEntry) -> String? {
        entry.songId.flatMap { id in model.library.first { $0.id == id }?.title }
    }

    private func note(_ entry: RundownEntry) -> String? {
        var notes: [String] = []
        switch entry.source {
        case .missing:
            notes.append("No lyrics found for this song. Import it from ProPresenter in Library, add lyrics in Planning Center, or click Add lyrics.")
        case .pco:
            notes.append("Lyrics come from Planning Center. Import the ProPresenter version to use its slides.")
        case RundownEntry.Source.none? where entry.kind != .song:
            notes.append("No slides. Choose a library presentation above, or use the description.")
        default: break
        }
        if !entry.description.isEmpty { notes.append("Planning Center note: \(entry.description)") }
        return notes.isEmpty ? nil : notes.joined(separator: "  ")
    }
}

/// Search the library and pick a song for a plan item.
struct SongPicker: View {
    @EnvironmentObject var model: AppModel
    @State private var query = ""
    var choose: (String) -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            TextField("Search the library", text: $query)
                .textFieldStyle(.roundedBorder)
            List(matches) { song in
                Button {
                    choose(song.id)
                } label: {
                    VStack(alignment: .leading) {
                        Text(song.title)
                        if !song.subtitle.isEmpty { Text(song.subtitle).font(.caption).foregroundStyle(.secondary) }
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
            }
            .listStyle(.plain)
        }
        .padding(10)
        .frame(width: 340, height: 380)
    }

    private var matches: [Song] {
        let key = SongText.titleKey(query)
        let list = key.isEmpty ? model.library : model.library.filter { SongText.titleKey($0.title).contains(key) || $0.ccli == query.trimmingCharacters(in: .whitespaces) }
        return Array(list.prefix(300))
    }
}

// MARK: - Live

struct LivePane: View {
    @EnvironmentObject var model: AppModel

    var body: some View {
        let snapshot = model.run.snapshot
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                Text("LIVE").font(.caption.weight(.bold)).foregroundColor(.red)
                Text(snapshot.black ? "· black" : snapshot.slide == nil ? "· clear" : "")
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }
            SlideView(text: snapshot.slide?.text ?? "", look: model.look, background: model.backgroundImage, black: snapshot.black)
                .aspectRatio(16 / 9, contentMode: .fit)
                .clipShape(RoundedRectangle(cornerRadius: 4))
            HStack {
                Button { model.command(.previous) } label: { Label("Previous", systemImage: "chevron.left").frame(maxWidth: .infinity) }
                    .help("Previous slide (←)")
                Button { model.command(.next) } label: { Label("Next", systemImage: "chevron.right").frame(maxWidth: .infinity) }
                    .buttonStyle(.borderedProminent)
                    .help("Next slide (→ or Space)")
            }
            .controlSize(.large)
            HStack {
                Button { model.command(.clear) } label: { Text("Clear").frame(maxWidth: .infinity) }
                    .help("Clear the slide (Esc)")
                Button { model.command(.toggleBlack) } label: { Text(snapshot.black ? "Show" : "Black").frame(maxWidth: .infinity) }
                    .tint(snapshot.black ? .red : nil)
                    .help("Black screen (B)")
            }
            .controlSize(.large)
            Text("NEXT").font(.caption.weight(.bold)).foregroundStyle(.secondary).padding(.top, 6)
            SlideView(text: snapshot.next?.text ?? "", look: model.look, background: model.backgroundImage)
                .aspectRatio(16 / 9, contentMode: .fit)
                .clipShape(RoundedRectangle(cornerRadius: 4))
                .opacity(0.85)
            Text("NOTES").font(.caption.weight(.bold)).foregroundStyle(.secondary).padding(.top, 6)
            ScrollView {
                Text(snapshot.slide?.notes ?? "")
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .textSelection(.enabled)
            }
            Spacer(minLength: 0)
            Text("→ Space next · ← previous · Esc clear · B black")
                .font(.caption)
                .foregroundStyle(.secondary)
        }
        .padding(14)
    }
}
#endif
