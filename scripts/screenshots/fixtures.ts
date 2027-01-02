// Falske API-svar til screenshots: Simon med planversion 1 og fem ugers historik, set fra
// mandag i uge 6. Ingen server, ingen passkey: Playwright svarer på /api i stedet.
import planJson from '../../plan/plan.v1.json' with { type: 'json' };
import type { Me, Profile, Sharing, PasskeyInfo } from '../../shared/athletes';
import type { CalendarInfo } from '../../shared/calendar';
import type { CorosActivity, CorosConnection } from '../../shared/coros';
import type { WithingsState } from '../../shared/withings';
import type { CorosOverview, Goal, GoalMilestone, GoalProposal, MetricSnapshot } from '../../shared/goals';
import { DEFAULT_THRESHOLDS } from '../../shared/painRules';
import { PlanSchema, type Exercise } from '../../shared/plan.schema';
import type { McpAuditEntry } from '../../shared/proposals';
import type { ExerciseNote, MobilityMeasurement, PainScore, PlanVersionMeta, SetLog, Workout } from '../../shared/records.schema';
import { dateOfDay, resolveStrengthSession } from '../../shared/resolve';
import { weightStep } from '../../src/logic/wheel';
import { buildYogaRoutine } from '../../shared/yoga';

export const NOW = '2026-11-02T08:30:00+01:00';
export const plan = PlanSchema.parse(planJson);

const ts = (date: string, hour = 17) => `${date}T${String(hour).padStart(2, '0')}:00:00.000Z`;
let n = 0;
const uuid = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
const nextDay = (date: string) => new Date(Date.parse(date + 'T00:00:00Z') + 86_400_000).toISOString().slice(0, 10);

export const me: Me = { user: { id: 1, name: 'Simon', isAdmin: true, onboarded: true }, athletes: [{ slug: 'simon', name: 'Simon', role: 'ejer' }] };

export const meta: PlanVersionMeta = { id: 1, version: 1, created_at: '2026-10-07T12:00:00.000Z', source: 'seed', note: null, based_on_version: null, is_active: true };

export const profile: Profile = {
  athlete: { slug: 'simon', name: 'Simon', thresholdHr: 172 },
  role: 'ejer',
  monitors: [{ id: 1, label: 'Venstre lyske', active: true, sort: 1, thresholds: DEFAULT_THRESHOLDS }],
  mobilityTests: [{ id: 1, name: 'Knee-to-wall', unit: 'cm', per_side: true, active: true, instructions: 'Stå med tæerne mod væggen og før knæet frem.' }],
};

// Startvægte pr. øvelse; ellers efter vægttrin. Stigning pr. uge.
const START: Record<string, [number, number]> = {
  rdl: [40, 2.5],
  'enbens-rdl': [13, 1],
  'bulgarian-split-squat': [8, 1],
  'hip-thrust': [50, 5],
  'lat-pulldown': [35, 2.5],
  'siddende-tahaev': [20, 2.5],
  'enbens-tahaev': [10, 1],
  'pallof-press': [10, 0],
};

function weight(ex: Exercise, week: number) {
  const [start, inc] = START[ex.id] ?? (weightStep(ex) === 2.5 ? [25, 2.5] : [8, 0.5]);
  return start + (week - 1) * inc;
}

export const workouts: Workout[] = [];
export const sets: SetLog[] = [];
export const notes: ExerciseNote[] = [];
export const pain: PainScore[] = [];

const workout = (w: Partial<Workout> & Pick<Workout, 'date' | 'type'>): Workout => ({
  uuid: uuid(),
  updated_at: ts(w.date, 18),
  deleted_at: null,
  planned_session_id: null,
  planned_day: null,
  plan_version: 1,
  week_no: null,
  started_at: ts(w.date, 16),
  finished_at: ts(w.date, 17),
  rpe: 7,
  note: null,
  source: 'app',
  external_id: null,
  distance_km: null,
  duration_sec: null,
  avg_hr: null,
  activity: null,
  skipped_at: null,
  skip_reason: null,
  layout: null,
  coros_activity_id: null,
  ...w,
});

