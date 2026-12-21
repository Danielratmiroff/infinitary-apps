package com.getinfinitary.app.scene

import com.getinfinitary.app.scene.CharacterPainter.RGB
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.floor
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.sin

/**
 * Glasswing, the first mate drawn as the little bird of the supplied picture, and the silhouette the crew birds wear
 * (glasswing.ts, crew/crewmate.ts). The art arrives generated (`CharacterCatalog.glasswing`); this owns its poses and its
 * painter. No eyes, feet or fill on the main bird: a dotted outline, a sparse mesh, an open crescent wing and a wake of
 * flecks and wisps.
 *
 * The pen has no clip, so the mesh the desktop clips to the outline is kept inside it by drawing only the points and
 * threads whose ends lie inside the outline. It fills only one polygon at a time, so the crew bird's body, an outline with
 * the wing's opening cut out, is one polygon joined through the opening by a seam that encloses nothing.
 */
object Glasswing {
    private val art get() = CharacterCatalog.shared.glasswing

    /** What the painter takes of the pose each frame; the numbers glasswing.ts's `BirdPose` carries. */
    data class Pose(val time: Double, val wing: Double, val ty: Double, val theta: Double, val sy: Double, val lit: Double, val work: Double)

    val listenSettleS get() = art.listenSettleS

    fun smooth(a: Double, b: Double, t: Double): Double {
        val x = clamp01((t - a) / (b - a))
        return x * x * (3 - 2 * x)
    }

    fun bell(a: Double, b: Double, t: Double): Double = sin(PI * clamp01((t - a) / (b - a))).pow(2)

    /**
     * The bird's pose from the machine's facts: `listen` the 0..1 settle toward the listening tilt, `work` the 0..1
     * working posture, `hello` the seconds into a hello or null. Heat never moves the bird.
     */
    fun pose(time: Double, listen: Double, work: Double, hello: Double?, lit: Double, gazeX: Double, gazeY: Double, clock: Double): Pose {
        val breath = sin(time * PI * 2 / 4.8)
        val rest = 1 - listen
        var wing = breath * 0.11
        var ty = -4 * breath + gazeY * 2.4 * rest
        var theta = 0.014 * breath + 0.066 * listen + gazeX * 0.035 * rest
        var sy = 1 + 0.011 * breath
        if (work > 0) {
            wing += work * (0.54 + 0.35 * sin(clock * 4.4))
            ty += work * (4 * sin(clock * 4.4) - 9)
            theta += 0.025 * work * sin(clock * 2.2)
        }
        if (hello != null) {
            val jump = bell(0.17, 1.05, hello); val bow = bell(0.95, 1.89, hello)
            ty += -49 * jump + 14 * bow
            theta += 0.102 * jump - 0.18 * bow
            wing += jump * 1.26 - 0.26 * bow
            sy -= 0.07 * bow
        }
        return Pose(time, wing, ty, theta, sy, lit, work)
    }

    /** How the wing is carried: a shear and a lift of the opening against the body, by the wing's amount. */
    private fun wingX(x: Double, y: Double, wing: Double) = x + wing * (y - 232) * 0.08
    private fun wingY(x: Double, y: Double, wing: Double) = y - wing * (0.18 + 0.82 * (x - 458) / 190) * 23

    /** Art units to the pen's points: the stage's own scale, then the pose's rise, tilt and squash about the body's centre. */
    private class Frame(val cx: Double, val cy: Double, val z: Double, ty: Double, theta: Double, private val sy: Double) {
        private val c0 = CharacterCatalog.shared.glasswing.center[0]
        private val c1 = CharacterCatalog.shared.glasswing.center[1]
        private val cosT = cos(theta); private val sinT = sin(theta)
        private val rise = ty

        fun wakeAt(x: Double, y: Double) = Pt(cx + z * (x - c0), cy + z * (y - c1))

        fun bodyAt(x: Double, y: Double): Pt {
            val vx = x - c0; val vy = (y - c1) * sy
            return Pt(cx + z * (vx * cosT - vy * sinT), cy + z * (vx * sinT + vy * cosT + rise))
        }
    }

    private fun solid(c: RGB, a: Double) = Shading.Color(c.color(a))
    private fun haze(pen: ScenePen, at: Pt, r: Double, c: RGB, a: Double) {
        if (a <= 0) return
        pen.fill(circlePath(at.x, at.y, r), Shading.Radial(PenGradient.colors(c.color(a), c.color(0.0)), at, 0.0, r))
    }

    private fun dot(pen: ScenePen, at: Pt, r: Double, c: RGB, a: Double) = pen.fill(circlePath(at.x, at.y, r), solid(c, a))

