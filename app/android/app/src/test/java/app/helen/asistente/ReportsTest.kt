package app.helen.asistente

import java.time.Instant
import java.time.LocalDate
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class ReportsTest {
    private val now = Instant.parse("2026-12-24T12:34:56.789Z")

    @Test
    fun saysWhenItHappened() {
        val body = JSONObject(Reports.body(mapOf("que" to "llego", "sitio" to "la biblioteca"), now))
        assertEquals("2026-12-24T12:34:56Z llego la biblioteca", listOf("cuando", "que", "sitio").joinToString(" ", transform = body::getString))
    }

    @Test
    fun onlyWhatMayGetThereLaterIsKept() {
        for (status in listOf(408, 429, 500, 503)) assertEquals(Reports.Fate.LATER, Reports.fate(status))
        for (status in listOf(200, 400, 404, 423)) assertEquals(Reports.Fate.DONE, Reports.fate(status))
        assertEquals(Reports.Fate.NO_KEY, Reports.fate(401))
        val body = Reports.body(mapOf("que" to "estoy"), now)
        assertTrue(Reports.fresh(body, now.plusSeconds(5 * 86_400)))
        assertFalse(Reports.fresh(body, now.plusSeconds(7 * 86_400)))
    }

    @Test
    fun theDaysHeDidNotOpenItAreToldLater() {
        val today = LocalDate.parse("2026-12-24")
        assertEquals(listOf(today), Steps.days(null, today))
        assertEquals(listOf(today), Steps.days(today, today))
        assertEquals(listOf("2026-12-24", "2026-12-23", "2026-12-22"), Steps.days(today.minusDays(2), today).map(LocalDate::toString))
        assertEquals("a week at most", 7, Steps.days(today.minusDays(40), today).size)
    }
}