// Uge 1–5: alt lavet, undtagen den valgfri løbetur i uge 5 og sidste session i uge 2. Lysken er grøn, én gul.
for (const week of plan.weeks.filter((w) => w.weekNo <= 5)) {
  for (const s of week.sessions) {
    if (week.weekNo === 5 && s.optional) continue;
    const session = plan.sessions.find((x) => x.id === s.sessionId)!;
    const date = dateOfDay(week, s.day);
    const kind = session.kind;
    // Uge 2: sidste session sprunget over (som i virkeligheden), så ugekortet viser det.
    if (week.weekNo === 2 && s === week.sessions.at(-1)) {
      workouts.push(workout({ date, type: kind, planned_session_id: session.id, week_no: 2, started_at: null, finished_at: null, rpe: null, skipped_at: ts(date, 7), skip_reason: 'Kalender/tid' }));
      continue;
    }
    const w = workout({
      date,
      type: kind,
      planned_session_id: session.id,
      week_no: week.weekNo,
      ...(kind !== 'styrke' && kind !== 'mobilitet' && { distance_km: s.targetKm?.max ?? 6, duration_sec: Math.round((s.targetKm?.max ?? 6) * 330), avg_hr: 148 }),
    });
    workouts.push(w);
    if (kind === 'styrke') {
      for (const slot of resolveStrengthSession(plan, session.id, week.weekNo).slots)
        for (const ex of slot.exercises) {
          for (const row of ex.rows.filter((r) => !r.optional))
            sets.push({
              uuid: uuid(),
              updated_at: w.updated_at,
              deleted_at: null,
              workout_uuid: w.uuid,
              exercise_id: ex.exercise.id,
              set_no: row.setNo,
              side: row.side,
              weight_kg: ex.exercise.kind === 'weight_reps' ? weight(ex.exercise, week.weekNo) : null,
              reps: ex.exercise.kind === 'time' ? null : (row.reps?.max ?? 8),
              seconds: ex.exercise.kind === 'time' ? (row.seconds?.max ?? 30) : null,
              rpe: null,
              done: true,
            });
          notes.push({ uuid: uuid(), updated_at: w.updated_at, deleted_at: null, workout_uuid: w.uuid, exercise_id: ex.exercise.id, note: null, rpe: 7, variant: null });
        }
    }
    if (kind !== 'mobilitet') {
      const yellow = week.weekNo === 3 && s.day === 4;
      pain.push({ uuid: uuid(), updated_at: w.updated_at, deleted_at: null, monitor_id: 1, workout_uuid: w.uuid, date, kind: 'under', score: yellow ? 4 : 2 });
      pain.push({ uuid: uuid(), updated_at: w.updated_at, deleted_at: null, monitor_id: 1, workout_uuid: w.uuid, date: nextDay(date), kind: 'morgen', score: yellow ? 1 : 0 });
    }
  }
}

/**
 * Variant til screenshots af smertetendensen: morgenscorerne i uge 5 er 2 (stadig grønne, men stigende mod 0 ugen før),
 * og et løb søndag venter på morgenspørgsmålet mandag.
 */
export const sundayRun = workout({ date: '2026-11-01', type: 'løb', activity: 'Løb', rpe: 4, distance_km: 5, duration_sec: 1680, avg_hr: 141 });
export const painRising: PainScore[] = [
  ...pain.map((p) => (p.kind === 'morgen' && p.date >= '2026-10-27' ? { ...p, score: 2 } : p)),
  { uuid: uuid(), updated_at: sundayRun.updated_at, deleted_at: null, monitor_id: 1, workout_uuid: sundayRun.uuid, date: sundayRun.date, kind: 'under', score: 2 },
];

export const measurements: MobilityMeasurement[] = [
  ['2026-09-27', 5, 7],
  ['2026-10-11', 5.5, 7],
  ['2026-10-25', 6, 6.5],
].map(([date, r, l]) => ({ uuid: uuid(), updated_at: ts(String(date)), deleted_at: null, test_id: 1, date: String(date), value_right: Number(r), value_left: Number(l), value: null, note: null }));

