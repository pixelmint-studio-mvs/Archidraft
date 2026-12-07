package com.draughtsmanstudio.archi_draft

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.BitmapFactory
import android.media.RingtoneManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat

object NotificationHelper {
    private const val PREFS_NAME = "archidraft_device_notif_prefs"
    private const val KEY_SYNC_TOKEN = "sync_token"
    private const val KEY_API_BASE_URL = "api_base_url"
    private const val KEY_DELIVERED_IDS = "delivered_ids"
    private const val MAX_STORED_IDS = 180

    const val CHANNEL_APPROVALS = "archidraft_approvals"
    const val CHANNEL_PROJECTS = "archidraft_projects"
    const val CHANNEL_MESSAGES = "archidraft_messages"
    const val CHANNEL_GENERAL = "archidraft_general"

    const val EXTRA_NOTIF_ID = "archidraft_notif_id"
    const val EXTRA_NOTIF_ROUTE = "archidraft_notif_route"
    const val EXTRA_PROJECT_ID = "archidraft_project_id"
    const val EXTRA_NOTIF_TYPE = "archidraft_notif_type"

    fun ensureChannels(context: Context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return

        val approvals = NotificationChannel(
            CHANNEL_APPROVALS,
            "Registration & Account Approvals",
            NotificationManager.IMPORTANCE_HIGH
        ).apply {
            description = "Alerts when Studio Administration approves or updates your registration or account status."
            enableVibration(true)
            enableLights(true)
        }

        val projects = NotificationChannel(
            CHANNEL_PROJECTS,
            "Project & Drawing Reviews",
            NotificationManager.IMPORTANCE_HIGH
        ).apply {
            description = "Real-time updates on project assignments, CAD submissions, approvals, and revision rounds."
            enableVibration(true)
            enableLights(true)
        }

        val messages = NotificationChannel(
            CHANNEL_MESSAGES,
            "Studio Remarks & Support",
            NotificationManager.IMPORTANCE_HIGH
        ).apply {
            description = "Direct remarks, voice messages, and studio support replies."
            enableVibration(true)
        }

        val general = NotificationChannel(
            CHANNEL_GENERAL,
            "Training, Membership & General",
            NotificationManager.IMPORTANCE_DEFAULT
        ).apply {
            description = "Curriculum updates, certificates, membership notices, and legal requests."
        }

        manager.createNotificationChannels(listOf(approvals, projects, messages, general))
    }

