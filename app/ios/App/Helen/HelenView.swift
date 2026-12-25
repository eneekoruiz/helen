import Capacitor
import SwiftUI

extension Address {
    static let slot = "address"
    /// The one the app was built for, if there was one.
    private static let built = InstanceDescriptor().serverURL.flatMap(Address.init)
    /// The one he wrote. Empty: he wants to write another.
    static var mine: Address? {
        guard let text = UserDefaults.standard.string(forKey: slot) else { return built }
        return Address(text)
    }
}

struct HelenView: UIViewControllerRepresentable {
    func makeUIViewController(context: Context) -> HelenViewController { HelenViewController() }
    func updateUIViewController(_ controller: HelenViewController, context: Context) {}
}

/// Her page, from where he said, and what a page cannot do by itself. Without an address, the one that asks for it.
final class HelenViewController: CAPBridgeViewController {
    override func instanceDescriptor() -> InstanceDescriptor {
        let descriptor = super.instanceDescriptor()
        descriptor.serverURL = Address.mine?.origin
        return descriptor
    }

    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(HelenPlugin())
        guard let file = Bundle.main.url(forResource: "helen-app", withExtension: "js", subdirectory: "public"),
              let source = try? String(contentsOf: file, encoding: .utf8) else { return }
        webView?.configuration.userContentController.addUserScript(WKUserScript(source: source, injectionTime: .atDocumentStart, forMainFrameOnly: true))
    }
}
