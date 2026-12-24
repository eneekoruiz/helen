import Capacitor
import UIKit

/// What her page asks the phone for. `app/www/helen-app.js` gives it its shape, and `web/src/types/helenapp.d.ts` its types.
@objc(HelenPlugin)
final class HelenPlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "HelenPlugin"
    let jsName = "Helen"
    let pluginMethods = [
        #selector(address(_:)), #selector(setAddress(_:)), #selector(forget(_:)),
        #selector(canFace(_:)), #selector(addFace(_:)), #selector(showFace(_:)),
        #selector(status(_:)), #selector(turn(_:)), #selector(setKey(_:)), #selector(watch(_:)), #selector(openSettings(_:))
    ].map { CAPPluginMethod($0) }

    override func load() {
        // She listens to this window event to look at everything again.
        Places.shared.changed = { [weak self] in self?.bridge?.triggerWindowJSEvent(eventName: "helenapp") }
    }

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
        Places.shared.turn(false)
        Places.shared.watch([])
        UserDefaults.standard.set(false, forKey: "steps")
        Reports.shared.forget()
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

    // MARK: - What it tells her by itself

    /// Only what this phone can do. The Bluetooth of the car is not here: iOS tells nobody that it has gone.
    private var state: [String: Any] {
        var all: [String: Any] = ["key": Keychain.read(Reports.slot) != nil, "waiting": Reports.shared.waiting, "places": ["on": Places.shared.on, "allowed": Places.shared.allowed]]
        if Steps.can { all["steps"] = ["on": Steps.on, "allowed": Steps.allowed] }
        return all
    }

    @objc func status(_ call: CAPPluginCall) { call.resolve(state) }

    @objc func turn(_ call: CAPPluginCall) {
        answer(call) { @MainActor in
            let on = call.getBool("on", false)
            switch call.getString("what") {
            case "places": Places.shared.turn(on)
            case "steps": await Steps.turn(on)
            default: throw Refusal.failed
            }
            return self.state
        }
    }

    /// The key of this phone for her server, made by the page with him inside.
    @objc func setKey(_ call: CAPPluginCall) {
        answer(call) {
            guard let key = call.getString("key"), key.hasPrefix("hln_"), Keychain.write(Reports.slot, Data(key.utf8)) else { throw Refusal.failed }
            return [:]
        }
    }

    @objc func watch(_ call: CAPPluginCall) {
        answer(call) { @MainActor in
            Places.shared.watch((call.getArray("places") ?? []).compactMap { item in
                guard let place = item as? JSObject, let id = place["id"] as? String, let name = place["name"] as? String, let lat = place["lat"] as? NSNumber, let lon = place["lon"] as? NSNumber, let radius = place["radius"] as? NSNumber else { return nil }
                return Place(id: id, name: name, lat: lat.doubleValue, lon: lon.doubleValue, radius: radius.doubleValue)
            })
            return [:]
        }
    }

    @objc func openSettings(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            UIApplication.shared.open(URL(string: UIApplication.openSettingsURLString)!)
            call.resolve()
        }
    }
}
