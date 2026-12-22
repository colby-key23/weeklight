// Weeklight for iPhone and iPad: shows the planner web app (bundled in the app as "Planner",
// or a newer signed download from Updater) in a full-screen web view.
import SwiftUI

@main
struct WeeklightApp: App {
    @Environment(\.scenePhase) private var scenePhase

    var body: some Scene {
        WindowGroup {
            PlannerView()
                .ignoresSafeArea()
                .background(Color(red: 0x10 / 255, green: 0x11 / 255, blue: 0x11 / 255))
                .preferredColorScheme(.dark)
        }
        .onChange(of: scenePhase) { _, phase in
            // Look for a newer planner each time Weeklight comes back to the screen.
            if phase == .active { PlannerController.shared.checkForUpdates() }
        }
    }
}

struct PlannerView: UIViewControllerRepresentable {
    func makeUIViewController(context: Context) -> PlannerController { PlannerController.shared }
    func updateUIViewController(_ controller: PlannerController, context: Context) {}
}
