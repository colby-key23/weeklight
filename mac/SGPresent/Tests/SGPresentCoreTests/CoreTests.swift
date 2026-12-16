import Foundation
import XCTest
@testable import SGPresentCore

final class CoreTests: XCTestCase {
    func fixture(_ name: String) throws -> [UInt8] {
        let url = try XCTUnwrap(Bundle.module.url(forResource: "Fixtures/\(name)", withExtension: nil))
        return [UInt8](try Data(contentsOf: url))
    }

    func testProPresenter7() throws {
        let result = ProPresenter.convert(fileName: "Goodness Of God.pro", bytes: try fixture("Goodness Of God.pro"))
        XCTAssertEqual(result.errors, [])
        let converted = try XCTUnwrap(result.songs.first)
        let song = converted.song
        XCTAssertEqual(song.title, "Goodness Of God")
        XCTAssertEqual(song.ccli, "7117726")
        XCTAssertEqual(song.author, "Ed Cash and Jenn Johnson")
        XCTAssertEqual(song.copyright, "2018 Alletrop Music")
        XCTAssertEqual(song.source, "ProPresenter 7")
        XCTAssertEqual(song.groups.map { "\($0.name):\($0.slides.count)" }, ["Verse 1:2", "Chorus:1"])
        XCTAssertEqual(song.groups[0].color, "#0078de")
        XCTAssertEqual(song.groups[0].slides[0].text, "I love You Lord\nOh Your mercy never fails me")
        XCTAssertEqual(song.groups[0].slides[0].notes, "Soft start")
        XCTAssertEqual(song.groups[0].slides[1].text, "All my days I’ve been held in Your hands")
        XCTAssertEqual(song.groups[1].slides[0].text, "All my life You have been faithful — café 🙌")
        // The arrangement ProPresenter had selected comes first.
        XCTAssertEqual(song.arrangements, [Arrangement(name: "Short", order: ["Chorus"]), Arrangement(name: "Sunday", order: ["Verse 1", "Chorus", "Verse 1"])])
        XCTAssertTrue(converted.warnings.first?.contains("1 picture or video cue was skipped") == true)
    }

    func testProPresenter6AndZip() throws {
        let six = try XCTUnwrap(ProPresenter.convert(fileName: "Amazing Grace.pro6", bytes: try fixture("Amazing Grace.pro6")).songs.first).song
        XCTAssertEqual(six.title, "Amazing Grace")
        XCTAssertEqual(six.ccli, "22025")
        XCTAssertEqual(six.source, "ProPresenter 6")
        XCTAssertEqual(six.groups.map(\.name), ["Verse 1", "Verse 2"])
        XCTAssertEqual(six.groups[0].slides[0].notes, "Start soft & slow")
        XCTAssertEqual(six.groups[1].slides[0].text, "‘Twas grace that taught my heart to fear")
        XCTAssertEqual(six.arrangements, [Arrangement(name: "Main", order: ["Verse 2", "Verse 1"])])

        let zipped = ProPresenter.convert(fileName: "Library.zip", bytes: try fixture("Library.zip"))
        XCTAssertEqual(zipped.songs.map(\.song.title).sorted(), ["Amazing Grace", "Goodness Of God"])
        XCTAssertEqual(zipped.errors, [])

        let junk = ProPresenter.convert(fileName: "notes.pro", bytes: Array("hello there".utf8))
        XCTAssertEqual(junk.songs.count, 0)
        XCTAssertTrue(junk.errors[0].error.contains("Not a ProPresenter presentation"))
    }

    func testRTF() {
        let rtf = "{\\rtf1\\ansi{\\fonttbl\\f0 Arial;}{\\*\\expandedcolortbl;;}\\f0 Line one\\\nLine \\{two\\}\\par \\uc1\\u8220?Hi\\u8221?}"
        XCTAssertEqual(RTF.toText(Array(rtf.utf8)), "Line one\nLine {two}\n“Hi”")
    }

