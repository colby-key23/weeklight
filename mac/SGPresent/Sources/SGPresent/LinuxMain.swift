#if !os(macOS)
// SG Present is a Mac app. On other systems only SGPresentCore (and its tests) builds.
@main
enum SGPresentUnsupported {
    static func main() { print("SG Present runs on macOS.") }
}
#endif
