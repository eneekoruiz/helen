import CoreMotion

/// The steps of each day, from the chip that counts them. It keeps a week, so a day that ended with the app closed is told later.
enum Steps {
    private static let pedometer = CMPedometer()
    private static let defaults = UserDefaults.standard
    /// While he moves around there is no need to say it each time.
    private static let often: TimeInterval = 1800

    static var can: Bool { CMPedometer.isStepCountingAvailable() }
    static var on: Bool { defaults.bool(forKey: "steps") }

    static var allowed: String {
        switch CMPedometer.authorizationStatus() {
        case .notDetermined: return "ask"
        case .authorized: return "yes"
        default: return "no"
        }
    }

    static func turn(_ on: Bool) async {
        defaults.set(on, forKey: "steps")
        guard on else { return }
        // Looking is what makes iOS ask him.
        await withCheckedContinuation { (done: CheckedContinuation<Void, Never>) in
            pedometer.queryPedometerData(from: .now.addingTimeInterval(-60), to: .now) { _, _ in done.resume() }
        }
        tell(now: true)
    }

    /// Today, and the days since the last one that was told, which was not over then.
    static func tell(now: Bool = false) {
        guard on, now || Date.now.timeIntervalSince(defaults.object(forKey: "stepsAt") as? Date ?? .distantPast) > often else { return }
        let calendar = Calendar.current
        let today = calendar.startOfDay(for: .now)
        let last = (defaults.object(forKey: "stepsAt") as? Date).map(calendar.startOfDay) ?? today
        defaults.set(Date.now, forKey: "stepsAt")
        for back in 0...6 {
            guard let day = calendar.date(byAdding: .day, value: -back, to: today), day >= last, let end = calendar.date(byAdding: .day, value: 1, to: day) else { break }
            pedometer.queryPedometerData(from: day, to: min(end, .now)) { data, _ in
                guard let steps = data?.numberOfSteps.intValue, steps > 0 else { return }
                Reports.shared.send(["que": "salud", "dia": Report.day(day), "pasos": steps])
            }
        }
    }
}