    func testSongTextRoundTrip() {
        let text = """
            Title: Amazing Grace
            CCLI: 22025
            Order: Verse 1, Chorus, Verse 1
            Order (Short): Chorus

            [Verse 1] #4285f5
            Amazing grace how sweet the sound
            That saved a wretch like me
            // start soft

            I once was lost

            [Chorus]
            (blank)

            """
        let song = SongText.parse(text)
        XCTAssertEqual(song.title, "Amazing Grace")
        XCTAssertEqual(song.groups.map { "\($0.name)|\($0.color)|\($0.slides.count)" }, ["Verse 1|#4285f5|2", "Chorus||1"])
        XCTAssertEqual(song.groups[0].slides[0].notes, "start soft")
        XCTAssertEqual(song.groups[1].slides[0].text, "")
        XCTAssertEqual(SongText.format(song), text)
        XCTAssertEqual(SongText.slides(of: song).map(\.group), ["Verse 1", "Verse 1", "Chorus", "Verse 1", "Verse 1"])
        // Planning Center's sequence wins when every name matches ("V1" = "Verse 1").
        XCTAssertEqual(SongText.slides(of: song, order: ["C", "V1"]).map(\.group), ["Chorus", "Verse 1", "Verse 1"])
        XCTAssertEqual(SongText.slides(of: song, order: ["Chorus", "Ending"]).map(\.group), ["Verse 1", "Verse 1", "Chorus", "Verse 1", "Verse 1"])
    }

    func testLyricsToSong() {
        let song = SongText.lyricsToSong(title: "X", lyrics: "VERSE 1\nOne\nTwo\nThree\nFour\nFive\nSix\n\nCHORUS:\n[G]Sing it\n")
        XCTAssertEqual(song.groups.map(\.name), ["Verse 1", "Chorus"])
        XCTAssertEqual(song.groups.map { $0.slides.map(\.text) }, [["One\nTwo\nThree", "Four\nFive\nSix"], ["Sing it"]])
    }

    func testRundown() {
        let library = [
            Song(id: "lib1", title: "Goodness of God (Live)", ccli: "7117726", groups: [SlideGroup(name: "Verse 1", slides: [Slide(text: "I love You Lord")])]),
            Song(id: "lib2", title: "Welcome", groups: [SlideGroup(name: "Slides", slides: [Slide(text: "Welcome home")])]),
        ]
        let detail = PlanDetail(plan: PlanSummary(id: "1", serviceTypeId: "2", serviceType: "Sunday", title: "Sunday"), items: [
            PlanItem(id: "h", type: "header", title: "Worship"),
            PlanItem(id: "a", type: "song", title: "Goodness Of God", song: PlanSong(id: "s1", title: "Goodness Of God", ccli: "7117726"), arrangement: PlanArrangement(lyrics: "ignored")),
            PlanItem(id: "b", type: "song", title: "Behold", song: PlanSong(id: "s2", title: "Behold", ccli: "1"), arrangement: PlanArrangement(lyrics: "CHORUS\nBehold")),
            PlanItem(id: "c", type: "song", title: "Unknown", song: PlanSong(id: "s3", title: "Unknown"), arrangement: PlanArrangement(lyrics: "")),
            PlanItem(id: "d", type: "item", title: "Goodbye Slide", description: "L: Go in peace\r\n\r\nC: Thanks be to God!"),
            PlanItem(id: "e", type: "item", title: "Stationary Slide"),
        ])
        var rundown = Rundown.build(detail, library: library)
        XCTAssertEqual(rundown.map { "\($0.kind.rawValue)|\($0.source?.rawValue ?? "-")|\($0.slides.count)" },
                       ["header|-|0", "song|library|1", "song|pco|1", "song|missing|0", "item|none|0", "item|none|0"])
        rundown = Rundown.build(detail, library: library, links: ["item:goodbyeslide": "#description", "item:stationaryslide": "lib2", "song:s1": "#none"])
        XCTAssertEqual(rundown[4].slides.map(\.text), ["L: Go in peace", "C: Thanks be to God!"])
        XCTAssertEqual(rundown[5].slides[0].text, "Welcome home")
        XCTAssertEqual(rundown[1].slides.count, 0)

        // Running the show crosses from one item to the next.
        var run = ShowRun(rundown: Rundown.build(detail, library: library))
        XCTAssertTrue(run.step(1, start: 1))
        XCTAssertEqual(run.live, Position(item: 1, slide: 0))
        XCTAssertEqual(run.nextSlide?.text, "Behold")
        run.apply(.next)
        XCTAssertEqual(run.live, Position(item: 2, slide: 0))
        XCTAssertFalse(run.step(1))
        run.apply(.toggleBlack)
        XCTAssertTrue(run.snapshot.black)
        run.apply(.previous)
        XCTAssertEqual(run.live, Position(item: 1, slide: 0))
        XCTAssertFalse(run.black)
    }

