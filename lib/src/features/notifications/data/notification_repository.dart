import '../../api/data/api_client.dart';
import '../domain/app_notification.dart';

export '../domain/app_notification.dart';
export '../providers/notification_providers.dart'
    show notificationRepositoryProvider, notificationsProvider;

class NotificationRepository {
  final ApiClient _apiClient;

  NotificationRepository(this._apiClient);

  Future<List<AppNotification>> getNotifications() async {
    try {
      final response = await _apiClient.get('/api/notifications');
      if (response == null) return [];
      return (response as List).map((n) => AppNotification.fromMap(n as Map<String, dynamic>)).toList();
    } catch (e) {
      rethrow;
    }
  }

  Future<List<AppNotification>> fetchNotifications() => getNotifications();

  Future<String?> registerDeviceSyncToken({
    String platform = 'android',
    String? deviceLabel,
  }) async {
    try {
      final response = await _apiClient.post(
        '/api/notifications/device-sync/register',
        body: {
          'platform': platform,
          'deviceLabel': ?deviceLabel,
        },
      );
      if (response is Map<String, dynamic>) {
        return response['syncToken']?.toString();
      }
      return null;
    } catch (_) {
      return null;
    }
  }

  Future<void> unregisterDeviceSyncToken({String? syncToken}) async {
    try {
      await _apiClient.post(
        '/api/notifications/device-sync/unregister',
        body: {
          if (syncToken != null && syncToken.isNotEmpty) 'syncToken': syncToken,
        },
      );
    } catch (_) {}
  }

  Future<void> markAsRead(String id) async {
    try {
      await _apiClient.patch('/api/notifications/$id/read');
    } catch (_) {
      await _apiClient.post('/api/notifications/$id/read');
    }
  }

  Future<void> markAllAsRead() async {
    await _apiClient.patch('/api/notifications/read-all');
  }

  Future<void> clearNotification(String id) async {
    try {
      await _apiClient.delete('/api/notifications/$id');
    } catch (_) {
      await _apiClient.post('/api/notifications/$id/dismiss');
    }
  }

  Future<void> clearAll() async {
    try {
      await _apiClient.delete('/api/notifications');
    } catch (_) {
      await _apiClient.post('/api/notifications/clear');
    }
  }
}
