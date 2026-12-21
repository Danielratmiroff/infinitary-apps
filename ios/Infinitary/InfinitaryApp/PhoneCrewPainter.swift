import SwiftUI

/// Native crew birds share the desktop's silhouette, tier solids and their depth projection, heat, wing lift, the banked background-wait ring and the waiting-on-you beacon.
enum PhoneCrewPainter {
    static func circle(_ at: CGPoint, _ r: Double) -> Path {
        Path(ellipseIn: CGRect(x: at.x - r, y: at.y - r, width: r * 2, height: r * 2))
    }
    /// `focus` is the task the person's touch or keyboard is on, `bracketed` the one an opened summary names (as `drawMarks` matches it): its bird shows its tier's whole solid.
    static func draw(_ frame: PhoneSceneMotion.Frame, roster: PhoneSceneRoster, now: Double, still: Bool, focus: String? = nil, bracketed: (task: String, computer: String)? = nil,
                     in context: inout ScenePen, palette: CharacterPainter.Palette) {
        // The large fleet's star dust lies under everything else, each grain its own mix of the accent and the quiet foreground.
        for grain in frame.dust where grain.alpha > 0.005 {
            context.fill(circle(grain.point, grain.size), with: .color(palette.acc.mix(palette.quiet, grain.tint).color(grain.alpha * palette.boost)))
        }
        // As on the desktop, no orbit is outlined and another computer's group has no ring at its center.
        for (from, to, review) in frame.links {
            var path = Path(); path.move(to: from); path.addLine(to: to)
            let angle = atan2(to.y - from.y, to.x - from.x), at = CGPoint(x: to.x - cos(angle) * 20, y: to.y - sin(angle) * 20)
            path.move(to: CGPoint(x: at.x - cos(angle - 0.5) * 6, y: at.y - sin(angle - 0.5) * 6))
            path.addLine(to: at); path.addLine(to: CGPoint(x: at.x - cos(angle + 0.5) * 6, y: at.y - sin(angle + 0.5) * 6))
            context.stroke(path, with: .color((review ? palette.hot : palette.dim).color(0.5)), style: StrokeStyle(lineWidth: 1, dash: review ? [] : [3, 4]))
        }
        for mark in frame.marks { program(mark, in: &context, palette: palette) }
        // The hairline joining the fixed stars lies under them (INF-3634).
        if !frame.starJoins.isEmpty {
            let byID = Dictionary(frame.glyphs.map { ($0.task.id, $0) }, uniquingKeysWith: { first, _ in first })
            for join in frame.starJoins {
                if let from = byID[join.from], let to = byID[join.to] { starJoin(from, to, in: &context, palette: palette) }
            }
        }
        for glyph in frame.glyphs {
            streak(glyph, in: &context, palette: palette)
            draw(glyph, now: now, still: still, focused: focus == glyph.task.id || (bracketed?.task == glyph.task.id && bracketed?.computer == glyph.group), in: &context, palette: palette)
        }
        for (point, strength) in frame.packets {
            context.fill(circle(point, 5), with: .radialGradient(PenGradient(colors: [palette.acc.color(0.6 * strength), palette.acc.color(0)]), center: point, startRadius: 0, endRadius: 5))
            context.fill(circle(point, 2), with: .color(palette.acc.color(strength)))
        }
    }
    /// A program as the desktop's drawConstellation draws it: the faint rings its running parts circle on, brighter in
    /// front of the mark, the mark, and the gem inside it, one wire for each share of the program finished.
    private static func program(_ mark: PhoneSceneMotion.Mark, in context: inout ScenePen, palette: CharacterPainter.Palette) {
        let tuning = CharacterCatalog.shared.program
        for line in mark.rings {
            for i in line.indices.dropFirst() {
                var path = Path(); path.move(to: line[i - 1].point); path.addLine(to: line[i].point)
                context.stroke(path, with: .color(palette.dim.color(line[i - 1].near ? tuning["ringLineNear"]! : tuning["ringLineFar"]!)), lineWidth: 1)
            }
        }
        context.stroke(circle(mark.point, tuning["rootMarkPx"]!), with: .color(palette.acc.color(0.8)), lineWidth: 1.2)
        guard mark.gem > 0 else { return }
        let solid = CharacterCatalog.shared.solids["high"]!, px = tuning["gemPx"]!
        let (ca, sa, cb, sb) = (cos(mark.spin), sin(mark.spin), cos(mark.spin * 0.6), sin(mark.spin * 0.6))
        let at: [(CGPoint, Double)] = solid.v.map { v in
            let x1 = v[0] * ca - v[2] * sa, z1 = v[0] * sa + v[2] * ca
            return (CGPoint(x: mark.point.x + x1 * px, y: mark.point.y + (v[1] * cb - z1 * sb) * px), v[1] * sb + z1 * cb)
        }
        let wires = CharacterCatalog.shared.gemWires
        let count = max(1, Int((Double(wires.count) * min(1, mark.gem)).rounded()))
        for wire in wires.prefix(count) {
            let (a, za) = at[wire[0]], (b, zb) = at[wire[1]]
            var path = Path(); path.move(to: a); path.addLine(to: b)
            context.stroke(path, with: .color(palette.acc.color(min(1, (0.34 + 0.1 * (za + zb)) * palette.boost))), lineWidth: 1)
        }
    }
    /// Keyboard browsing's accent outline round the selected crewmate's 44-point square, and the desktop's corner
    /// brackets round the crewmate whose summary is open (INF-1926), drawn with the frame they belong to.
    static func drawMarks(_ frame: PhoneSceneMotion.Frame, selection: String?, bracketed: (task: String, computer: String)?,
                          in context: inout ScenePen, palette: CharacterPainter.Palette) {
        guard selection != nil || bracketed != nil else { return }
        let glyphs = frame.glyphs.map { (id: $0.task.id, task: $0.task.id, computer: $0.group, point: $0.point, reach: $0.size / 2 + 4) }
        let marks = frame.marks.map { (id: $0.id, task: $0.task.id, computer: $0.computerID, point: $0.point, reach: CharacterCatalog.shared.program["rootMarkPx"]! + 4) }
        for target in glyphs + marks {
            let square = CGRect(x: target.point.x - 22, y: target.point.y - 22, width: 44, height: 44)
            if selection == target.id {
                context.stroke(Path(roundedRect: square, cornerRadius: PhoneTheme.controlRadius, style: .continuous),
                               with: .color(palette.accent), lineWidth: 1.5)
            }
            if let bracketed, bracketed.task == target.task, bracketed.computer == target.computer {
                context.stroke(PhoneCrewBrackets(reach: target.reach).path(in: square), with: .color(palette.muted), lineWidth: 1)
            }
        }
    }
    /// A fixed star's light: the crewmate's own, lifted toward white, as the desktop's starColor.
    private static func starColor(_ glyph: PhoneSceneMotion.Glyph, palette: CharacterPainter.Palette) -> CharacterPainter.RGB {
        let work = glyph.unknown ? 0 : glyph.work, wait = glyph.unknown ? 0 : glyph.wait
        return palette.acc.mix(palette.hot, max(work, wait * glyph.job)).mix(CharacterPainter.RGB(255, 244, 224), CharacterCatalog.shared.fixedStars.lift)
    }
    /// The hairline between two fixed stars (INF-3634), in the later star's light, leaving a gap round each solid.
    private static func starJoin(_ from: PhoneSceneMotion.Glyph, _ to: PhoneSceneMotion.Glyph, in context: inout ScenePen, palette: CharacterPainter.Palette) {
        let stars = CharacterCatalog.shared.fixedStars
        let dx = to.point.x - from.point.x, dy = to.point.y - from.point.y, length = hypot(dx, dy), gap = from.size * stars.joinGap
        guard length > gap * 2 else { return }
        let k = min(from.star, to.star) * min(from.alpha, to.alpha)
        guard k > 0.01 else { return }
        let path = Path {
            $0.move(to: CGPoint(x: from.point.x + dx / length * gap, y: from.point.y + dy / length * gap))
            $0.addLine(to: CGPoint(x: to.point.x - dx / length * gap, y: to.point.y - dy / length * gap))
        }
        context.stroke(path, with: .color(starColor(to, palette: palette).color(min(1, stars.joinLight * k * palette.boost))),
                       style: StrokeStyle(lineWidth: 1, lineCap: .round))
    }
    /// The glint of a fixed star (INF-3634), as the desktop's drawGlint: a glow one glyph across and four tapered rays,
    /// the long ones up and down, breathing with its twinkle, under the solid.
    private static func glint(_ glyph: PhoneSceneMotion.Glyph, at: CGPoint, in context: inout ScenePen, palette: CharacterPainter.Palette) {
        let on = glyph.star * glyph.alpha * glyph.unfold
        guard on > 0.01 else { return }
        let stars = CharacterCatalog.shared.fixedStars, tw = glyph.twinkle, color = starColor(glyph, palette: palette)
        let a = on * (stars.light + stars.twinkleLight * tw) * palette.boost
        let s = glyph.size, long = stars.rays * s * (1 + stars.twinkleLength * tw)
        context.fill(circle(at, s), with: .radialGradient(PenGradient(colors: [color.color(stars.glow * a), color.color(0)]), center: at, startRadius: 0, endRadius: s))
        let w = stars.rayWidth
        for (dx, dy, share) in [(0.0, -1.0, 1.0), (0, 1, 1), (-1, 0, stars.sideRay), (1, 0, stars.sideRay)] {
            let tip = CGPoint(x: at.x + dx * long * share, y: at.y + dy * long * share)
            let ray = PenGradient(stops: [.init(color: color.color(a), location: 0), .init(color: color.color(a * 0.5), location: 0.4),
                                          .init(color: color.color(0), location: 1)])
            let path = Path {
                $0.move(to: CGPoint(x: at.x - dy * w, y: at.y + dx * w))
                $0.addLine(to: tip)
                $0.addLine(to: CGPoint(x: at.x + dy * w, y: at.y - dx * w))
                $0.closeSubpath()
            }
            context.fill(path, with: .linearGradient(ray, startPoint: at, endPoint: tip))
        }
    }
    /// A warp rider's light trail (CharacterWarp.ride), in its own light lifted toward white, thinning and fading away from it.
    private static func streak(_ glyph: PhoneSceneMotion.Glyph, in context: inout ScenePen, palette: CharacterPainter.Palette) {
        let points = glyph.streak, segments = points.count - 1
        guard segments > 0, glyph.unfold > 0.01 else { return }
        let color = palette.acc.mix(palette.hot, glyph.unknown ? 0 : max(glyph.work, glyph.wait * glyph.job)).mix(CharacterPainter.RGB(255, 246, 230), 0.25)
        for i in 0..<segments {
            let fade = 1 - Double(i) / Double(segments)
            context.stroke(Path { $0.move(to: points[i]); $0.addLine(to: points[i + 1]) },
                           with: .color(color.color(min(1, 0.42 * fade * fade * glyph.alpha * glyph.unfold * palette.boost))),
                           style: StrokeStyle(lineWidth: max(0.6, glyph.size * 0.2 * fade), lineCap: .round))
        }
    }
    private static func draw(_ glyph: PhoneSceneMotion.Glyph, now: Double, still: Bool, focused: Bool, in context: inout ScenePen, palette: CharacterPainter.Palette) {
        let work = glyph.unknown ? 0 : glyph.work
        // A background wait banks to idle strength; its wires stay ember only for local work, ice cyan for checks (INF-1777).
        let waits = CharacterCatalog.shared.wait, wait = glyph.unknown ? 0 : glyph.wait
        // A supernova's flash and kick or a passing meteor light it toward white, as the desktop's flash does.
        let color = palette.acc.mix(palette.hot, max(work, wait * glyph.job)).mix(CharacterPainter.RGB(255, 246, 230), min(1, glyph.flash * 0.5))
        let beacon = CharacterCatalog.shared.captain
        let jitter = glyph.nudge * 3
        let at = CGPoint(x: glyph.point.x + CharacterSky.twinkle(now * 14) * jitter, y: glyph.point.y + CharacterSky.twinkle(now * 13) * jitter)
        glint(glyph, at: at, in: &context, palette: palette)
        // The beacon (INF-1543): the Waiting on you ring under a soft halo, breathing; a still frame holds mid light.
        let waiting = glyph.captain * glyph.alpha * glyph.unfold
        if waiting > 0.01 {
            let breath = still ? 0.5 : 0.5 - 0.5 * cos(2 * .pi * (now - glyph.captainSince) / (beacon["breathMs"]! / 1000))
            let haloR = glyph.size * beacon["haloReach"]!, haloA = beacon["halo"]! * (0.4 + 0.6 * breath) * waiting
            context.fill(circle(at, haloR), with: .radialGradient(PenGradient(colors: [palette.acc.color(haloA), palette.acc.color(0)]), center: at, startRadius: 0, endRadius: haloR))
            let ringR = glyph.size * beacon["ring"]! * (1 + beacon["swell"]! * (breath - 0.5))
            let light = (beacon["lo"]! + (beacon["hi"]! - beacon["lo"]!) * breath) * waiting * palette.boost
            context.stroke(circle(at, ringR), with: .color(palette.acc.color(min(1, light))), lineWidth: beacon["line"]!)
        }
        let spill = glyph.flicker * CharacterCatalog.shared.flicker["glowSpill"]!
        if work > 0 || spill > 0 {
            let halo = glyph.size * (0.95 + 0.2 * spill), alpha = (0.14 * work + 0.5 * spill) * glyph.alpha * glyph.unfold
            context.fill(circle(at, halo), with: .radialGradient(PenGradient(colors: [color.color(alpha), color.color(0)]), center: at, startRadius: 0, endRadius: halo))
        }
        if glyph.unfold < 1 { context.fill(circle(at, 2.8 * (1 - glyph.unfold)), with: .color(palette.acc.color(glyph.alpha))) }
        // The wait ring: dashed, never the beacon's full ring, with a brighter arc travelling round it; a still frame holds it whole.
        let ringK = wait * glyph.alpha * glyph.unfold
        if ringK > 0.01 && glyph.batch {
            let gate = CharacterCatalog.shared.batch
            let half = gate["arcDeg"]! * .pi / 360
            let turn = glyph.batchRunning && !still ? now * gate["turnRadPerS"]! : 0
            for center in [0.0, Double.pi] {
                var arc = Path()
                arc.addArc(center: at, radius: glyph.size * gate["ring"]!,
                           startAngle: .radians(center - half + turn), endAngle: .radians(center + half + turn), clockwise: false)
                context.stroke(arc, with: .color(palette.acc.color(min(1, gate["alpha"]! * ringK * palette.boost))),
                               style: StrokeStyle(lineWidth: gate["line"]!, lineCap: .round))
            }
        } else if ringK > 0.01 {
            // Ice cyan for checks outside, ember for local work it left running.
            let hue = palette.acc.mix(palette.hot, clamp01(glyph.unknown ? 0 : glyph.job))
            let ringR = glyph.size * waits["ring"]!, dash = 2 * .pi * ringR / waits["dashes"]!
            context.stroke(circle(at, ringR), with: .color(hue.color(min(1, (still ? 0.6 : 0.3) * ringK * palette.boost))),
                           style: StrokeStyle(lineWidth: 1, dash: [dash * waits["dashShare"]!, dash * (1 - waits["dashShare"]!)]))
            if !still {
                let arc = CharacterSky.path(20) { t in
                    let angle = now * waits["arcRate"]! + t * waits["arc"]!
                    return CGPoint(x: at.x + cos(angle) * ringR, y: at.y + sin(angle) * ringR)
                }
                context.stroke(arc, with: .color(hue.mix(CharacterPainter.RGB(255, 244, 224), 0.2).color(min(1, 0.9 * ringK))), style: StrokeStyle(lineWidth: 1.4, lineCap: .round))
            }
        }
        bird(glyph, at: at, now: now, still: still, focused: focused, in: &context, palette: palette)
    }