    fun isPermissionGranted(context: Context): Boolean {
        val enabled = NotificationManagerCompat.from(context).areNotificationsEnabled()
        if (!enabled) return false
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            return ContextCompat.checkSelfPermission(
                context,
                Manifest.permission.POST_NOTIFICATIONS
            ) == PackageManager.PERMISSION_GRANTED
        }
        return true
    }

    fun saveSyncConfig(context: Context, syncToken: String, apiBaseUrl: String, seedIds: List<String>) {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val existing = getDeliveredIdsMutable(context)
        existing.addAll(seedIds.filter { it.isNotBlank() })
        val trimmed = if (existing.size > MAX_STORED_IDS) {
            existing.toList().takeLast(MAX_STORED_IDS).toLinkedSet()
        } else {
            existing
        }
        prefs.edit()
            .putString(KEY_SYNC_TOKEN, syncToken.trim())
            .putString(KEY_API_BASE_URL, apiBaseUrl.trim().trimEnd('/'))
            .putString(KEY_DELIVERED_IDS, trimmed.joinToString(","))
            .apply()
    }

    fun clearSyncConfig(context: Context) {
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit()
            .remove(KEY_SYNC_TOKEN)
            .apply()
    }

    fun getSyncToken(context: Context): String? {
        return context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .getString(KEY_SYNC_TOKEN, null)
            ?.takeIf { it.isNotBlank() }
    }

    fun getApiBaseUrl(context: Context): String {
        return context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .getString(KEY_API_BASE_URL, "https://archi-draft-worker.imserratex.workers.dev")
            ?.takeIf { it.isNotBlank() }
            ?: "https://archi-draft-worker.imserratex.workers.dev"
    }

    fun hasSyncToken(context: Context): Boolean = getSyncToken(context) != null

    fun isDelivered(context: Context, id: String): Boolean {
        if (id.isBlank()) return false
        return getDeliveredIdsMutable(context).contains(id)
    }

    fun markDelivered(context: Context, ids: Collection<String>) {
        val clean = ids.filter { it.isNotBlank() }
        if (clean.isEmpty()) return
        val existing = getDeliveredIdsMutable(context)
        existing.addAll(clean)
        val trimmed = if (existing.size > MAX_STORED_IDS) {
            existing.toList().takeLast(MAX_STORED_IDS).toLinkedSet()
        } else {
            existing
        }
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit()
            .putString(KEY_DELIVERED_IDS, trimmed.joinToString(","))
            .apply()
    }

    private fun getDeliveredIdsMutable(context: Context): LinkedHashSet<String> {
        val raw = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .getString(KEY_DELIVERED_IDS, "") ?: ""
        val set = LinkedHashSet<String>()
        for (part in raw.split(",")) {
            val trimmed = part.trim()
            if (trimmed.isNotEmpty()) set.add(trimmed)
        }
        return set
    }

    private fun <T> List<T>.toLinkedSet(): LinkedHashSet<T> {
        val out = LinkedHashSet<T>(size)
        out.addAll(this)
        return out
    }

    fun resolveChannelForType(type: String?): String {
        val upper = (type ?: "").uppercase()
        return when {
            upper.contains("REGISTRATION") || upper.contains("ACCOUNT") -> CHANNEL_APPROVALS
            upper.contains("PROJECT") || upper.contains("DRAWING") ||
                upper.contains("CORRECTION") || upper.contains("REVISION") ||
                upper.contains("ASSIGNMENT") -> CHANNEL_PROJECTS
            upper.contains("CHAT") || upper.contains("HELPDESK") ||
                upper.contains("MESSAGE") || upper.contains("REMARK") -> CHANNEL_MESSAGES
            else -> CHANNEL_GENERAL
        }
    }

    fun resolveRouteForNotification(type: String?, projectId: String?, explicitRoute: String?): String {
        if (!explicitRoute.isNullOrBlank()) return explicitRoute
        val upper = (type ?: "").uppercase()
        if (upper == "REGISTRATION_APPROVED") return "/"
        if (upper == "REGISTRATION_REJECTED") return "/registration-confirmation"
        if (!projectId.isNullOrBlank()) return "/projects/$projectId"
        return "/notifications"
    }

    fun showNotification(
        context: Context,
        id: String,
        title: String,
        body: String,
        type: String? = null,
        projectId: String? = null,
        route: String? = null,
        skipIfDelivered: Boolean = true
    ): Boolean {
        ensureChannels(context)
        if (!isPermissionGranted(context)) return false
        if (skipIfDelivered && isDelivered(context, id)) return false

        val resolvedRoute = resolveRouteForNotification(type, projectId, route)
        val launchIntent = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
            putExtra(EXTRA_NOTIF_ID, id)
            putExtra(EXTRA_NOTIF_ROUTE, resolvedRoute)
            if (!projectId.isNullOrBlank()) putExtra(EXTRA_PROJECT_ID, projectId)
            if (!type.isNullOrBlank()) putExtra(EXTRA_NOTIF_TYPE, type)
        }

        val notifNumericId = if (id.isNotBlank()) (id.hashCode() and 0x7FFFFFFF) else (System.currentTimeMillis().toInt() and 0x7FFFFFFF)
        val pendingIntent = PendingIntent.getActivity(
            context,
            notifNumericId,
            launchIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val channelId = resolveChannelForType(type)
        val largeBitmap = try {
            BitmapFactory.decodeResource(context.resources, R.mipmap.ic_launcher_foreground)
        } catch (_: Throwable) {
            null
        }

        val defaultSound = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION)
        val builder = NotificationCompat.Builder(context, channelId)
            .setSmallIcon(R.drawable.ic_stat_archidraft)
            .setContentTitle(title.ifBlank { "ARCHI DRAFT" })
            .setContentText(body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(body))
            .setColor(ContextCompat.getColor(context, R.color.notification_accent))
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setDefaults(NotificationCompat.DEFAULT_ALL)
            .setSound(defaultSound)
            .setAutoCancel(true)
            .setContentIntent(pendingIntent)

        if (largeBitmap != null) {
            builder.setLargeIcon(largeBitmap)
        }

        return try {
            NotificationManagerCompat.from(context).notify(notifNumericId, builder.build())
            if (id.isNotBlank()) {
                markDelivered(context, listOf(id))
            }
            true
        } catch (_: SecurityException) {
            false
        } catch (_: Throwable) {
            false
        }
    }

    fun cancelAll(context: Context) {
        try {
            NotificationManagerCompat.from(context).cancelAll()
        } catch (_: Throwable) {}
    }
}
