import Capacitor

/// What her page asks the phone for. `app/www/helen-app.js` gives it its shape, and `web/src/types/helenapp.d.ts` its types.
@objc(HelenPlugin)
final class HelenPlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "HelenPlugin"
    let jsName = "Helen"
    let pluginMethods = [
        #selector(address(_:)), #selector(setAddress(_:)), #selector(forget(_:)),
        #selector(canFace(_:)), #selector(addFace(_:)), #selector(showFace(_:))
    ].map { CAPPluginMethod($0) }

    /// Answers with what `work` gives, or with the reason why not.
    private func answer(_ call: CAPPluginCall, _ work: @escaping () async throws -> [String: Any]) {
        Task {
            do { call.resolve(try await work()) } catch {
                let why = error as? Refusal ?? .failed
                call.reject(why.rawValue, why.rawValue)
            }
        }
    }

    // MARK: - Where she lives

    @objc func address(_ call: CAPPluginCall) {
        call.resolve(["address": Address.mine?.origin ?? ""])
    }

    /// Only the page that comes in the app may say it, never one from outside.
    @objc func setAddress(_ call: CAPPluginCall) {
        answer(call) { @MainActor in
            guard self.webView?.url?.host == self.bridge?.config.localURL.host, let address = Address(call.getString("address", "")) else { throw Refusal.failed }
            if address != Address.mine { self.empty() }
            UserDefaults.standard.set(address.origin, forKey: Address.slot)
            return [:]
        }
    }

    /// Nothing of his is left in the app, and it asks for an address again.
    @objc func forget(_ call: CAPPluginCall) {
        call.resolve()
        DispatchQueue.main.async {
            self.empty()
            UserDefaults.standard.set("", forKey: Address.slot)
        }
    }

    private func empty() {
        Keychain.write(Face.slot, nil)
    }

    // MARK: - His face

    @objc func canFace(_ call: CAPPluginCall) {
        call.resolve(["can": Face.can])
    }

    @objc func addFace(_ call: CAPPluginCall) { sign(call, Face.add) }
    @objc func showFace(_ call: CAPPluginCall) { sign(call, Face.show) }

    private func sign(_ call: CAPPluginCall, _ how: @escaping (String, [String], Address) async throws -> [String: Any]) {
        answer(call) {
            guard let address = Address.mine, let challenge = call.getString("challenge"), Passkey.isChallenge(challenge) else { throw Refusal.failed }
            return try await how(challenge, call.getArray("ids", String.self) ?? [], address)
        }
    }
}