    /// The bird a crewmate is drawn as (crewmate.ts drawCrewBird): the first mate's own silhouette as a tiny solid, white on
    /// a dark stage and a contrasting ink on a light one, with its tier's solid turning in the open wing. Working warms it and
    /// lifts the wing, tips it and raises it a little on each beat of the 900 ms tick (CharacterBird.lift), each crewmate on
    /// its own phase; a banked wait takes its hue from the wait it is in. A still frame holds the bird at rest.
    private static func bird(_ glyph: PhoneSceneMotion.Glyph, at: CGPoint, now: Double, still: Bool, focused: Bool, in context: inout ScenePen, palette: CharacterPainter.Palette) {
        typealias RGB = CharacterPainter.RGB
        let catalog = CharacterCatalog.shared, art = CharacterBird.art
        let solid = catalog.solids[glyph.task.tier ?? "low"] ?? catalog.solids["low"]!
        let u = glyph.unfold, k = glyph.size * 0.42 * u / art.radius
        guard k > 0.0005 else { return }
        let onLight = (palette.bg.r + palette.bg.g + palette.bg.b) / 3 > 128
        let plain = onLight ? RGB(34, 71, 97) : RGB(255, 255, 255), hot = onLight ? RGB(165, 80, 19) : palette.hot
        let whiteHot = RGB(255, 244, 224)
        let work = glyph.unknown ? 0 : glyph.work, wait = glyph.unknown ? 0 : glyph.wait
        let seed = PhoneFixedStars.seed(glyph.task.id)
        let lift = still ? 0 : CharacterBird.lift(work: work, seed: seed, nowMs: now * 1000)
        // The bird warms with work, is ember for a local job's wait and ice cyan for checks; waiting on the captain keeps
        // the plain ink under its beacon ring.
        // Both shares are the dashed ring's own eased blends, so a check that becomes a local job blends rather than switches.
        let share = min(1, wait)
        let base = plain.mix(hot, work).mix(plain.mix(palette.acc.mix(hot, clamp01(glyph.unknown ? 0 : glyph.job)), share), share)
        let flicker = glyph.flicker, spill = flicker * catalog.flicker["glowSpill"]!
        let color = base.mix(whiteHot, min(1, glyph.flash * 0.5 + spill * 0.4))
        let seedOffset = Int(floor(seed * 8))
        let waver = flicker > 0 ? flicker * CharacterFlicker.wire(seedOffset, now * 1000) : 0
        let shown = glyph.alpha * (0.4 + 0.6 * u)
        let rest = 0.92
        let tip = 0.117 * lift, rise = 39 * lift, cosTip = cos(tip), sinTip = sin(tip)
        func place(_ x: Double, _ y: Double) -> CGPoint {
            var qx = x - art.center.x, qy = y - art.center.y
            if lift > 0 { (qx, qy) = (qx * cosTip - qy * sinTip, qx * sinTip + qy * cosTip - rise) }
            return CGPoint(x: at.x + qx * k, y: at.y + qy * k)
        }
        // The outline's triangles; the open wing's points ride the lift while the outline's stay.
        let silhouette = CharacterBird.silhouette(lift: lift)
        var points = [CGPoint](repeating: .zero, count: silhouette.points.count)
        for i in 0..<silhouette.holeStart { points[i] = place(silhouette.points[i].x, silhouette.points[i].y) }
        for (i, anchor) in CharacterBird.contours.hole.enumerated() {
            let moved = CharacterBird.crewWing(anchor.x, anchor.y, lift)
            points[silhouette.holeStart + i] = place(moved.x, moved.y)
        }
        var body = Path()
        for t in stride(from: 0, to: silhouette.triangles.count, by: 3) {
            body.move(to: points[silhouette.triangles[t]])
            body.addLine(to: points[silhouette.triangles[t + 1]]); body.addLine(to: points[silhouette.triangles[t + 2]])
            body.closeSubpath()
        }
        context.fill(body, with: .color(color.color(min(1, rest + (1 - rest) * work + 0.45 * waver) * shown)))
        // The edge the wing lifts is lit, brighter as it rises.
        if lift > 0.02 {
            func wing(_ x: Double, _ y: Double) -> CGPoint { let m = CharacterBird.crewWing(x, y, lift); return place(m.x, m.y) }
            var edge = Path()
            edge.move(to: wing(479, 237)); edge.addQuadCurve(to: wing(610, 234), control: wing(552, 249))
            context.stroke(edge, with: .color((onLight ? RGB(237, 145, 40) : RGB(255, 249, 216)).color(min(1, lift) * glyph.alpha)),
                           style: StrokeStyle(lineWidth: 14 * k, lineCap: .round))
        }
        // The tier's solid, turning in the opening and carried with the wing. Its wires keep a pixel width at any size.
        let opening = CharacterBird.crewWing(art.wingCenter.x, art.wingCenter.y, lift), r = art.wingSolid * (0.4 + 0.6 * u) * (focused ? 1.9 : 1)
        let (ca, sa, cb, sb) = (cos(glyph.spin), sin(glyph.spin), cos(glyph.spin * 0.6), sin(glyph.spin * 0.6))
        let turned: [(CGPoint, Double)] = solid.v.map { v in
            let x1 = v[0] * ca - v[2] * sa, z1 = v[0] * sa + v[2] * ca
            let y1 = v[1] * cb - z1 * sb, z2 = v[1] * sb + z1 * cb
            let depth = 3 / (3 - z2)
            return (place(opening.x + x1 * depth * r, opening.y + y1 * depth * r), depth)
        }
        // Inside the opening the wires are the stage's ink, so they read against the empty wing.
        let wire = onLight ? plain : base.mix(whiteHot, 0.2)
        let width = 0.8 * solid.ink[1] * (focused ? 1.4 : 1)
        for (index, edge) in solid.e.enumerated() {
            let a = turned[edge[0]], b = turned[edge[1]]
            // Resting wires keep headroom below full light so a flicker has somewhere to rise to.
            var alpha = max(0.35, min(focused ? 0.9 : 0.62, 0.35 + ((a.1 + b.1) / 2 - 0.85) * 0.9)) * solid.ink[0]
            var ink = wire
            if flicker > 0 {
                let w = flicker * CharacterFlicker.wire(index + seedOffset, now * 1000)
                ink = wire.mix(whiteHot, min(1, w * 0.7)); alpha *= 1 + 0.9 * w
            }
            context.stroke(Path { $0.move(to: a.0); $0.addLine(to: b.0) }, with: .color(ink.color(min(1, alpha) * shown)),
                           style: StrokeStyle(lineWidth: width, lineCap: .round))
        }
        for index in 0..<(solid.nodes ?? turned.count) {
            context.fill(circle(turned[index].0, max(0.85, 4.2 * solid.ink[2] * k)), with: .color(wire.color(min(1, shown))))
        }
    }
}
