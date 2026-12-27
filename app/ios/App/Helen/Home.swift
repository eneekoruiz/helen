import Foundation
import HomeKit

/// His house in HomeKit: the lights, the stove, whatever he has paired with
/// the Home app. HomeKit only answers on his own network (or through a home
/// hub), so away from home this says it failed rather than guessing. The
/// manager is not even made until he turns the switch on: making it is what
/// makes iOS ask him for permission.
final class Home: NSObject, HMHomeManagerDelegate {
    static let shared = Home()

    private var manager: HMHomeManager?
    private var loaded = false

    static var on: Bool { UserDefaults.standard.bool(forKey: "home") }

    /// iOS does not tell whether HomeKit was allowed. `yes` only means he
    /// has been asked; if he said no, the list of houses comes back empty,
    /// exactly as if he had none.
    static var allowed: String { UserDefaults.standard.bool(forKey: "homeAsked") ? "yes" : "ask" }

    static func turn(_ on: Bool) async {
        UserDefaults.standard.set(on, forKey: "home")
        if on { _ = await shared.homes() }
    }

    /// The houses, once HomeKit has finished loading them. Loading is what
    /// asks him, so the first call can take as long as he takes to answer;
    /// after five seconds it gives back whatever there is, empty or not.
    private func homes() async -> [HMHome] {
        if manager == nil {
            UserDefaults.standard.set(true, forKey: "homeAsked")
            let made = HMHomeManager()
            made.delegate = self
            manager = made
        }
        for _ in 0..<50 where !loaded {
            try? await Task.sleep(nanoseconds: 100_000_000)
        }
        return manager?.homes ?? []
    }

    func homeManagerDidUpdateHomes(_ manager: HMHomeManager) { loaded = true }

    private static func ready() throws {
        guard on else { throw Refusal.off }
    }

    /// Every house with its accessories and services. `power` is the last
    /// value HomeKit knows, only where the accessory can be switched, and
    /// `reachable` says whether it answers right now.
    static func list() async throws -> [String: Any] {
        try ready()
        let houses = await shared.homes().map { house -> [String: Any] in
            let things = house.accessories.map { thing -> [String: Any] in
                var one: [String: Any] = [
                    "id": thing.uniqueIdentifier.uuidString,
                    "name": thing.name,
                    "room": thing.room?.name ?? "",
                    "reachable": thing.isReachable,
                ]
                one["services"] = thing.services.map { service -> [String: Any] in
                    var shaped: [String: Any] = [
                        "id": service.uniqueIdentifier.uuidString,
                        "name": service.name,
                        "type": service.serviceType,
                    ]
                    if let power = service.characteristics.first(where: { $0.characteristicType == HMCharacteristicTypePowerState }) {
                        shaped["canSwitch"] = power.properties.contains(HMCharacteristicPropertyWritable)
                        if let value = power.value as? Bool { shaped["power"] = value }
                    }
                    return shaped
                }
                // The switch most people mean: the first service that has one.
                if let service = (one["services"] as? [[String: Any]])?.first(where: { $0["canSwitch"] as? Bool == true }) {
                    one["canSwitch"] = true
                    if let power = service["power"] { one["power"] = power }
                } else {
                    one["canSwitch"] = false
                }
                return one
            }
            return ["id": house.uniqueIdentifier.uuidString, "name": house.name,
                    "primary": house.isPrimary, "accessories": things]
        }
        return ["homes": houses]
    }

    /// Turns one accessory on or off by its power characteristic. Off his
    /// network, or with the accessory unreachable, HomeKit errors and so
    /// does this: nothing is queued for later.
    static func set(id: String, on: Bool) async throws -> [String: Any] {
        try ready()
        let thing = await shared.homes().flatMap(\.accessories).first { $0.uniqueIdentifier.uuidString == id }
        guard let thing else { throw Refusal.missing }
        let power = thing.services.flatMap(\.characteristics).first {
            $0.characteristicType == HMCharacteristicTypePowerState
                && $0.properties.contains(HMCharacteristicPropertyWritable)
        }
        guard let power else { throw Refusal.failed }
        try await withCheckedThrowingContinuation { (done: CheckedContinuation<Void, Error>) in
            power.writeValue(on) { error in
                if let error { done.resume(throwing: error) } else { done.resume() }
            }
        }
        return ["id": id, "name": thing.name, "power": on]
    }
}
