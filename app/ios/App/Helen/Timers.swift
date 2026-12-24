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
        if on { _ = try? await center.requestAuthorization(options: [.alert, .sound]) } else { center.removeAllPendingNotificationRequests() }
    }

    /// The ones there are now: any other from before no longer rings.
    static func ring(_ timers: [(id: String, label: String, at: Date)]) {
        center.removeAllPendingNotificationRequests()
        guard on else { return }
        for timer in timers.prefix(40) where timer.at > .now {
            let notice = UNMutableNotificationContent()
            notice.title = "Temporizador"
            notice.body = "Se acabó el tiempo: \(timer.label)."
            notice.sound = .default
            center.add(UNNotificationRequest(identifier: timer.id, content: notice, trigger: UNTimeIntervalNotificationTrigger(timeInterval: timer.at.timeIntervalSinceNow, repeats: false)))
        }
    }
}
