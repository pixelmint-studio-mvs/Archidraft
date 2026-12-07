import 'dart:async';
import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../../features/api/data/api_client.dart';
import '../../features/notifications/data/notification_repository.dart';

class MobileNotificationService {
  MobileNotificationService._();
  static final MobileNotificationService instance =
      MobileNotificationService._();

  static const MethodChannel _channel = MethodChannel(
    'com.draughtsmanstudio.archi_draft/notifications',
  );

  bool _channelInitialized = false;
  String? _configuredUid;
  String? _baselineUid;
  final Set<String> _sessionSeenIds = <String>{};
  void Function(String route)? _onRouteRequested;

  bool get isWidgetTest =>
      WidgetsBinding.instance.runtimeType.toString().contains('Test');

  bool get isAndroidRuntime =>
      !kIsWeb &&
      defaultTargetPlatform == TargetPlatform.android &&
      !isWidgetTest;

  void attachRouterCallback(void Function(String route) callback) {
    _onRouteRequested = callback;
    if (!isAndroidRuntime) return;
    if (!_channelInitialized) {
      _channelInitialized = true;
      _channel.setMethodCallHandler((call) async {
        if (call.method == 'onNotificationTapped') {
          final args = call.arguments;
          if (args is Map) {
            final route = args['route']?.toString();
            if (route != null && route.isNotEmpty) {
              _onRouteRequested?.call(route);
            }
          }
        }
      });
    }
    _consumeInitialTap();
  }

  Future<void> _consumeInitialTap() async {
    if (!isAndroidRuntime) return;
    try {
      final payload = await _channel.invokeMapMethod<String, dynamic>(
        'consumeInitialTapPayload',
      );
      final route = payload?['route']?.toString();
      if (route != null && route.isNotEmpty) {
        _onRouteRequested?.call(route);
      }
    } catch (_) {}
  }

  Future<bool> isPermissionGranted() async {
    if (!isAndroidRuntime) return true;
    try {
      final granted = await _channel.invokeMethod<bool>('getPermissionStatus');
      return granted ?? false;
    } catch (_) {
      return false;
    }
  }

  Future<bool> requestPermission() async {
    if (!isAndroidRuntime) return true;
    try {
      final granted = await _channel.invokeMethod<bool>('requestPermission');
      return granted ?? false;
    } catch (_) {
      return false;
    }
  }

  Future<void> openNotificationSettings() async {
    if (!isAndroidRuntime) return;
    try {
      await _channel.invokeMethod<bool>('openNotificationSettings');
    } catch (_) {}
  }

  Future<void> ensureAuthenticatedDeviceSync({
    required String uid,
    required NotificationRepository repository,
    List<AppNotification> existingNotifications = const [],
  }) async {
    if (!isAndroidRuntime || uid.isEmpty) return;

    try {
      final prefs = await SharedPreferences.getInstance();
      final promptedKey = 'archidraft_notif_prompted_$uid';
      if (prefs.getBool(promptedKey) != true) {
        await prefs.setBool(promptedKey, true);
        await requestPermission();
      }

      final tokenKey = 'archidraft_device_sync_token_$uid';
      String? syncToken = prefs.getString(tokenKey);

      if (syncToken == null || syncToken.length < 32) {
        syncToken = await repository.registerDeviceSyncToken(
          platform: 'android',
          deviceLabel: 'Archi Draft Android v1.3.1',
        );
        if (syncToken != null && syncToken.isNotEmpty) {
          await prefs.setString(tokenKey, syncToken);
        }
      }

      if (syncToken != null &&
          syncToken.isNotEmpty &&
          _configuredUid != uid) {
        final now = DateTime.now();
        // Seed older historical notifications (>10 minutes old, except registration decisions)
        // so background worker only alerts on fresh unread events.
        final seedIds = existingNotifications
            .where((n) {
              if (n.isRead) return true;
              final upperType = n.type.toUpperCase();
              if (upperType == 'REGISTRATION_APPROVED' ||
                  upperType == 'REGISTRATION_REJECTED') {
                return false;
              }
              return now.difference(n.createdAt).inMinutes > 10;
            })
            .map((n) => n.id)
            .where((id) => id.isNotEmpty)
            .toList();

        await _channel.invokeMethod<bool>('configureBackgroundSync', {
          'syncToken': syncToken,
          'apiBaseUrl': ApiClient.resolveBaseUrl(),
          'seedIds': seedIds,
        });
        _configuredUid = uid;
      }
    } catch (_) {
      // Non-fatal: next sync cycle will retry cleanly
    }
  }

