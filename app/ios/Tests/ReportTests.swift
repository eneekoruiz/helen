import XCTest
@testable import HelenCore

final class ReportTests: XCTestCase {
    func testSaysWhenItHappened() throws {
        let address = try XCTUnwrap(Address("helen.example"))
        let request = try Report.request(["que": "llego", "sitio": "la biblioteca"], at: Date(timeIntervalSince1970: 1_798_115_696), to: address, key: "hln_x")
        XCTAssertEqual(request.url?.absoluteString, "https://helen.example/api/aqui")
        XCTAssertEqual(request.value(forHTTPHeaderField: "Authorization"), "Bearer hln_x")
        XCTAssertEqual(String(decoding: try XCTUnwrap(request.httpBody), as: UTF8.self), #"{"cuando":"2026-12-24T12:34:56Z","que":"llego","sitio":"la biblioteca"}"#)
    }

    func testOnlyWhatMayGetThereLaterIsKept() {
        for status in [nil, 408, 429, 500, 503] { XCTAssertEqual(Report.fate(status), .later) }
        for status in [200, 400, 404, 423] { XCTAssertEqual(Report.fate(status), .done) }
        XCTAssertEqual(Report.fate(401), .noKey)
    }

    func testTheDayIsHis() throws {
        var madrid = Calendar(identifier: .gregorian)
        madrid.timeZone = try XCTUnwrap(TimeZone(identifier: "Europe/Madrid"))
        XCTAssertEqual(Report.day(Date(timeIntervalSince1970: 1_798_068_600), in: madrid), "2026-12-24")
    }

    func testMetres() {
        let place = Place(id: "a", name: "a", lat: 43.3183, lon: -1.9812, radius: 150)
        XCTAssertEqual(place.far(from: 43.3183, -1.9812), 0, accuracy: 0.01)
        XCTAssertEqual(place.far(from: 43.3273, -1.9812), 1000, accuracy: 5)
    }
}