export const sharing: Sharing = { access: [{ userId: 1, name: 'Simon', role: 'ejer', grantedAt: '2026-10-07T12:00:00.000Z' }, { userId: 2, name: 'Karo', role: 'traener', grantedAt: '2026-10-08T12:00:00.000Z' }], candidates: [] };
export const passkeys: PasskeyInfo[] = [{ id: 1, label: 'iPhone', createdAt: '2026-10-07T12:00:00.000Z', lastUsedAt: '2026-11-01T07:00:00.000Z' }];
export const calendar: CalendarInfo = {
  hasFeed: true,
  settings: (['styrke', 'løb', 'cardio'] as const).map((t) => ({ session_type: t, all_day: t !== 'styrke', start_time: t === 'styrke' ? '07:00' : null, duration_min: t === 'styrke' ? 60 : null, updated_at: null })),
  showGoals: true,
  showMilestones: true,
};
export const audit: McpAuditEntry[] = [
  { at: '2026-11-01T19:02:00.000Z', tool: 'get_week', ok: true, error: null, durationMs: 40 },
  { at: '2026-11-01T19:03:00.000Z', tool: 'add_note', ok: true, error: null, durationMs: 51 },
];

// Yoga: en rutine på 20 min til hofter og ankler (knee-to-wall: højre er strammest), mandag i uge 6.
export const yogaRoutine = buildYogaRoutine({ minutes: 20, areas: ['hofter', 'ankler'], tight: { ankler: 'H' } });
export const planWithYoga = PlanSchema.parse({
  ...planJson,
  sessions: [
    ...planJson.sessions,
    {
      id: 'yoga',
      name: 'Yoga · hofter og ankler',
      colorKey: 'mobility',
      kind: 'mobilitet',
      durationMin: { min: 20, max: 20 },
      notes: ['Knee-to-wall: højre 6 cm, venstre 6,5 cm → højre side er strammest og får længere tid'],
      yoga: yogaRoutine,
    },
  ],
  weeks: planJson.weeks.map((w) => (w.weekNo === 6 ? { ...w, sessions: [{ sessionId: 'yoga', day: 1, label: 'Yoga · hofter og ankler (20 min)' }, ...w.sessions] } : w)),
});
// Mobilitetsblokken som morgenrunde (mobility.schedule), som i planer med "mobilitet hver morgen".
export const planWithRounds = PlanSchema.parse({ ...planJson, mobility: { ...planJson.mobility, schedule: ['morgen'] } });
/** Som Simons plan version 25: mobilitetsblok med morgenrunde, men ingen "mobilitet"-session i sessions. */
export const planWithoutMobilitySession = { ...planWithRounds, sessions: planWithRounds.sessions.filter((s) => s.id !== 'mobilitet') };
/** Variant: ugen har ingen planlagte pas. */
export const planEmptyWeek = { ...plan, weeks: plan.weeks.map((w) => (w.weekNo === 6 ? { ...w, sessions: [] } : w)) };
export const castToken = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';

// ─── Mål (kun til screenshots: eksempeldata, ingen mål seedes i appen) ──────


const goalBase = { exercise_id: null, parent_uuid: null, target_tolerance: null, unit: null, baseline_value: null, baseline_date: null, status: 'aktiv', note: null, source: 'app', created_at: ts('2026-10-01'), updated_at: ts('2026-10-01'), deleted_at: null } as const;
export const goalRace: Goal = { ...goalBase, uuid: '10000000-0000-4000-8000-000000000001', title: 'Halvmaraton (eksempel)', kind: 'løb', priority: 'A', target_date: '2027-04-03', metric_key: 'prognose_halvmaraton_sek', target_value: 6300, direction: 'min', source: 'claude' };
export const goalWeight: Goal = { ...goalBase, uuid: '10000000-0000-4000-8000-000000000002', title: 'Vægt 80 ± 1 kg (eksempel)', kind: 'vægt', priority: 'B', target_date: '2027-03-01', metric_key: 'kropsvaegt_kg', target_value: 80, target_tolerance: 1, direction: 'hold' };
export const goalStrength: Goal = { ...goalBase, uuid: '10000000-0000-4000-8000-000000000003', title: 'Hip thrust 100 kg (eksempel)', kind: 'styrke', priority: 'B', exercise_id: 'hip-thrust', target_date: '2027-02-01', metric_key: 'e1rm:hip-thrust', target_value: 100, direction: 'max' };
export const goalGroin: Goal = { ...goalBase, uuid: '10000000-0000-4000-8000-000000000004', title: 'Rolig lyske (eksempel)', kind: 'andet', priority: 'C', target_date: '2027-01-31', metric_key: null, target_value: null, direction: null };
export const goalGroinProcess: Goal = { ...goalBase, uuid: '10000000-0000-4000-8000-000000000005', title: 'Lysken grøn i 85 % af sessionerne', kind: 'proces', priority: 'C', parent_uuid: goalGroin.uuid, target_date: '2027-01-31', metric_key: 'smerte_groen_andel:1', target_value: 0.85, direction: 'max' };
export const goals: Goal[] = [goalRace, goalWeight, goalStrength, goalGroin, goalGroinProcess];

