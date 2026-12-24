import UIKit

/// Tells his Helen what the phone has seen. What does not get there is left to the system, which sends it when there is a connection, with the app closed too.
final class Reports: NSObject, URLSessionDataDelegate {
    static let shared = Reports()
    static let slot = "key"
    /// The server takes nothing from longer ago.
    private static let oldest: TimeInterval = 6 * 86_400

    /// What iOS wants to be told when it has opened the app only to finish this.
    var finished: (() -> Void)?
    private let folder = URL.applicationSupportDirectory.appending(path: "later")
    private lazy var later = URLSession(configuration: .background(withIdentifier: "helen.later"), delegate: self, delegateQueue: nil)

    private var files: [URL] { (try? FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil)) ?? [] }
    var waiting: Int { files.count }

    private var key: String? { Keychain.read(Self.slot).flatMap { String(data: $0, encoding: .utf8) } }
    /// How her server calls it: with that it can be taken away, and nothing opens.
    var keyName: String { String((key ?? "").dropFirst(4).prefix(12)) }

    /// The ones left to the system in another life of the app come back to this one.
    func wake() { _ = later }

    func forget() {
        Keychain.write(Self.slot, nil)
        later.getAllTasks { $0.forEach { $0.cancel() } }
        files.forEach { try? FileManager.default.removeItem(at: $0) }
    }

    func send(_ report: [String: Any], at: Date = .now) {
        guard let address = Address.mine, let key, let request = try? Report.request(report, at: at, to: address, key: key) else { return }
        // iOS gives a few seconds to the app it has just woken up.
        let turn = UIApplication.shared.beginBackgroundTask()
        URLSession.shared.dataTask(with: request) { _, response, _ in
            switch Report.fate((response as? HTTPURLResponse)?.statusCode) {
            case .done: break
            case .noKey: self.forget()
            case .later: self.leave(request, at: at)
            }
            UIApplication.shared.endBackgroundTask(turn)
        }.resume()
    }

    /// For Siri. Her server answers with a sentence even when something fails.
    func ask(_ text: String) async -> String {
        guard UserDefaults.standard.bool(forKey: "siri"), let address = Address.mine, let key else { return "Abre Helen y, en sus ajustes, App del móvil, enciende Siri." }
        guard let request = try? Report.post("/api/ask", ["text": text, "channel": "siri", "timeZone": TimeZone.current.identifier], to: address, key: key),
              let (data, _) = try? await URLSession.shared.data(for: request),
              let said = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any], let speech = said["speech"] as? String, !speech.isEmpty else { return "No he podido hablar con Helen. Prueba otra vez." }
        return speech
    }

    private func leave(_ request: URLRequest, at: Date) {
        let file = folder.appending(path: "\(Int(at.timeIntervalSince1970))-\(UUID().uuidString)")
        do {
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            try (request.httpBody ?? Data()).write(to: file, options: .completeFileProtectionUntilFirstUserAuthentication)
        } catch { return }
        upload(file, request)
    }

    private func upload(_ file: URL, _ request: URLRequest, after: TimeInterval = 0) {
        var request = request
        request.httpBody = nil
        let task = later.uploadTask(with: request, fromFile: file)
        task.taskDescription = file.lastPathComponent
        task.earliestBeginDate = Date(timeIntervalSinceNow: after)
        task.resume()
    }

    func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
        guard let name = task.taskDescription else { return }
        let file = folder.appending(path: name)
        let status = error == nil ? (task.response as? HTTPURLResponse)?.statusCode : nil
        let age = Date.now.timeIntervalSince1970 - (Double(name.prefix { $0 != "-" }) ?? 0)
        if case .later = Report.fate(status), age < Self.oldest, let request = task.originalRequest, FileManager.default.fileExists(atPath: file.path) {
            return upload(file, request, after: 900)
        }
        try? FileManager.default.removeItem(at: file)
        if status == 401 { forget() }
    }

    func urlSessionDidFinishEvents(forBackgroundURLSession session: URLSession) {
        DispatchQueue.main.async {
            self.finished?()
            self.finished = nil
        }
    }
}
