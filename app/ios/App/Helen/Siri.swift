import AppIntents

/// «Oye Siri, pregúntale a Helen»: he says it, she answers aloud, and nothing opens.
struct AskHelen: AppIntent {
    static var title: LocalizedStringResource = "Pregúntale a Helen"
    static var description = IntentDescription("Le dices algo y te contesta en voz alta, sin abrir la app.")
    /// What she knows is his: with the phone locked she says nothing.
    static var authenticationPolicy: IntentAuthenticationPolicy = .requiresAuthentication

    @Parameter(title: "Qué le dices", requestValueDialog: "¿Qué le digo?")
    var text: String

    func perform() async throws -> some IntentResult & ProvidesDialog {
        let speech = await Reports.shared.ask(text)
        return .result(dialog: "\(speech)")
    }
}

/// For an automation of Shortcuts, when the Bluetooth of the car goes: iOS only tells them.
struct Parked: AppIntent {
    static var title: LocalizedStringResource = "He aparcado"
    static var description = IntentDescription("Helen guarda que el coche está donde estás ahora.")

    func perform() async throws -> some IntentResult & ProvidesDialog {
        guard Places.shared.on, let here = await Places.shared.here() else {
            return .result(dialog: "No sé dónde estás. En los ajustes de Helen, App del móvil, enciende «Mis sitios».")
        }
        Reports.shared.send(["que": "coche", "lat": here.coordinate.latitude, "lon": here.coordinate.longitude, "exactitud": max(0, here.horizontalAccuracy)], at: here.timestamp)
        return .result(dialog: "Coche guardado.")
    }
}

struct Phrases: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(intent: AskHelen(), phrases: ["Pregúntale a \(.applicationName)", "Dile a \(.applicationName)", "Habla con \(.applicationName)"], shortTitle: "Pregúntale a Helen", systemImageName: "bubble.left.fill")
        AppShortcut(intent: Parked(), phrases: ["He aparcado, \(.applicationName)"], shortTitle: "He aparcado", systemImageName: "car.fill")
    }
}