    func testZipRoundTripAndLibrary() throws {
        let zip = Zip.write([ZipEntry(name: "Songs/A.txt", data: Array("Title: A\n".utf8)), ZipEntry(name: "Songs/B.txt", data: Array("Title: B\n".utf8))])
        let files = try Zip.read(zip)
        XCTAssertEqual(files.map { "\($0.name)=\(String(decoding: $0.data, as: UTF8.self))" }, ["Songs/A.txt=Title: A\n", "Songs/B.txt=Title: B\n"])

        let folder = FileManager.default.temporaryDirectory.appendingPathComponent("sgpresent-test-\(UUID().uuidString)")
        defer { try? FileManager.default.removeItem(at: folder) }
        let store = try LibraryStore(folder: folder)
        let imported = Importer.importFiles([("Library.zip", try fixture("Library.zip"))], into: [])
        XCTAssertEqual(imported.songs.count, 2)
        try store.save(imported.songs)
        let loaded = store.loadSongs()
        XCTAssertEqual(loaded.map(\.title), ["Amazing Grace", "Goodness Of God"])
        XCTAssertEqual(loaded[1].groups, imported.songs.first { $0.title == "Goodness Of God" }!.groups)
        XCTAssertEqual(loaded[1].source, "ProPresenter 7")

        // Export all, then import the export: the same songs are updated, not duplicated.
        let again = Importer.importFiles([("Export.zip", LibraryStore.exportZip(loaded))], into: loaded)
        XCTAssertEqual(again.songs.count, 2)
        XCTAssertEqual(again.updated, 2)
        XCTAssertEqual(Set(again.songs.map(\.id)), Set(loaded.map(\.id)))

        var settings = store.loadSettings()
        settings.links["song:1"] = "lib1"
        settings.look.size = 90
        try store.save(settings)
        XCTAssertEqual(store.loadSettings().look.size, 90)
        XCTAssertEqual(store.loadSettings().links, ["song:1": "lib1"])
    }

    func testServiceJSON() throws {
        let json = #"{"plan":{"id":"9","serviceTypeId":"4","serviceType":"Sunday","title":"Easter","seriesTitle":"","dates":"April 5","date":"2026-04-05T15:00:00Z","url":"https://services.planningcenteronline.com/plans/9"},"items":[{"id":"1","sequence":0,"type":"song","title":"Behold","description":"","servicePosition":"during","length":0,"keyName":"G","customSequence":[],"song":{"id":"5","title":"Behold","author":"","copyright":"","ccli":"1"},"arrangement":{"id":"7","name":"Default","lyrics":"CHORUS\nBehold","sequence":["C"]}}],"syncedAt":"2026-04-01T10:00:00.000Z"}"#
        let detail = try JSONDecoder().decode(PlanDetail.self, from: Data(json.utf8))
        XCTAssertEqual(detail.items[0].arrangement?.sequence, ["C"])
        XCTAssertNotNil(detail.plan.day)
        XCTAssertNotNil(detail.syncedDate)
    }
}
