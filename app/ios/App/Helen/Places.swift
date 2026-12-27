import CoreLocation

/// Says when he gets to his places, when he leaves them and when he moves a good way, with the app closed too. The phone knows it from the antennas around: it hardly uses battery.
final class Places: NSObject, CLLocationManagerDelegate {
    static let shared = Places()
    /// iOS watches twenty for each app.
    private static let most = 20

    private let manager = CLLocationManager()
    private let defaults = UserDefaults.standard
    /// The page wants to know that he has just allowed it, or not.
    var changed: (() -> Void)?

    private(set) var on: Bool {
        get { defaults.bool(forKey: "places") }
        set { defaults.set(newValue, forKey: "places") }
    }

    private var all: [Place] { defaults.data(forKey: "placesList").flatMap { try? JSONDecoder().decode([Place].self, from: $0) } ?? [] }

    /// `part`: only with the app open, or without the exact place, and then nobody wakes it up when he arrives.
    var allowed: String {
        switch manager.authorizationStatus {
        case .notDetermined: return "ask"
        case .authorizedAlways where manager.accuracyAuthorization == .fullAccuracy: return "yes"
        case .authorizedAlways, .authorizedWhenInUse: return "part"
        default: return "no"
        }
    }

    private var asking: [CheckedContinuation<CLLocation?, Never>] = []
    /// Where he is right now.
    @MainActor
    func here() async -> CLLocation? {
        await withCheckedContinuation { (done: CheckedContinuation<CLLocation?, Never>) in
            asking.append(done)
            manager.requestLocation()
        }
    }

    private func answer(_ here: CLLocation?) {
        asking.forEach { $0.resume(returning: here) }
        asking = []
    }

    /// iOS opens the app when something happens and tells whoever is listening from the first moment.
    func wake() {
        manager.delegate = self
        // Only for the moment in which somebody asks where he is without opening the app.
        manager.allowsBackgroundLocationUpdates = true
        if on { listen() }
    }

    func turn(_ on: Bool) {
        self.on = on
        if on {
            ask()
            listen()
        } else {
            manager.stopMonitoringSignificantLocationChanges()
            manager.stopMonitoringVisits()
            manager.monitoredRegions.forEach(manager.stopMonitoring(for:))
        }
    }

    func watch(_ places: [Place]) {
        guard places != all, let data = try? JSONEncoder().encode(places) else { return }
        defaults.set(data, forKey: "placesList")
        if on { choose() }
    }

    /// First while he uses the app and then always: iOS asks for one after the other.
    private func ask() {
        if manager.authorizationStatus == .notDetermined { manager.requestWhenInUseAuthorization() } else { manager.requestAlwaysAuthorization() }
    }

    private func listen() {
        manager.startMonitoringSignificantLocationChanges()
        manager.startMonitoringVisits()
        choose()
    }

    private func choose() {
        let here = manager.location?.coordinate
        let near = all.sorted { one, other in here.map { one.far(from: $0.latitude, $0.longitude) < other.far(from: $0.latitude, $0.longitude) } ?? false }.prefix(Self.most)
        let wanted = near.map { CLCircularRegion(center: CLLocationCoordinate2D(latitude: $0.lat, longitude: $0.lon), radius: max($0.radius, 100), identifier: $0.id) }
        let same = { (one: CLRegion, other: CLCircularRegion) in
            guard let one = one as? CLCircularRegion else { return false }
            return one.identifier == other.identifier && one.radius == other.radius && one.center.latitude == other.center.latitude && one.center.longitude == other.center.longitude
        }
        let old = manager.monitoredRegions
        for region in old where !wanted.contains(where: { same(region, $0) }) { manager.stopMonitoring(for: region) }
        for region in wanted where !old.contains(where: { same($0, region) }) { manager.startMonitoring(for: region) }
    }

    private func tell(_ what: String, _ region: CLRegion) {
        guard on, let place = all.first(where: { $0.id == region.identifier }) else { return }
        Reports.shared.send(["que": what, "sitio": place.name])
        Steps.tell()
    }

    func locationManager(_ manager: CLLocationManager, didEnterRegion region: CLRegion) { tell("llego", region) }
    func locationManager(_ manager: CLLocationManager, didExitRegion region: CLRegion) { tell("salgo", region) }

    func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        if let here = locations.last, -here.timestamp.timeIntervalSinceNow < 30 { answer(here) }
        // Each time it starts listening it hears the last one again.
        guard on, let here = locations.last, here.timestamp != defaults.object(forKey: "placesLast") as? Date else { return }
        defaults.set(here.timestamp, forKey: "placesLast")
        Reports.shared.send(["que": "estoy", "lat": here.coordinate.latitude, "lon": here.coordinate.longitude, "exactitud": max(0, here.horizontalAccuracy)], at: here.timestamp)
        if all.count > Self.most { choose() }
        Steps.tell()
    }

    /// iOS works out by itself where he has stayed a while. Told once he has left: his Helen puts together the ones that repeat.
    func locationManager(_ manager: CLLocationManager, didVisit visit: CLVisit) {
        guard on, visit.departureDate != .distantFuture, visit.arrivalDate != .distantPast else { return }
        Reports.shared.send(["que": "estancia", "lat": visit.coordinate.latitude, "lon": visit.coordinate.longitude, "exactitud": max(0, visit.horizontalAccuracy), "desde": visit.arrivalDate.ISO8601Format()], at: visit.departureDate)
    }

    func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) { answer(nil) }

    func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
        if on, manager.authorizationStatus == .authorizedWhenInUse { manager.requestAlwaysAuthorization() }
        changed?()
    }
}
