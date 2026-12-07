package com.draughtsmanstudio.archi_draft

import android.content.Context
import androidx.work.Constraints
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.TimeUnit

class NotificationSyncWorker(
    appContext: Context,
    workerParams: WorkerParameters
) : Worker(appContext, workerParams) {

    override fun doWork(): Result {
        val context = applicationContext
        val syncToken = NotificationHelper.getSyncToken(context)
            ?: return Result.success()

        val baseUrl = NotificationHelper.getApiBaseUrl(context)
        var connection: HttpURLConnection? = null

        try {
            val url = URL("$baseUrl/api/public/device-notifications")
            connection = (url.openConnection() as HttpURLConnection).apply {
                requestMethod = "GET"
                connectTimeout = 9000
                readTimeout = 9000
                useCaches = false
                setRequestProperty("Accept", "application/json")
                setRequestProperty("X-Device-Sync-Token", syncToken)
            }

            val code = connection.responseCode
            if (code == 401) {
                NotificationHelper.clearSyncConfig(context)
                NotificationSyncScheduler.stopBackgroundSync(context)
                return Result.success()
            }

            if (code in 200..299) {
                val payload = BufferedReader(InputStreamReader(connection.inputStream)).use {
                    it.readText()
                }
                val root = JSONObject(payload)
                val items = root.optJSONArray("notifications") ?: JSONArray()

                // Process oldest-to-newest so chronological alerts arrive in natural order
                for (i in (items.length() - 1) downTo 0) {
                    val item = items.optJSONObject(i) ?: continue
                    val id = item.optString("id", "").trim()
                    if (id.isEmpty() || NotificationHelper.isDelivered(context, id)) {
                        continue
                    }
                    val title = item.optString("title", "ARCHI DRAFT")
                    val message = item.optString("message", "")
                    val type = item.optString("type", "")
                    val projectId = item.optString("project_id", "").ifBlank {
                        item.optString("projectId", "")
                    }.takeIf { it.isNotBlank() && it != "null" }

                    NotificationHelper.showNotification(
                        context = context,
                        id = id,
                        title = title,
                        body = message,
                        type = type,
                        projectId = projectId,
                        skipIfDelivered = true
                    )
                }
            }
        } catch (_: Throwable) {
            // Transient network loss; reschedule next check cleanly
        } finally {
            try {
                connection?.disconnect()
            } catch (_: Throwable) {}
        }

        if (NotificationHelper.hasSyncToken(context)) {
            NotificationSyncScheduler.scheduleNextFastCheck(context, delaySeconds = 40L)
        }
        return Result.success()
    }
}

object NotificationSyncScheduler {
    private const val UNIQUE_FAST_WORK = "archidraft_fast_notif_sync"
    private const val UNIQUE_PERIODIC_WORK = "archidraft_periodic_notif_sync"

    private fun networkConstraints(): Constraints {
        return Constraints.Builder()
            .setRequiredNetworkType(NetworkType.CONNECTED)
            .build()
    }

    fun startBackgroundSync(context: Context) {
        if (!NotificationHelper.hasSyncToken(context)) return
        val wm = WorkManager.getInstance(context)

        val periodic = PeriodicWorkRequestBuilder<NotificationSyncWorker>(
            15,
            TimeUnit.MINUTES
        )
            .setConstraints(networkConstraints())
            .build()

        wm.enqueueUniquePeriodicWork(
            UNIQUE_PERIODIC_WORK,
            ExistingPeriodicWorkPolicy.KEEP,
            periodic
        )

        scheduleNextFastCheck(context, delaySeconds = 3L)
    }

    fun scheduleNextFastCheck(context: Context, delaySeconds: Long = 40L) {
        if (!NotificationHelper.hasSyncToken(context)) return
        val wm = WorkManager.getInstance(context)
        val oneShot = OneTimeWorkRequestBuilder<NotificationSyncWorker>()
            .setInitialDelay(delaySeconds, TimeUnit.SECONDS)
            .setConstraints(networkConstraints())
            .build()

        wm.enqueueUniqueWork(
            UNIQUE_FAST_WORK,
            ExistingWorkPolicy.REPLACE,
            oneShot
        )
    }

    fun stopBackgroundSync(context: Context) {
        try {
            val wm = WorkManager.getInstance(context)
            wm.cancelUniqueWork(UNIQUE_FAST_WORK)
            wm.cancelUniqueWork(UNIQUE_PERIODIC_WORK)
        } catch (_: Throwable) {}
    }
}
