// swift-tools-version:5.9
// SG Present: church presentation software for the Mac.
//
// SGPresentCore holds everything that isn't a screen (songs, the song text format, ProPresenter
// import, the service rundown, the library on disk, Planning Center data and the live show), so a
// future iPhone or iPad remote can share it. It needs only Foundation and is tested on any platform.
// SGPresent is the Mac app itself (SwiftUI and AppKit).
import PackageDescription

let package = Package(
    name: "SGPresent",
    platforms: [.macOS(.v13), .iOS(.v16)],
    products: [
        .library(name: "SGPresentCore", targets: ["SGPresentCore"]),
        .executable(name: "SGPresent", targets: ["SGPresent"]),
    ],
    targets: [
        .target(name: "SGPresentCore"),
        .executableTarget(name: "SGPresent", dependencies: ["SGPresentCore"]),
        .testTarget(
            name: "SGPresentCoreTests",
            dependencies: ["SGPresentCore"],
            resources: [.copy("Fixtures")]
        ),
    ]
)
