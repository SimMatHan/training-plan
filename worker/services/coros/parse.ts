// Tolker COROS' tekstsvar. Hver funktion giver kun det, der faktisk står i svaret; ukendte linjer springes over.
// Et svar, der hverken har data eller siger "No … found", er et ændret format og kaster, så et hul i data aldrig ligner
// en dag uden måling.
import { z } from 'zod';
import type { CorosRow } from '../../../shared/goals.schema';
import type { CorosLap } from '../../../shared/coros';
import { CorosError } from './client';

type Row = CorosRow;

const EMPTY = /^no\b.*\b(data|records?)\b/im;
function checked<T>(rows: T[], text: string, what: string): T[] {
  if (!rows.length && !EMPTY.test(text)) throw new CorosError(`Ukendt svar om ${what}`);
  return rows;
}

/** Deler teksten i blokke, der hver starter med en dato på sin egen linje. */
function byDate(text: string, head: RegExp): { date: string; body: string }[] {
  const out: { date: string; body: string }[] = [];
  for (const line of text.split('\n')) {
    const m = line.match(head);
    if (m) out.push({ date: m[1].length === 8 ? `${m[1].slice(0, 4)}-${m[1].slice(4, 6)}-${m[1].slice(6)}` : m[1], body: line.slice(m[0].length) + '\n' });
    else if (out.length) out[out.length - 1].body += line + '\n';
  }
  return out;
}

const num = (body: string, re: RegExp): number | null => {
  const m = body.match(re);
  return m ? Number(m[1].replace(/,/g, '')) : null;
};
/** "7h 18min", "7h", "45 min" → minutter. */
function minutes(s: string | undefined): number | null {
  const m = s?.match(/^(?:(\d+)\s*h)?\s*(?:(\d+)\s*min)?/);
  return m && (m[1] || m[2]) ? Number(m[1] ?? 0) * 60 + Number(m[2] ?? 0) : null;
}
/** "4:26", "26:07", "1:03:34" → sekunder. */
export function seconds(s: string | undefined): number | null {
  if (!s || !/^\d+(:\d{2}){1,2}$/.test(s)) return null;
  return s.split(':').reduce((sum, p) => sum * 60 + Number(p), 0);
}

/** querySleepOverview: hovedsøvnen uden vågen tid, score og faser (procent af søvnperioden). */
export function parseSleep(text: string): Row[] {
  const rows = byDate(text, /^(\d{4}-\d{2}-\d{2})\s*$/).flatMap(({ date, body }) => {
    const asleep = minutes(body.match(/Main Sleep \(asleep\): (.+)/)?.[1]);
    const score = num(body, /Sleep Score: (\d+)/);
    const meta = Object.fromEntries(
      Object.entries({
        dyb: num(body, /Deep Sleep Ratio: ([\d.]+)%/),
        let: num(body, /Light Sleep Ratio: ([\d.]+)%/),
        rem: num(body, /REM Ratio: ([\d.]+)%/),
        vaagen: num(body, /Awake Ratio: ([\d.]+)%/),
      }).filter(([, v]) => v != null),
    ) as Record<string, number>;
    return [
      ...(asleep ? [{ date, metricKey: 'soevn_min', value: asleep, unit: 'min', meta }] : []),
      ...(score ? [{ date, metricKey: 'soevn_score', value: score, unit: 'point' }] : []),
    ];
  });
  return checked(rows, text, 'søvn');
}

/** querySleepHrv: nattens snit med dit normalområde. Rådataene efter vurderingen bruges ikke. */
export function parseHrv(text: string): Row[] {
  const assessment = text.split('Sleep HRV Time Series')[0];
  const rows = byDate(assessment, /^(\d{4}-\d{2}-\d{2}):\s*$/).flatMap(({ date, body }) => {
    const value = num(body, /HRV Avg: ([\d.]+) ms/);
    if (value == null) return [];
    const range = body.match(/Normal Range: ([\d.]+) - ([\d.]+) ms/);
    const base = num(body, /Baseline: ([\d.]+) ms/);
    return [{ date, metricKey: 'hrv_nat', value, unit: 'ms', meta: { ...(range && { lav: Number(range[1]), hoej: Number(range[2]) }), ...(base != null && { basis: base }) } }];
  });
  return checked(rows, assessment, 'HRV');
}

/** queryDailyHealthData(metrics=heartRate): hvilepulsen fra målingen (Test RHR). */
export function parseRestingHr(text: string): Row[] {
  const days = byDate(text, /^--- (\d{8}) ---\s*$/);
  checked(days, text, 'hvilepuls');
  return days.flatMap(({ date, body }) => {
    const value = num(body, /Test RHR: (\d+) bpm/);
    return value == null ? [] : [{ date, metricKey: 'hvilepuls', value, unit: 'bpm' }];
  });
}

