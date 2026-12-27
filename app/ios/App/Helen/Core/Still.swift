import Foundation

/// When he has to be told to get up, as he has it in her page.
struct Still: Codable, Equatable {
    var minutes = 60
    /// From one hour to the other nobody tells him anything.
    var from = 0, to = 8
    /// Off when he does not want it, or when it is somebody else who tells him: then it is only counted.
    var rings = true

    func quiet(at hour: Int) -> Bool { from <= to ? hour >= from && hour < to : hour >= from || hour < to }

    /// The next times, if he does not move in between.
    func times(since last: Date, after now: Date, count: Int = 8, in calendar: Calendar = .current) -> [Date] {
        guard rings, minutes > 0 else { return [] }
        let step = TimeInterval(minutes * 60)
        let next = max(1, Int(now.timeIntervalSince(last) / step) + 1)
        return (next..<next + count).map { last.addingTimeInterval(Double($0) * step) }.filter { !quiet(at: calendar.component(.hour, from: $0)) }
    }

    /// «1 h 20 min».
    static func lasting(_ time: TimeInterval) -> String {
        let minutes = max(1, Int((time / 60).rounded()))
        guard minutes >= 60 else { return "\(minutes) min" }
        return "\(minutes / 60) h" + (minutes % 60 == 0 ? "" : " \(minutes % 60) min")
    }
}

/// A stretch of doing the same thing, as the motion chip tells it: from here until the next one.
struct Stretch: Equatable {
    let from: Date, moving: Bool

    /// The last moment in which he was moving, or nil when he was not in any of them.
    static func last(of all: [Stretch], until now: Date) -> Date? {
        let sorted = all.sorted { $0.from < $1.from }
        guard let i = sorted.lastIndex(where: \.moving) else { return nil }
        return i + 1 < sorted.count ? sorted[i + 1].from : now
    }
}
