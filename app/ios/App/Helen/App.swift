import SwiftUI

@main
struct HelenApp: App {
    @UIApplicationDelegateAdaptor(AppDelegate.self) var appDelegate
    /// Another address is another Helen: her page starts from scratch.
    @AppStorage(Address.slot) private var address: String?
    @Environment(\.scenePhase) private var phase

    var body: some Scene {
        WindowGroup {
            HelenView().id(address).ignoresSafeArea().onChange(of: phase) { if $0 == .active { Steps.tell() } }
        }
    }
}
