import AuthenticationServices
import Capacitor
import CryptoKit
import UIKit
import WebKit

class KauzlViewController: CAPBridgeViewController {
    // The launch screen stays on top until the first page has drawn the same owl,
    // so there is no empty moment in between.
    private var cover: UIView?
    private var tint: NSKeyValueObservation?

    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(KauzlPlugin())
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        // Before a page has drawn, the launch screen's colour, light or dark. The config can only hold one.
        if let page = UIColor(named: "Sky") {
            webView?.backgroundColor = page
            webView?.scrollView.backgroundColor = page
        }
        // iPhone fades this colour in behind the clock, so it follows the page's own (theme-color).
        tint = webView?.observe(\.themeColor) { web, _ in
            guard let color = web.themeColor else { return }
            web.backgroundColor = color
            web.scrollView.backgroundColor = color
        }
        guard let launch = UIStoryboard(name: "LaunchScreen", bundle: nil).instantiateInitialViewController()?.view else { return }
        launch.frame = view.bounds
        launch.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        view.addSubview(launch)
        cover = launch
        // In case the page never says it has drawn.
        DispatchQueue.main.asyncAfter(deadline: .now() + 4) { [weak self] in self?.uncover() }
    }

    func uncover() {
        cover?.removeFromSuperview()
        cover = nil
    }
}

// Signs in to kauzl.com and opens your numbers.
//
// Google won't sign anyone in inside an app's own web view, so that part happens in
// iPhone's sign-in sheet. The sheet hands back a one-time code, and the web view swaps
// it for its session with a verifier that never left this app (PKCE).
class KauzlPlugin: CAPInstancePlugin, CAPBridgedPlugin, ASWebAuthenticationPresentationContextProviding, WKHTTPCookieStoreObserver {
    let identifier = "KauzlPlugin"
    let jsName = "Kauzl"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "drawn", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "signIn", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "open", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "sentBack", returnType: CAPPluginReturnPromise)
    ]

    private var session: ASWebAuthenticationSession?
    // Set when Kauzl sent us to its sign-in, with the reason if it gave one. Main thread only.
    private var out: (yes: Bool, error: String) = (false, "")

    private let server: URL = {
        #if DEBUG
        // To try the app against a server on this Mac: launch it with -KauzlServer https://localhost
        if let other = UserDefaults.standard.string(forKey: "KauzlServer"), let url = URL(string: other) { return url }
        #endif
        return URL(string: "https://kauzl.com")!
    }()

    // Keeps the share menu signed in to whatever this app is signed in to, and out when it's out.
    override func load() {
        DispatchQueue.main.async {
            guard let jar = self.webView?.configuration.websiteDataStore.httpCookieStore else { return }
            jar.add(self)
            self.cookiesDidChange(in: jar)
        }
    }

    func cookiesDidChange(in cookieStore: WKHTTPCookieStore) {
        cookieStore.getAllCookies { [server] cookies in
            // __Host- ones are Kauzl's own sign-in; the rest (analytics) stay out.
            let mine = cookies.filter { $0.domain == server.host && $0.name.hasPrefix("__Host-") }.sorted { $0.name < $1.name }
            SharedSession.write(mine.isEmpty ? nil : SharedSession(server: server, cookie: mine.map { "\($0.name)=\($0.value)" }.joined(separator: "; ")))
        }
    }

    // The first screen is on the glass: take the launch screen away.
    @objc func drawn(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            (self.bridge?.viewController as? KauzlViewController)?.uncover()
            call.resolve()
        }
    }

    @objc func signIn(_ call: CAPPluginCall) {
        var bytes = [UInt8](repeating: 0, count: 32)
        guard SecRandomCopyBytes(kSecRandomDefault, bytes.count, &bytes) == errSecSuccess else {
            return call.reject("Couldn’t start signing in. Try again.")
        }
        let verifier = Self.base64url(Data(bytes))
        let challenge = Self.base64url(Data(SHA256.hash(data: Data(verifier.utf8))))
        var start = URLComponents(url: server.appendingPathComponent("login/google"), resolvingAgainstBaseURL: false)!
        start.queryItems = [URLQueryItem(name: "app", value: challenge)]

        DispatchQueue.main.async {
            let session = ASWebAuthenticationSession(url: start.url!, callbackURLScheme: "kauzl") { [weak self] back, error in
                guard let self else { return }
                self.session = nil
                if let error {
                    if (error as? ASWebAuthenticationSessionError)?.code == .canceledLogin { return call.resolve(["cancelled": true]) }
                    return call.reject("Couldn’t open the sign-in page. Try again.")
                }
                let items = back.flatMap { URLComponents(url: $0, resolvingAgainstBaseURL: false)?.queryItems } ?? []
                // The server writes spaces as +, which iOS leaves as they are.
                let value = { (name: String) in items.first { $0.name == name }?.value?.replacingOccurrences(of: "+", with: " ") }
                guard let code = value("code") else { return call.reject(value("error") ?? "Sign-in didn’t finish. Try again.") }
                call.resolve(["cancelled": false])
                self.enter(code: code, verifier: verifier)
            }
            session.presentationContextProvider = self
            self.session = session
            if !session.start() {
                self.session = nil
                call.reject("Couldn’t open the sign-in page. Try again.")
            }
        }
    }

    // Checks that Kauzl answers first, so a bad connection shows our own screen.
    @objc func open(_ call: CAPPluginCall) {
        var check = URLRequest(url: server.appendingPathComponent("healthz"), cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 10)
        check.httpMethod = "GET"
        URLSession.shared.dataTask(with: check) { [weak self] _, response, _ in
            guard let self, (response as? HTTPURLResponse)?.statusCode == 200 else { return call.reject("offline") }
            call.resolve()
            DispatchQueue.main.async { self.webView?.load(URLRequest(url: self.server.appendingPathComponent("phone"))) }
        }.resume()
    }

    // The code and verifier are base64url, so they need no escaping.
    private func enter(code: String, verifier: String) {
        var request = URLRequest(url: server.appendingPathComponent("login/app"))
        request.httpMethod = "POST"
        request.setValue("application/x-www-form-urlencoded", forHTTPHeaderField: "Content-Type")
        request.setValue("1", forHTTPHeaderField: "X-Kauzl-App")
        request.httpBody = Data("code=\(code)&verifier=\(verifier)".utf8)
        DispatchQueue.main.async {
            self.out = (false, "")
            self.webView?.load(request)
        }
    }

    // Asked by the first screen each time it loads. Kept here rather than in its address:
    // Capacitor counts the page we stopped as failed, and loads the first screen by itself too.
    @objc func sentBack(_ call: CAPPluginCall) {
        DispatchQueue.main.async { call.resolve(["out": self.out.yes, "error": self.out.error]) }
    }

    // Kauzl's pages open here, except its web sign-in: signed out, or a session that
    // ran out, comes back to the app's own first screen.
    override func shouldOverrideLoad(_ navigationAction: WKNavigationAction) -> NSNumber? {
        guard let url = navigationAction.request.url, url.scheme == "https", url.host == server.host else { return nil }
        guard url.path == "/login" else { return false }
        let error = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?.first { $0.name == "error" }?.value
        DispatchQueue.main.async {
            self.out = (true, error ?? "")
            if let local = self.bridge?.config.localURL { self.webView?.load(URLRequest(url: local.appendingPathComponent("index.html"))) }
        }
        return true
    }

    func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
        bridge?.viewController?.view.window ?? ASPresentationAnchor()
    }

    private static func base64url(_ data: Data) -> String {
        data.base64EncodedString().replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "")
    }
}