/** queryDailyHealthData(metrics=weight). */
export function parseWeight(text: string): Row[] {
  const rows = [...text.matchAll(/^(\d{4}-\d{2}-\d{2}): ([\d.]+)\s*(?:kg)?\s*$/gm)].map((m) => ({ date: m[1], metricKey: 'kropsvaegt_kg', value: Number(m[2]), unit: 'kg' }));
  return checked(rows, text, 'vægt');
}

/** queryEvoLab(recovery) med datoer. */
export function parseRecovery(text: string): Row[] {
  const rows = [...text.matchAll(/^(\d{4}-\d{2}-\d{2}): ([\d.]+)\s*%/gm)].map((m) => ({ date: m[1], metricKey: 'restitution_pct', value: Number(m[2]), unit: '%' }));
  return checked(rows, text, 'restitution');
}

/** queryEvoLab(overview) med datoer: VO2max, tærskel og belastning pr. dag. */
export function parseEvoLab(text: string): Row[] {
  const rows = [...text.matchAll(/^(\d{4}-\d{2}-\d{2}): (.+)$/gm)].flatMap(([, date, body]) => {
    const pace = seconds(body.match(/threshold pace (\d+:\d{2})/)?.[1]);
    const values: [string, number | null, string][] = [
      ['vo2max', num(body, /VO2max ([\d.]+)/), 'ml/kg/min'],
      ['taerskeltempo_sek_km', pace, 'sek/km'],
      ['taerskelpuls', num(body, /threshold HR (\d+)/), 'bpm'],
      ['traeningsbelastning_7d', num(body, /load 7-day ([\d.]+)/), 'point'],
      ['belastningsratio', num(body, /ratio ([\d.]+)/), 'ratio'],
    ];
    return values.flatMap(([metricKey, value, unit]) => (value == null ? [] : [{ date, metricKey, value, unit }]));
  });
  return checked(rows, text, 'form og belastning');
}

/** queryEvoLab(overview) uden datoer: de aktuelle prognoser. De gælder i dag. */
export function parsePredictions(text: string, today: string): Row[] {
  const rows = (
    [
      ['prognose_5km_sek', /^5 km Prediction: ([\d:]+)/m],
      ['prognose_10km_sek', /^10 km Prediction: ([\d:]+)/m],
      ['prognose_halvmaraton_sek', /^Half Marathon Prediction: ([\d:]+)/m],
      ['prognose_maraton_sek', /^Marathon Prediction: ([\d:]+)/m],
    ] as const
  ).flatMap(([metricKey, re]) => {
    const value = seconds(text.match(re)?.[1]);
    return value == null ? [] : [{ date: today, metricKey, value, unit: 'sek' }];
  });
  // En ny løber har ingen prognoser endnu, men svaret har stadig sin overskrift.
  if (!rows.length && !/Fitness Assessment|^no\b/im.test(text)) throw new CorosError('Ukendt svar om prognoser');
  return rows;
}

export interface SportRecord {
  id: string;
  sportType: number;
  name: string;
  date: string;
  startedAt: string | null;
  endedAt: string | null;
  durationSec: number | null;
  distanceM: number | null;
  avgHr: number | null;
  calories: number | null;
}

const inRange = (v: number | null, lo: number, hi: number) => (v != null && v >= lo && v <= hi ? v : null);
const isoFromUnix = (s: number | null) => (s != null && s > 1e9 && s < 1e10 ? new Date(s * 1000).toISOString() : null);

/** querySportRecords. Sted og koordinater læses ikke. */
export function parseRecords(text: string): SportRecord[] {
  const rows = text.split(/\n(?=\d+\. )/).flatMap((block): SportRecord[] => {
    const head = block.match(/^\d+\. (.{1,60}?) — (\d{4}-\d{2}-\d{2})/);
    const ids = block.match(/LabelId: (\d{1,30}) \| SportType: (\d{1,6})/);
    if (!head || !ids) return [];
    const km = num(block, /Distance: ([\d.,]+) km/);
    const m = num(block, /Distance: ([\d.,]+) m\b/);
    return [
      {
        id: ids[1],
        sportType: Number(ids[2]),
        name: head[1],
        date: head[2],
        startedAt: isoFromUnix(num(block, /startTimestamp=(\d+)/)),
        endedAt: isoFromUnix(num(block, /endTimestamp=(\d+)/)),
        durationSec: inRange(seconds(block.match(/Duration: ([\d:]+)/)?.[1]), 1, 172_800),
        distanceM: inRange(km != null ? Math.round(km * 1000) : m, 0, 1_000_000),
        avgHr: inRange(num(block, /Avg HR: (\d+) bpm/), 30, 250),
        calories: inRange(num(block, /Calories: ([\d,]+) kcal/), 0, 50_000),
      },
    ];
  });
  return checked(rows, text, 'aktiviteter');
}

