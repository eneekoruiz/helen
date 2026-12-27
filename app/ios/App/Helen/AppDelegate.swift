import UIKit

final class AppDelegate: NSObject, UIApplicationDelegate {
    /// Also when iOS opens the app in his pocket, because he has just got somewhere: then there is no page.
    func application(_ application: UIApplication, didFinishLaunchingWithOptions options: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        Reports.shared.wake()
        Places.shared.wake()
        Moves.shared.wake()
        return true
    }

    func application(_ application: UIApplication, handleEventsForBackgroundURLSession identifier: String, completionHandler: @escaping () -> Void) {
        Reports.shared.finished = completionHandler
    }
}
