import 'dart:async';
import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../core/notifications/mobile_notification_service.dart';
import '../../api/providers/api_providers.dart';
import '../data/notification_repository.dart';

final notificationRepositoryProvider = Provider<NotificationRepository>((ref) {
  return NotificationRepository(ref.watch(apiClientProvider));
});

final notificationsProvider = FutureProvider<List<AppNotification>>((ref) async {
  final repository = ref.watch(notificationRepositoryProvider);
  final isWidgetTest =
      WidgetsBinding.instance.runtimeType.toString().contains('Test');

  if (!isWidgetTest) {
    // 5-second live polling interval
    final timer = Timer.periodic(const Duration(seconds: 5), (_) {
      ref.invalidateSelf();
    });
    ref.onDispose(timer.cancel);
  }

  return repository.getNotifications();
});

final markNotificationReadProvider = FutureProvider.family<void, String>((ref, id) async {
  final repository = ref.watch(notificationRepositoryProvider);
  await repository.markAsRead(id);
  ref.invalidate(notificationsProvider);
});

final markAllNotificationsReadProvider = FutureProvider<void>((ref) async {
  final repository = ref.watch(notificationRepositoryProvider);
  await repository.markAllAsRead();
  await MobileNotificationService.instance.cancelAllSystemNotifications();
  ref.invalidate(notificationsProvider);
});

final clearSingleNotificationProvider = FutureProvider.family<void, String>((ref, id) async {
  final repository = ref.watch(notificationRepositoryProvider);
  await repository.clearNotification(id);
  ref.invalidate(notificationsProvider);
});

final clearNotificationsProvider = FutureProvider<void>((ref) async {
  final repository = ref.watch(notificationRepositoryProvider);
  await repository.clearAll();
  await MobileNotificationService.instance.cancelAllSystemNotifications();
  ref.invalidate(notificationsProvider);
});

final unreadNotificationsCountProvider = Provider<int>((ref) {
  final async = ref.watch(notificationsProvider);
  return async.maybeWhen(
    data: (list) => list.where((n) => !n.isRead).length,
    orElse: () => 0,
  );
});
