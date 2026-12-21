import SwiftUI

/// Native port of glasswing.ts's painter: the first mate drawn as the little bird of the supplied picture, in idle,
/// listening, working and hello (the tesseract's own effects take over every other pose, as on the Mac). No eyes, feet
/// or fill: a dotted outline, a sparse mesh, an open crescent wing and a wake of flecks and small curved wisps.
/// The pen has no clip, so the mesh is cut against the outline and the open wing here, which is what the Mac's clip does.
enum CharacterBirdPainter {
    typealias RGB = CharacterPainter.RGB

    /// Where the art lands on a canvas: the pose's rise, tilt and squash about the body's center, then art units to points.
    struct Body {
        let cx, cy, z: Double
        let pose: BirdPose
        private let cosTheta: Double, sinTheta: Double

        init(cx: Double, cy: Double, z: Double, pose: BirdPose) {
            (self.cx, self.cy, self.z, self.pose) = (cx, cy, z, pose)
            cosTheta = cos(pose.theta); sinTheta = sin(pose.theta)
        }
        func point(_ x: Double, _ y: Double) -> CGPoint {
            let center = CharacterBird.art.center
            let qx = x - center.x, qy = (y - center.y) * pose.sy
            return CGPoint(x: cx + z * (qx * cosTheta - qy * sinTheta), y: cy + z * (qx * sinTheta + qy * cosTheta + pose.ty))
        }
        func point(_ p: CGPoint) -> CGPoint { point(p.x, p.y) }
    }

    /// The outline and the open wing every third point: a unit apart in the art, so a point or so apart on the stage.
    private static let shell3 = stride(from: 0, to: CharacterBird.art.shell.count, by: 3).map { CharacterBird.art.shell[$0] }
    private static let hole3 = stride(from: 0, to: CharacterBird.art.hole.count, by: 3).map { CharacterBird.art.hole[$0] }

    /// A dot is its own ellipse, which both pens draw exactly; merged into one path the graphics chip would cut each into a polygon.
    private static func dot(_ pen: ScenePen, _ at: CGPoint, _ r: Double, _ c: PenColor) {
        pen.fill(PhoneCrewPainter.circle(at, r), with: .color(c))
    }

    private static func haze(_ pen: ScenePen, _ at: CGPoint, _ r: Double, _ c: RGB, _ a: Double) {
        guard a > 0, r > 0 else { return }
        pen.fill(PhoneCrewPainter.circle(at, r), with: .radialGradient(PenGradient(colors: [c.color(a), c.color(0)]), center: at, startRadius: 0, endRadius: r))
    }

    /// A four-point spark: its glow, and four kites from the center to each tip between the inner corners.
    private static func spark(_ pen: ScenePen, _ body: Body, _ x: Double, _ y: Double, _ r: Double, _ c: RGB, _ a: Double) {
        haze(pen, body.point(x, y), r * 2.6 * body.z, c, 0.63 * a)
        func corner(_ i: Int) -> CGPoint {
            let b = Double.pi * Double(i % 8) / 4, l = i % 2 == 1 ? r * 0.23 : r
            return body.point(x + cos(b) * l, y + sin(b) * l)
        }
        let center = body.point(x, y)
        var path = Path()
        for tip in stride(from: 0, to: 8, by: 2) {
            path.move(to: center); path.addLine(to: corner(tip + 7)); path.addLine(to: corner(tip)); path.addLine(to: corner(tip + 1)); path.closeSubpath()
        }
        pen.fill(path, with: .color(c.color(a)))
    }

