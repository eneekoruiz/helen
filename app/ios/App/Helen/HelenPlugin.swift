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
        #selector(status(_:)), #selector(turn(_:)), #selector(setKey(_:)), #selector(watch(_:)), #selector(ring(_:)), #selector(still(_:)), #selector(openSettings(_:)),
        #selector(remindersList(_:)), #selector(remindersSave(_:)), #selector(remindersComplete(_:)), #selector(remindersDelete(_:)),
        #selector(healthSummary(_:)), #selector(homeList(_:)), #selector(homeSet(_:))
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

    /// Nothing of his is left in the app. With `address`, it asks for one again.
    @objc func forget(_ call: CAPPluginCall) {
        answer(call) { @MainActor in
            self.empty()
            if call.getBool("address", false) { UserDefaults.standard.set("", forKey: Address.slot) }
            return [:]
        }
    }

    private func empty() {
        Keychain.write(Face.slot, nil)
        Places.shared.turn(false)
        Places.shared.watch([])
        Task { await Moves.shared.turn(false) }
        for what in ["steps", "timers", "siri", "reminders", "health", "home"] { UserDefaults.standard.set(false, forKey: what) }
        Timers.ring([])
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

    /// Only what this phone can do. The Bluetooth of the car is not here: iOS only tells Shortcuts (`Parked`).
    private func state() async -> [String: Any] {
        var all: [String: Any] = ["key": Reports.shared.keyName, "waiting": Reports.shared.waiting, "places": ["on": Places.shared.on, "allowed": Places.shared.allowed]]
        if Steps.can { all["steps"] = ["on": Steps.on, "allowed": Steps.allowed] }
        if Moves.can { all["moves"] = ["on": Moves.shared.on, "allowed": Moves.shared.allowed] }
        all["timers"] = ["on": Timers.on, "allowed": await Timers.allowed()]
        all["siri"] = ["on": UserDefaults.standard.bool(forKey: "siri"), "allowed": "yes"]
        all["reminders"] = ["on": Reminders.on, "allowed": Reminders.allowed]
        if Health.can { all["health"] = ["on": Health.on, "allowed": await Health.allowed()] }
        all["home"] = ["on": Home.on, "allowed": Home.allowed]
        return all
    }

    @objc func status(_ call: CAPPluginCall) { answer(call) { await self.state() } }

    @objc func turn(_ call: CAPPluginCall) {
        answer(call) { @MainActor in
            let on = call.getBool("on", false)
            switch call.getString("what") {
            case "places": Places.shared.turn(on)
            case "steps": await Steps.turn(on)
            case "moves": await Moves.shared.turn(on)
            case "timers": await Timers.turn(on)
            case "siri": UserDefaults.standard.set(on, forKey: "siri")
            case "reminders": await Reminders.turn(on)
            case "health": await Health.turn(on)
            case "home": await Home.turn(on)
            default: throw Refusal.failed
            }
            return await self.state()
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

    @objc func ring(_ call: CAPPluginCall) {
        Timers.ring((call.getArray("timers") ?? []).compactMap { item in
            guard let timer = item as? JSObject, let id = timer["id"] as? String, let label = timer["label"] as? String, let seconds = timer["at"] as? NSNumber else { return nil }
            return (id, label, Date(timeIntervalSince1970: seconds.doubleValue / 1000))
        })
        call.resolve()
    }

    /// When to tell him that he has been sitting too long.
    @objc func still(_ call: CAPPluginCall) {
        let old = Still()
        Moves.shared.follow(Still(minutes: call.getInt("minutes", old.minutes), from: call.getInt("from", old.from), to: call.getInt("to", old.to), rings: call.getBool("rings", true)))
        call.resolve()
    }

    // MARK: - Recordatorios, salud y casa

    @objc func remindersList(_ call: CAPPluginCall) { answer(call) { try await Reminders.list() } }

    @objc func remindersSave(_ call: CAPPluginCall) {
        answer(call) {
            let title = call.getString("title", "").trimmingCharacters(in: .whitespacesAndNewlines)
            guard !title.isEmpty else { throw Refusal.failed }
            return try await Reminders.save(id: call.getString("id"), title: title, list: call.getString("list"),
                                            due: call.getDouble("due").map { Date(timeIntervalSince1970: $0 / 1000) },
                                            allDay: call.getBool("allDay", false), notes: call.getString("notes"),
                                            priority: call.getInt("priority", 0))
        }
    }

    @objc func remindersComplete(_ call: CAPPluginCall) {
        answer(call) {
            guard let id = call.getString("id") else { throw Refusal.failed }
            return try await Reminders.complete(id: id)
        }
    }

    @objc func remindersDelete(_ call: CAPPluginCall) {
        answer(call) {
            guard let id = call.getString("id") else { throw Refusal.failed }
            return try await Reminders.delete(id: id)
        }
    }

    @objc func healthSummary(_ call: CAPPluginCall) { answer(call) { try await Health.summary() } }

    @objc func homeList(_ call: CAPPluginCall) { answer(call) { try await Home.list() } }

    @objc func homeSet(_ call: CAPPluginCall) {
        answer(call) {
            guard let id = call.getString("id") else { throw Refusal.failed }
            return try await Home.set(id: id, on: call.getBool("on", false))
        }
    }

    @objc func openSettings(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            UIApplication.shared.open(URL(string: UIApplication.openSettingsURLString)!)
            call.resolve()
        }
    }
}
