import UIKit
import UserNotifications
import WebKit

final class PlannerController: UIViewController, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler, UNUserNotificationCenterDelegate {
    static let shared = PlannerController()

    private var webView: WKWebView!
    private var toastAfterLoad: String?
    private var lastCheck = Date.distantPast
    private var loaded = false

    override func loadView() {
        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = .default() // Keeps planner data between launches.
        configuration.applicationNameForUserAgent = "WeeklightiOS/\(Updater.shared.appVersion)"
        configuration.allowsInlineMediaPlayback = true
        // The planner sends its "time to leave" alerts here (travel time, planner 1.30.0+).
        configuration.userContentController.add(self, name: "weeklightAlerts")
        UNUserNotificationCenter.current().delegate = self
        webView = WKWebView(frame: .zero, configuration: configuration)
        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.allowsBackForwardNavigationGestures = false
        webView.isOpaque = false
        webView.backgroundColor = UIColor(red: 0x10 / 255, green: 0x11 / 255, blue: 0x11 / 255, alpha: 1)
        webView.scrollView.backgroundColor = webView.backgroundColor
        webView.scrollView.contentInsetAdjustmentBehavior = .never // The page pads itself for the notch and home bar.
        #if DEBUG
        if #available(iOS 16.4, *) { webView.isInspectable = true }
        #endif
        view = webView
        loadPlanner()
    }

    override var preferredStatusBarStyle: UIStatusBarStyle { .lightContent }

    private func loadPlanner() {
        let folder = Updater.shared.activeFolder
        webView.loadFileURL(folder.appendingPathComponent("index.html"), allowingReadAccessTo: folder)
    }

    // MARK: Updates

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        if let message = toastAfterLoad {
            toastAfterLoad = nil
            showToast(message)
        }
        if !loaded {
            loaded = true
            checkForUpdates()
        }
    }

    // If a downloaded planner fails to load, fall back to the one inside the app.
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        guard Updater.shared.activeVersion != Updater.shared.bundledVersion else { return }
        Updater.shared.resetToBundled()
        loadPlanner()
    }

    // iOS can stop the web view's process while Weeklight is in the background; reload it.
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { loadPlanner() }

    /// When the app opens, and when it comes back to the screen (at most once a minute).
    func checkForUpdates() {
        guard loaded, Date().timeIntervalSince(lastCheck) > 60 else { return }
        lastCheck = Date()
        Updater.shared.check { [weak self] result in
            guard let self, case .success(let version?) = result else { return }
            // Switch now unless a form is open; otherwise it loads next time Weeklight starts.
            self.webView.evaluateJavaScript("document.querySelector('dialog[open]') ? 1 : 0") { value, _ in
                if (value as? Int ?? 1) == 0 {
                    self.toastAfterLoad = "Weeklight updated to \(version)"
                    self.loadPlanner()
                } else {
                    self.showToast("Weeklight \(version) is ready. It will load next time you open Weeklight.")
                }
            }
        }
    }

    private func showToast(_ message: String) {
        let literal = (try? String(data: JSONSerialization.data(withJSONObject: [message]), encoding: .utf8)) ?? "[\"\"]"
        webView.evaluateJavaScript("window.WeeklightPlanner && window.WeeklightPlanner.toast(\(literal)[0])")
    }

    // MARK: Links

    // Web links (Planning Center, sign-in pages) open outside the planner, so it never navigates away.
    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = navigationAction.request.url else { return decisionHandler(.cancel) }
        if url.isFileURL || ["about", "blob", "data"].contains(url.scheme ?? "") { return decisionHandler(.allow) }
        if navigationAction.targetFrame?.isMainFrame == false { return decisionHandler(.allow) } // iframes
        openOutside(url)
        decisionHandler(.cancel)
    }

    // target="_blank" links.
    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
                 for navigationAction: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = navigationAction.request.url { openOutside(url) }
        return nil
    }

    // Google and Planning Center sign-in pages open in Safari: Google doesn't allow signing in
    // inside an app's own web view. The planner notices when sign-in finishes.
    private func openOutside(_ url: URL) {
        guard ["http", "https", "mailto", "tel"].contains(url.scheme ?? "") else { return }
        UIApplication.shared.open(url)
    }

    // MARK: JavaScript alert, confirm and prompt

    private var presenter: UIViewController { presentedViewController ?? self }

    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler() })
        presenter.present(alert, animated: true)
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "Cancel", style: .cancel) { _ in completionHandler(false) })
        alert.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler(true) })
        presenter.present(alert, animated: true)
    }

    func webView(_ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String, defaultText: String?,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (String?) -> Void) {
        let alert = UIAlertController(title: nil, message: prompt, preferredStyle: .alert)
        alert.addTextField { $0.text = defaultText }
        alert.addAction(UIAlertAction(title: "Cancel", style: .cancel) { _ in completionHandler(nil) })
        alert.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler(alert.textFields?.first?.text) })
        presenter.present(alert, animated: true)
    }

    // MARK: Time to leave alerts

    private static let alertPrefix = "leave-"

    /// The planner posts {alerts: [{id, title, body, at}]} with every upcoming leave-by time.
    /// The list replaces all earlier ones, so moved or deleted events lose their old alert.
    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.name == "weeklightAlerts", let body = message.body as? [String: Any],
              let list = body["alerts"] as? [[String: Any]] else { return }
        let iso = ISO8601DateFormatter()
        let center = UNUserNotificationCenter.current()
        center.requestAuthorization(options: [.alert, .sound]) { granted, _ in
            guard granted else { return }
            center.getPendingNotificationRequests { pending in
                let old = pending.map(\.identifier).filter { $0.hasPrefix(Self.alertPrefix) }
                center.removePendingNotificationRequests(withIdentifiers: old)
                for item in list.prefix(60) {
                    guard let id = item["id"] as? String, let at = (item["at"] as? String).flatMap(iso.date(from:)),
                          at > Date() else { continue }
                    let content = UNMutableNotificationContent()
                    content.title = item["title"] as? String ?? "Time to leave"
                    content.body = item["body"] as? String ?? ""
                    content.sound = .default
                    let parts = Calendar.current.dateComponents([.year, .month, .day, .hour, .minute], from: at)
                    let trigger = UNCalendarNotificationTrigger(dateMatching: parts, repeats: false)
                    center.add(UNNotificationRequest(identifier: Self.alertPrefix + id, content: content, trigger: trigger))
                }
            }
        }
    }

    // Show the alert even while Weeklight is open.
    func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification,
                                withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void) {
        completionHandler([.banner, .sound])
    }
}
