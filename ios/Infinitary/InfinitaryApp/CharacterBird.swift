import CoreGraphics
import Foundation
import Synchronization

/// How much of the bird shows and its postures, which `CharacterMotion` eases each frame (firstmatePainter.ts `BirdMotion`).
struct BirdMotion: Sendable, Equatable {
    /// 1 in idle, listening, working and hello, easing to 0 as the tesseract's own effects take over.
    var show = 1.0
    /// The bird's own clock, which stops while it listens.
    var time = 0.0
    /// The settle toward the listening tilt, 0..1, and the working posture, 0..1.
    var listen = 0.0, work = 0.0
}

/// What a frame draws of the bird's pose (glasswing.ts `BirdPose`).
struct BirdPose: Sendable, Equatable {
    var time = 0.0, wing = 0.0, ty = 0.0, theta = 0.0, sy = 1.0, lit = 0.0, work = 0.0
    /// The token flicker's strength: the mesh threads and beads waver white-hot on their own phases.
    var flick = 0.0
}

/// Native port of glasswing.ts's poses and the crew's wing lift. The Mac owns the numbers; the generated traces
/// (PhoneBirdTraces.generated.json) replay them here.
enum CharacterBird {
    static func bell(_ a: Double, _ b: Double, _ t: Double) -> Double {
        let s = sin(Double.pi * clamp01((t - a) / (b - a)))
        return s * s
    }
    static func smooth(_ a: Double, _ b: Double, _ t: Double) -> Double {
        let x = clamp01((t - a) / (b - a))
        return x * x * (3 - 2 * x)
    }

    /// The bird's pose from the machine's facts: `listen` is the 0..1 settle toward the listening tilt, `work` the
    /// working posture, `hello` the seconds into a hello or nil. Heat is not a pose: it tints the rim and never moves the bird.
    static func pose(time: Double, listen: Double, work: Double, hello: Double?, lit: Double, gaze: (x: Double, y: Double), clock: Double, flick: Double = 0) -> BirdPose {
        // Work motion ends by the listening deadline: what is left of the posture fades with the 350 ms settle.
        let work = work * (1 - listen)
        let breath = sin(time * Double.pi * 2 / 4.8), rest = 1 - listen
        var wing = breath * 0.11
        var ty = -4 * breath + gaze.y * 2.4 * rest
        var theta = 0.014 * breath + 0.066 * listen + gaze.x * 0.035 * rest
        var sy = 1 + 0.011 * breath
        if work > 0 {
            wing += work * (0.54 + 0.35 * sin(clock * 4.4))
            ty += work * (4 * sin(clock * 4.4) - 9)
            theta += 0.025 * work * sin(clock * 2.2)
        }
        if let hello {
            let jump = bell(0.17, 1.05, hello), bow = bell(0.95, 1.89, hello)
            ty += -49 * jump + 14 * bow
            theta += 0.102 * jump - 0.18 * bow
            wing += jump * 1.26 - 0.26 * bow
            sy -= 0.07 * bow
        }
        return BirdPose(time: time, wing: wing, ty: ty, theta: theta, sy: sy, lit: lit, work: work, flick: flick)
    }

    /// The crew bird's wing lift at `nowMs` for a worker at `work` on `seed` (crewLift.ts): eased up and back over the
    /// first `share` of each `periodMs` beat, 0 for the rest of it and for a crewmate that is not working.
    static func lift(work: Double, seed: Double, nowMs: Double, beat: [String: Double] = CharacterCatalog.shared.crewBeat) -> Double {
        guard work > 0.05 else { return 0 }
        let cycle = nowMs / beat["periodMs"]! + seed
        let phase = cycle - floor(cycle), share = beat["share"]!
        guard phase < share else { return 0 }
        let s = sin(phase / share * Double.pi)
        return s * s * min(1, work)
    }

    /// The art as the app draws it, built once from the generated scene data.
    static let art = GlasswingArt(CharacterCatalog.shared.glasswing)

    /// Pixels per art unit for a canvas `size` points across.
    static func scale(size: Double, art: GlasswingArt = CharacterBird.art) -> Double { size / art.stageUnits * art.unit }

    /// How the wing is carried: a shear and a lift of the open wing against the body, by the wing's amount.
    static func wingPoint(_ x: Double, _ y: Double, _ wing: Double) -> CGPoint {
        CGPoint(x: x + wing * (y - 232) * 0.08, y: y - wing * (0.18 + 0.82 * (x - 458) / 190) * 23)
    }
    /// The crew bird's lift of everything inside the opening, as an affine map in art units.
    static func crewWing(_ x: Double, _ y: Double, _ lift: Double) -> CGPoint {
        CGPoint(x: x, y: -0.12 * lift * x + (1 + 0.18 * lift) * y - 28 * lift)
    }

