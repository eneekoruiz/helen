// swift-tools-version: 5.9
import PackageDescription

// Only for `swift test`: what needs no iPhone to be checked. The app compiles these same files.
let package = Package(
    name: "HelenCore",
    platforms: [.macOS(.v13)],
    targets: [
        .target(name: "HelenCore", path: "App/Helen/Core"),
        .testTarget(name: "HelenCoreTests", dependencies: ["HelenCore"], path: "Tests")
    ]
)
