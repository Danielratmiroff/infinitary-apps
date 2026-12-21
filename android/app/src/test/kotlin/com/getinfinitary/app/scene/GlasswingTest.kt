package com.getinfinitary.app.scene

import com.getinfinitary.kit.get
import com.getinfinitary.kit.list
import com.getinfinitary.kit.numeric
import kotlinx.serialization.json.JsonElement
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Replay the desktop's Glasswing readings from generate-phone-scene.ts: the bird's pose in each state and through a hello,
 * and the crew's wing lift over a beat, read back on the phone's port.
 */
class GlasswingTest {
    init { SceneFixtures.install() }

    private fun JsonElement?.n(key: String): Double = this[key].numeric!!

    private fun check(label: String, expected: JsonElement?, mine: Glasswing.Pose) {
        val pairs = listOf(
            "time" to mine.time, "wing" to mine.wing, "ty" to mine.ty, "theta" to mine.theta, "sy" to mine.sy, "lit" to mine.lit, "work" to mine.work,
            "flick" to mine.flick,
        )
        for ((key, value) in pairs) assertEquals("$label: $key", expected.n(key), value, 0.000000001)
    }

    @Test
    fun theBirdsPoseMatchesTheDesktopInEachState() {
        val traces = SceneFixtures.readings("PhoneBirdTraces")["poses"].list
        assertFalse(traces.isEmpty())
        for (trace in traces) {
            val gaze = trace["gaze"]
            // The pose carries the flicker it was made with, which the trace records only there.
            val mine = Glasswing.pose(
                trace.n("clock"), trace.n("listen"), trace.n("work"), null, trace.n("lit"), gaze.n("x"), gaze.n("y"), trace.n("clock"),
                trace["pose"].n("flick"),
            )
            check("${trace["name"]} at ${trace.n("clock")}", trace["pose"], mine)
        }
    }

    @Test
    fun workMotionFadesWithTheListeningSettleAndAFlickerRidesThePose() {
        val traces = SceneFixtures.readings("PhoneBirdTraces")["poses"].list
        val settling = traces.first { it["name"].text == "work-settling" }
        // A working bird that has begun to listen keeps only the share of its work the settle has not taken.
        assertEquals(settling.n("work") * (1 - settling.n("listen")), settling["pose"].n("work"), 0.000000001)
        assertTrue(traces.any { it["pose"].n("flick") > 0.0 })
        assertEquals(0.0, traces.first { it["name"].text == "idle" }["pose"].n("flick"), 0.0)
    }

    @Test
    fun aHelloJumpsThenBowsOverTwoPointOneSeconds() {
        val traces = SceneFixtures.readings("PhoneBirdTraces")["hello"].list
        assertFalse(traces.isEmpty())
        for (trace in traces) {
            check("hello at ${trace.n("at")}", trace["pose"], Glasswing.pose(1.0, 0.0, 0.0, trace.n("at"), 0.0, 0.0, 0.0, 1.0))
        }
        assertEquals(2.1, CharacterCatalog.shared.glasswing.helloS, 0.0)
    }

    @Test
    fun listeningSettlesInThreeHundredFiftyMilliseconds() {
        assertEquals(0.35, Glasswing.listenSettleS, 0.0)
    }

    @Test
    fun aWorkersWingLiftsForTwoHundredSeventyMillisecondsOfEachNineHundred() {
        val lifts = SceneFixtures.readings("PhoneBirdTraces")["lifts"].list
        assertFalse(lifts.isEmpty())
        for (lift in lifts) {
            val label = "work ${lift.n("work")} seed ${lift.n("seed")} at ${lift.n("ms")} ms"
            assertEquals(label, lift.n("lift"), Glasswing.wingLift(lift.n("work"), lift.n("seed"), lift.n("ms")), 0.000000001)
        }
        assertEquals(1.0, lifts.maxOf { it.n("lift") }, 0.000000001)
        assertTrue(lifts.any { it.n("lift") == 0.0 })
        assertEquals(0.0, Glasswing.wingLift(0.04, 0.0, 135.0), 0.0)
    }

    @Test
    fun theArtIsTheMeasuredBird() {
        val art = CharacterCatalog.shared.glasswing
        assertEquals(50.0 / 146.0, art.stageRadius / art.radius, 0.0)
        assertEquals(300.0, art.stageUnits, 0.0)
        assertEquals(202, art.stars.size / 3)
        assertEquals(226, art.threads.size / 2)
        assertEquals(2, art.beads.size)
        assertTrue(art.shell.size / 2 > art.hole.size / 2)
        assertEquals(50.0 / 146.0 * 280.0 / 300.0, Glasswing.scale(280.0), 1e-12)
    }

    @Test
    fun aLineIsCutToThePiecesInsideTheOutlineAndOutsideTheOpening() {
        fun square(a: Double, b: Double) = doubleArrayOf(a, a, b, a, b, b, a, b)
        val clipper = Glasswing.Clipper(arrayOf(square(0.0, 100.0), square(40.0, 60.0)))
        val pieces = ArrayList<List<Double>>()
        clipper.clip(-50.0, 50.0, 150.0, 50.0, false) { a, b, c, d -> pieces += listOf(a, b, c, d) }
        fun same(expected: List<List<Double>>) {
            assertEquals(expected.size, pieces.size)
            for ((e, p) in expected.zip(pieces)) for ((x, y) in e.zip(p)) assertEquals(x, y, 1e-9)
        }
        same(listOf(listOf(0.0, 50.0, 40.0, 50.0), listOf(60.0, 50.0, 100.0, 50.0)))
        pieces.clear()
        clipper.clip(10.0, 10.0, 90.0, 10.0, true) { a, b, c, d -> pieces += listOf(a, b, c, d) }
        same(listOf(listOf(10.0, 10.0, 90.0, 10.0)))
    }

    @Test
    fun theCrewBirdsTrianglesCoverTheOutlineMinusTheOpeningAtEveryLift() {
        fun area(points: List<Pt>): Double {
            var sum = 0.0; var j = points.size - 1
            for (i in points.indices) { sum += points[j].x * points[i].y - points[i].x * points[j].y; j = i }
            return kotlin.math.abs(sum / 2)
        }
        for (lift in listOf(0.0, 0.25, 0.5, 1.0)) {
            val silhouette = Glasswing.silhouette(lift)
            val outer = silhouette.points.subList(0, silhouette.holeStart); val hole = silhouette.points.subList(silhouette.holeStart, silhouette.points.size)
            var triangles = 0.0
            for (t in silhouette.triangles.indices step 3) {
                triangles += area(listOf(silhouette.points[silhouette.triangles[t]], silhouette.points[silhouette.triangles[t + 1]], silhouette.points[silhouette.triangles[t + 2]]))
            }
            assertEquals("lift $lift", area(outer) - area(hole), triangles, area(outer) * 1e-6)
        }
    }
}
