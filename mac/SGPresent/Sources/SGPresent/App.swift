#if os(macOS)
import AppKit
import SGPresentCore
import SwiftUI
import UniformTypeIdentifiers

// SG Present for macOS: church presentation software. Runs the service plan from Planning Center,
// with songs imported from ProPresenter, on a projector or TV and a stage (confidence) screen.

@main
struct SGPresentApp: App {
    @NSApplicationDelegateAdaptor(AppDelegate.self) private var appDelegate
    @StateObject private var model = AppModel()

    var body: some Scene {
        Window("SG Present", id: "main") {
            ContentView()
                .environmentObject(model)
                .frame(minWidth: 1100, minHeight: 680)
        }
        .defaultSize(width: 1440, height: 900)
        .commands {
            CommandGroup(replacing: .newItem) {
                Button("New Song") { model.newSong() }
                    .keyboardShortcut("n")
                Button("Import Songs…") { model.chooseImportFiles() }
                    .keyboardShortcut("o")
            }
            CommandGroup(after: .saveItem) {
                Button("Save Song") { model.saveEditor() }
                    .keyboardShortcut("s")
                    .disabled(model.editingId == nil)
            }
            CommandMenu("Show") {
                Button("Open Audience Screen") { model.outputs.show(.audience, model: model) }
                    .keyboardShortcut("1")
                Button("Open Stage Screen") { model.outputs.show(.stage, model: model) }
                    .keyboardShortcut("2")
                Button("Close Screens") { model.outputs.closeAll() }
                    .keyboardShortcut("w", modifiers: [.command, .shift])
                Divider()
                Button("Next Slide  (→ or Space)") { model.command(.next) }
                    .keyboardShortcut(.rightArrow, modifiers: .command)
                Button("Previous Slide  (←)") { model.command(.previous) }
                    .keyboardShortcut(.leftArrow, modifiers: .command)
                Button("Clear  (Esc)") { model.command(.clear) }
                    .keyboardShortcut("k")
                Button(model.run.black ? "Show Slides  (B)" : "Black Screen  (B)") { model.command(.toggleBlack) }
                    .keyboardShortcut("b")
                Divider()
                Button("Sync with Planning Center") { Task { await model.refresh() } }
                    .keyboardShortcut("r")
            }
        }

        Settings {
            SettingsView()
                .environmentObject(model)
        }
    }
}

final class AppDelegate: NSObject, NSApplicationDelegate {
    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }

    func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
        AppModel.shared?.confirmQuit() ?? .terminateNow
    }
}

struct ContentView: View {
    @EnvironmentObject var model: AppModel

    var body: some View {
        VStack(spacing: 0) {
            switch model.tab {
            case .service: ServiceView()
            case .library: LibraryView()
            case .look: LookView()
            }
        }
        .toolbar {
            ToolbarItem(placement: .principal) {
                Picker("Section", selection: $model.tab) {
                    Text("Service").tag(AppModel.Tab.service)
                    Text("Library").tag(AppModel.Tab.library)
                    Text("Look").tag(AppModel.Tab.look)
                }
                .pickerStyle(.segmented)
                .frame(width: 280)
            }
            ToolbarItemGroup(placement: .primaryAction) {
                Button {
                    model.outputs.show(.audience, model: model)
                } label: {
                    Label("Audience Screen", systemImage: "tv")
                }
                .help("Open the audience screen (⌘1). With a projector or TV connected, it fills that display.")
                Button {
                    model.outputs.show(.stage, model: model)
                } label: {
                    Label("Stage Screen", systemImage: "music.mic")
                }
                .help("Open the stage screen for singers (⌘2).")
            }
        }
        .onDrop(of: [.fileURL], isTargeted: $model.dropTargeted) { providers in
            model.importDropped(providers)
            return true
        }
        .overlay {
            if model.dropTargeted {
                ZStack {
                    Color.accentColor.opacity(0.15)
                    Text("Drop to import songs").font(.title).padding().background(.regularMaterial, in: RoundedRectangle(cornerRadius: 12))
                }
                .allowsHitTesting(false)
            }
        }
        .overlay(alignment: .bottom) {
            if let toast = model.toast {
                Text(toast)
                    .padding(.horizontal, 16)
                    .padding(.vertical, 10)
                    .background(.regularMaterial, in: Capsule())
                    .padding(.bottom, 24)
                    .transition(.opacity)
            }
        }
        .alert("Discard your changes to this song?", isPresented: $model.confirmDiscard) {
            Button("Discard", role: .destructive) { model.discardAndContinue() }
            Button("Cancel", role: .cancel) { model.pendingAfterDiscard = nil }
        }
        .navigationTitle(model.windowTitle)
    }
}

struct SettingsView: View {
    @EnvironmentObject var model: AppModel
    @State private var address = ""

    var body: some View {
        Form {
            Section("Planning Center") {
                TextField("Weeklight service address", text: $address, prompt: Text(PlanningCenterClient.defaultServiceAddress))
                    .onSubmit { model.setServiceAddress(address) }
                Text("SG Present loads plans from Planning Center through your Weeklight connection service.")
                    .font(.caption)
                    .foregroundStyle(.secondary)
                HStack {
                    Button("Save address") { model.setServiceAddress(address) }
                    Spacer()
                    if model.paired {
                        Button("Disconnect Planning Center", role: .destructive) { model.unpair() }
                    }
                }
            }
            Section("Library") {
                Text(model.store.folder.path)
                    .font(.caption)
                    .textSelection(.enabled)
                Button("Show in Finder") { NSWorkspace.shared.activateFileViewerSelecting([model.store.folder]) }
            }
        }
        .formStyle(.grouped)
        .frame(width: 520)
        .onAppear { address = model.settings.serviceAddress }
    }
}
#endif
