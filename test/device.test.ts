// To brugere på samme enhed: appens lokale database, udbakke og sync mod den rigtige Worker (uden browser).
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Me } from '../shared/athletes';
import { app } from '../worker/index';
import { deterministicUuid } from '../shared/uuid';
import { createWorld, ORIGIN, type Person, type World } from './world';

const store = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
});
const noop = { addEventListener() {}, removeEventListener() {} };
vi.stubGlobal('window', noop);
vi.stubGlobal('document', { ...noop, visibilityState: 'visible' });

const { openUserDb } = await import('../src/data/db');
const { forgetRevoked, signOut, startUserSession } = await import('../src/data/session');
const { flushOutbox, runSync, stopSync } = await import('../src/data/sync');
const { setMe, getAuth } = await import('../src/lib/auth');
const { moveSession } = await import('../src/data/schedule');
const { setRoundCheck, startActivity } = await import('../src/data/workouts');
const data = await import('../src/data/db');

let w: World;
/** Hvem sessionscookien tilhører, og om der er net. */
let cookie: string;
let online: boolean;
/** Køres efter svaret er hentet, men før appen får det (fx et brugerskift undervejs). */
let between: ((path: string) => Promise<void> | void) | undefined;

beforeEach(async () => {
  stopSync();
  store.clear();
  w = await createWorld();
  for (const p of [w.simon, w.karo]) {
    openUserDb(p.userId);
    await data.deleteUserDb();
  }
  online = true;
  between = undefined;
  vi.stubGlobal('fetch', async (path: string, init: RequestInit = {}) => {
    if (!online) throw new TypeError('Failed to fetch');
    const res = await app.request(`${ORIGIN}${path}`, { ...init, headers: { ...(init.headers as Record<string, string>), Cookie: cookie, Origin: ORIGIN } }, w.env);
    await between?.(path);
    return res;
  });
});