    private fun spark(pen: ScenePen, at: Pt, r: Double, c: RGB, a: Double) {
        haze(pen, at, r * 2.6, c, 0.63 * a)
        val path = PenPath()
        for (i in 0 until 8) {
            val b = PI * i / 4; val l = if (i % 2 == 1) r * 0.23 else r
            val p = Pt(at.x + cos(b) * l, at.y + sin(b) * l)
            if (i == 0) path.moveTo(p) else path.lineTo(p)
        }
        pen.fill(path.close(), solid(c, a))
    }

    /** `ring` holds x, y pairs in art units; whether (x, y) lies inside the outline and outside the wing's opening. */
    private fun inside(x: Double, y: Double, shell: DoubleArray, wingHole: DoubleArray): Boolean {
        var odd = false
        for (ring in arrayOf(shell, wingHole)) {
            val n = ring.size / 2
            var j = n - 1
            for (i in 0 until n) {
                val yi = ring[i * 2 + 1]; val yj = ring[j * 2 + 1]
                if ((yi > y) != (yj > y) && x < (ring[j * 2] - ring[i * 2]) * (y - yi) / (yj - yi) + ring[i * 2]) odd = !odd
                j = i
            }
        }
        return odd
    }

    /** The bird's body: the mesh inside the outline, the dotted outline and the lights that travel it while working. */
    private fun body(pen: ScenePen, map: Frame, pose: Pose, ink: RGB, z: Double, clock: Double) {
        val a = art
        val sw = pose.wing; val t = pose.time
        val compact = z < 0.46
        val shell = a.shell
        val hole = if (sw != 0.0) DoubleArray(a.hole.size).also { out ->
            for (i in 0 until a.hole.size / 2) {
                out[i * 2] = wingX(a.hole[i * 2], a.hole[i * 2 + 1], sw); out[i * 2 + 1] = wingY(a.hole[i * 2], a.hole[i * 2 + 1], sw)
            }
        } else a.hole
        val rings = arrayOf(shell, hole)
        val count = a.stars.size / 3
        val lx = DoubleArray(count); val ly = DoubleArray(count); val inner = BooleanArray(count)
        for (i in 0 until count) {
            val x = a.stars[i * 3]; val y = a.stars[i * 3 + 1]
            lx[i] = x + (sin(t * 0.84 + i * 3) - sin(i * 3.0)) * 2.5
            ly[i] = y + (cos(t * 0.73 + i * 3) - cos(i * 3.0)) * 2.8 -
                sw * clamp01((y - 162) / 72) * clamp01((259 - y) / 23) * 17 * clamp01((x - 459) / 165)
            inner[i] = inside(lx[i], ly[i], shell, hole)
        }
        val width = max(0.56, 0.33 / z) * z
        val stroke = { w: Double -> StrokeStyle(lineWidth = w, lineCap = LineCap.ROUND, lineJoin = LineJoin.ROUND) }
        val mesh = PenPath()
        for (k in 0 until a.threads.size / 2) {
            val i = a.threads[k * 2]; val j = a.threads[k * 2 + 1]
            if (!inner[i] || !inner[j]) continue
            mesh.moveTo(map.bodyAt(lx[i], ly[i])); mesh.lineTo(map.bodyAt(lx[j], ly[j]))
        }
        pen.stroke(mesh, solid(ink, 0.235), stroke(width))
        if (z > 0.27) {
            val fan = PenPath()
            for (f in 0 until a.facets.size / 4) {
                val i = a.facets[f * 4]; val n = a.facets[f * 4 + 1]; val j = a.facets[f * 4 + 2]; val b = a.facets[f * 4 + 3]
                val ring = rings[n]; val size = ring.size / 2
                var m = -b
                while (m <= b) {
                    val index = ((j + m) % size + size) % size
                    val qx = ring[index * 2]; val qy = ring[index * 2 + 1]
                    if (hypot(lx[i] - qx, ly[i] - qy) < 24) {
                        fan.moveTo(map.bodyAt(lx[i], ly[i])); fan.lineTo(map.bodyAt(qx, qy))
                    }
                    m += if (compact) 5 else 2
                }
            }
            pen.stroke(fan, solid(ink, 0.116), stroke(width * 0.87))
        }
        for (i in 0 until count) {
            if (!inner[i] || (compact && i % 2 == 1)) continue
            val r = a.stars[i * 3 + 2]
            val level = ((r - 0.4) * 3.9).toInt().coerceIn(0, 3)
            dot(pen, map.bodyAt(lx[i], ly[i]), max(r * 0.95, 0.57 / z) * z, ink, 0.5 + 0.18 * level)
        }
        val outline = PenPath()
        for (ring in rings) {
            val size = ring.size / 2
            for (i in 0 until size) {
                val p = map.bodyAt(ring[i * 2], ring[i * 2 + 1])
                if (i == 0) outline.moveTo(p) else outline.lineTo(p)
            }
            outline.close()
        }
        pen.stroke(outline, solid(ink, 0.4 + 0.23 * clamp01((0.9 - z) * 2)), stroke(max(0.68, 0.46 / z) * z))

        val skip = if (z < 0.24) 5 else if (z < 0.39) 3 else if (z < 0.68) 2 else 1
        for ((n, group) in a.beads.withIndex()) {
            val total = group.size / 5
            var i = 0
            while (i < total) {
                var x = group[i * 5]; var y = group[i * 5 + 1]
                if (n == 1 && sw != 0.0) { val wx = wingX(x, y, sw); y = wingY(x, y, sw); x = wx }
                val b = group[i * 5 + 4] * 0.895 + i
                x += (sin(b + t * 1.5) - sin(b)) * 0.61
                y += (cos(b + t * 2) - cos(b)) * 0.69
                val band = group[i * 5 + 3].toInt()
                dot(
                    pen, map.bodyAt(x, y), max(0.48 / z, group[i * 5 + 2]) * (0.9 + 0.1 * cos(t * 2 + b)) * z, ink,
                    (0.49 + 0.094 * band) * (1 + 0.12 * pose.lit),
                )
                i += skip
            }
        }
        if (pose.work > 0.01) {
            val bright = ink.mix(RGB(255.0, 244.0, 216.0), 0.55)
            for (i in 0 until 7) {
                val u = i / 7.0 + clock * 0.18
                val j = (floor((u - floor(u)) * (shell.size / 2))).toInt()
                val at = map.bodyAt(shell[j * 2], shell[j * 2 + 1])
                haze(pen, at, 27 * z, ink, 0.5 * pose.work)
                spark(pen, at, 5 * z, bright, pose.work)
            }
        }
    }

