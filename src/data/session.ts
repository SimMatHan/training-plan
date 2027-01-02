// Login og log ud på enheden: åbner brugerens lokale database og starter sync — eller sletter
// det hele igen.
import type { Me } from '../../shared/athletes';
import { forgetMe, setMe } from '../lib/auth';
import { forgetPush } from '../lib/push';
import { db, deleteUserDb, openUserDb, removeLegacyDb } from './db';
import { logout, startSync } from './sync';
import { skipTimer } from './timer';

const DEVICE_USER = 'traeningsnav.deviceUser';
/** Valg gemt på enheden (ikke data). Hører til den bruger, der tog dem. */
const DEVICE_PREFS = ['timer', 'viewAthlete', 'perSide', 'historyTab', 'mobilityView', 'exercisesFolded'].map((k) => `traeningsnav.${k}`);

async function clearDevice() {
  skipTimer();
  try {
    for (const key of [...DEVICE_PREFS, DEVICE_USER]) localStorage.removeItem(key);
  } catch {
    // Ikke kritisk.
  }
  await forgetPush().catch((e) => console.warn('Påmindelser', e));
}

/**
 * En anden bruger end sidst på samme enhed (fx efter et udløbet login eller "Skift bruger"): den forriges valg og
 * påmindelser ryddes. Den forriges lokale database bevares, for den kan have usendte logs.
 */
async function claimDevice(userId: number) {
  try {
    const last = localStorage.getItem(DEVICE_USER);
    if (last !== null && last !== String(userId)) await clearDevice();
    localStorage.setItem(DEVICE_USER, String(userId));
  } catch {
    // Privat tilstand: intet er gemt på enheden.
  }
}

/** Efter login (eller ved start med en kendt bruger): brugerens database og baggrundssync. */
export function startUserSession(me: Me) {
  openUserDb(me.user.id);
  void claimDevice(me.user.id);
  void removeLegacyDb();
  try {
    // API-tokenet fra før fase 5 bruges ikke længere.
    localStorage.removeItem('traeningsnav.token');
  } catch {
    // Ikke kritisk.
  }
  startSync();
}

/** Ny bruger fra serveren (login, invitation). Sender straks det der venter i udbakken. */
export function signedIn(me: Me) {
  openUserDb(me.user.id);
  setMe(me);
  startSync();
}

/** Sletter gemte kopier af atleter, brugeren ikke længere har adgang til (en fjernet trænerrolle). */
export async function forgetRevoked(me: Me): Promise<void> {
  const allowed = me.athletes.map((a) => `remote:${a.slug}:`);
  const keys = (await db.kv.where('key').startsWith('remote:').primaryKeys()).filter((k) => !allowed.some((p) => k.startsWith(p)));
  if (keys.length) await db.kv.bulkDelete(keys);
}

/** Log ud: slet sessionen på serveren, den lokale database og brugeren på enheden. */
export async function signOut() {
  await clearDevice();
  await logout();
  await deleteUserDb();
  forgetMe();
}