    /// The wake: separate flecks and small curved wisps drifting away to the left, in art units under the body.
    /// `edge` is the art x where the canvas ends, from which the wake fades.
    static func paintWake(_ pen: ScenePen, t: Double, ink: RGB, z: Double, edge: Double, at: (Double, Double) -> CGPoint) {
        let tones = [0.53, 0.61, 0.72, 0.82].map { ink.color($0) }
        for mote in CharacterBird.art.cloud {
            if z < 0.4 && mote.u > 0.58 { continue }
            let v = 1 - (cos(mote.b) - cos(mote.b + t * 0.8)) * 0.2
            var X = mote.x - (9 + mote.u * 19) * t
            let Y = mote.y + (sin(t * 1.6 + mote.b) - sin(mote.b)) * (2 + mote.u * 8)
            // Drifting motes re-enter from the right of the run, as the picture's own wake does.
            if X < -70 { X += 550 * ceil((-70 - X) / 550) }
            var f = mote.x > 500 ? 1 : clamp01((480 - X) / 58) * clamp01((X + 69) / 50)
            f *= CharacterBird.smooth(edge, edge + 96, X)
            if f <= 0 { continue }
            let theta = mote.b * 0.38 - 1.4 + sin(t * 0.71 + mote.b) * 0.35
            for m in 0..<mote.n {
                let offset = Double(m) - Double(mote.n - 1) * 0.5
                let p = offset * (1.4 + 0.73 * (1 - mote.u)), q = (0.1 + 0.32 * mote.u) * offset * offset
                let r = mote.r * (mote.n > 1 ? 0.92 : 1) * v * f * max(1, 0.38 / z)
                dot(pen, at(X + sin(theta) * p - cos(theta) * q, Y + cos(theta) * p + sin(theta) * q), r * z, tones[mote.g])
            }
        }
    }