    /** The wake: flecks and small curved wisps drifting away to the left, under the body; `edge` is the art x at the canvas's left. */
    private fun wake(pen: ScenePen, map: Frame, t: Double, ink: RGB, z: Double, edge: Double) {
        val cloud = art.cloud
        val alphas = doubleArrayOf(0.53, 0.61, 0.72, 0.82)
        for (m in 0 until cloud.size / 7) {
            val x = cloud[m * 7]; val y = cloud[m * 7 + 1]; val b = cloud[m * 7 + 2]; val r = cloud[m * 7 + 3]
            val n = cloud[m * 7 + 4].toInt(); val g = cloud[m * 7 + 5].toInt(); val u = cloud[m * 7 + 6]
            if (z < 0.4 && u > 0.58) continue
            val v = 1 - (cos(b) - cos(b + t * 0.8)) * 0.2
            var px = x - (9 + u * 19) * t
            val py = y + (sin(t * 1.6 + b) - sin(b)) * (2 + u * 8)
            if (px < -70) px += 550
            var f = if (x > 500) 1.0 else clamp01((480 - px) / 58) * clamp01((px + 69) / 50)
            f *= smooth(edge, edge + 96, px)
            if (f <= 0) continue
            val theta = b * 0.38 - 1.4 + sin(t * 0.71 + b) * 0.35
            for (k in 0 until n) {
                val offset = k - (n - 1) * 0.5
                val p = offset * (1.4 + 0.73 * (1 - u)); val q = (0.1 + 0.32 * u) * offset * offset
                dot(
                    pen, map.wakeAt(px + sin(theta) * p - cos(theta) * q, py + cos(theta) * p + sin(theta) * q),
                    r * (if (n > 1) 0.92 else 1.0) * v * f * max(1.0, 0.38 / z) * z, ink, alphas[g],
                )
            }
        }
    }

    /** Which of the first mate to draw: the home screen widget tints the wake and the bird in two colours. */
    enum class Part { ALL, WAKE, BODY }

    /** Pixels, or points here, per art unit for a square of `size`. */
    fun scale(size: Double): Double = size / art.stageUnits * (art.stageRadius / art.radius)

