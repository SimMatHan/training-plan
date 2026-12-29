// Påmindelser (Web Push): VAPID-signaturen, hvilke dage der mindes, og cron-jobbet.
import { beforeEach, describe, expect, it } from 'vitest';
import { getActivePlan } from '../worker/services/plan';
import { getVapidKeys, goalMessages, kindsAt, mobilityDay, sendDueReminders, subscribePush, vapidAuthorization } from '../worker/services/push';
import { b64url, encryptPush, fromB64url } from '../worker/services/webpush';
import type { Goal, GoalMilestone } from '../shared/goals';
import type { PushMessage } from '../shared/reminders';
import { call, createWorld, type World } from './world';

const APPLE = 'https://web.push.apple.com/QGxhYmVs';
// Uge 2: mandag 5/10 styrke (rehab-a), tirsdag 6/10 løb (rh). 6:00 dansk sommertid = 4:00 UTC.
const TUESDAY_6 = new Date('2026-10-06T04:00:00.000Z');
const MONDAY_6 = new Date('2026-10-05T04:00:00.000Z');

let w: World;
beforeEach(async () => {
  w = await createWorld();
});

/** En enhed med egne nøgler, der kan læse beskederne som en browser. */
async function device() {
  const pair = (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])) as CryptoKeyPair;
  const pub = new Uint8Array((await crypto.subtle.exportKey('raw', pair.publicKey)) as ArrayBuffer);
  const auth = crypto.getRandomValues(new Uint8Array(16));
  const hkdf = async (salt: BufferSource, ikm: BufferSource, info: BufferSource, n: number) =>
    crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']), n * 8);
  const text = (s: string) => new TextEncoder().encode(s);
  async function read(body: Uint8Array<ArrayBuffer>): Promise<PushMessage> {
    const salt = body.slice(0, 16);
    const sender = body.slice(21, 86);
    const key = await crypto.subtle.importKey('raw', sender, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
    const secret = await crypto.subtle.deriveBits({ name: 'ECDH', public: key } as never, pair.privateKey, 256);
    const ikm = await hkdf(auth, secret, new Uint8Array([...text('WebPush: info\0'), ...pub, ...sender]), 32);
    const cek = await crypto.subtle.importKey('raw', await hkdf(salt, ikm, text('Content-Encoding: aes128gcm\0'), 16), 'AES-GCM', false, ['decrypt']);
    const plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: await hkdf(salt, ikm, text('Content-Encoding: nonce\0'), 12) }, cek, body.slice(86)));
    expect(plain.at(-1)).toBe(2);
    return JSON.parse(new TextDecoder().decode(plain.slice(0, -1)));
  }
  return { keys: { p256dh: b64url(pub), auth: b64url(auth) }, read };
}

