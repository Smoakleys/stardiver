import Foundation

/// A copy of the player's progress in Application Support. iOS may clear a web view's own storage when the phone runs
/// low on space; this file it keeps, and it goes into the player's iCloud or computer backup.
final class SaveBackup {
    private let file: URL
    private let queue = DispatchQueue(label: "stardiver.save")

    init() {
        let dir = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        file = dir.appendingPathComponent("save.json")
    }

    /// The last copy as a JSON object, or "null".
    func read() -> String {
        queue.sync {
            guard let data = try? Data(contentsOf: file),
                  (try? JSONSerialization.jsonObject(with: data)) is [String: String] else { return "null" }
            return String(decoding: data, as: UTF8.self)
        }
    }

    func write(_ entries: [String: String]) {
        queue.async { [file] in
            guard let data = try? JSONSerialization.data(withJSONObject: entries) else { return }
            try? data.write(to: file, options: .atomic)
        }
    }
}
