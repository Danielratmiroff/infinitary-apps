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
        )
        for ((key, value) in pairs) assertEquals("$label: $key", expected.n(key), value, 0.000000001)
    }

    @Test
    fun theBirdsPoseMatchesTheDesktopInEachState() {
        val traces = SceneFixtures.readings("PhoneBirdTraces")["poses"].list
        assertFalse(traces.isEmpty())
        for (trace in traces) {
            val gaze = trace["gaze"]
            val mine = Glasswing.pose(
                trace.n("clock"), trace.n("listen"), trace.n("work"), null, trace.n("lit"), gaze.n("x"), gaze.n("y"), trace.n("clock"),
            )
            check("${trace["name"]} at ${trace.n("clock")}", trace["pose"], mine)
        }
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
        assertTrue(lifts.any { it.n("lift") > 0.99 })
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
}