const me = (p: Person, name: string, extra: Me['athletes'] = []): Me => ({
  user: { id: p.userId, name, isAdmin: false, onboarded: true },
  athletes: [{ slug: p.slug, name, role: 'ejer' }, ...extra],
});
async function login(p: Person, name: string) {
  cookie = p.cookie;
  const m = me(p, name);
  openUserDb(p.userId);
  setMe(m);
  startUserSession(m);
  await flushOutbox();
}
const count = (table: string, athleteId: number) => w.db.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE athlete_id = ? AND deleted_at IS NULL`).bind(athleteId).first<number>('n');

describe('samme enhed, to brugere', () => {
  it('den næste bruger ser intet fra den forrige, og log ud sletter den lokale database', async () => {
    await login(w.simon, 'Simon');
    await startActivity({ name: 'Padel', date: '2026-10-05', weekNo: null, planVersion: null });
    store.set('traeningsnav.perSide', '["row"]');
    store.set('traeningsnav.viewAthlete', 'simon');
    expect(await flushOutbox()).toBe(0);
    expect(await data.db.workouts.count()).toBe(1);
    await signOut();
    expect(getAuth()).toEqual({ status: 'out', me: null });
    expect([...store.keys()]).toEqual([]);
    expect((await indexedDB.databases()).map((d) => d.name)).not.toContain(data.dbName(w.simon.userId));

    await login(w.karo, 'Karo');
    await runSync();
    expect(await data.db.workouts.count()).toBe(0);
    expect(await data.db.mobility_measurements.count()).toBe(0);
  });

  it('udløbet login: den forriges usendte logs bevares, vises ikke for den næste og sendes, når han er tilbage', async () => {
    await login(w.simon, 'Simon');
    online = false;
    await startActivity({ name: 'Padel', date: '2026-10-05', weekNo: null, planVersion: null });
    expect(await flushOutbox()).toBe(1);
    store.set('traeningsnav.perSide', '["row"]');
    online = true;
    await login(w.karo, 'Karo');
    await runSync();
    expect(await data.db.workouts.count()).toBe(0);
    expect(await data.db.outbox.count()).toBe(0);
    expect(await count('workouts', w.karo.athleteId)).toBe(0);
    await vi.waitFor(() => expect(store.has('traeningsnav.perSide')).toBe(false));

    await login(w.simon, 'Simon');
    await runSync();
    expect(await data.db.outbox.count()).toBe(0);
    expect(await count('workouts', w.simon.athleteId)).toBe(1);
    expect(await count('workouts', w.karo.athleteId)).toBe(0);
  });

  it('et svar, der kommer efter et brugerskift, lander ikke hos den nye bruger', async () => {
    await login(w.simon, 'Simon');
    await startActivity({ name: 'Padel', date: '2026-10-05', weekNo: null, planVersion: null });
    await flushOutbox();
    // Simon henter alt forfra; mens svaret er undervejs, skifter enheden til Karo.
    await data.db.kv.delete('syncCursor');
    between = (path) => {
      if (!path.includes('/a/simon/sync/pull')) return;
      between = undefined;
      openUserDb(w.karo.userId);
      setMe(me(w.karo, 'Karo'));
    };
    await runSync();
    expect(data.db.name).toBe(data.dbName(w.karo.userId));
    expect(await data.db.workouts.count()).toBe(0);
    expect(await data.db.kv.get('syncCursor')).toBeUndefined();
  });

  it('kopier af en atlet slettes, når trænerrollen er fjernet', async () => {
    await login(w.simon, 'Simon');
    await data.db.kv.bulkPut([
      { key: 'remote:karo:/goals', value: 1 },
      { key: 'remote:simon:/goals', value: 1 },
    ]);
    await forgetRevoked(me(w.simon, 'Simon'));
    expect(await data.db.kv.where('key').startsWith('remote:').primaryKeys()).toEqual(['remote:simon:/goals']);
  });
});

describe('samme uge, session og dato hos begge atleter', () => {
  it('begges flytninger og mobilitetsrunder gemmes', async () => {
    for (const [p, name, day] of [[w.simon, 'Simon', 3], [w.karo, 'Karo', 4]] as const) {
      await login(p, name);
      await moveSession(1, 'styrke-a', day, 1);
      await setRoundCheck('2026-10-05', 'morgen', 'hip-cars', true);
      expect(await flushOutbox()).toBe(0);
    }
    for (const [p, day] of [[w.simon, 3], [w.karo, 4]] as const) {
      expect(await w.db.prepare('SELECT day FROM schedule_overrides WHERE athlete_id = ?').bind(p.athleteId).all().then((r) => r.results)).toEqual([{ day }]);
      expect(await count('mobility_round_checks', p.athleteId)).toBe(1);
    }
  });

  it('en flytning fra før (uuid uden atlet) rettes videre og får ingen dublet', async () => {
    await login(w.simon, 'Simon');
    const uuid = await deterministicUuid('flyt', 1, 'styrke-a');
    await data.db.schedule_overrides.put({ uuid, week_no: 1, session_id: 'styrke-a', day: 2, planned_day: 1, updated_at: '2026-10-01T00:00:00.000Z', deleted_at: null });
    await moveSession(1, 'styrke-a', 5, 1);
    await flushOutbox();
    expect((await w.db.prepare('SELECT uuid, day FROM schedule_overrides').all()).results).toEqual([{ uuid, day: 5 }]);
  });

  it('en post med en anden atlets uuid meldes afvist og bliver i udbakken; resten sendes', async () => {
    const uuid = await deterministicUuid('flyt', 1, 'styrke-a');
    const row = (day: number) => ({ uuid, week_no: 1, session_id: 'styrke-a', day, planned_day: 1, updated_at: `2026-10-0${day}T00:00:00.000Z`, deleted_at: null });
    await login(w.simon, 'Simon');
    await data.db.schedule_overrides.put(row(2));
    await moveSession(1, 'styrke-a', 2, 1);
    await flushOutbox();
    await login(w.karo, 'Karo');
    await data.db.schedule_overrides.put(row(3));
    await moveSession(1, 'styrke-a', 4, 1);
    await startActivity({ name: 'Løb', date: '2026-10-05', weekNo: null, planVersion: null });
    expect(await flushOutbox()).toBe(1);
    expect((await data.db.outbox.toArray()).map((o) => o.table)).toEqual(['schedule_overrides']);
    expect(await count('workouts', w.karo.athleteId)).toBe(1);
    expect((await w.db.prepare('SELECT day, athlete_id FROM schedule_overrides').all()).results).toEqual([{ day: 2, athlete_id: w.simon.athleteId }]);
  });
});

