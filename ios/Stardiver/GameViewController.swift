import SafariServices
import UIKit
import WebKit

/// The whole app: the game, full screen, plus what a browser tab can't give it (haptics, a save that lasts, no sleep).
final class GameViewController: UIViewController {
    static let space = UIColor(red: 4 / 255, green: 7 / 255, blue: 15 / 255, alpha: 1)

    private let backup = SaveBackup()
    private let haptics = Haptics()
    private var web: WKWebView!
    private let cover = UIView()   // hides the empty web view until the game has drawn

    override var prefersStatusBarHidden: Bool { true }
    override var supportedInterfaceOrientations: UIInterfaceOrientationMask { .portrait }
    // the dock sits at the bottom edge: the first swipe there belongs to the game
    override var preferredScreenEdgesDeferringSystemGestures: UIRectEdge { .bottom }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = Self.space

        let config = WKWebViewConfiguration()
        config.setURLSchemeHandler(GameFiles(), forURLScheme: GameFiles.scheme)
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []
        config.preferences.isTextInteractionEnabled = false
        config.userContentController.add(WeakHandler(self), name: "stardiver")

        web = WKWebView(frame: view.bounds, configuration: config)
        web.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        web.isOpaque = false
        web.backgroundColor = Self.space
        web.scrollView.backgroundColor = Self.space
        web.scrollView.isScrollEnabled = false
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.allowsLinkPreview = false
        web.navigationDelegate = self
        #if DEBUG
        web.isInspectable = true
        #endif
        view.addSubview(web)

        cover.frame = view.bounds
        cover.autoresizingMask = web.autoresizingMask
        cover.backgroundColor = Self.space
        view.addSubview(cover)
    }

    // The game lays its HUD out around the notch and home bar as it starts, so it starts only once those are known.
    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        if web.url == nil { load() }
    }

    private func load() {
        cover.layer.removeAllAnimations()
        cover.alpha = 1
        // the bridge is rebuilt on every load so it carries the newest backup
        let bridge = try! String(contentsOf: Bundle.main.url(forResource: "bridge", withExtension: "js")!, encoding: .utf8)
        let source = "window.__sdBackup = \(backup.read());\n" + bridge
        let scripts = web.configuration.userContentController
        scripts.removeAllUserScripts()
        #if DEBUG
        scripts.addUserScript(TestHook.errorLog)
        #endif
        scripts.addUserScript(WKUserScript(source: source, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        web.load(URLRequest(url: GameFiles.start))
    }
}

extension GameViewController: WKNavigationDelegate {
    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        // normally the game says it is ready (below); if it never does, don't leave the player on a dark screen
        DispatchQueue.main.asyncAfter(deadline: .now() + 15) { [weak self] in self?.uncover() }
        #if DEBUG
        TestHook.run(in: webView)
        #endif
    }

    private func uncover() {
        guard cover.alpha > 0 else { return }
        UIView.animate(withDuration: 0.35) { self.cover.alpha = 0 }
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url, url.scheme != GameFiles.scheme else { return decisionHandler(.allow) }
        decisionHandler(.cancel)
        if url.scheme == "https", presentedViewController == nil {
            present(SFSafariViewController(url: url), animated: true)
        }
    }

    // iOS kills a web view's process when memory is tight: start again from the save instead of leaving a blank screen
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { load() }
}

extension GameViewController: WKScriptMessageHandler {
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let body = message.body as? [String: Any] else { return }
        if body["ready"] != nil { uncover() }
        if let entries = body["save"] as? [String: String] { backup.write(entries) }
        if let kind = body["haptic"] as? String { haptics.play(kind) }
        if let awake = body["awake"] as? Bool { UIApplication.shared.isIdleTimerDisabled = awake }
    }
}

/// WKUserContentController keeps its handler alive; this breaks the cycle.
private final class WeakHandler: NSObject, WKScriptMessageHandler {
    weak var target: WKScriptMessageHandler?
    init(_ target: WKScriptMessageHandler) { self.target = target }
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        target?.userContentController(controller, didReceive: message)
    }
}

final class Haptics {
    private let light = UIImpactFeedbackGenerator(style: .light)
    private let medium = UIImpactFeedbackGenerator(style: .medium)
    private let heavy = UIImpactFeedbackGenerator(style: .heavy)
    private let notice = UINotificationFeedbackGenerator()

    func play(_ kind: String) {
        switch kind {
        case "light": light.impactOccurred()
        case "medium": medium.impactOccurred()
        case "heavy": heavy.impactOccurred()
        case "success": notice.notificationOccurred(.success)
        case "warning": notice.notificationOccurred(.warning)
        case "error": notice.notificationOccurred(.error)
        default: break
        }
    }
}

#if DEBUG
/// Automated checks and store screenshots: runs the script in the SD_EVAL environment variable once the game is up and
/// writes what it returns to Documents/eval.json. Not in release builds.
enum TestHook {
    static let errorLog = WKUserScript(source: """
        window.__errors = [];
        addEventListener('error', function (e) { __errors.push(String(e.message || (e.target && e.target.src))); }, true);
        """, injectionTime: .atDocumentStart, forMainFrameOnly: true)

    static func run(in web: WKWebView) {
        guard let script = ProcessInfo.processInfo.environment["SD_EVAL"], !script.isEmpty else { return }
        web.callAsyncJavaScript(script, in: nil, in: .page) { result in
            let text: String
            switch result {
            case .success(let value): text = value as? String ?? "null"
            case .failure(let error): text = "ERROR \((error as NSError).userInfo)"
            }
            let dir = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
            try? text.write(to: dir.appendingPathComponent("eval.json"), atomically: true, encoding: .utf8)
        }
    }
}
#endif