    /**
     * The first mate centred on (`cx`, `cy`) in a square of `size`: the wake, a warm light behind, then the bird. `alpha`
     * is how much of the bird shows; the rest is the tesseract's effects taking over. `ink` is white on a dark stage and a
     * contrasting ink on a light one, `warm` the ink under heat.
     */
    fun paint(
        pen: ScenePen, cx: Double, cy: Double, size: Double, pose: Pose, ink: RGB, warm: RGB, light: Boolean, heat: Double, alpha: Double, clock: Double,
        part: Part = Part.ALL,
    ) {
        if (alpha <= 0.003) return
        val z = scale(size)
        val tint = ink.mix(warm, clamp01(heat))
        val layer = pen.copy()
        layer.opacity *= alpha
        val map = Frame(cx, cy, z, pose.ty, pose.theta, pose.sy)
        if (part != Part.BODY) wake(layer, map, pose.time, tint, z, art.center[0] - cx / z)
        if (part == Part.WAKE) return
        val glow = clamp01(max(pose.work * 0.6, heat)) * 0.1 + pose.lit * 0.08
        haze(layer, map.bodyAt(546.0, 211.0), 247 * z, if (light) warm else tint, glow)
        body(layer, map, pose, tint, z, clock)
    }

    // The crew birds

    /** The wing's lift at `ms` for a crewmate working at `work` on `seed`: eased up and back over the beat's first share. */
    fun wingLift(work: Double, seed: Double, ms: Double): Double {
        if (work <= 0.05) return 0.0
        val beat = CharacterCatalog.shared.crewBeat
        val cycle = ms / beat["periodMs"]!! + seed
        val phase = cycle - floor(cycle)
        val share = beat["share"]!!
        if (phase >= share) return 0.0
        return sin(phase / share * PI).pow(2) * min(1.0, work)
    }

    private const val CREW_RADIUS = 0.42
    private const val CREW_RISE = 39.0
    private const val CREW_TIP = 0.117
    private const val CREW_REST = 0.92
    private const val CREW_WIRE = 0.8
    private const val CREW_TICK = 14.0
    private val INK = RGB(255.0, 255.0, 255.0)
    private val INK_LIGHT = RGB(34.0, 71.0, 97.0)
    private val HOT_LIGHT = RGB(165.0, 80.0, 19.0)
    private val WHITE_HOT = RGB(255.0, 244.0, 224.0)

