package com.getinfinitary.app.scene

import com.getinfinitary.app.scene.CharacterPainter.RGB
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.atan2
import kotlin.math.ceil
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
 * The pen has no clip, so the mesh the desktop clips to the outline is clipped here: each thread and facet line is cut
 * where it crosses the outline or the wing's opening, and only the pieces inside are drawn. It fills only convex
 * polygons, so the crew bird's body, an outline with the wing's opening cut out, is drawn as triangles.
 */
object Glasswing {
    private val art get() = CharacterCatalog.shared.glasswing

    /** What the painter takes of the pose each frame; the numbers glasswing.ts's `BirdPose` carries. */
    data class Pose(
        val time: Double, val wing: Double, val ty: Double, val theta: Double, val sy: Double, val lit: Double, val work: Double,
        /** The token flicker's strength: the mesh threads and beads waver white-hot on their own phases. */
        val flick: Double = 0.0,
    )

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
    fun pose(
        time: Double, listen: Double, work: Double, hello: Double?, lit: Double, gazeX: Double, gazeY: Double, clock: Double, flick: Double = 0.0,
    ): Pose {
        // Work motion ends by the listening deadline: what is left of the working posture fades with the 350 ms settle, so
        // the clock-driven lift and travelling lights never ride into listening.
        val work = work * (1 - listen)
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
        return Pose(time, wing, ty, theta, sy, lit, work, flick)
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
        // The eight-point star is concave, which the pen's half-plane shader cannot fill as one path: each of its four
        // points is a convex kite from the centre, filled on its own.
        fun corner(i: Int): Pt {
            val b = PI * (i % 8) / 4; val l = if (i % 2 == 1) r * 0.23 else r
            return Pt(at.x + cos(b) * l, at.y + sin(b) * l)
        }
        for (tip in 0 until 8 step 2) {
            val kite = PenPath()
            kite.moveTo(at); kite.lineTo(corner(tip + 7)); kite.lineTo(corner(tip)); kite.lineTo(corner(tip + 1))
            pen.fill(kite.close(), solid(c, a))
        }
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

    /**
     * The outline's and the opening's edges binned in a grid, so a short line asks only the few edges near it. A line's
     * crossings toggle inside and outside, which cuts it to the part inside the outline and outside the opening, as the
     * desktop's even-odd clip does.
     */
    internal class Clipper(rings: Array<DoubleArray>) {
        private val edges: DoubleArray
        private val x0: Double; private val y0: Double; private val cols: Int; private val rows: Int
        private val starts: IntArray; private val items: IntArray
        private val seen: IntArray
        private var stamp = 0
        private var crossings = DoubleArray(32)

        init {
            var count = 0
            for (ring in rings) count += ring.size / 2
            edges = DoubleArray(count * 4)
            var e = 0
            var minX = Double.MAX_VALUE; var minY = Double.MAX_VALUE; var maxX = -Double.MAX_VALUE; var maxY = -Double.MAX_VALUE
            for (ring in rings) {
                val n = ring.size / 2
                for (i in 0 until n) {
                    val j = (i + 1) % n
                    edges[e * 4] = ring[i * 2]; edges[e * 4 + 1] = ring[i * 2 + 1]; edges[e * 4 + 2] = ring[j * 2]; edges[e * 4 + 3] = ring[j * 2 + 1]
                    minX = min(minX, ring[i * 2]); maxX = max(maxX, ring[i * 2]); minY = min(minY, ring[i * 2 + 1]); maxY = max(maxY, ring[i * 2 + 1])
                    e++
                }
            }
            x0 = minX; y0 = minY
            cols = max(1, ((maxX - minX) / CELL).toInt() + 1); rows = max(1, ((maxY - minY) / CELL).toInt() + 1)
            val counts = IntArray(cols * rows + 1)
            for (k in 0 until count) forCells(k) { counts[it + 1]++ }
            for (c in 0 until cols * rows) counts[c + 1] += counts[c]
            starts = counts.copyOf()
            items = IntArray(counts[cols * rows])
            val fill = counts.copyOf()
            for (k in 0 until count) forCells(k) { items[fill[it]++] = k }
            seen = IntArray(count)
        }

        private inline fun forCells(edge: Int, body: (Int) -> Unit) {
            cellsOf(edges[edge * 4], edges[edge * 4 + 1], edges[edge * 4 + 2], edges[edge * 4 + 3], body)
        }

        private inline fun cellsOf(ax: Double, ay: Double, bx: Double, by: Double, body: (Int) -> Unit) {
            val c0 = ((min(ax, bx) - x0) / CELL).toInt().coerceIn(0, cols - 1); val c1 = ((max(ax, bx) - x0) / CELL).toInt().coerceIn(0, cols - 1)
            val r0 = ((min(ay, by) - y0) / CELL).toInt().coerceIn(0, rows - 1); val r1 = ((max(ay, by) - y0) / CELL).toInt().coerceIn(0, rows - 1)
            for (r in r0..r1) for (c in c0..c1) body(r * cols + c)
        }

        /**
         * The line from (ax, ay) to (bx, by) cut to the pieces inside, given whether its start is. `emit` takes each piece's
         * two ends in art units.
         */
        fun clip(ax: Double, ay: Double, bx: Double, by: Double, startInside: Boolean, emit: (Double, Double, Double, Double) -> Unit) {
            var n = 0
            stamp++
            val dx = bx - ax; val dy = by - ay
            cellsOf(ax, ay, bx, by) { cell ->
                for (k in starts[cell] until starts[cell + 1]) {
                    val edge = items[k]
                    if (seen[edge] == stamp) continue
                    seen[edge] = stamp
                    val qx = edges[edge * 4]; val qy = edges[edge * 4 + 1]; val ex = edges[edge * 4 + 2] - qx; val ey = edges[edge * 4 + 3] - qy
                    val denom = dx * ey - dy * ex
                    if (abs(denom) < 1e-12) continue
                    val t = ((qx - ax) * ey - (qy - ay) * ex) / denom
                    val u = ((qx - ax) * dy - (qy - ay) * dx) / denom
                    // Half-open along the edge so a crossing at a shared vertex counts once, and not at the line's own ends,
                    // where a facet line meets the outline it was drawn to.
                    if (u < 0 || u >= 1 || t <= END || t >= 1 - END) continue
                    if (n == crossings.size) crossings = crossings.copyOf(n * 2)
                    var m = n++
                    while (m > 0 && crossings[m - 1] > t) { crossings[m] = crossings[m - 1]; m-- }
                    crossings[m] = t
                }
            }
            var inside = startInside; var from = 0.0
            for (k in 0..n) {
                val to = if (k == n) 1.0 else crossings[k]
                if (inside && to > from) emit(ax + dx * from, ay + dy * from, ax + dx * to, ay + dy * to)
                inside = !inside; from = to
            }
        }

        companion object {
            private const val CELL = 16.0
            private const val END = 1e-6
        }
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
        val clipper = Clipper(rings)
        val nowMs = clock * 1000
        // The token flicker lifts the mesh and the beads toward white-hot, each group on its own phase.
        fun hot(group: Int): Pair<RGB, Double> {
            if (pose.flick <= 0) return ink to 1.0
            val w = pose.flick * CharacterFlicker.wire(group, nowMs)
            return ink.mix(RGB(255.0, 244.0, 216.0), min(1.0, w * 0.7)) to 1 + 0.9 * w
        }
        val meshes = Array(3) { PenPath() }
        for (k in 0 until a.threads.size / 2) {
            val i = a.threads[k * 2]; val j = a.threads[k * 2 + 1]
            val mesh = meshes[k % 3]
            clipper.clip(lx[i], ly[i], lx[j], ly[j], inner[i]) { x1, y1, x2, y2 -> mesh.moveTo(map.bodyAt(x1, y1)); mesh.lineTo(map.bodyAt(x2, y2)) }
        }
        for ((group, mesh) in meshes.withIndex()) {
            val (tint, boost) = hot(group)
            pen.stroke(mesh, solid(tint, min(1.0, 0.235 * boost)), stroke(width))
        }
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
                        clipper.clip(lx[i], ly[i], qx, qy, inner[i]) { x1, y1, x2, y2 -> fan.moveTo(map.bodyAt(x1, y1)); fan.lineTo(map.bodyAt(x2, y2)) }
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

        val beadInk = Array(6) { hot(3 + it) }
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
                val (tint, boost) = beadInk[band]
                dot(
                    pen, map.bodyAt(x, y), max(0.48 / z, group[i * 5 + 2]) * (0.9 + 0.1 * cos(t * 2 + b)) * z, tint,
                    min(1.0, (0.49 + 0.094 * band) * (1 + 0.12 * pose.lit) * boost),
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
            // Wrapped by whole periods, so a long session never lets a wisp leave for good; the first frame is unchanged.
            if (px < -70) px += 550 * ceil((-70 - px) / 550)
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

    /** How much larger the tier solid draws on the crewmate whose summary is open or that keyboard browsing is on. */
    private const val FOCUS_SOLID = 1.9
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
        focused: Boolean = false,
    ) {
        val u = glyph.unfold; val s = glyph.size
        val bg = palette.bg
        val onLight = (bg.r + bg.g + bg.b) / 3 > 128
        val plain = if (onLight) INK_LIGHT else INK
        val hot = if (onLight) HOT_LIGHT else palette.hot
        val work = if (glyph.unknown) 0.0 else glyph.work; val wait = if (glyph.unknown) 0.0 else glyph.wait
        // Warming with work, ember for a local job's wait and ice cyan for checks, on the same eased wait and job shares as the
        // dashed ring, so a check that becomes a local job blends rather than switches.
        val share = min(1.0, wait)
        val base = plain.mix(hot, work).mix(plain.mix(palette.acc.mix(hot, glyph.job.coerceIn(0.0, 1.0)), share), share)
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
        fun wingMap(x: Double, y: Double): Pt = crewWing(x, y, lift)

        val bodyPen = pen.copy()
        bodyPen.opacity *= min(1.0, CREW_REST + (1 - CREW_REST) * work + 0.45 * waver) * fade
        // The outline's triangles; the open wing's points ride the lift while the outline's stay.
        val cut = silhouette(lift)
        val outline = ArrayList<Pt>(cut.points.size)
        for (i in 0 until cut.holeStart) outline += place(cut.points[i].x, cut.points[i].y)
        for (i in cut.holeStart until cut.points.size) {
            val anchor = cut.anchors[i - cut.holeStart]
            val w = wingMap(anchor.x, anchor.y); outline += place(w.x, w.y)
        }
        val body = PenPath()
        val tri = cut.triangles
        for (t in tri.indices step 3) body.moveTo(outline[tri[t]]).lineTo(outline[tri[t + 1]]).lineTo(outline[tri[t + 2]]).close()
        bodyPen.fill(body, solid(color, 1.0))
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
        // Focus shows the whole solid: it grows past the opening so a thirty- and a hundred-and-twenty-wire tier read apart.
        val r = art.wingSolid * (0.4 + 0.6 * u) * (if (focused) FOCUS_SOLID else 1.0)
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
            var alpha = max(0.35, min(if (focused) 0.9 else 0.62, 0.35 + ((depths[edge[0]] + depths[edge[1]]) / 2 - 0.85) * 0.9)) * inkAlpha
            var tint = wire
            if (flick > 0) {
                val w = flick * CharacterFlicker.wire(index + seedOff, now * 1000)
                tint = wire.mix(WHITE_HOT, min(1.0, w * 0.7))
                alpha *= 1 + 0.9 * w
            }
            wires.opacity = pen.opacity * min(1.0, alpha) * fade
            wires.stroke(PenPath.line(points[edge[0]], points[edge[1]]), solid(tint, 1.0), StrokeStyle(lineWidth = CREW_WIRE * inkLine * (if (focused) 1.4 else 1.0), lineCap = LineCap.ROUND))
        }
        wires.opacity = pen.opacity * min(1.0, fade)
        for (index in 0 until (shape.nodes ?: points.size)) {
            wires.fill(circlePath(points[index].x, points[index].y, max(0.85, 4.2 * inkNode * k)), solid(wire, 1.0))
        }
    }

    /** The open wing's contour carried by the lift: a shear and a rise of everything inside it (crewmate.ts, `wingMap`). */
    private fun crewWing(x: Double, y: Double, lift: Double): Pt =
        if (lift > 0) Pt(x, -0.12 * lift * x + (1 + 0.18 * lift) * y - 28 * lift) else Pt(x, y)

    /**
     * The crew bird's outline with the open wing cut out, as triangles over a shared set of points: the outline's, then the
     * open wing's, which move with the lift. `anchors` are the wing's points before any lift.
     */
    internal class Silhouette(val points: List<Pt>, val holeStart: Int, val triangles: IntArray, val anchors: List<Pt>)

    private const val SILHOUETTE_LEVELS = 32
    private var silhouetteArt: Any? = null
    private val silhouettes = arrayOfNulls<Silhouette>(SILHOUETTE_LEVELS + 1)

    /**
     * The triangles for a bird whose wing is lifted by `lift`. A lifted wing moves its points toward the outline's far side,
     * which flips a thin triangle made for another lift, so each thirty-second of lift has a triangulation of its own,
     * made once; a triangle drawn between two of them moves by under a unit of art. A crew bird is a few pixels across, so
     * each contour keeps every eighth point.
     */
    internal fun silhouette(lift: Double): Silhouette = synchronized(silhouettes) {
        val a = art
        if (silhouetteArt !== a) { silhouettes.fill(null); silhouetteArt = a }
        val level = Math.round(clamp01(lift) * SILHOUETTE_LEVELS).toInt()
        silhouettes[level] ?: run {
            val at = level.toDouble() / SILHOUETTE_LEVELS
            val outer = (0 until a.shell.size / 2 step 8).map { Pt(a.shell[it * 2], a.shell[it * 2 + 1]) }
            val anchors = (0 until a.hole.size / 2 step 8).map { Pt(a.hole[it * 2], a.hole[it * 2 + 1]) }
            triangulate(outer, anchors.map { crewWing(it.x, it.y, at) }, anchors).also { silhouettes[level] = it }
        }
    }

    private fun area(ring: List<Pt>): Double {
        var sum = 0.0; var j = ring.size - 1
        for (i in ring.indices) { sum += ring[j].x * ring[i].y - ring[i].x * ring[j].y; j = i }
        return sum / 2
    }

    private fun inTriangle(p: Pt, a: Pt, b: Pt, c: Pt): Boolean {
        fun side(p: Pt, a: Pt, b: Pt) = (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)
        val d1 = side(p, a, b); val d2 = side(p, b, c); val d3 = side(p, c, a)
        return !((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0))
    }

    private fun cross(a: Pt, b: Pt, c: Pt) = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)

