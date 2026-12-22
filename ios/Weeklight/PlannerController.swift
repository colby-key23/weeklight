import UIKit
import WebKit

final class PlannerController: UIViewController, WKNavigationDelegate, WKUIDelegate {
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
}
