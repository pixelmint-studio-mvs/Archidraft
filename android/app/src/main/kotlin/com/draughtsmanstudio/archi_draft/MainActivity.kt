package com.draughtsmanstudio.archi_draft

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import androidx.core.app.ActivityCompat
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel

class MainActivity : FlutterActivity() {
    companion object {
        private const val CHANNEL_NAME = "com.draughtsmanstudio.archi_draft/notifications"
        private const val REQ_CODE_NOTIF_PERMISSION = 4410
    }

    private var methodChannel: MethodChannel? = null
    private var pendingPermissionResult: MethodChannel.Result? = null
    private var pendingTapPayload: Map<String, String?>? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        try {
            NotificationHelper.ensureChannels(applicationContext)
            captureNotificationIntent(intent, dispatchImmediately = false)
            if (NotificationHelper.hasSyncToken(applicationContext)) {
                NotificationSyncScheduler.startBackgroundSync(applicationContext)
            }
        } catch (_: Throwable) {
            // Never allow background notification scheduler setup to block app startup
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        captureNotificationIntent(intent, dispatchImmediately = true)
    }

    private fun captureNotificationIntent(intent: Intent?, dispatchImmediately: Boolean) {
        val notifId = intent?.getStringExtra(NotificationHelper.EXTRA_NOTIF_ID)
        val route = intent?.getStringExtra(NotificationHelper.EXTRA_NOTIF_ROUTE)
        if (notifId.isNullOrBlank() && route.isNullOrBlank()) return

        val payload = mapOf(
            "id" to notifId,
            "route" to route,
            "projectId" to intent?.getStringExtra(NotificationHelper.EXTRA_PROJECT_ID),
            "type" to intent?.getStringExtra(NotificationHelper.EXTRA_NOTIF_TYPE)
        )
        intent?.removeExtra(NotificationHelper.EXTRA_NOTIF_ID)
        intent?.removeExtra(NotificationHelper.EXTRA_NOTIF_ROUTE)

        if (dispatchImmediately && methodChannel != null) {
            methodChannel?.invokeMethod("onNotificationTapped", payload)
        } else {
            pendingTapPayload = payload
        }
    }

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        val channel = MethodChannel(flutterEngine.dartExecutor.binaryMessenger, CHANNEL_NAME)
        methodChannel = channel

        channel.setMethodCallHandler { call, result ->
            when (call.method) {
                "getPermissionStatus" -> {
                    result.success(NotificationHelper.isPermissionGranted(applicationContext))
                }
                "requestPermission" -> {
                    if (NotificationHelper.isPermissionGranted(applicationContext)) {
                        result.success(true)
                    } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                        pendingPermissionResult?.success(false)
                        pendingPermissionResult = result
                        ActivityCompat.requestPermissions(
                            this,
                            arrayOf(Manifest.permission.POST_NOTIFICATIONS),
                            REQ_CODE_NOTIF_PERMISSION
                        )
                    } else {
                        openAppNotificationSettings()
                        result.success(NotificationHelper.isPermissionGranted(applicationContext))
                    }
                }
                "openNotificationSettings" -> {
                    openAppNotificationSettings()
                    result.success(true)
                }
                "configureBackgroundSync" -> {
                    val syncToken = call.argument<String>("syncToken") ?: ""
                    val apiBaseUrl = call.argument<String>("apiBaseUrl")
                        ?: "https://archi-draft-worker.imserratex.workers.dev"
                    val seedIds = call.argument<List<String>>("seedIds") ?: emptyList()

                    if (syncToken.isNotBlank()) {
                        NotificationHelper.saveSyncConfig(
                            applicationContext,
                            syncToken,
                            apiBaseUrl,
                            seedIds
                        )
                        NotificationSyncScheduler.startBackgroundSync(applicationContext)
                        result.success(true)
                    } else {
                        result.success(false)
                    }
                }
                "stopBackgroundSync" -> {
                    NotificationHelper.clearSyncConfig(applicationContext)
                    NotificationSyncScheduler.stopBackgroundSync(applicationContext)
                    result.success(true)
                }
                "showNotification" -> {
                    val id = call.argument<String>("id") ?: ""
                    val title = call.argument<String>("title") ?: "ARCHI DRAFT"
                    val body = call.argument<String>("body") ?: ""
                    val type = call.argument<String>("type")
                    val projectId = call.argument<String>("projectId")
                    val route = call.argument<String>("route")
                    val skipIfDelivered = call.argument<Boolean>("skipIfDelivered") ?: true
                    val shown = NotificationHelper.showNotification(
                        context = applicationContext,
                        id = id,
                        title = title,
                        body = body,
                        type = type,
                        projectId = projectId,
                        route = route,
                        skipIfDelivered = skipIfDelivered
                    )
                    result.success(shown)
                }
                "markDelivered" -> {
                    val ids = call.argument<List<String>>("ids") ?: emptyList()
                    NotificationHelper.markDelivered(applicationContext, ids)
                    result.success(true)
                }
                "cancelAll" -> {
                    NotificationHelper.cancelAll(applicationContext)
                    result.success(true)
                }
                "consumeInitialTapPayload" -> {
                    val payload = pendingTapPayload
                    pendingTapPayload = null
                    result.success(payload)
                }
                else -> result.notImplemented()
            }
        }
    }

    private fun openAppNotificationSettings() {
        try {
            val intent = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).apply {
                    putExtra(Settings.EXTRA_APP_PACKAGE, packageName)
                }
            } else {
                Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
                    data = Uri.parse("package:$packageName")
                }
            }
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            startActivity(intent)
        } catch (_: Throwable) {}
    }

    override fun onRequestPermissionsResult(
        requestCode: Int,
        permissions: Array<out String>,
        grantResults: IntArray
    ) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == REQ_CODE_NOTIF_PERMISSION) {
            val granted = grantResults.isNotEmpty() &&
                grantResults[0] == PackageManager.PERMISSION_GRANTED &&
                NotificationHelper.isPermissionGranted(applicationContext)
            val callback = pendingPermissionResult
            pendingPermissionResult = null
            callback?.success(granted)
        }
    }
}
