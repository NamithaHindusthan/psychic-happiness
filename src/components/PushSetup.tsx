import { useRouter } from 'expo-router';
import * as Notifications from 'expo-notifications';
import { useEffect } from 'react';

import { configureNotificationDisplay, registerForPush, taskIdFromData } from '@/features/notifications/push';

configureNotificationDisplay();

/** Renders nothing: registers this phone for push and opens the task when a notification is tapped. */
export function PushSetup() {
  const router = useRouter();

  useEffect(() => {
    void registerForPush();
  }, []);

  useEffect(() => {
    const open = (data: unknown) => {
      const id = taskIdFromData(data);
      if (id) router.push({ pathname: '/task/[id]', params: { id } });
    };
    const sub = Notifications.addNotificationResponseReceivedListener((r) => open(r.notification.request.content.data));
    // App opened from a notification while it was closed.
    void Promise.resolve(Notifications.getLastNotificationResponse?.()).then((r) => {
      if (r) open(r.notification.request.content.data);
    });
    return () => sub.remove();
  }, [router]);

  return null;
}
