package app.helen.asistente

import android.content.Context
import android.content.pm.PackageManager.PERMISSION_GRANTED
import android.health.connect.AggregateRecordsRequest
import android.health.connect.AggregateRecordsResponse
import android.health.connect.HealthConnectException
import android.health.connect.HealthConnectManager
import android.health.connect.TimeInstantRangeFilter
import android.health.connect.datatypes.StepsRecord
import android.os.Build
import android.os.OutcomeReceiver
import androidx.annotation.RequiresApi
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId

/** The steps of each day, from Health Connect, which comes with Android since the 14. With the app closed it says nothing, so the days that he did not open it are told later. */
object Steps {
    const val PERMISSION = "android.permission.health.READ_STEPS"
    private const val LAST = "stepsDay"

    fun can(context: Context) = Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE && context.getSystemService(HealthConnectManager::class.java) != null

    /** Today, and the days since the last one that was told, which was not over then. */
    fun days(last: LocalDate?, today: LocalDate): List<LocalDate> =
        (0L..6L).map(today::minusDays).filter { it == today || (last != null && it >= last) }

    fun tell(context: Context) {
        if (!can(context) || !context.prefs().getBoolean("steps", false) || context.checkSelfPermission(PERMISSION) != PERMISSION_GRANTED) return
        val today = LocalDate.now()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) for (day in days(context.prefs().getString(LAST, null)?.let(LocalDate::parse), today)) count(context, day, day == today)
    }

    @RequiresApi(Build.VERSION_CODES.UPSIDE_DOWN_CAKE)
    private fun count(context: Context, day: LocalDate, last: Boolean) {
        val zone = ZoneId.systemDefault()
        val whole = TimeInstantRangeFilter.Builder().setStartTime(day.atStartOfDay(zone).toInstant()).setEndTime(minOf(day.plusDays(1).atStartOfDay(zone).toInstant(), Instant.now())).build()
        context.getSystemService(HealthConnectManager::class.java).aggregate(
            AggregateRecordsRequest.Builder<Long>(whole).addAggregationType(StepsRecord.STEPS_COUNT_TOTAL).build(),
            context.mainExecutor,
            object : OutcomeReceiver<AggregateRecordsResponse<Long>, HealthConnectException> {
                override fun onResult(found: AggregateRecordsResponse<Long>) {
                    val steps = found.get(StepsRecord.STEPS_COUNT_TOTAL) ?: 0
                    if (steps > 0) Reports.send(context, "que" to "salud", "dia" to day.toString(), "pasos" to steps)
                    if (last) context.prefs().edit().putString(LAST, day.toString()).apply()
                }

                override fun onError(error: HealthConnectException) {}
            }
        )
    }
}
