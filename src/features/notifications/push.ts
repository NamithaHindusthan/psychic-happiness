import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import { supabase } from '@/lib/supabase';

let currentToken: string | null = null;

/** The task to open when someone taps a notification (null for anything unexpected). */
export function taskIdFromData(data: unknown): string | null {
  if (!data || typeof data !== 'object') return null;
  const id = (data as Record<string, unknown>).taskId;
  return typeof id === 'string' && /^[0-9a-f-]{36}$/i.test(id) ? id : null;
}

export function configureNotificationDisplay(): void {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: false,
      shouldSetBadge: false,
    }),
  });
}

/**
 * Asks for permission and saves this phone's push address for the signed-in person.
 * Never throws: if push is not set up in this build, the app simply works without it.
 */
export async function registerForPush(): Promise<'registered' | 'denied' | 'unavailable'> {
  try {
    if (Platform.OS !== 'android' || !Device.isDevice) return 'unavailable';
    await Notifications.setNotificationChannelAsync('default', {
      name: 'Task updates',
      importance: 4, // AndroidImportance.HIGH
    });
    let { status } = await Notifications.getPermissionsAsync();
    if (status !== 'granted') status = (await Notifications.requestPermissionsAsync()).status;
    if (status !== 'granted') return 'denied';
    const token = await Notifications.getDevicePushTokenAsync();
    if (typeof token.data !== 'string' || token.data.length < 20) return 'unavailable';
    const { error } = await supabase.rpc('register_device', { p_token: token.data, p_platform: 'android' });
    if (!error) currentToken = token.data;
    return error ? 'unavailable' : 'registered';
  } catch {
    return 'unavailable';
  }
}

/** On sign-out, stop sending this person's alerts to this phone. Best effort. */
export async function unregisterPush(): Promise<void> {
  const token = currentToken;
  currentToken = null;
  if (!token) return;
  try {
    await supabase.from('device_tokens').delete().eq('token', token);
  } catch {
    // The next person to sign in on this phone takes the token over anyway.
  }
}
