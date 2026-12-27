import CoreLocation
import CoreMotion
import UserNotifications

/// Knows when he moves and how long he has been still, wherever he is and with the app closed, and tells him to get up without needing a connection.
/// iOS only lets an app look while it is awake. A location that is hardly ever worked out keeps it so: that is the battery it uses.
final class Moves: NSObject, CLLocationManagerDelegate {
    static let shared = Moves()
    /// Fewer steps than these are moving on the chair.
    private static let steps = 15
    /// She forgets that he is still if nobody says so every twenty minutes.
    private static let often: TimeInterval = 900
    private static let rings = (0..<8).map { "still-\($0)" }

    private let awake = CLLocationManager()
    private let activity = CMMotionActivityManager()
    private let pedometer = CMPedometer()
    private let center = UNUserNotificationCenter.current()
    private let defaults = UserDefaults.standard
    private var clock: Timer?
    private var counted = 0

    static var can: Bool { CMMotionActivityManager.isActivityAvailable() }

    private(set) var on: Bool {
        get { defaults.bool(forKey: "moves") }
        set { defaults.set(newValue, forKey: "moves") }
    }

    private var last: Date {
        get { defaults.object(forKey: "movesLast") as? Date ?? .now }
        set { defaults.set(newValue, forKey: "movesLast") }
    }

    private var still: Still { defaults.data(forKey: "still").flatMap { try? JSONDecoder().decode(Still.self, from: $0) } ?? Still() }

    /// `part`: it only counts with the app open.
    var allowed: String {
        switch CMMotionActivityManager.authorizationStatus() {
        case .notDetermined: return "ask"
        case .authorized: return awake.authorizationStatus == .authorizedAlways ? "yes" : "part"
        default: return "no"
        }
    }

    /// iOS opens the app by itself when he gets somewhere: what he has walked meanwhile is still in the chip.
    func wake() {
        awake.delegate = self
        if on { listen() }
    }

    func turn(_ on: Bool) async {
        self.on = on
        guard on else { return stop() }
        _ = try? await center.requestAuthorization(options: [.alert, .sound])
        // Looking is what makes iOS ask him.
        await withCheckedContinuation { (done: CheckedContinuation<Void, Never>) in
            activity.queryActivityStarting(from: .now.addingTimeInterval(-60), to: .now, to: .main) { _, _ in done.resume() }
        }
        await MainActor.run {
            last = .now
            if awake.authorizationStatus == .notDetermined { awake.requestWhenInUseAuthorization() } else { awake.requestAlwaysAuthorization() }
            listen()
        }
    }

    func follow(_ still: Still) {
        guard still != self.still, let data = try? JSONEncoder().encode(still) else { return }
        defaults.set(data, forKey: "still")
        if on { ring() }
    }

    private func listen() {
        awake.desiredAccuracy = kCLLocationAccuracyThreeKilometers
        awake.distanceFilter = CLLocationDistanceMax
        awake.pausesLocationUpdatesAutomatically = false
        awake.allowsBackgroundLocationUpdates = true
        awake.startUpdatingLocation()
        activity.startActivityUpdates(to: .main) { [weak self] one in
            if let one, Self.moving(one) { self?.moved(at: .now) }
        }
        counted = 0
        pedometer.startUpdates(from: .now) { [weak self] data, _ in
            guard let steps = data?.numberOfSteps.intValue else { return }
            DispatchQueue.main.async {
                guard let self, steps - self.counted >= Self.steps else { return }
                self.counted = steps
                self.moved(at: .now)
            }
        }
        clock?.invalidate()
        clock = Timer.scheduledTimer(withTimeInterval: Self.often, repeats: true) { [weak self] _ in self?.look() }
        look()
    }

    private func stop() {
        DispatchQueue.main.async {
            self.awake.stopUpdatingLocation()
            self.activity.stopActivityUpdates()
            self.pedometer.stopUpdates()
            self.clock?.invalidate()
            self.center.removePendingNotificationRequests(withIdentifiers: Self.rings)
        }
    }

    /// A car or a bicycle is not sitting in the same place either.
    private static func moving(_ one: CMMotionActivity) -> Bool { one.walking || one.running || one.cycling || one.automotive }

    /// What has happened since the last time, also while the app was closed, and how long he has been still.
    private func look() {
        activity.queryActivityStarting(from: last, to: .now, to: .main) { [weak self] found, _ in
            guard let self, self.on else { return }
            if let then = Stretch.last(of: (found ?? []).map { Stretch(from: $0.startDate, moving: Self.moving($0)) }, until: .now) { self.moved(at: then) }
            self.ring()
            guard !self.still.quiet(at: Calendar.current.component(.hour, from: .now)) else { return }
            self.tell("quieto")
        }
    }

    private func moved(at then: Date) {
        guard then > last else { return }
        let wasStill = then.timeIntervalSince(last) > 60
        last = then
        // While he walks this happens all the time: from the second one on, only now and then.
        guard wasStill || Date.now.timeIntervalSince(defaults.object(forKey: "movesAt") as? Date ?? .distantPast) > 300 else { return }
        ring()
        tell("movimiento")
    }

    private func tell(_ what: String) {
        defaults.set(Date.now, forKey: "movesAt")
        Task {
            let rings = still.rings && (await center.notificationSettings()).authorizationStatus == .authorized
            Reports.shared.send(["que": what, "avisa": rings], at: last)
        }
    }

    /// If he goes on without moving it rings at its time, even if iOS closes the app before.
    private func ring() {
        center.removePendingNotificationRequests(withIdentifiers: Self.rings)
        guard on else { return }
        let since = last
        for (id, time) in zip(Self.rings, still.times(since: since, after: .now)) {
            let notice = UNMutableNotificationContent()
            notice.title = "Levántate un rato"
            notice.body = "Llevas \(Still.lasting(time.timeIntervalSince(since))) sin moverte. Date un paseo, aunque sea corto."
            notice.sound = .default
            center.add(UNNotificationRequest(identifier: id, content: notice, trigger: UNTimeIntervalNotificationTrigger(timeInterval: max(1, time.timeIntervalSinceNow), repeats: false)))
        }
    }

    func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {}
    func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {}

    func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
        if on, manager.authorizationStatus == .authorizedWhenInUse { manager.requestAlwaysAuthorization() }
        Places.shared.changed?()
    }
}
