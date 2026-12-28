import UserNotifications

/// His timers ring at their time, with the app closed and without connection. With the app open it is her page that rings.
enum Timers {
    private static let center = UNUserNotificationCenter.current()
    static var on: Bool { UserDefaults.standard.bool(forKey: "timers") }

    static func allowed() async -> String {
        switch await center.notificationSettings().authorizationStatus {
        case .notDetermined: return "ask"
        case .denied: return "no"
        default: return "yes"
        }
    }

    static func turn(_ on: Bool) async {
        UserDefaults.standard.set(on, forKey: "timers")
        if on { _ = try? await center.requestAuthorization(options: [.alert, .sound]) } else { clear() }
    }

    /// Only the timers: the app also rings when he has been sitting too long (`Moves`).
    private static func clear() {
        center.removePendingNotificationRequests(withIdentifiers: UserDefaults.standard.stringArray(forKey: "timersRinging") ?? [])
    }

    /// The ones there are now: any other from before no longer rings.
    static func ring(_ timers: [(id: String, label: String, at: Date)]) {
        clear()
        guard on else { return }
        let next = timers.prefix(40).filter { $0.at > .now }
        UserDefaults.standard.set(next.map(\.id), forKey: "timersRinging")
        for timer in next {
            let notice = UNMutableNotificationContent()
            notice.title = "Temporizador"
            notice.body = "Se acabó el tiempo: \(timer.label)."
            notice.sound = .default
            center.add(UNNotificationRequest(identifier: timer.id, content: notice, trigger: UNTimeIntervalNotificationTrigger(timeInterval: timer.at.timeIntervalSinceNow, repeats: false)))
        }
    }
}
