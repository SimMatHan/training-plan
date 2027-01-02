// Påmindelser som push-beskeder på denne enhed (Web Push). På iPhone kræver det, at appen er føjet
// til hjemmeskærmen (iOS 16.4+); i Safari-fanen findes PushManager ikke.
import type { ReminderSettings } from '../../shared/reminders';
import { api } from './api';

export type PushSupport = 'ok' | 'hjemmeskaerm' | 'nej';

const standalone = () => matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
const ios = () => /iPhone|iPad|iPod/.test(navigator.userAgent);

export function pushSupport(): PushSupport {
  if ('serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window) return 'ok';
  return ios() && !standalone() ? 'hjemmeskaerm' : 'nej';
}

const fromB64url = (s: string) => {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
};

async function registration() {
  return navigator.serviceWorker.ready;
}

const b64url = (buffer: ArrayBuffer | null) => (buffer ? btoa(String.fromCharCode(...new Uint8Array(buffer))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') : '');

/** Enhedens valg, hvis den er slået til og kendt af serveren. */
export async function currentReminders(): Promise<ReminderSettings | null> {
  const sub = await (await registration()).pushManager.getSubscription();
  if (!sub) return null;
  return (await api<{ settings: ReminderSettings | null }>('/me/push/status', { method: 'POST', json: { endpoint: sub.endpoint } })).settings;
}

/** Gemmer enhedens valg og beder om lov første gang. Kaldes fra et tryk (iOS kræver det for tilladelsen). */
export async function saveReminders(change: Partial<{ kinds: ReminderSettings['kinds']; until: string }>): Promise<ReminderSettings> {
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') throw new Error('Notifikationer er ikke tilladt. Slå dem til for appen under Indstillinger → Notifikationer på telefonen.');
  const { publicKey } = await api<{ publicKey: string }>('/me/push/key');
  const reg = await registration();
  let sub = await reg.pushManager.getSubscription();
  // Et abonnement med en anden nøgle (fx fra før) kan ikke bruges.
  const key = sub?.options.applicationServerKey;
  if (sub && key && new Uint8Array(key).join() !== fromB64url(publicKey).join()) {
    await sub.unsubscribe();
    sub = null;
  }
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: fromB64url(publicKey) });
  // Nøglerne bruges til at kryptere beskederne, så kun denne enhed kan læse dem.
  const keys = { p256dh: b64url(sub.getKey('p256dh')), auth: b64url(sub.getKey('auth')) };
  return (await api<{ settings: ReminderSettings }>('/me/push', { method: 'POST', json: { endpoint: sub.endpoint, keys, ...change } })).settings;
}

export async function disablePush(): Promise<void> {
  const sub = await (await registration()).pushManager.getSubscription();
  if (!sub) return;
  await api('/me/push', { method: 'DELETE', json: { endpoint: sub.endpoint } });
  await sub.unsubscribe();
}

/**
 * Afmelder enheden, når brugeren logger ud eller en anden logger ind, så den ikke fortsat får den forriges påmindelser.
 * Uden net opsiges abonnementet kun her; serveren fjerner det, når push-tjenesten afviser næste besked.
 */
export async function forgetPush(): Promise<void> {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) return;
  const sub = await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription();
  if (!sub) return;
  await api('/me/push', { method: 'DELETE', json: { endpoint: sub.endpoint }, anonymous: true }).catch(() => {});
  await sub.unsubscribe();
}

export async function testPush(): Promise<void> {
  const sub = await (await registration()).pushManager.getSubscription();
  if (!sub) throw new Error('Påmindelser er ikke slået til');
  const { result } = await api<{ result: string }>('/me/push/test', { method: 'POST', json: { endpoint: sub.endpoint } });
  if (result !== 'sendt') throw new Error(result === 'udløbet' ? 'Abonnementet er udløbet. Slå påmindelser fra og til igen.' : 'Push-tjenesten afviste beskeden. Prøv igen senere.');
}
