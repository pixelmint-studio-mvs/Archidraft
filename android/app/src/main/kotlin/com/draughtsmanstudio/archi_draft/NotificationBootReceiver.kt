package com.draughtsmanstudio.archi_draft

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

class NotificationBootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent?) {
        val action = intent?.action ?: return
        if (action == Intent.ACTION_BOOT_COMPLETED ||
            action == "android.intent.action.QUICKBOOT_POWERON" ||
            action == Intent.ACTION_MY_PACKAGE_REPLACED
        ) {
            try {
                NotificationHelper.ensureChannels(context)
                if (NotificationHelper.hasSyncToken(context)) {
                    NotificationSyncScheduler.startBackgroundSync(context)
                }
            } catch (_: Throwable) {}
        }
    }
}
