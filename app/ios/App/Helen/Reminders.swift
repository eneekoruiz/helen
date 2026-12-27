import EventKit
import Foundation

/// His Apple Reminders, through EventKit. Nothing here runs until he turns
/// the switch on, and iOS still has the last word: without his permission
/// every call says so instead of pretending the lists are empty.
enum Reminders {
    private static let store = EKEventStore()
    private static let defaults = UserDefaults.standard

    static var on: Bool { defaults.bool(forKey: "reminders") }

    /// Raw values, because `fullAccess` shares the old `authorized` value (3)
    /// and `writeOnly` (4) only exists from iOS 17, while the app still
    /// builds for iOS 16. `part` is write-only: she can add, not read.
    static var allowed: String {
        switch EKEventStore.authorizationStatus(for: .reminder).rawValue {
        case 0: return "ask"
        case 3: return "yes"
        case 4: return "part"
        default: return "no"
        }
    }

    static func turn(_ on: Bool) async {
        defaults.set(on, forKey: "reminders")
        if on { await ask() }
    }

    private static func ask() async {
        if #available(iOS 17.0, *) {
            _ = try? await store.requestFullAccessToReminders()
        } else {
            await withCheckedContinuation { (done: CheckedContinuation<Void, Never>) in
                store.requestAccess(to: .reminder) { _, _ in done.resume() }
            }
        }
    }

    /// The switch, then the permission. `writing` also accepts write-only.
    private static func ready(writing: Bool = false) async throws {
        guard on else { throw Refusal.off }
        if allowed == "ask" { await ask() }
        guard allowed == "yes" || (writing && allowed == "part") else { throw Refusal.denied }
    }

    private static func shape(_ reminder: EKReminder) -> [String: Any] {
        var one: [String: Any] = [
            "id": reminder.calendarItemIdentifier,
            "title": reminder.title ?? "",
            "listId": reminder.calendar?.calendarIdentifier ?? "",
            "list": reminder.calendar?.title ?? "",
            "priority": reminder.priority,
            "completed": reminder.isCompleted,
        ]
        if let notes = reminder.notes, !notes.isEmpty { one["notes"] = notes }
        if let due = reminder.dueDateComponents, let date = Calendar.current.date(from: due) {
            one["due"] = date.timeIntervalSince1970 * 1000
            one["allDay"] = due.hour == nil
        }
        return one
    }

    /// Every list he has, every reminder still pending in them and, apart, the ones ticked off in the last month.
    static func list() async throws -> [String: Any] {
        try await ready()
        let lists = store.calendars(for: .reminder).map { list -> [String: Any] in
            ["id": list.calendarIdentifier, "title": list.title, "source": list.source.title,
             "writable": list.allowsContentModifications,
             "isDefault": list.calendarIdentifier == store.defaultCalendarForNewReminders()?.calendarIdentifier]
        }
        let pending: [EKReminder] = await withCheckedContinuation { done in
            let predicate = store.predicateForIncompleteReminders(withDueDateStarting: nil, ending: nil, calendars: nil)
            store.fetchReminders(matching: predicate) { done.resume(returning: $0 ?? []) }
        }
        let sorted = pending.sorted { a, b in
            let da = a.dueDateComponents.flatMap { Calendar.current.date(from: $0) }
            let db = b.dueDateComponents.flatMap { Calendar.current.date(from: $0) }
            switch (da, db) {
            case let (x?, y?): return x == y ? (a.title ?? "") < (b.title ?? "") : x < y
            case (_?, nil): return true
            case (nil, _?): return false
            case (nil, nil): return (a.title ?? "") < (b.title ?? "")
            }
        }
        let done: [EKReminder] = await withCheckedContinuation { back in
            let predicate = store.predicateForCompletedReminders(withCompletionDateStarting: .now.addingTimeInterval(-30 * 86_400), ending: .now, calendars: nil)
            store.fetchReminders(matching: predicate) { back.resume(returning: $0 ?? []) }
        }
        return ["lists": lists, "reminders": sorted.map(shape), "done": done.map(shape)]
    }

    /// The list hers go to, so that they do not get mixed with his. Where his account does not let her make it, the usual one.
    private static func list(named name: String) -> EKCalendar? {
        if let one = store.calendars(for: .reminder).first(where: { $0.title == name && $0.allowsContentModifications }) { return one }
        guard let source = store.defaultCalendarForNewReminders()?.source else { return nil }
        let new = EKCalendar(for: .reminder, eventStore: store)
        new.title = name
        new.source = source
        return (try? store.saveCalendar(new, commit: true)) == nil ? nil : new
    }

    /// The one with that id as it is told, or a new one when there is none.
    static func save(id: String?, title: String, list name: String?, due: Date?, allDay: Bool, notes: String?, priority: Int) async throws -> [String: Any] {
        try await ready(writing: id == nil)
        let old = id.flatMap { store.calendarItem(withIdentifier: $0) as? EKReminder }
        let reminder = old ?? EKReminder(eventStore: store)
        if old == nil { reminder.calendar = name.flatMap(list(named:)) ?? store.defaultCalendarForNewReminders() }
        guard reminder.calendar != nil else { throw Refusal.failed }
        reminder.title = title
        reminder.notes = notes
        reminder.priority = priority
        reminder.alarms = nil
        reminder.dueDateComponents = due.map { Calendar.current.dateComponents(allDay ? [.year, .month, .day] : [.year, .month, .day, .hour, .minute], from: $0) }
        // With an hour, it rings at that hour; all-day ones stay quiet.
        if let due, !allDay { reminder.addAlarm(EKAlarm(absoluteDate: due)) }
        try store.save(reminder, commit: true)
        return shape(reminder)
    }

    static func complete(id: String) async throws -> [String: Any] {
        try await ready()
        guard let reminder = store.calendarItem(withIdentifier: id) as? EKReminder else { throw Refusal.missing }
        reminder.isCompleted = true
        reminder.completionDate = .now
        try store.save(reminder, commit: true)
        return shape(reminder)
    }

    static func delete(id: String) async throws -> [String: Any] {
        try await ready()
        guard let reminder = store.calendarItem(withIdentifier: id) as? EKReminder else { throw Refusal.missing }
        try store.remove(reminder, commit: true)
        return ["id": id, "deleted": true]
    }
}
