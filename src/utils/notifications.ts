import { PlatformNotification } from '../types';
import {
  getSavedNotifications,
  saveNotifications,
  INITIAL_NOTIFICATIONS,
  addDeletedNotificationId,
} from '../data/initialData';
import { getClientAuthHeaders } from './authToken';

export { getSavedNotifications, saveNotifications, INITIAL_NOTIFICATIONS };

/**
 * Plays a pleasant web audio chime on new notification arrival
 */
export function playNotificationSound(): void {
  try {
    const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioContextClass) return;
    const ctx = new AudioContextClass();
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    const now = ctx.currentTime;

    // Pleasant dual chime (F5 -> A5)
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(698.46, now); // F5
    osc.frequency.exponentialRampToValueAtTime(880, now + 0.12); // A5

    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(0.25, now + 0.04);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.4);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now);
    osc.stop(now + 0.45);
  } catch (e) {
    // Autoplay restrictions or audio unsupported
  }
}

export interface DeviceNotificationOptions {
  title: string;
  body: string;
  tag?: string;
  url?: string;
  requireInteraction?: boolean;
}

const NOTIFIED_LIVE_EVENTS_KEY = 'al_motafalsifa_notified_live_events';

/**
 * Displays a native device/phone notification via ServiceWorkerRegistration.showNotification
 * (required for Android Chrome & installed PWAs) with Web Notification fallback.
 */
export async function showDeviceNotification(opts: DeviceNotificationOptions): Promise<boolean> {
  if (typeof window === 'undefined' || !('Notification' in window)) return false;
  if (Notification.permission !== 'granted') return false;

  const targetUrl = opts.url || window.location.pathname || '/';
  const notifOptions: NotificationOptions & { vibrate?: number[]; renotify?: boolean } = {
    body: opts.body,
    icon: '/favicon-192x192.png',
    badge: '/favicon-192x192.png',
    dir: 'rtl',
    lang: 'ar',
    tag: opts.tag || `notif_${Date.now()}`,
    renotify: true,
    requireInteraction: opts.requireInteraction ?? true,
    vibrate: [240, 120, 240],
    data: { url: targetUrl },
  };

  if ('serviceWorker' in navigator) {
    try {
      const reg = await Promise.race([
        navigator.serviceWorker.ready,
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 900)),
      ]);
      if (reg && 'showNotification' in reg) {
        await reg.showNotification(opts.title, notifOptions);
        return true;
      }
    } catch {}
  }

  try {
    const n = new Notification(opts.title, notifOptions);
    n.onclick = () => {
      try {
        window.focus();
        if (targetUrl && targetUrl !== window.location.pathname) {
          window.history.pushState({}, '', targetUrl);
        }
        n.close();
      } catch {}
    };
    return true;
  } catch (err) {
    console.warn('Could not display device notification', err);
    return false;
  }
}

/**
 * Ensures a live broadcast phone alert + chime is fired once per device per eventKey.
 */
export async function notifyLiveLectureOnce(
  eventKey: string,
  opts: DeviceNotificationOptions
): Promise<boolean> {
  try {
    const raw = localStorage.getItem(NOTIFIED_LIVE_EVENTS_KEY);
    const seen: Record<string, number> = raw ? JSON.parse(raw) : {};
    if (seen[eventKey]) return false;

    seen[eventKey] = Date.now();
    // Keep only last 100 entries
    const entries = Object.entries(seen).sort((a, b) => b[1] - a[1]).slice(0, 100);
    localStorage.setItem(NOTIFIED_LIVE_EVENTS_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {}

  playNotificationSound();
  return showDeviceNotification({
    ...opts,
    tag: opts.tag || eventKey,
    requireInteraction: true,
  });
}

/**
 * Sends a notification from Admin, saves it to Supabase / cloud storage and local cache,
 * broadcasts it to all connected users in realtime, and triggers device Web Notification.
 */
export async function broadcastNotification(
  title: string,
  message: string,
  priority: 'normal' | 'urgent' = 'normal',
  target: 'all' | 'students' | 'parents' = 'all'
): Promise<PlatformNotification> {
  const newNotif: PlatformNotification = {
    id: `notif-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
    title,
    message,
    senderName: 'المشرف العام (إدارة المنصة)',
    timestamp: new Date().toLocaleDateString('ar-EG', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }),
    priority,
    target,
    read: false,
  };

  const current = getSavedNotifications();
  const updated = [newNotif, ...current.filter((n) => n.id !== newNotif.id)];
  
  // Persists to Supabase / cloud + localStorage + dispatches event
  saveNotifications(updated);

  // Play auditory feedback
  playNotificationSound();

  // Trigger Device Web Notification via Service Worker / Notification API
  void showDeviceNotification({
    title,
    body: message,
    tag: newNotif.id,
    requireInteraction: priority === 'urgent',
  });

  return newNotif;
}

/**
 * Deletes a single notification by id from Supabase / cloud storage, server disk & local storage
 */
export function deleteNotification(id: string): void {
  addDeletedNotificationId(id);
  const current = getSavedNotifications();
  const updated = current.filter((n) => n.id !== id);
  saveNotifications(updated);
  getClientAuthHeaders()
    .then((headers) =>
      fetch(`/api/notifications/${encodeURIComponent(id)}`, { method: 'DELETE', headers })
    )
    .catch(() => {});
}

/**
 * Clears all notifications from Supabase / cloud storage, server disk & local storage
 */
export function clearAllNotifications(): void {
  const current = getSavedNotifications();
  current.forEach((n) => {
    if (n?.id) addDeletedNotificationId(n.id);
  });
  saveNotifications([]);
  getClientAuthHeaders()
    .then((headers) => fetch('/api/notifications', { method: 'DELETE', headers }))
    .catch(() => {});
}

/**
 * Requests device notification permissions from user
 */
export async function requestDeviceNotificationPermission(): Promise<NotificationPermission | 'unsupported'> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }

  try {
    const permission = await Notification.requestPermission();
    return permission;
  } catch (e) {
    console.warn('Error requesting notification permission', e);
    return 'denied';
  }
}