    // MARK: the region the dotted outline and the open wing bound

    /// A closed set of contours that bound a region by the even-odd rule: the outline with the open wing cut out of it.
    struct Mask {
        var rings: [[CGPoint]]

        func contains(_ p: CGPoint) -> Bool {
            var inside = false
            for ring in rings {
                var j = ring.count - 1
                for i in 0..<ring.count {
                    let a = ring[i], b = ring[j]
                    if (a.y > p.y) != (b.y > p.y), p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x { inside.toggle() }
                    j = i
                }
            }
            return inside
        }

        /// The parts of the segment `a`-`b` that lie in the region, cut where it crosses a contour.
        func clip(_ a: CGPoint, _ b: CGPoint, aInside: Bool? = nil) -> [(CGPoint, CGPoint)] {
            let lowX = min(a.x, b.x), highX = max(a.x, b.x), lowY = min(a.y, b.y), highY = max(a.y, b.y)
            let dx = b.x - a.x, dy = b.y - a.y
            var cuts: [Double] = []
            for ring in rings {
                var p = ring[ring.count - 1]
                for q in ring {
                    defer { p = q }
                    if max(p.x, q.x) < lowX || min(p.x, q.x) > highX || max(p.y, q.y) < lowY || min(p.y, q.y) > highY { continue }
                    let ex = q.x - p.x, ey = q.y - p.y, denominator = dx * ey - dy * ex
                    if abs(denominator) < 1e-12 { continue }
                    let t = ((p.x - a.x) * ey - (p.y - a.y) * ex) / denominator
                    let u = ((p.x - a.x) * dy - (p.y - a.y) * dx) / denominator
                    if t > 0, t < 1, u >= 0, u < 1 { cuts.append(t) }
                }
            }
            let startsInside = aInside ?? contains(a)
            if cuts.isEmpty { return startsInside ? [(a, b)] : [] }
            cuts.sort()
            var inside = startsInside, from = 0.0, pieces: [(CGPoint, CGPoint)] = []
            for t in cuts + [1] {
                if inside, t > from {
                    pieces.append((CGPoint(x: a.x + dx * from, y: a.y + dy * from), CGPoint(x: a.x + dx * t, y: a.y + dy * t)))
                }
                inside.toggle(); from = t
            }
            return pieces
        }
    }

    // MARK: the crew bird's solid silhouette

    /// The outline with the open wing cut out, as triangles over a shared set of points: the outline's, then the open
    /// wing's, which move with the lift.
    struct Silhouette: Sendable {
        var points: [CGPoint]
        /// The first point of the open wing's contour in `points`.
        var holeStart: Int
        var triangles: [Int]
    }

    /// Every eighth point of each contour: a crew bird is a few pixels across, so finer outline adds only cost.
    static let contours: (outer: [CGPoint], hole: [CGPoint]) = {
        let step = 8
        return (stride(from: 0, to: art.shell.count, by: step).map { art.shell[$0] },
                stride(from: 0, to: art.hole.count, by: step).map { art.hole[$0] })
    }()
    private static let silhouetteLevels = 32
    private static let silhouettes = Mutex([Silhouette?](repeating: nil, count: silhouetteLevels + 1))

    /// The triangles for a bird whose wing is lifted by `lift`. The lifted wing moves its points toward the outline's
    /// far side, which flips a thin triangle triangulated for another lift, so each thirty-second of lift has its own
    /// triangulation, made once; a triangle drawn between two of them moves by under a unit of art.
    static func silhouette(lift: Double) -> Silhouette {
        let level = Int((clamp01(lift) * Double(silhouetteLevels)).rounded())
        return silhouettes.withLock { cache in
            if let made = cache[level] { return made }
            let at = Double(level) / Double(silhouetteLevels)
            let made = triangulate(outer: contours.outer, hole: contours.hole.map { crewWing(Double($0.x), Double($0.y), at) })
            cache[level] = made
            return made
        }
    }

    private static func area(_ ring: [CGPoint]) -> Double {
        var sum = 0.0, j = ring.count - 1
        for i in 0..<ring.count { sum += Double(ring[j].x * ring[i].y - ring[i].x * ring[j].y); j = i }
        return sum / 2
    }