  Future<void> handleLiveNotificationsSnapshot({
    required String uid,
    required List<AppNotification> notifications,
    void Function()? onRegistrationDecisionReceived,
  }) async {
    if (!isAndroidRuntime || uid.isEmpty) return;

    final isFirstSnapshotForUser = _baselineUid != uid;
    if (isFirstSnapshotForUser) {
      _baselineUid = uid;
      _sessionSeenIds.clear();
    }

    final now = DateTime.now();
    final olderIdsToMark = <String>[];

    for (final notif in notifications.reversed) {
      if (notif.id.isEmpty) continue;
      final alreadySeen = _sessionSeenIds.contains(notif.id);
      _sessionSeenIds.add(notif.id);

      if (notif.isRead) {
        olderIdsToMark.add(notif.id);
        continue;
      }

      final upperType = notif.type.toUpperCase();
      final isRegistrationDecision =
          upperType == 'REGISTRATION_APPROVED' ||
          upperType == 'REGISTRATION_REJECTED';
      final isRecent = now.difference(notif.createdAt).inMinutes <= 10;

      if (isFirstSnapshotForUser && !isRegistrationDecision && !isRecent) {
        olderIdsToMark.add(notif.id);
        continue;
      }

      if (!alreadySeen) {
        if (isRegistrationDecision) {
          onRegistrationDecisionReceived?.call();
        }
        await showSystemNotification(notif, skipIfDelivered: true);
      }
    }

    if (olderIdsToMark.isNotEmpty) {
      try {
        await _channel.invokeMethod<bool>('markDelivered', {
          'ids': olderIdsToMark,
        });
      } catch (_) {}
    }
  }

  Future<bool> showSystemNotification(
    AppNotification notification, {
    bool skipIfDelivered = true,
  }) async {
    if (!isAndroidRuntime) return false;
    try {
      final shown = await _channel.invokeMethod<bool>('showNotification', {
        'id': notification.id,
        'title': notification.title,
        'body': notification.message,
        'type': notification.type,
        'projectId': notification.projectId,
        'skipIfDelivered': skipIfDelivered,
      });
      return shown ?? false;
    } catch (_) {
      return false;
    }
  }

  Future<bool> sendTestAlert() async {
    if (!isAndroidRuntime) return false;
    final granted = await isPermissionGranted();
    if (!granted) {
      final requested = await requestPermission();
      if (!requested) {
        await openNotificationSettings();
        return false;
      }
    }
    try {
      final shown = await _channel.invokeMethod<bool>('showNotification', {
        'id': 'test_${DateTime.now().millisecondsSinceEpoch}',
        'title': 'ARCHI DRAFT Notifications Active',
        'body':
            'Your phone will receive instant alerts for registration approvals, drawing reviews, and studio updates — even when the app is closed.',
        'type': 'SYSTEM_TEST',
        'route': '/notifications',
        'skipIfDelivered': false,
      });
      return shown ?? false;
    } catch (_) {
      return false;
    }
  }

  Future<void> cancelAllSystemNotifications() async {
    if (!isAndroidRuntime) return;
    try {
      await _channel.invokeMethod<bool>('cancelAll');
    } catch (_) {}
  }

  Future<void> unregisterOnSignOut({
    String? uid,
    NotificationRepository? repository,
  }) async {
    _configuredUid = null;
    _baselineUid = null;
    _sessionSeenIds.clear();
    if (!isAndroidRuntime) return;

    try {
      final prefs = await SharedPreferences.getInstance();
      final effectiveUid = uid;
      String? syncToken;
      if (effectiveUid != null && effectiveUid.isNotEmpty) {
        final key = 'archidraft_device_sync_token_$effectiveUid';
        syncToken = prefs.getString(key);
        await prefs.remove(key);
      }
      if (repository != null) {
        await repository.unregisterDeviceSyncToken(syncToken: syncToken);
      }
    } catch (_) {}

    try {
      await _channel.invokeMethod<bool>('stopBackgroundSync');
      await _channel.invokeMethod<bool>('cancelAll');
    } catch (_) {}
  }
}
