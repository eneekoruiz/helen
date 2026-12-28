import Foundation
import HealthKit

/// What the Health app already knows about him: steps, sleep, heart rate and
/// weight. Read only — she never writes there, and iOS asks him per type.
/// Steps also come from the motion chip (`Steps.swift`); these are the ones
/// Health has gathered from every source, watch included.
enum Health {
    private static let store = HKHealthStore()
    private static let defaults = UserDefaults.standard

    static var can: Bool { HKHealthStore.isHealthDataAvailable() }
    static var on: Bool { defaults.bool(forKey: "health") }

    private static var steps: HKQuantityType { HKObjectType.quantityType(forIdentifier: .stepCount)! }
    private static var heart: HKQuantityType { HKObjectType.quantityType(forIdentifier: .heartRate)! }
    private static var weight: HKQuantityType { HKObjectType.quantityType(forIdentifier: .bodyMass)! }
    private static var sleep: HKCategoryType { HKObjectType.categoryType(forIdentifier: .sleepAnalysis)! }
    private static var read: Set<HKObjectType> { [steps, heart, weight, sleep] }

    /// iOS never says whether reading was granted, only whether he has been
    /// asked. So `yes` means "already asked": a type he refused simply
    /// brings no data, and the summary says nothing about it.
    static func allowed() async -> String {
        guard can else { return "no" }
        // Its `async` twin is called something else and depends on the SDK: this one is always there.
        let status: HKAuthorizationRequestStatus = await withCheckedContinuation { done in
            store.getRequestStatusForAuthorization(toShare: [], read: read) { status, _ in done.resume(returning: status) }
        }
        return status == .unnecessary ? "yes" : "ask"
    }

    static func turn(_ on: Bool) async {
        defaults.set(on, forKey: "health")
        // No share types at all: reading is all she asks for.
        if on, can { try? await store.requestAuthorization(toShare: [], read: read) }
    }

    private static func ready() async throws {
        guard on else { throw Refusal.off }
        guard can else { throw Refusal.denied }
        if await allowed() == "ask" { try? await store.requestAuthorization(toShare: [], read: read) }
    }

    /// The sum of a quantity between two moments, or nil when there is none.
    private static func sum(_ type: HKQuantityType, unit: HKUnit, from: Date, to: Date) async -> Double? {
        await withCheckedContinuation { done in
            let predicate = HKQuery.predicateForSamples(withStart: from, end: to, options: .strictStartDate)
            let query = HKStatisticsQuery(quantityType: type, quantitySamplePredicate: predicate, options: .cumulativeSum) { _, statistics, _ in
                done.resume(returning: statistics?.sumQuantity()?.doubleValue(for: unit))
            }
            store.execute(query)
        }
    }

    /// The newest sample of a quantity, whenever it was taken.
    private static func latest(_ type: HKQuantityType, unit: HKUnit) async -> (value: Double, at: Date)? {
        await withCheckedContinuation { done in
            let newest = NSSortDescriptor(key: HKSampleSortIdentifierEndDate, ascending: false)
            let query = HKSampleQuery(sampleType: type, predicate: nil, limit: 1, sortDescriptors: [newest]) { _, samples, _ in
                guard let sample = samples?.first as? HKQuantitySample else { return done.resume(returning: nil) }
                done.resume(returning: (sample.quantity.doubleValue(for: unit), sample.endDate))
            }
            store.execute(query)
        }
    }

    /// Hours asleep since yesterday at noon, so last night counts whole
    /// whenever he asks. Time in bed awake does not count. With a watch and
    /// the phone both recording, the same night can count twice: Health
    /// keeps both and this sum does not choose between them.
    private static func slept(from: Date, to: Date) async -> Double? {
        let samples: [HKCategorySample] = await withCheckedContinuation { done in
            let predicate = HKQuery.predicateForSamples(withStart: from, end: to, options: [])
            let query = HKSampleQuery(sampleType: sleep, predicate: predicate, limit: HKObjectQueryNoLimit, sortDescriptors: nil) { _, samples, _ in
                done.resume(returning: samples as? [HKCategorySample] ?? [])
            }
            store.execute(query)
        }
        let asleep = samples.filter {
            $0.value != HKCategoryValueSleepAnalysis.inBed.rawValue
                && $0.value != HKCategoryValueSleepAnalysis.awake.rawValue
        }
        guard !asleep.isEmpty else { return nil }
        let seconds = asleep.reduce(0.0) { $0 + max(0, min($1.endDate, to).timeIntervalSince(max($1.startDate, from))) }
        return (seconds / 360).rounded() / 10
    }

    /// Today and the last seven days. Whatever he did not share is missing,
    /// not zero.
    static func summary() async throws -> [String: Any] {
        try await ready()
        let calendar = Calendar.current
        let today = calendar.startOfDay(for: .now)
        let week = calendar.date(byAdding: .day, value: -6, to: today) ?? today
        let noon = calendar.date(byAdding: .hour, value: -12, to: today) ?? today
        var all: [String: Any] = ["at": Date.now.timeIntervalSince1970 * 1000]
        if let value = await sum(steps, unit: .count(), from: today, to: .now) { all["stepsToday"] = Int(value.rounded()) }
        if let value = await sum(steps, unit: .count(), from: week, to: .now) { all["steps7d"] = Int(value.rounded()) }
        if let value = await slept(from: noon, to: .now) { all["sleepHours"] = value }
        if let last = await latest(heart, unit: HKUnit.count().unitDivided(by: .minute())) {
            all["heartRate"] = ["bpm": Int(last.value.rounded()), "at": last.at.timeIntervalSince1970 * 1000]
        }
        if let last = await latest(weight, unit: .gramUnit(with: .kilo)) {
            all["weight"] = ["kg": (last.value * 10).rounded() / 10, "at": last.at.timeIntervalSince1970 * 1000]
        }
        return all
    }
}