describe('påmindelser', () => {
  it('laver én VAPID-nøgle og signerer en gyldig JWT', async () => {
    const keys = await getVapidKeys(w.db);
    expect((await getVapidKeys(w.db)).publicKey).toBe(keys.publicKey);
    const auth = await vapidAuthorization(APPLE, keys, 'https://traeningsnav.test', Date.parse('2026-10-06T04:00:00Z'));
    const [, jwt, k] = auth.match(/^vapid t=([^,]+), k=(.+)$/)!;
    expect(k).toBe(keys.publicKey);
    const [h, c, sig] = jwt.split('.');
    expect(JSON.parse(new TextDecoder().decode(fromB64url(c)))).toMatchObject({ aud: 'https://web.push.apple.com', sub: 'https://traeningsnav.test' });
    const pub = await crypto.subtle.importKey('raw', fromB64url(keys.publicKey), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
    expect(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pub, fromB64url(sig), new TextEncoder().encode(`${h}.${c}`))).toBe(true);
  });

  it('minder kun om mobilitet på dage uden styrke, inden for planen', async () => {
    const { plan } = await getActivePlan(w.db, w.simon.athleteId);
    expect(mobilityDay(plan, '2026-10-05', [])).toBe(false);
    expect(mobilityDay(plan, '2026-10-06', [])).toBe(true);
    expect(mobilityDay(plan, '2030-01-01', [])).toBe(false);
  });

  it('cron sender kl. 6 dansk tid, én gang pr. dag, og fjerner udløbne abonnementer', async () => {
    expect((await call(w, w.simon, '/api/me/push', { method: 'POST', json: { endpoint: APPLE } })).status).toBe(200);
    expect(await (await call(w, w.simon, '/api/me/push/status', { method: 'POST', json: { endpoint: APPLE } })).json()).toMatchObject({ subscribed: true, settings: { kinds: ['mobilitet'], until: null } });
    const calls: string[] = [];
    const ok = (async (url: string) => (calls.push(url), new Response(null, { status: 201 }))) as unknown as typeof fetch;

    expect(await sendDueReminders(w.db, 'https://traeningsnav.test', new Date('2026-10-06T05:00:00.000Z'), ok)).toEqual({ sendt: 0 }); // kl. 7
    expect(await sendDueReminders(w.db, 'https://traeningsnav.test', MONDAY_6, ok)).toEqual({ sendt: 0 }); // styrkedag
    expect(await sendDueReminders(w.db, 'https://traeningsnav.test', TUESDAY_6, ok)).toEqual({ sendt: 1 });
    expect(await sendDueReminders(w.db, 'https://traeningsnav.test', TUESDAY_6, ok)).toEqual({ sendt: 0 });
    expect(calls).toEqual([APPLE]);

    const gone = (async () => new Response(null, { status: 410 })) as unknown as typeof fetch;
    expect(await sendDueReminders(w.db, 'https://traeningsnav.test', new Date('2026-10-07T04:00:00.000Z'), gone)).toEqual({ sendt: 0 });
    expect(await (await call(w, w.simon, '/api/me/push/status', { method: 'POST', json: { endpoint: APPLE } })).json()).toMatchObject({ subscribed: false, settings: null });
  });

  it('afviser ukendte push-tjenester', async () => {
    expect((await call(w, w.simon, '/api/me/push', { method: 'POST', json: { endpoint: 'https://example.com/hook' } })).status).toBe(400);
  });

  it('krypterer som eksemplet i RFC 8291, afsnit 5', async () => {
    const pub = fromB64url('BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8');
    const jwk = { kty: 'EC', crv: 'P-256', x: b64url(pub.slice(1, 33)), y: b64url(pub.slice(33)), d: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw' };
    const ecdh = { name: 'ECDH', namedCurve: 'P-256' };
    const sender = {
      privateKey: await crypto.subtle.importKey('jwk', jwk, ecdh, true, ['deriveBits']),
      publicKey: await crypto.subtle.importKey('raw', pub, ecdh, true, []),
    } as CryptoKeyPair;
    const body = await encryptPush(
      'When I grow up, I want to be a watermelon',
      { p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', auth: 'BTBZMqHH6r4Tts7J_aSIgg' },
      { sender, salt: fromB64url('DGv6ra1nlYgDCS1FRnbzlw') },
    );
    expect(b64url(body)).toBe(
      'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN',
    );
  });

  it('kender klokkeslæt og ugedag i dansk tid, sommer og vinter', () => {
    expect(kindsAt(new Date('2026-12-30T05:59:00Z'))).toEqual(['mobilitet']); // ons 6.59
    expect(kindsAt(new Date('2026-12-30T06:00:00Z'))).toEqual(['vejning']); // ons 7.00
    expect(kindsAt(new Date('2026-12-30T06:15:00Z'))).toEqual(['vejning', 'test']);
    expect(kindsAt(new Date('2026-12-31T06:00:00Z'))).toEqual([]); // tor: ingen vejning
    expect(kindsAt(new Date('2027-01-03T17:00:00Z'))).toEqual(['checkin']); // søn 18.00
    expect(kindsAt(new Date('2027-04-04T16:00:00Z'))).toEqual(['checkin']); // sommertid
    expect(kindsAt(new Date('2027-03-20T08:00:00Z'))).toEqual(['maal']);
  });

  describe('med flere påmindelser', () => {
    let phone: Awaited<ReturnType<typeof device>>;
    let got: PushMessage[];
    const deliver = (async (_url: string, init: RequestInit) => {
      expect((init.headers as Record<string, string>)['Content-Encoding']).toBe('aes128gcm');
      got.push(await phone.read(init.body as Uint8Array<ArrayBuffer>));
      return new Response(null, { status: 201 });
    }) as unknown as typeof fetch;
    const run = (at: string, fetcher = deliver) => sendDueReminders(w.db, 'https://traeningsnav.test', new Date(at), fetcher);
    const save = (json: object, now = '2026-10-05T10:00:00Z') => subscribePush(w.db, w.simon.userId, w.simon.athleteId, { endpoint: APPLE, ...json } as never, new Date(now));

    beforeEach(async () => {
      phone = await device();
      got = [];
    });

    it('stopper vejning og check-in efter slutdatoen, som er planens sidste dag fra start', async () => {
      const first = await save({ keys: phone.keys, kinds: ['checkin', 'vejning'] });
      expect(first).toEqual({ kinds: ['vejning', 'checkin'], until: '2027-01-03' });
      expect(await save({ until: '2026-10-11' })).toEqual({ kinds: ['vejning', 'checkin'], until: '2026-10-11' });
      await run('2026-10-07T05:00:00Z'); // ons 7.00
      await run('2026-10-07T05:15:00Z'); // samme dag: ikke igen
      await run('2026-10-11T16:00:00Z'); // søn 18.00, slutdatoen er med
      expect(got.map((m) => [m.tag, m.url])).toEqual([['vejning', '/maal'], ['checkin', '/uge']]);
      await run('2026-10-12T05:00:00Z');
      expect(got).toHaveLength(2);
      // At slå én fra fornyer ikke en passeret slutdato; at slå en til igen gør.
      expect((await save({ kinds: ['vejning'] }, '2026-10-12T10:00:00Z')).until).toBe('2026-10-11');
      expect((await save({ kinds: ['vejning', 'checkin'] }, '2026-10-12T10:00:00Z')).until).toBe('2027-01-03');
    });

    it('prøver igen efter en fejl, men kun inden for en time', async () => {
      await save({ keys: phone.keys, kinds: ['vejning'] });
      const down = (async () => new Response('nede', { status: 500 })) as unknown as typeof fetch;
      expect(await run('2026-10-07T05:00:00Z', down)).toEqual({ sendt: 0 });
      expect(await run('2026-10-07T05:15:00Z')).toEqual({ sendt: 1 });
      expect(await run('2026-10-09T05:00:00Z', down)).toEqual({ sendt: 0 });
      expect(await run('2026-10-09T06:00:00Z')).toEqual({ sendt: 0 });
    });

    it('minder om knee-to-wall hver 14. dag, regnet fra seneste måling', async () => {
      await save({ keys: phone.keys, kinds: ['test'] });
      const measure = (date: string) =>
        call(w, w.simon, '/api/a/simon/sync/push', {
          method: 'POST',
          json: { changes: { mobility_measurements: [{ uuid: crypto.randomUUID(), updated_at: `${date}T06:00:00.000Z`, deleted_at: null, test_id: 1, date, value_right: 8, value_left: 10, value: null, note: null }] } },
        });
      // Planens udgangspunkt er målt 27/9, så den næste er 11/10.
      await run('2026-10-10T05:15:00Z');
      expect(got).toEqual([]);
      await run('2026-10-11T05:15:00Z');
      expect(got).toEqual([expect.objectContaining({ title: 'Mål Knee-to-wall', url: '/mobilitet' })]);
      await run('2026-10-12T05:15:00Z'); // ikke målt endnu, men heller ikke 14 dage siden beskeden
      expect(got).toHaveLength(1);
      expect((await measure('2026-10-13')).status).toBe(200);
      await run('2026-10-25T06:15:00Z'); // 14 dage efter beskeden, men kun 12 efter målingen
      expect(got).toHaveLength(1);
      await run('2026-10-27T06:15:00Z');
      expect(got).toHaveLength(2);
    });

    it('kræver enhedens nøgler for andet end mobilitet', async () => {
      await expect(save({ kinds: ['vejning'] })).rejects.toThrow('nøgler');
      expect((await call(w, w.simon, '/api/me/push', { method: 'POST', json: { endpoint: APPLE, keys: { p256dh: 'kort', auth: 'kort' }, kinds: ['vejning'] } })).status).toBe(400);
    });
  });

  it('samler mål og milepæle på samme dato 14 og 2 dage før', () => {
    const goal = (g: Partial<Goal>) => ({ uuid: 'g', status: 'aktiv', deleted_at: null, priority: 'C', kind: 'styrke', target_date: '2027-04-03', title: 'Hip thrust', ...g }) as Goal;
    const milestone = (m: Partial<GoalMilestone>) => ({ uuid: 'm', goal_uuid: null, deleted_at: null, decided_at: null, kind: 'test', date: '2027-04-03', title: '3 pull-ups', ...m }) as GoalMilestone;
    const goals = [
      goal({}),
      goal({ uuid: 'prag', title: 'Prag', priority: 'A', kind: 'løb' }),
      goal({ uuid: 'v', title: 'Under 90 kg', kind: 'vægt', target_date: '2027-04-02' }),
      goal({ title: 'Droppet', status: 'droppet' }),
    ];
    const milestones = [milestone({}), milestone({ goal_uuid: 'prag', title: 'Prag halvmaraton', kind: 'løb' }), milestone({ title: 'Afgjort', decided_at: '2027-01-01' })];
    expect(goalMessages(goals, milestones, '2027-03-18')).toEqual([]);
    expect(goalMessages(goals, milestones, '2027-03-19')).toMatchObject([{ title: 'Om 14 dage: Under 90 kg', url: '/maal/v' }]);
    const [m] = goalMessages(goals, milestones, '2027-04-01');
    expect(m).toMatchObject({ title: 'Om 2 dage: 3 mål og milepæle', url: '/maal', tag: 'maal-2' });
    expect(m.body).toMatch(/^Prag · Hip thrust · 3 pull-ups\. Gør klar til løbet/);
  });
});