const msBase = { criteria: null, outcome: null, decided_at: null, source: 'app', created_at: ts('2026-10-01'), updated_at: ts('2026-10-01'), deleted_at: null, end_date: null } as const;
export const milestones: GoalMilestone[] = [
  { ...msBase, uuid: '20000000-0000-4000-8000-000000000001', goal_uuid: goalRace.uuid, date: '2027-04-03', kind: 'løb', title: 'Halvmaraton (eksempel)' },
  { ...msBase, uuid: '20000000-0000-4000-8000-000000000002', goal_uuid: goalRace.uuid, date: '2026-11-21', kind: 'test', title: '5 km test', criteria: 'Under 23:00' },
  { ...msBase, uuid: '20000000-0000-4000-8000-000000000003', goal_uuid: null, date: '2026-12-21', end_date: '2026-12-27', kind: 'blokering', title: 'Juleferie (eksempel)' },
  { ...msBase, uuid: '20000000-0000-4000-8000-000000000004', goal_uuid: goalRace.uuid, date: '2027-01-09', kind: 'checkpoint', title: 'Checkpoint: 10 km rolig' },
];

const snap = (date: string, metric_key: string, value: number, unit: string, source: MetricSnapshot['source'] = 'coros'): MetricSnapshot => ({ uuid: uuid(), date, metric_key, value, unit, source, meta_json: null, created_at: ts(date, 7), updated_at: ts(date, 7), deleted_at: null });
const weeksBack = (k: number) => new Date(Date.parse('2026-11-01T00:00:00Z') - k * 7 * 86_400_000).toISOString().slice(0, 10);
export const snapshots: MetricSnapshot[] = [
  ...[6880, 6840, 6815, 6790, 6760, 6745, 6720].map((v, i) => snap(weeksBack(6 - i), 'prognose_halvmaraton_sek', v, 'sek')),
  ...[47.1, 47.3, 47.6, 47.8, 48.0, 48.2].map((v, i) => snap(weeksBack(5 - i), 'vo2max', v, 'ml/kg/min')),
  ...[171, 170, 169, 168].map((v, i) => snap(weeksBack(6 - i * 2), 'taerskelpuls', v, 'bpm')),
  ...[300, 296, 293, 291].map((v, i) => snap(weeksBack(6 - i * 2), 'taerskeltempo_sek_km', v, 'sek/km')),
  ...[52, 51, 53, 50, 49, 50, 48].map((v, i) => snap(weeksBack(6 - i), 'hvilepuls', v, 'bpm')),
  ...[58, 61, 57, 63, 66, 64, 68].map((v, i) => snap(weeksBack(6 - i), 'hrv_nat', v, 'ms')),
  ...[310, 340, 280, 360, 390, 420].map((v, i) => snap(weeksBack(5 - i), 'traeningsbelastning_7d', v, 'point')),
  ...[
    ['2026-10-12', 82.4],
    ['2026-10-14', 82.1],
    ['2026-10-17', 81.9],
    ['2026-10-20', 81.8],
    ['2026-10-23', 81.5],
    ['2026-10-26', 81.6],
    ['2026-10-29', 81.2],
    ['2026-11-01', 81.0],
  ].map(([d, v]) => snap(String(d), 'kropsvaegt_kg', Number(v), 'kg', 'manuel')),
  snap('2026-10-29', 'kropsvaegt_kg', 81.6, 'kg', 'coros'),
];