const N = z.number().finite();
const Lap = z.object({ distance: N.optional(), time: N.optional(), avgHr: N.optional(), maxHr: N.optional(), avgCadence: N.optional(), elevGain: N.optional() });
const LapReply = z.object({ lapGroups: z.array(z.object({ type: z.number(), laps: z.array(Lap).max(2000) })).max(50) });

export interface ActivityDetail {
  laps: CorosLap[];
  maxHr: number | null;
  cadence: number | null;
  elevGainM: number | null;
}

export const MAX_LAPS = 120;

/** queryActivityLapData: urets egne omgange (distance i cm) og aktivitetens totaler (gruppe -1). */
export function parseLaps(text: string): ActivityDetail {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    if (EMPTY.test(text)) return { laps: [], maxHr: null, cadence: null, elevGainM: null };
    throw new CorosError('Ukendt svar om splits');
  }
  const reply = LapReply.safeParse(json);
  if (!reply.success) throw new CorosError('Ukendt svar om splits');
  const groups = reply.data.lapGroups;
  const hr = (v: number | undefined) => inRange(v ?? null, 30, 250);
  // Den første gruppe med distance; grupper kan overlappe og må ikke lægges sammen.
  const recorded = groups.find((g) => g.type !== -1 && g.laps.some((l) => (l.distance ?? 0) > 0));
  const laps = (recorded?.laps ?? [])
    .filter((l) => (l.distance ?? 0) > 0 && (l.time ?? 0) > 0)
    .slice(0, MAX_LAPS)
    .map((l) => ({ m: Math.round(l.distance! / 100), sek: Math.round(l.time!), puls: hr(l.avgHr), max: hr(l.maxHr) }));
  const total = groups.find((g) => g.type === -1)?.laps[0];
  const maxes = groups.flatMap((g) => g.laps.map((l) => hr(l.maxHr))).filter((v): v is number => v != null);
  return {
    laps,
    maxHr: hr(total?.maxHr) ?? (maxes.length ? Math.max(...maxes) : null),
    cadence: inRange(total?.avgCadence ?? null, 1, 300),
    elevGainM: inRange(total?.elevGain ?? null, 0, 20_000),
  };
}

/** queryHeartRateTimeSeries for én dag: [tidspunkt i ms, puls] pr. minut. */
export function parseHeartRate(text: string, date: string): [number, number][] {
  const out: [number, number][] = [];
  const midnight = Date.parse(date + 'T00:00:00Z');
  let offset: number | null = null;
  for (const line of text.split('\n')) {
    // Skifter uret tidszone undervejs, starter et nyt afsnit med sin egen forskydning.
    const zone = line.match(/UTC([+-])(\d{2}):(\d{2})/);
    if (zone) offset = (zone[1] === '-' ? -1 : 1) * (Number(zone[2]) * 60 + Number(zone[3]));
    const row = line.match(/^(\d{2}):00 (.+)$/);
    if (!row || offset == null) continue;
    row[2].trim().split(/\s+/).slice(0, 60).forEach((slot, minute) => {
      const values = slot.split('/').map((v) => Number(v.split('+')[0])).filter((v) => v >= 30 && v <= 250);
      if (values.length) out.push([midnight + (Number(row[1]) * 60 + minute - offset!) * 60_000, Math.round(values.reduce((a, b) => a + b, 0) / values.length)]);
    });
  }
  return checked(out, text, 'puls');
}

export const MAX_HR_MINUTES = 720;

/** Puls pr. minut mens aktiviteten varede; null = ingen måling i minuttet. */
export function heartRateDuring(samples: [number, number][], startedAt: string, endedAt: string): (number | null)[] {
  const first = Math.floor(Date.parse(startedAt) / 60_000);
  const last = Math.min(Math.floor(Date.parse(endedAt) / 60_000), first + MAX_HR_MINUTES - 1);
  if (!(last >= first)) return [];
  const byMinute = new Map(samples.map(([t, v]) => [Math.floor(t / 60_000), v]));
  const list = Array.from({ length: last - first + 1 }, (_, i) => byMinute.get(first + i) ?? null);
  return list.some((v) => v != null) ? list : [];
}