    /**
     * One crewmate as the little bird (crewmate.ts, drawCrewBird): a solid silhouette with its tier's solid turning in the
     * open wing. `lift` is the wing's lift on this beat, 0..1, which lifts the wing, tips the bird and raises it a little.
     */
    fun crewBird(
        pen: ScenePen, glyph: SceneGlyph, at: Pt, lift: Double, seed: Double, now: Double, shape: CharacterCatalog.Solid, palette: CharacterPainter.Palette,
    ) {
        val u = glyph.unfold; val s = glyph.size
        val bg = palette.bg
        val onLight = (bg.r + bg.g + bg.b) / 3 > 128
        val plain = if (onLight) INK_LIGHT else INK
        val hot = if (onLight) HOT_LIGHT else palette.hot
        val work = if (glyph.unknown) 0.0 else glyph.work; val wait = if (glyph.unknown) 0.0 else glyph.wait
        val waiting = wait > 0.5
        val base = if (waiting) plain.mix(if (glyph.job > 0.5) hot else palette.acc, min(1.0, wait)) else plain.mix(hot, work)
        val flick = glyph.flicker
        val spill = flick * CharacterCatalog.shared.flicker["glowSpill"]!!
        val color = base.mix(WHITE_HOT, min(1.0, glyph.flash * 0.5 + spill * 0.4))
        val seedOff = floor(seed * 8).toInt()
        val waver = if (flick > 0) flick * CharacterFlicker.wire(seedOff, now * 1000) else 0.0
        val fade = glyph.alpha * (0.4 + 0.6 * u)
        val k = s * CREW_RADIUS * u / art.radius
        if (k <= 0.0005) return
        val c0 = art.center[0]; val c1 = art.center[1]
        val cosT = cos(CREW_TIP * lift); val sinT = sin(CREW_TIP * lift)
        val rise = -CREW_RISE * lift
        fun place(x: Double, y: Double): Pt {
            val vx = x - c0; val vy = y - c1
            return Pt(at.x + k * (vx * cosT - vy * sinT), at.y + k * (vx * sinT + vy * cosT + rise))
        }
        // The wing's lift carries the opening's contour: a shear and a rise of everything inside it.
        fun wingMap(x: Double, y: Double): Pt = if (lift > 0) Pt(x, -0.12 * lift * x + (1 + 0.18 * lift) * y - 28 * lift) else Pt(x, y)

        val bodyPen = pen.copy()
        bodyPen.opacity *= min(1.0, CREW_REST + (1 - CREW_REST) * work + 0.45 * waver) * fade
        val shell = ArrayList<Pt>(); val hole = ArrayList<Pt>()
        for (i in 0 until art.shell.size / 2 step 3) shell += place(art.shell[i * 2], art.shell[i * 2 + 1])
        for (i in 0 until art.hole.size / 2 step 3) {
            val w = wingMap(art.hole[i * 2], art.hole[i * 2 + 1]); hole += place(w.x, w.y)
        }
        bodyPen.fill(keyhole(shell, hole), solid(color, 1.0))
        // The edge the wing lifts is lit, brighter as it rises.
        if (lift > 0.02) {
            val p0 = wingMap(479.0, 237.0); val p1 = wingMap(552.0, 249.0); val p2 = wingMap(610.0, 234.0)
            val edge = pen.copy()
            edge.opacity *= min(1.0, lift) * glyph.alpha
            edge.stroke(
                PenPath().moveTo(place(p0.x, p0.y)).quadTo(place(p2.x, p2.y), place(p1.x, p1.y)),
                solid(if (onLight) RGB(237.0, 145.0, 40.0) else RGB(255.0, 249.0, 216.0), 1.0),
                StrokeStyle(lineWidth = CREW_TICK * k, lineCap = LineCap.ROUND),
            )
        }

        // The tier's solid, carried with the wing. Its wires keep a pixel width at any size so a fleet's small birds show the shape.
        val (inkAlpha, inkLine, inkNode) = shape.ink
        val centre = wingMap(art.wingCenter[0], art.wingCenter[1])
        val r = art.wingSolid * (0.4 + 0.6 * u)
        val ca = cos(glyph.spin); val sa = sin(glyph.spin); val cb = cos(glyph.spin * 0.6); val sb = sin(glyph.spin * 0.6)
        val depths = DoubleArray(shape.v.size)
        val points = shape.v.mapIndexed { index, v ->
            val x1 = v[0] * ca - v[2] * sa; val z1 = v[0] * sa + v[2] * ca
            val y1 = v[1] * cb - z1 * sb; val z2 = v[1] * sb + z1 * cb
            val d = 3 / (3 - z2)
            depths[index] = d
            place(centre.x + x1 * d * r, centre.y + y1 * d * r)
        }
        // Inside the opening the wires are the stage's ink, so they read against the empty wing.
        val wire = if (onLight) plain else base.mix(WHITE_HOT, 0.2)
        val wires = pen.copy()
        for ((index, edge) in shape.e.withIndex()) {
            var alpha = max(0.35, min(0.62, 0.35 + ((depths[edge[0]] + depths[edge[1]]) / 2 - 0.85) * 0.9)) * inkAlpha
            var tint = wire
            if (flick > 0) {
                val w = flick * CharacterFlicker.wire(index + seedOff, now * 1000)
                tint = wire.mix(WHITE_HOT, min(1.0, w * 0.7))
                alpha *= 1 + 0.9 * w
            }
            wires.opacity = pen.opacity * min(1.0, alpha) * fade
            wires.stroke(PenPath.line(points[edge[0]], points[edge[1]]), solid(tint, 1.0), StrokeStyle(lineWidth = CREW_WIRE * inkLine, lineCap = LineCap.ROUND))
        }
        wires.opacity = pen.opacity * min(1.0, fade)
        for (index in 0 until (shape.nodes ?: points.size)) {
            wires.fill(circlePath(points[index].x, points[index].y, max(0.85, 4.2 * inkNode * k)), solid(wire, 1.0))
        }
    }

    /**
     * The outline with the opening cut out, as one polygon: the outline from its point nearest the opening, a seam to the
     * opening's first point, the opening wound against the outline, and back along the same seam, which encloses nothing.
     */
    internal fun keyhole(shell: List<Pt>, hole: List<Pt>): PenPath {
        val path = PenPath()
        if (shell.size < 3) return path
        if (hole.size < 3) return path.addLines(shell).close()
        fun area(ring: List<Pt>): Double {
            var sum = 0.0
            for (i in ring.indices) { val a = ring[i]; val b = ring[(i + 1) % ring.size]; sum += a.x * b.y - b.x * a.y }
            return sum
        }
        val opening = if (area(hole) * area(shell) > 0) hole.reversed() else hole
        var seam = 0; var best = Double.MAX_VALUE
        for ((i, p) in shell.withIndex()) {
            val d = abs(p.x - opening[0].x) + abs(p.y - opening[0].y)
            if (d < best) { best = d; seam = i }
        }
        path.moveTo(shell[seam])
        for (i in 1 until shell.size) path.lineTo(shell[(seam + i) % shell.size])
        path.lineTo(shell[seam])
        for (p in opening) path.lineTo(p)
        path.lineTo(opening[0])
        return path.close()
    }
}
