import SwiftUI
import UIKit
import UniformTypeIdentifiers

// "Kauzl" in the iPhone's share menu: saves the link to one of your sites' Timeline.
class ShareViewController: UIViewController {
    private let share = Share()

    override func viewDidLoad() {
        super.viewDidLoad()
        share.close = { [weak self] in self?.extensionContext?.completeRequest(returningItems: nil) }
        let host = UIHostingController(rootView: ShareView(share: share))
        addChild(host)
        host.view.frame = view.bounds
        host.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        view.addSubview(host.view)
        host.didMove(toParent: self)

        let items = extensionContext?.inputItems.compactMap { $0 as? NSExtensionItem } ?? []
        Task { await share.start(items) }
    }
}

struct Site: Decodable, Identifiable, Hashable {
    let id: String
    let name: String
}

@MainActor
final class Share: ObservableObject {
    enum Step: Equatable { case loading, ready, saving, saved, signedOut, failed(String) }

    @Published var step = Step.loading
    @Published var link = ""
    @Published var title = ""
    @Published var date = Date()
    @Published var site = ""
    @Published var error = ""
    @Published private(set) var sites: [Site] = []
    var close: () -> Void = {}

    private let session = SharedSession.read()
    private static let lastSite = "site"

    func start(_ items: [NSExtensionItem]) async {
        await read(items)
        await load()
    }

    // Apps share a link, or words with the link inside, or both.
    private func read(_ items: [NSExtensionItem]) async {
        var words = ""
        for provider in items.flatMap({ $0.attachments ?? [] }) {
            if link.isEmpty, provider.hasItemConformingToTypeIdentifier(UTType.url.identifier),
               let url = try? await provider.loadItem(forTypeIdentifier: UTType.url.identifier) as? URL, url.scheme?.hasPrefix("http") == true {
                link = url.absoluteString
            } else if words.isEmpty, provider.hasItemConformingToTypeIdentifier(UTType.plainText.identifier),
                      let text = try? await provider.loadItem(forTypeIdentifier: UTType.plainText.identifier) as? String {
                words = text
            }
        }
        if words.isEmpty { words = items.first?.attributedContentText?.string ?? "" }
        let found = try? NSDataDetector(types: NSTextCheckingResult.CheckingType.link.rawValue)
        for match in (found?.matches(in: words, range: NSRange(words.startIndex..., in: words)) ?? []).reversed() {
            guard let url = match.url, url.scheme?.hasPrefix("http") == true, let range = Range(match.range, in: words) else { continue }
            if link.isEmpty { link = url.absoluteString }
            words.removeSubrange(range)
        }
        title = String(words.split(whereSeparator: \.isWhitespace).joined(separator: " ").prefix(200))
    }

    func load() async {
        guard session != nil else { step = .signedOut; return }
        step = .loading
        do {
            struct Menu: Decodable { let sites: [Site] }
            sites = try JSONDecoder().decode(Menu.self, from: try await ask("api/phone/sites")).sites
            guard let first = sites.first else { step = .failed("Add a site on kauzl.com first."); return }
            let last = UserDefaults.standard.string(forKey: Self.lastSite)
            site = sites.first { $0.id == last }?.id ?? first.id
            step = .ready
        } catch Trouble.signedOut {
            step = .signedOut
        } catch Trouble.said(let words) {
            step = .failed(words)
        } catch {
            step = .failed("Couldn’t reach Kauzl. Check your connection.")
        }
    }

    func save() async {
        guard step == .ready else { return }
        step = .saving
        error = ""
        let day = DateFormatter()
        day.locale = Locale(identifier: "en_US_POSIX")
        day.dateFormat = "yyyy-MM-dd"
        do {
            _ = try await ask("api/timeline", post: ["url": link, "text": title.trimmingCharacters(in: .whitespacesAndNewlines), "site": site, "date": day.string(from: date)])
            UserDefaults.standard.set(site, forKey: Self.lastSite)
            step = .saved
            UINotificationFeedbackGenerator().notificationOccurred(.success)
            try? await Task.sleep(nanoseconds: 900_000_000)
            close()
        } catch Trouble.signedOut {
            step = .signedOut
        } catch Trouble.said(let words) {
            error = words
            step = .ready
        } catch {
            self.error = "Couldn’t reach Kauzl. Try again."
            step = .ready
        }
    }

    private enum Trouble: Error { case signedOut, said(String) }

    private func ask(_ path: String, post: [String: String]? = nil) async throws -> Data {
        guard let session else { throw Trouble.signedOut }
        var request = URLRequest(url: session.server.appendingPathComponent(path), timeoutInterval: 20)
        request.httpShouldHandleCookies = false
        request.setValue(session.cookie, forHTTPHeaderField: "Cookie")
        if let post {
            request.httpMethod = "POST"
            request.httpBody = try JSONEncoder().encode(post)
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            request.setValue(session.server.absoluteString, forHTTPHeaderField: "Origin")
            request.setValue("1", forHTTPHeaderField: "X-Studio")
        }
        let (data, response) = try await URLSession.shared.data(for: request)
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        if status == 401 { throw Trouble.signedOut }
        guard (200..<300).contains(status) else {
            struct Said: Decodable { let error: String }
            throw Trouble.said((try? JSONDecoder().decode(Said.self, from: data))?.error ?? "Something went wrong in Kauzl. Try again.")
        }
        return data
    }
}

struct ShareView: View {
    @ObservedObject var share: Share

    var body: some View {
        NavigationView {
            content
                .navigationTitle("Add to Kauzl")
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) { if share.step != .saved { Button("Cancel") { share.close() } } }
                    ToolbarItem(placement: .confirmationAction) {
                        if share.step == .saving { ProgressView() } else if share.step == .ready {
                            Button("Add") { Task { await share.save() } }.disabled(share.link.isEmpty && share.title.isEmpty)
                        }
                    }
                }
        }
        .navigationViewStyle(.stack)
    }

    @ViewBuilder private var content: some View {
        switch share.step {
        case .loading: ProgressView().frame(maxWidth: .infinity, maxHeight: .infinity)
        case .saved: message("checkmark.circle.fill", "Added to Kauzl")
        case .signedOut: message("person.crop.circle", "Open Kauzl and sign in, then share this again.")
        case .failed(let words):
            VStack(spacing: 20) {
                Text(words).multilineTextAlignment(.center)
                Button("Try again") { Task { await share.load() } }
            }.padding(32).frame(maxWidth: .infinity, maxHeight: .infinity)
        case .ready, .saving: form.disabled(share.step == .saving)
        }
    }

    private var form: some View {
        Form {
            Section {
                if !share.link.isEmpty { Text(share.link).font(.footnote).foregroundColor(.secondary).lineLimit(2) }
                TextField("What it was about", text: $share.title)
            } footer: {
                if !share.error.isEmpty { Text(share.error).foregroundColor(.red) }
            }
            Section {
                if share.sites.count > 1 {
                    Picker("Site", selection: $share.site) { ForEach(share.sites) { Text($0.name).tag($0.id) } }.pickerStyle(.menu)
                } else if let only = share.sites.first {
                    HStack { Text("Site"); Spacer(); Text(only.name).foregroundColor(.secondary) }
                }
                DatePicker("Posted on", selection: $share.date, in: ...Date(), displayedComponents: .date)
            }
        }
    }

    private func message(_ icon: String, _ words: String) -> some View {
        VStack(spacing: 14) {
            Image(systemName: icon).font(.system(size: 44))
            Text(words).font(.headline).multilineTextAlignment(.center)
        }.padding(32).frame(maxWidth: .infinity, maxHeight: .infinity)
    }
}
