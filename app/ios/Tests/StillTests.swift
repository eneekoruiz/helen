import XCTest
@testable import HelenCore

final class StillTests: XCTestCase {
    private let start = Date(timeIntervalSince1970: 1_798_106_400) // 2026-12-24 11:00 in Madrid
    private var madrid: Calendar {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: "Europe/Madrid")!
        return calendar
    }

    func testRingsEveryHourWithoutMoving() {
        let hours = Still().times(since: start, after: start, count: 3, in: madrid).map { $0.timeIntervalSince(start) / 3600 }
        XCTAssertEqual(hours, [1, 2, 3])
        // Looked at an hour and a half later, the first one has already rung.
        XCTAssertEqual(Still().times(since: start, after: start.addingTimeInterval(5400), count: 1, in: madrid), [start.addingTimeInterval(7200)])
    }

    func testNotWhileHeSleeps() {
        let late = start.addingTimeInterval(11 * 3600) // 22:00
        let hours = Still().times(since: late, after: late, count: 12, in: madrid).map { madrid.component(.hour, from: $0) }
        XCTAssertEqual(hours, [23, 8, 9, 10])
        XCTAssertTrue(Still(from: 23, to: 8).quiet(at: 2))
        XCTAssertFalse(Still(from: 23, to: 8).quiet(at: 22))
    }

    func testOnlyCountsWhenSomebodyElseTellsHim() {
        XCTAssertEqual(Still(rings: false).times(since: start, after: start, in: madrid), [])
    }

    func testTheLastTimeHeWasMoving() {
        let at = { (minutes: Double) in self.start.addingTimeInterval(minutes * 60) }
        let day = [Stretch(from: at(0), moving: false), Stretch(from: at(20), moving: true), Stretch(from: at(23), moving: false), Stretch(from: at(40), moving: false)]
        XCTAssertEqual(Stretch.last(of: day.reversed(), until: at(60)), at(23), "a walk of three minutes counts")
        XCTAssertEqual(Stretch.last(of: [Stretch(from: at(50), moving: true)], until: at(60)), at(60), "he still is")
        XCTAssertNil(Stretch.last(of: [Stretch(from: at(0), moving: false)], until: at(60)))
    }

    func testSaysHowLong() {
        XCTAssertEqual([60, 3600, 4800].map(Still.lasting), ["1 min", "1 h", "1 h 20 min"])
    }
}