    /** Ear clipping, with the hole joined to the outline by a bridge to the nearest outline vertex it can see. */
    internal fun triangulate(outer: List<Pt>, hole: List<Pt>, anchors: List<Pt>): Silhouette {
        val points = outer + hole
        val n = outer.size; val m = hole.size
        val outerRing = (0 until n).toMutableList(); val holeRing = (n until n + m).toMutableList()
        if (area(outer) < 0) outerRing.reverse()
        if (area(hole) > 0) holeRing.reverse()
        // The bridge runs from the hole's rightmost point along +x to the first outline edge it meets, then to the outline
        // vertex inside that triangle that makes the smallest angle with the ray.
        var start = 0
        for (i in holeRing.indices) if (points[holeRing[i]].x > points[holeRing[start]].x) start = i
        val mark = points[holeRing[start]]
        var bestX = Double.POSITIVE_INFINITY; var edge = 0
        for (i in outerRing.indices) {
            val a = points[outerRing[i]]; val b = points[outerRing[(i + 1) % n]]
            if (!((a.y <= mark.y && b.y >= mark.y) || (b.y <= mark.y && a.y >= mark.y)) || a.y == b.y) continue
            val x = a.x + (mark.y - a.y) / (b.y - a.y) * (b.x - a.x)
            if (x >= mark.x && x < bestX) { bestX = x; edge = i }
        }
        var bridge: Int
        if (bestX.isInfinite()) {
            bridge = outerRing.indices.minByOrNull { hypot(points[outerRing[it]].x - mark.x, points[outerRing[it]].y - mark.y) } ?: 0
        } else {
            val a = points[outerRing[edge]]; val b = points[outerRing[(edge + 1) % n]]
            bridge = if (a.x > b.x) edge else (edge + 1) % n
            val p = points[outerRing[bridge]]; val hit = Pt(bestX, mark.y)
            if (p.y != mark.y || p.x != hit.x) {
                var bestAngle = Double.POSITIVE_INFINITY; var bestDistance = Double.POSITIVE_INFINITY
                for (i in outerRing.indices) {
                    if (i == bridge) continue
                    val q = points[outerRing[i]]
                    if (!inTriangle(q, mark, hit, p)) continue
                    val angle = abs(atan2(q.y - mark.y, q.x - mark.x)); val distance = hypot(q.x - mark.x, q.y - mark.y)
                    if (angle < bestAngle || (angle == bestAngle && distance < bestDistance)) { bestAngle = angle; bestDistance = distance; bridge = i }
                }
            }
        }
        val ring = ArrayList<Int>()
        for (i in 0..bridge) ring += outerRing[i]
        for (k in 0..m) ring += holeRing[(start + k) % m]
        ring += outerRing[bridge]
        for (i in bridge + 1 until n) ring += outerRing[i]

        val size = ring.size
        val prev = IntArray(size) { (it + size - 1) % size }; val next = IntArray(size) { (it + 1) % size }
        val out = ArrayList<Int>()
        var left = size; var node = 0; var stalled = 0; var forced = false
        fun clip(i: Int) { val p = prev[i]; val q = next[i]; next[p] = q; prev[q] = p; left--; node = q; stalled = 0 }
        while (left > 3) {
            // No ear is left to clip, which only a contour that crosses itself can cause: take any convex corner.
            if (stalled > left) { forced = true; stalled = 0 }
            val p = prev[node]; val q = next[node]
            val a = points[ring[p]]; val b = points[ring[node]]; val c = points[ring[q]]
            val turn = cross(a, b, c)
            if (turn == 0.0) { clip(node); continue }
            var ear = turn > 0
            if (ear && !forced) {
                var k = next[q]
                while (k != p) {
                    val v = points[ring[k]]
                    val shared = (v.x == a.x && v.y == a.y) || (v.x == b.x && v.y == b.y) || (v.x == c.x && v.y == c.y)
                    if (!shared && inTriangle(v, a, b, c)) { ear = false; break }
                    k = next[k]
                }
            }
            if (ear) { out += ring[p]; out += ring[node]; out += ring[q]; clip(node) }
            else if (forced) clip(node)
            else { node = q; stalled++ }
        }
        if (left == 3) {
            val p = prev[node]; val q = next[node]
            if (cross(points[ring[p]], points[ring[node]], points[ring[q]]) > 0) { out += ring[p]; out += ring[node]; out += ring[q] }
        }
        return Silhouette(points, n, out.toIntArray(), anchors)
    }
}
