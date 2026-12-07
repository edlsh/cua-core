// Render only the pinned task's inline HTML. The evaluator reads its result over stdin/stdout;
// the adapter only receives the process/window IDs and task description.
import AppKit
import WebKit

func reply(_ value: Any) {
    let data = try! JSONSerialization.data(withJSONObject: value, options: [.fragmentsAllowed])
    FileHandle.standardOutput.write(data + Data([10]))
}

let app = NSApplication.shared
app.setActivationPolicy(.accessory)
let args = CommandLine.arguments
let window = NSWindow(contentRect: NSRect(x: 64, y: 64, width: Int(args[3])!, height: Int(args[4])!),
                      styleMask: [.titled], backing: .buffered, defer: false)
let config = WKWebViewConfiguration()
config.websiteDataStore = .nonPersistent()
// click-button shuffles its distractors. Both hosts see the same layout for a variant.
let seed = UInt32(args[5])!
let rng = "Math.random = (() => { let s = \(seed); return () => ((s = (Math.imul(1664525, s) + 1013904223) >>> 0) / 4294967296); })();"
config.userContentController.addUserScript(WKUserScript(source: rng, injectionTime: .atDocumentStart, forMainFrameOnly: true))
let view = WKWebView(frame: window.contentView!.bounds, configuration: config)

class Ready: NSObject, WKNavigationDelegate {
    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        reply(["window_id": window.windowNumber])
        DispatchQueue.global().async {
            while let line = readLine() {
                let js = try! JSONDecoder().decode(String.self, from: Data(line.utf8))
                DispatchQueue.main.async {
                    view.evaluateJavaScript(js) { value, error in
                        if let error { reply(["error": error.localizedDescription]) }
                        else { reply(["result": value ?? NSNull()]) }
                    }
                }
            }
            DispatchQueue.main.async { app.terminate(nil) }
        }
    }
}

let ready = Ready()
window.title = args[2]
view.autoresizingMask = [.width, .height]
window.contentView!.addSubview(view)
view.navigationDelegate = ready
view.loadHTMLString(try String(contentsOfFile: args[1], encoding: .utf8), baseURL: nil)
window.orderBack(nil)
app.run()