    /// The body: the mesh clipped to the outline, the dotted outline and the lights that travel it while working.
    static func paintBird(_ pen: ScenePen, body: Body, ink: RGB, clock: Double) {
        let art = CharacterBird.art, pose = body.pose, z = body.z
        let sw = pose.wing, t = pose.time, compact = z < 0.46
        let hole: [CGPoint] = sw != 0 ? hole3.map { CharacterBird.wingPoint($0.x, $0.y, sw) } : hole3
        let mask = CharacterBird.Mask(rings: [shell3, hole])
        var lifted = [CGPoint](), inside = [Bool]()
        lifted.reserveCapacity(art.stars.count); inside.reserveCapacity(art.stars.count)
        for (i, star) in art.stars.enumerated() {
            let k = Double(i) * 3
            let rise = sw * clamp01((star.y - 162) / 72) * clamp01((259 - star.y) / 23) * 17 * clamp01((star.x - 459) / 165)
            let p = CGPoint(x: star.x + (sin(t * 0.84 + k) - sin(k)) * 2.5, y: star.y + (cos(t * 0.73 + k) - cos(k)) * 2.8 - rise)
            lifted.append(p); inside.append(mask.contains(p))
        }
        let width = max(0.56 * z, 0.33)
        let round = StrokeStyle(lineWidth: width, lineCap: .round, lineJoin: .round)
        // The token flicker wavers each third of the threads and each band of beads on its own phase, white-hot.
        func hot(_ g: Int) -> (ink: RGB, boost: Double) {
            guard pose.flick > 0 else { return (ink, 1) }
            let w = pose.flick * CharacterFlicker.wire(g, clock * 1000)
            return (ink.mix(RGB(255, 244, 216), min(1, w * 0.7)), 1 + 0.9 * w)
        }
        var meshes = [Path(), Path(), Path()]
        for (n, thread) in art.threads.enumerated() {
            for piece in mask.clip(lifted[thread.0], lifted[thread.1], aInside: inside[thread.0]) {
                meshes[n % 3].move(to: body.point(piece.0)); meshes[n % 3].addLine(to: body.point(piece.1))
            }
        }
        for (g, mesh) in meshes.enumerated() {
            let h = hot(g)
            pen.stroke(mesh, with: .color(h.ink.color(min(1, 0.235 * h.boost))), style: round)
        }
        if z > 0.27 {
            var fan = Path()
            let step = compact ? 5 : 2
            for facet in art.facets {
                let ring = facet.border == 0 ? art.shell : art.hole, count = ring.count
                let p = lifted[facet.star]
                for m in stride(from: -facet.reach, through: facet.reach, by: step) {
                    var q = ring[(facet.j + m + count) % count]
                    if facet.border == 1, sw != 0 { q = CharacterBird.wingPoint(q.x, q.y, sw) }
                    guard hypot(p.x - q.x, p.y - q.y) < 24 else { continue }
                    // Each spoke is cut to the outline as a thread is, whichever side its anchor star lies on.
                    for piece in mask.clip(p, q, aInside: inside[facet.star]) { fan.move(to: body.point(piece.0)); fan.addLine(to: body.point(piece.1)) }
                }
            }
            pen.stroke(fan, with: .color(ink.color(0.116)), style: StrokeStyle(lineWidth: width * 0.87, lineCap: .round, lineJoin: .round))
        }
        let lights = (0..<4).map { ink.color(0.5 + 0.18 * Double($0)) }
        for (i, p) in lifted.enumerated() where inside[i] && !(compact && i % 2 == 1) {
            let r = art.starRadius[i], j = max(0, min(3, Int(floor((r - 0.4) * 3.9))))
            dot(pen, body.point(p), max(r * 0.95, 0.57 / z) * z, lights[j])
        }

        var outline = Path()
        for ring in [shell3, hole] {
            for (i, p) in ring.enumerated() { if i == 0 { outline.move(to: body.point(p)) } else { outline.addLine(to: body.point(p)) } }
            outline.closeSubpath()
        }
        pen.stroke(outline, with: .color(ink.color(0.4 + 0.23 * clamp01((0.9 - z) * 2))), style: StrokeStyle(lineWidth: max(0.68 * z, 0.46), lineCap: .round, lineJoin: .round))

        let bands = (0..<6).map { i -> PenColor in
            let h = hot(3 + i)
            return h.ink.color(min(1, (0.49 + 0.094 * Double(i)) * (1 + 0.12 * pose.lit) * h.boost))
        }
        let skip = z < 0.24 ? 5 : z < 0.39 ? 3 : z < 0.68 ? 2 : 1
        for (n, group) in art.beads.enumerated() {
            for i in stride(from: 0, to: group.count, by: skip) {
                let bead = group[i]
                var p = CGPoint(x: bead.x, y: bead.y)
                if n > 0, sw != 0 { p = CharacterBird.wingPoint(p.x, p.y, sw) }
                let b = Double(bead.j) * 0.895 + Double(i)
                p.x += (sin(b + t * 1.5) - sin(b)) * 0.61
                p.y += (cos(b + t * 2) - cos(b)) * 0.69
                dot(pen, body.point(p), max(0.48 / z, bead.r) * (0.9 + 0.1 * cos(t * 2 + b)) * z, bands[bead.band])
            }
        }

        if pose.work > 0.01 {
            let sparkInk = ink.mix(RGB(255, 244, 216), 0.55)
            for i in 0..<7 {
                let turn = Double(i) / 7 + clock * 0.18
                let j = Int(floor((turn - floor(turn)) * Double(art.shell.count)))
                let p = art.shell[min(j, art.shell.count - 1)]
                haze(pen, body.point(p), 27 * z, ink, 0.5 * pose.work)
                spark(pen, body, p.x, p.y, 5, sparkInk, pose.work)
            }
        }
    }

    /// The whole first mate: wake, the warm light behind, then the bird, centered on (`cx`, `cy`) in a canvas `size` across.
    /// `alpha` is how much of the bird shows (the rest is the tesseract's effects taking over).
    static func paint(_ pen: ScenePen, cx: Double, cy: Double, size: Double, pose: BirdPose, ink restInk: RGB, warm: RGB, light: Bool, heat: Double, alpha: Double, clock: Double) {
        guard alpha > 0.003 else { return }
        let art = CharacterBird.art, z = CharacterBird.scale(size: size)
        let ink = restInk.mix(warm, clamp01(heat))
        var pen = pen
        pen.opacity *= alpha
        paintWake(pen, t: pose.time, ink: ink, z: z, edge: art.center.x - cx / z) { x, y in
            CGPoint(x: cx + (x - art.center.x) * z, y: cy + (y - art.center.y) * z)
        }
        let body = Body(cx: cx, cy: cy, z: z, pose: pose)
        let glow = clamp01(max(pose.work * 0.6, heat)) * 0.1 + pose.lit * 0.08
        haze(pen, body.point(546, 211), 247 * z, light ? warm : ink, glow)
        paintBird(pen, body: body, ink: ink, clock: clock)
    }
}