/** Daglige eksempelmålinger fra COROS (90 dage, med huller) og aktiviteter fra uret. Opdigtede tal. */
const wave = (i: number, mid: number, amp: number) => Math.round(mid + amp * Math.sin(i * 1.7) + (amp / 2) * Math.cos(i * 0.6));
export const dailySnapshots: MetricSnapshot[] = Array.from({ length: 70 }, (_, i) => {
  const date = new Date(Date.parse('2026-11-02T00:00:00Z') - i * 86_400_000).toISOString().slice(0, 10);
  const withMeta = (s: MetricSnapshot, meta: object) => ({ ...s, meta_json: JSON.stringify(meta) });
  return [
    ...(i % 17 === 4 ? [] : [withMeta(snap(date, 'soevn_min', wave(i, 440, 40), 'min'), { dyb: 19, let: 57, rem: 19, vaagen: 5 }), snap(date, 'soevn_score', wave(i, 80, 8), 'point')]),
    ...(i % 17 === 4 || i === 6 ? [] : [withMeta(snap(date, 'hrv_nat', wave(i, 64, 8), 'ms'), { lav: 52, hoej: 76, basis: 64 })]),
    ...(i === 9 ? [] : [snap(date, 'hvilepuls', wave(i, 48, 2), 'bpm')]),
    snap(date, 'restitution_pct', Math.min(100, wave(i, 92, 8)), '%'),
    snap(date, 'traeningsbelastning_7d', wave(i, 300, 60), 'point'),
  ];
}).flat();

const lastRun = [...workouts].filter((w) => w.type === 'løb').sort((a, b) => a.date.localeCompare(b.date)).at(-1)!;
export const corosActivities: CorosActivity[] = [
  {
    id: '1', sportType: 100, name: 'Outdoor Run', date: lastRun.date, startedAt: `${lastRun.date}T08:00:00.000Z`, endedAt: `${lastRun.date}T08:34:00.000Z`, durationSec: 2010, distanceM: 6240, avgHr: 148, maxHr: 169, cadence: 166, elevGainM: 28, calories: 480,
    laps: [342, 331, 327, 322, 318, 311, 78].map((sek, i) => ({ m: i === 6 ? 240 : 1000, sek, puls: 140 + i * 3, max: 150 + i * 3 })),
    hr: [104, 128, 139, 143, 142, 145, 147, 144, 146, 149, 148, 150, 147, 149, 152, 151, 153, 150, 152, 154, 153, 155, 157, 154, 158, 160, 159, 162, 163, 165, 166, 168, 169, 151],
    detailed: true, workoutUuid: lastRun.uuid,
  },
];
/** Et løb onsdag i uge 6, der kun er på uret. */
export const todaysRun: CorosActivity = { ...corosActivities[0], id: '2', date: '2026-11-04', startedAt: '2026-11-04T15:00:00.000Z', endedAt: '2026-11-04T15:34:00.000Z', workoutUuid: null };
export const corosConnected: CorosConnection = { status: 'aktiv', connectedAt: '2026-08-20T07:00:00.000Z', lastSuccess: '2026-11-02T07:20:00.000Z', lastAttempt: '2026-11-02T07:20:00.000Z', lastError: null, backfill: null };
export const corosNone: CorosConnection = { status: 'ingen', connectedAt: null, lastSuccess: null, lastAttempt: null, lastError: null, backfill: null };
export const corosExpired: CorosConnection = { ...corosConnected, status: 'udløbet', lastSuccess: '2026-10-28T07:20:00.000Z', lastError: 'COROS-login er udløbet.' };
/** Variant: under historikken, med en kilde der fejlede. */
export const corosPartial: CorosConnection = { ...corosConnected, lastError: 'Kunne ikke hente: søvn.', backfill: { done: 44, total: 90 } };

