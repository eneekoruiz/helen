package app.helen.asistente

import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.ComponentName
import android.content.Context
import android.os.Build
import android.os.PersistableBundle
import java.net.HttpURLConnection
import java.net.URL
import java.time.Duration
import java.time.Instant
import java.time.temporal.ChronoUnit
import kotlin.concurrent.thread
import org.json.JSONObject

/**
 * Tells his Helen what the phone has seen, in `POST /api/aqui` (`web/src/server/hereRoute.ts`). Each thing is a job of
 * the system, which keeps it until there is a connection, with the app closed and after a restart too.
 */
class Reports : JobService() {
    override fun onStartJob(job: JobParameters): Boolean {
        val body = job.extras.getString(BODY) ?: return false
        thread { jobFinished(job, runCatching { tell(body) }.getOrDefault(true) && fresh(body, Instant.now())) }
        return true
    }

    override fun onStopJob(job: JobParameters) = true

    /** True: it has to be tried again. */
    private fun tell(body: String): Boolean {
        val address = address ?: return false
        val key = key ?: return false
        val connection = URL("${address.origin}/api/aqui").openConnection() as HttpURLConnection
        try {
            connection.requestMethod = "POST"
            connection.connectTimeout = 20_000
            connection.readTimeout = 20_000
            connection.setRequestProperty("Content-Type", "application/json")
            connection.setRequestProperty("Authorization", "Bearer $key")
            connection.doOutput = true
            connection.outputStream.use { it.write(body.toByteArray()) }
            val end = fate(connection.responseCode)
            if (end == Fate.NO_KEY) this.key = null
            return end == Fate.LATER
        } finally {
            connection.disconnect()
        }
    }

    enum class Fate { DONE, LATER, NO_KEY }

    companion object {
        private const val BODY = "body"
        /** The server takes nothing from longer ago. */
        private val OLDEST = Duration.ofDays(6)

        private fun jobs(context: Context) = context.getSystemService(JobScheduler::class.java)

        fun waiting(context: Context): Int = jobs(context).allPendingJobs.size

        /** Something she does not understand today she will not understand tomorrow either. */
        fun fate(status: Int): Fate = when {
            status == 401 -> Fate.NO_KEY
            status == 408 || status == 429 || status >= 500 -> Fate.LATER
            else -> Fate.DONE
        }

        /** What happened, with when it happened: it may take days to get there. */
        fun body(report: Map<String, Any>, at: Instant): String = JSONObject(report).put("cuando", at.truncatedTo(ChronoUnit.SECONDS).toString()).toString()

        fun fresh(body: String, now: Instant): Boolean = Instant.parse(JSONObject(body).getString("cuando")).plus(OLDEST).isAfter(now)

        fun send(context: Context, vararg report: Pair<String, Any>) {
            if (context.key == null) return
            val prefs = context.prefs()
            val id = prefs.getInt("job", 0) + 1
            prefs.edit().putInt("job", id).apply()
            val job = JobInfo.Builder(id, ComponentName(context, Reports::class.java))
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                .setExtras(PersistableBundle().apply { putString(BODY, body(mapOf(*report), Instant.now())) })
                .setPersisted(true)
            // In a hurry, if the system still lets it today.
            val soon = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && jobs(context).schedule(job.setExpedited(true).build()) == JobScheduler.RESULT_SUCCESS
            if (!soon) jobs(context).schedule(job.apply { if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) setExpedited(false) }.build())
        }

        fun forget(context: Context) {
            jobs(context).cancelAll()
            context.key = null
        }
    }
}
