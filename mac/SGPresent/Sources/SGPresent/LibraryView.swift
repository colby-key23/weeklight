#if os(macOS)
import AppKit
import SGPresentCore
import SwiftUI

/// The song library: songs imported from ProPresenter or typed in, and the song editor.
struct LibraryView: View {
    @EnvironmentObject var model: AppModel

    var body: some View {
        HSplitView {
            songList
                .frame(minWidth: 260, idealWidth: 320, maxWidth: 440)
            SongEditor()
                .frame(minWidth: 520, maxWidth: .infinity)
        }
    }

    private var songList: some View {
        VStack(alignment: .leading, spacing: 10) {
            TextField("Search songs", text: $model.librarySearch)
                .textFieldStyle(.roundedBorder)
            HStack {
                Button("Import…") { model.chooseImportFiles() }
                    .buttonStyle(.borderedProminent)
                    .help("Import ProPresenter files, a zip of your ProPresenter library, or song .txt files (⌘O)")
                Button("New song") { model.newSong() }
                Button("Export all") { model.exportAll() }
            }
            Text("Drop ProPresenter files (.pro, .pro6, .probundle, playlists, a zip or a whole folder) or song .txt files anywhere in this window.")
                .font(.caption)
                .foregroundStyle(.secondary)
                .fixedSize(horizontal: false, vertical: true)
            if let report = model.importReport { ImportReportView(report: report) }
            let shown = model.filteredLibrary
            Text("\(model.library.count) song\(model.library.count == 1 ? "" : "s")\(shown.count != model.library.count ? " · \(shown.count) shown" : "")")
                .font(.caption)
                .foregroundStyle(.secondary)
            List(selection: selection) {
                ForEach(shown) { song in
                    VStack(alignment: .leading, spacing: 1) {
                        Text(song.title).fontWeight(.medium)
                        if !song.subtitle.isEmpty {
                            Text(song.subtitle).font(.caption).foregroundStyle(.secondary)
                        }
                    }
                    .tag(song.id)
                }
            }
            .listStyle(.inset)
        }
        .padding(12)
    }

    private var selection: Binding<String?> {
        Binding(get: { model.editingId }, set: { id in if id != model.editingId { model.openEditor(id) } })
    }
}

struct ImportReportView: View {
    var report: ImportResult
    @EnvironmentObject var model: AppModel

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack {
                Text("\(report.songs.count) song\(report.songs.count == 1 ? "" : "s") imported\(report.updated > 0 ? " (\(report.updated) updated)" : "").")
                    .fontWeight(.semibold)
                Spacer()
                Button {
                    model.importReport = nil
                } label: {
                    Image(systemName: "xmark")
                }
                .buttonStyle(.plain)
            }
            if !report.problems.isEmpty {
                DisclosureGroup("\(report.problems.count) skipped") {
                    ForEach(report.problems, id: \.self) { p in
                        Text("\(p.file): \(p.error)").font(.caption).frame(maxWidth: .infinity, alignment: .leading)
                    }
                }
            }
            if !report.notes.isEmpty {
                DisclosureGroup("\(report.notes.count) note\(report.notes.count == 1 ? "" : "s")") {
                    ForEach(report.notes, id: \.self) { n in
                        Text(n).font(.caption).frame(maxWidth: .infinity, alignment: .leading)
                    }
                }
            }
        }
        .font(.callout)
        .padding(8)
        .background(Color.secondary.opacity(0.1), in: RoundedRectangle(cornerRadius: 6))
    }
}

struct SongEditor: View {
    @EnvironmentObject var model: AppModel
    @State private var previewText = ""
    @State private var previewTask: Task<Void, Never>?

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                Text(title).font(.title2.weight(.semibold)).lineLimit(1)
                if model.editorDirty { Text("Edited").font(.caption).foregroundStyle(.secondary) }
                Spacer()
                if model.editingId != nil {
                    Button("Save") { model.saveEditor() }
                        .buttonStyle(.borderedProminent)
                        .keyboardShortcut("s")
                        .disabled(!model.editorDirty)
                    Button("Export .txt") { model.exportEditing() }
                    Button("Delete", role: .destructive) { model.deleteEditing() }
                }
            }
            Text("A blank line starts a new slide. [Chorus] starts a group. “Order: Verse 1, Chorus” sets the order. Lines starting with // are notes only you see.")
                .font(.caption)
                .foregroundStyle(.secondary)
            HSplitView {
                TextEditor(text: $model.editorText)
                    .font(.system(.body, design: .monospaced))
                    .disabled(model.editingId == nil)
                    .frame(minWidth: 280)
                ScrollView {
                    LazyVGrid(columns: [GridItem(.adaptive(minimum: 160, maximum: 240), spacing: 10)], spacing: 10) {
                        ForEach(Array(previewSlides.enumerated()), id: \.offset) { index, slide in
                            SlideThumbnail(slide: slide, index: index, look: model.look, background: model.backgroundImage)
                        }
                    }
                    .padding(8)
                }
                .frame(minWidth: 200)
            }
            if !model.editorMessage.isEmpty {
                Text(model.editorMessage).font(.caption).foregroundStyle(.secondary)
            }
        }
        .padding(16)
        .onAppear { previewText = model.editorText }
        .onChange(of: model.editorText) { text in
            previewTask?.cancel()
            previewTask = Task {
                try? await Task.sleep(nanoseconds: 300_000_000)
                if !Task.isCancelled { previewText = text }
            }
        }
        .onChange(of: model.editingId) { _ in previewText = model.editorText }
    }

    private var title: String {
        guard let id = model.editingId else { return "Choose a song" }
        return model.library.first { $0.id == id }?.title ?? "Song"
    }

    private var previewSlides: [ShowSlide] {
        previewText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? [] : SongText.slides(of: SongText.parse(previewText))
    }
}
#endif