/** Withings: forbundet, klar til login, og en server der ikke er sat op. */
export const withingsConnected: WithingsState = { status: 'aktiv', ready: true, callbackUrl: null, connectedAt: '2026-10-01T07:00:00.000Z', lastSuccess: '2026-11-02T06:20:00.000Z', lastAttempt: '2026-11-02T06:59:00.000Z', lastError: null };
export const withingsReady: WithingsState = { ...withingsConnected, status: 'ingen', connectedAt: null, lastSuccess: null, lastAttempt: null };
export const withingsSetup: WithingsState = { ...withingsReady, ready: false, callbackUrl: 'https://traeningsnav.example.workers.dev/api/withings/callback' };
export const bodySnapshots: MetricSnapshot[] = Array.from({ length: 12 }, (_, i) => {
  const date = weeksBack(11 - i);
  return [snap(date, 'kropsvaegt_kg', 83.4 - i * 0.22, 'kg', 'withings'), snap(date, 'fedtprocent_pct', Math.round((21.8 - i * 0.12 + (i % 3) * 0.2) * 10) / 10, '%', 'withings'), snap(date, 'muskelmasse_kg', Math.round((61.9 + i * 0.05 - (i % 2) * 0.2) * 10) / 10, 'kg', 'withings')];
}).flat();

export const goalProposal: GoalProposal = {
  id: '30000000-0000-4000-8000-000000000001',
  createdAt: '2026-11-01T19:00:00.000Z',
  summary: 'Tilføj en 10 km-test før juleferien',
  rationale: 'Prognosen er faldet 2:40 på seks uger. En test giver et rigtigt tal at sammenligne med, før blokken efter jul planlægges.',
  status: 'afventer',
  decidedAt: null,
  diff: ['Ny milepæl: 📏 Test · 12. dec · 10 km test (Halvmaraton (eksempel))', 'Halvmaraton (eksempel): note tilføjet'],
};

export const corosOverview: CorosOverview = {
  corosSenest: '2026-11-01',
  metrikker: [
    { metricKey: 'prognose_halvmaraton_sek', dato: '2026-11-01', vaerdi: 6720, kilde: 'coros' },
    { metricKey: 'vo2max', dato: '2026-11-01', vaerdi: 48.2, kilde: 'coros' },
    { metricKey: 'hvilepuls', dato: '2026-11-01', vaerdi: 48, kilde: 'coros' },
    { metricKey: 'hrv_nat', dato: '2026-11-01', vaerdi: 68, kilde: 'coros' },
    { metricKey: 'kropsvaegt_kg', dato: '2026-11-01', vaerdi: 81, kilde: 'manuel' },
    { metricKey: 'kropsvaegt_kg', dato: '2026-10-29', vaerdi: 81.6, kilde: 'coros' },
  ],
  loebFraUret: { antal: 4, senest: '2026-10-31' },
};

/** Variant: lysken gul ved seneste session (smerte går forud for fremdrift). */
export const painYellow: PainScore[] = (() => {
  const last = [...pain].filter((p) => p.kind === 'under').sort((a, b) => a.date.localeCompare(b.date)).at(-1)!;
  return pain.map((p) => (p.uuid === last.uuid ? { ...p, score: 4 } : p));
})();

/** De seneste morgenscorer, ældste først; resten af historikken er uændret. */
const lastMornings = (scores: number[]): PainScore[] => {
  const last = [...pain].filter((p) => p.kind === 'morgen').sort((a, b) => a.date.localeCompare(b.date)).slice(-scores.length);
  return pain.map((p) => {
    const i = last.findIndex((l) => l.uuid === p.uuid);
    return i < 0 ? p : { ...p, score: scores[i] };
  });
};
/** Varianter til I dag: gul og rød morgenscore efter ugens sidste løb. */
export const painYellowMorning = lastMornings([1, 2, 1, 2, 3]);
export const painRedMorning = lastMornings([1, 2, 1, 2, 6]);

/** Et forslag til planen, der venter på godkendelse. */
export const planProposals = [{ id: 7, createdAt: '2026-11-01T19:00:00.000Z', summary: 'Flyt Styrke B til fredag, så der er en dag mellem tærskel og ben', rationale: 'Eksempel.', status: 'afventer', decidedAt: null, baseVersion: 1 }];
