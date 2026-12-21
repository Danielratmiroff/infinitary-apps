import XCTest
@testable import Infinitary

/// The first mate's Glasswing bird and the crew's wing lift reach the phone from the same numbers as the desktop: the
/// poses, hello and lift readings are recorded by scripts/generate-phone-scene.ts from glasswing.ts and crewLift.ts.
final class PhoneBirdTests: XCTestCase {
    private struct Gaze: Decodable { let x: Double; let y: Double }
    private struct Pose: Decodable { let time, wing, ty, theta, sy, lit, work, flick: Double }
    private struct Reading: Decodable {
        let name: String
        let listen: Double, work: Double, hello: Double?, lit: Double, clock: Double
        let gaze: Gaze
        let pose: Pose
    }
    private struct Hello: Decodable { let at: Double; let pose: Pose }
    private struct Lift: Decodable { let work: Double; let seed: Double; let ms: Double; let lift: Double }
    private struct Traces: Decodable { let poses: [Reading]; let hello: [Hello]; let lifts: [Lift] }

    private func traces() throws -> Traces {
        let url = try XCTUnwrap(Bundle(for: Self.self).url(forResource: "PhoneBirdTraces.generated", withExtension: "json"))
        return try JSONDecoder().decode(Traces.self, from: Data(contentsOf: url))
    }

    private func assertPose(_ got: BirdPose, _ want: Pose, _ label: String, file: StaticString = #filePath, line: UInt = #line) {
        let pairs: [(String, Double, Double)] = [("time", got.time, want.time), ("wing", got.wing, want.wing), ("ty", got.ty, want.ty),
            ("theta", got.theta, want.theta), ("sy", got.sy, want.sy), ("lit", got.lit, want.lit), ("work", got.work, want.work), ("flick", got.flick, want.flick)]
        for (name, a, b) in pairs { XCTAssertEqual(a, b, accuracy: 1e-9, "\(label) \(name)", file: file, line: line) }
    }

    func testPosesMatchTheDesktop() throws {
        let t = try traces()
        XCTAssertFalse(t.poses.isEmpty)
        for (i, r) in t.poses.enumerated() {
            let got = CharacterBird.pose(time: r.pose.time, listen: r.listen, work: r.work, hello: r.hello, lit: r.lit,
                                         gaze: (r.gaze.x, r.gaze.y), clock: r.clock, flick: r.pose.flick)
            assertPose(got, r.pose, "pose \(i)")
        }
        // The readings the review asked for: work still running at a half-settled listen is cut by the settle, and the
        // flicker rides in the pose.
        XCTAssertTrue(t.poses.contains { $0.name == "work-settling" && $0.pose.work == $0.work * (1 - $0.listen) })
        XCTAssertTrue(t.poses.contains { $0.pose.flick > 0 })
    }

    func testHelloMatchesTheDesktop() throws {
        let t = try traces()
        XCTAssertFalse(t.hello.isEmpty)
        for (i, h) in t.hello.enumerated() {
            let got = CharacterBird.pose(time: 1, listen: 0, work: 0, hello: h.at, lit: 0, gaze: (0, 0), clock: 1)
            assertPose(got, h.pose, "hello \(i)")
        }
    }

    func testCrewLiftMatchesTheDesktop() throws {
        let t = try traces()
        XCTAssertFalse(t.lifts.isEmpty)
        for (i, l) in t.lifts.enumerated() {
            XCTAssertEqual(CharacterBird.lift(work: l.work, seed: l.seed, nowMs: l.ms), l.lift, accuracy: 1e-9, "lift \(i)")
        }
        // A full-strength worker's lift peaks mid-lift, 135 ms into a beat on seed 0.
        XCTAssertEqual(t.lifts.first { $0.work == 1 && $0.seed == 0 && $0.ms == 135 }?.lift ?? 0, 1, accuracy: 1e-9)
    }

    /// A triangulation that left a gap or overlapped would show as a notch or a bright patch in a few-pixel bird.
    func testSilhouetteCoversTheOutlineMinusTheOpenWing() {
        func area(_ ring: [CGPoint]) -> Double {
            var sum = 0.0, j = ring.count - 1
            for i in ring.indices { sum += Double(ring[j].x * ring[i].y - ring[i].x * ring[j].y); j = i }
            return abs(sum) / 2
        }
        for lift in [0.0, 0.25, 0.5, 1.0] {
            let s = CharacterBird.silhouette(lift: lift)
            var covered = 0.0
            for k in stride(from: 0, to: s.triangles.count, by: 3) {
                covered += area([s.points[s.triangles[k]], s.points[s.triangles[k + 1]], s.points[s.triangles[k + 2]]])
            }
            let outer = Array(s.points[..<s.holeStart]), hole = Array(s.points[s.holeStart...])
            XCTAssertEqual(covered, area(outer) - area(hole), accuracy: area(outer) * 0.01, "lift \(lift)")
        }
    }
}