    /// Ear clipping with the hole joined to the outline by a bridge to the nearest vertex it can see.
    static func triangulate(outer: [CGPoint], hole: [CGPoint]) -> Silhouette {
        let points = outer + hole
        let n = outer.count, m = hole.count
        var outerRing = Array(0..<n), holeRing = Array(n..<(n + m))
        if area(outer) < 0 { outerRing.reverse() }
        if area(hole) > 0 { holeRing.reverse() }
        // The bridge runs from the hole's rightmost point along +x to the first outline edge it meets, then to the
        // outline vertex inside that triangle that makes the smallest angle with the ray.
        let start = holeRing.indices.max { points[holeRing[$0]].x < points[holeRing[$1]].x }!
        let M = points[holeRing[start]]
        var bestX = Double.infinity, edge = 0
        for i in outerRing.indices {
            let a = points[outerRing[i]], b = points[outerRing[(i + 1) % n]]
            guard (a.y <= M.y && b.y >= M.y) || (b.y <= M.y && a.y >= M.y), a.y != b.y else { continue }
            let x = Double(a.x + (M.y - a.y) / (b.y - a.y) * (b.x - a.x))
            if x >= Double(M.x), x < bestX { bestX = x; edge = i }
        }
        let a = points[outerRing[edge]], b = points[outerRing[(edge + 1) % n]]
        var bridge = a.x > b.x ? edge : (edge + 1) % n
        let P = points[outerRing[bridge]], I = CGPoint(x: bestX, y: Double(M.y))
        if P.y != M.y || P.x != I.x {
            var bestAngle = Double.infinity, bestDistance = Double.infinity
            for i in outerRing.indices where i != bridge {
                let q = points[outerRing[i]]
                guard inTriangle(q, M, I, P) else { continue }
                let angle = abs(atan2(Double(q.y - M.y), Double(q.x - M.x))), distance = Double(hypot(q.x - M.x, q.y - M.y))
                if angle < bestAngle || (angle == bestAngle && distance < bestDistance) { bestAngle = angle; bestDistance = distance; bridge = i }
            }
        }
        var ring: [Int] = Array(outerRing[0...bridge])
        for k in 0...m { ring.append(holeRing[(start + k) % m]) }
        ring.append(outerRing[bridge])
        if bridge + 1 < n { ring.append(contentsOf: outerRing[(bridge + 1)...]) }

        var prev = ring.indices.map { ($0 + ring.count - 1) % ring.count }, next = ring.indices.map { ($0 + 1) % ring.count }
        var triangles: [Int] = [], left = ring.count, node = 0, stalled = 0, forced = false
        func cross(_ a: CGPoint, _ b: CGPoint, _ c: CGPoint) -> Double { Double((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)) }
        func clip(_ i: Int) {
            let p = prev[i], q = next[i]
            next[p] = q; prev[q] = p; left -= 1; node = q; stalled = 0
        }
        while left > 3 {
            // No ear is left to clip, which only a contour that crosses itself can cause: take any convex corner.
            if stalled > left { forced = true; stalled = 0 }
            let p = prev[node], q = next[node]
            let A = points[ring[p]], B = points[ring[node]], C = points[ring[q]]
            let turn = cross(A, B, C)
            if turn == 0 { clip(node); continue }
            var ear = turn > 0
            if ear && !forced {
                var k = next[q]
                while k != p {
                    let v = points[ring[k]]
                    let shared = (v.x == A.x && v.y == A.y) || (v.x == B.x && v.y == B.y) || (v.x == C.x && v.y == C.y)
                    if !shared, inTriangle(v, A, B, C) { ear = false; break }
                    k = next[k]
                }
            }
            if ear {
                triangles.append(contentsOf: [ring[p], ring[node], ring[q]])
                clip(node)
            } else if forced { clip(node) }
            else { node = q; stalled += 1 }
        }
        if left == 3 {
            let p = prev[node], q = next[node]
            if cross(points[ring[p]], points[ring[node]], points[ring[q]]) > 0 { triangles.append(contentsOf: [ring[p], ring[node], ring[q]]) }
        }
        return Silhouette(points: points, holeStart: n, triangles: triangles)
    }

    private static func inTriangle(_ p: CGPoint, _ a: CGPoint, _ b: CGPoint, _ c: CGPoint) -> Bool {
        func side(_ p: CGPoint, _ a: CGPoint, _ b: CGPoint) -> Double { Double((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)) }
        let d1 = side(p, a, b), d2 = side(p, b, c), d3 = side(p, c, a)
        return !((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0))
    }
}
