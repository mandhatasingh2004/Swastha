import Flutter
import UIKit
import CoreLocation
import UniformTypeIdentifiers

@main
@objc class AppDelegate: FlutterAppDelegate, FlutterImplicitEngineDelegate, UIDocumentPickerDelegate, CLLocationManagerDelegate {
  private var reply: FlutterResult?
  private var exported: URL?
  private var location: CLLocationManager?
  private var timeout: Timer?

  override func application(_ application: UIApplication, didFinishLaunchingWithOptions options: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
    return super.application(application, didFinishLaunchingWithOptions: options)
  }

  func didInitializeImplicitFlutterEngine(_ bridge: FlutterImplicitEngineBridge) {
    GeneratedPluginRegistrant.register(with: bridge.pluginRegistry)
    let channel = FlutterMethodChannel(name: "swastha/device", binaryMessenger: bridge.applicationRegistrar.messenger())
    channel.setMethodCallHandler { [weak self] call, result in
      guard let self = self, self.reply == nil else {
        result(FlutterError(code: "busy", message: "Finish the previous action.", details: nil))
        return
      }
      self.reply = result
      if call.method == "locate" {
        let manager = CLLocationManager()
        self.location = manager
        manager.desiredAccuracy = kCLLocationAccuracyKilometer
        manager.delegate = self
        self.timeout = Timer.scheduledTimer(withTimeInterval: 30, repeats: false) { [weak self] _ in
          self?.fail("Location unavailable. Search by city.")
        }
        if manager.authorizationStatus == .notDetermined { manager.requestWhenInUseAuthorization() }
        return
      }
      let picker: UIDocumentPickerViewController
      if call.method == "pick" {
        picker = UIDocumentPickerViewController(forOpeningContentTypes: [.pdf, .jpeg, .png, .webP], asCopy: true)
      } else if call.method == "save", let file = call.arguments as? FlutterStandardTypedData {
        let url = FileManager.default.temporaryDirectory.appendingPathComponent("Swastha-\(UUID().uuidString).pdf")
        self.exported = url
        do { try file.data.write(to: url, options: [.atomic,.completeFileProtection]) }
        catch { self.fail("Unable to export this PDF."); return }
        picker = UIDocumentPickerViewController(forExporting: [url], asCopy: true)
      } else { self.finish(FlutterMethodNotImplemented); return }
      picker.delegate = self
      guard let root = UIApplication.shared.connectedScenes.compactMap({ $0 as? UIWindowScene })
        .flatMap({ $0.windows }).first(where: { $0.isKeyWindow })?.rootViewController else {
        self.fail("Unable to open Files."); return
      }
      root.present(picker, animated: true)
    }
  }
  private func finish(_ result: Any?) {
    timeout?.invalidate()
    location?.delegate = nil
    location = nil
    if let url = exported { try? FileManager.default.removeItem(at: url) }
    exported = nil
    let callback = reply
    reply = nil
    callback?(result)
  }
  private func fail(_ message: String) {
    finish(FlutterError(code: "device", message: message, details: nil))
  }
  func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) { finish(nil) }
  func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
    if exported != nil { finish(true); return }
    guard let url = urls.first else { finish(nil); return }
    defer { try? FileManager.default.removeItem(at: url) }
    do {
      let size = try url.resourceValues(forKeys:[.fileSizeKey]).fileSize
      guard let count = size, count <= 4194304 else { fail("Choose a file up to 4 MB."); return }
      finish(FlutterStandardTypedData(bytes: try Data(contentsOf:url)))
    } catch { fail("Cannot open this file.") }
  }
  func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
    guard manager === location else { return }
    switch manager.authorizationStatus {
    case .authorizedAlways,.authorizedWhenInUse: manager.requestLocation()
    case .notDetermined: break
    default: fail("Location unavailable. Search by city.")
    }
  }
  func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
    guard manager === location, let point = locations.last?.coordinate else { return }
    finish([point.latitude,point.longitude])
  }
  func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
    if manager === location { fail("Location unavailable. Search by city.") }
  }
}
