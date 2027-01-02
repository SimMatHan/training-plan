// Metrikregistret: alt målplanlæggeren kan måle, ét sted. Bruges af services (fremdrift), MCP (list_metrikker,
// gem_coros_data), kalenderfeedet og appen (grafer, formattering). Uden zod, så frontenden kan importere det.
//
// To slags metrikker:
//   gemt      ligger i metric_snapshots (COROS direkte eller via Claude, Withings, eller manuel indtastning). Kun de kan gemmes.
//   beregnet  regnes live ud fra Træningsnavs egne data (sæt, løb, smerte, mobilitet, plan) og gemmes aldrig.
// Nogle beregnede metrikker har en parameter: 'e1rm:<exerciseId>', 'mobilitet_diff:<testId>', 'smerte_groen_andel:<monitorId>'.
//
// Nye metrikker tilføjes her, ikke i komponenter.
import { formatDuration } from './pace';

/** Hvor et datapunkt kommer fra. Vises pr. punkt i graferne. 'coros_fit' er reserveret til FIT-import (fase 4). */
export const SNAPSHOT_SOURCES = ['coros', 'withings', 'manuel', 'coros_fit'] as const;
export type SnapshotSource = (typeof SNAPSHOT_SOURCES)[number];
/** Kilde pr. punkt i en tidsserie: gemte målinger har deres egen kilde, beregnede kommer fra Træningsnav. */
export type PointSource = SnapshotSource | 'traeningsnav';

export const SOURCE_LABEL: Record<PointSource, string> = {
  coros: 'COROS',
  coros_fit: 'COROS (FIT)',
  withings: 'Withings',
  manuel: 'Manuel',
  traeningsnav: 'Træningsnav',
};

/** Har en dag flere kilder, bruges den første her: egen indtastning, så vægten selv, så uret. */
const SOURCE_ORDER: readonly PointSource[] = ['manuel', 'withings', 'coros', 'coros_fit', 'traeningsnav'];
export const sourceRank = (s: PointSource) => SOURCE_ORDER.indexOf(s);

/** Hvilken vej der er fremgang. 'neutral': ingen retning af sig selv (vægt, tærskelpuls); målet bestemmer. */
export type Better = 'lavere' | 'hoejere' | 'neutral';

/** Hvordan værdien vises. */
export type MetricFormat =
  | 'tid' //       sekunder → "1:44:30"
  | 'tempo' //     sekunder pr. km → "4:52/km"
  | 'decimal' //   "52,3"
  | 'heltal' //    "52"
  | 'andel' //     0–1 → "85 %"
  | 'minutter'; // minutter → "7 t 25 min"

/** Parameteren i en metrik med parameter. */
export type MetricParam = 'exercise' | 'mobilityTest' | 'monitor';

export type GoalKind = 'styrke' | 'løb' | 'vægt' | 'mobilitet' | 'proces' | 'andet';

export interface MetricDef {
  /** Nøglen, eller præfikset for en metrik med parameter (uden ':'). */
  key: string;
  name: string;
  unit: string;
  better: Better;
  format: MetricFormat;
  /** Gemmes i metric_snapshots (og kan altså skrives med gem_coros_data eller manuelt). */
  stored: boolean;
  /** Hvor data kommer fra, til list_metrikker og Indstillinger → COROS. */
  from: string;
  /** Det samme for en atlet uden COROS. */
  fromWithoutCoros?: string;
  param?: MetricParam;
  /** Gyldigt interval for en gemt værdi. Alt udenfor afvises (stavefejl, forkert enhed). */
  range?: [number, number];
  /** Måltyper metrikken kan være kriterium for. */
  goalKinds: GoalKind[];
}

const COROS = 'COROS eller manuel';

export const METRICS: readonly MetricDef[] = [
  // ─── Gemte: COROS EvoLab ──────────────────────────────────────────────────
  { key: 'vo2max', name: 'VO2max', unit: 'ml/kg/min', better: 'hoejere', format: 'decimal', stored: true, from: COROS, range: [20, 95], goalKinds: ['løb'] },
  { key: 'prognose_5km_sek', name: 'Prognose 5 km', unit: 'sek', better: 'lavere', format: 'tid', stored: true, from: COROS, range: [600, 3600], goalKinds: ['løb'] },
  { key: 'prognose_10km_sek', name: 'Prognose 10 km', unit: 'sek', better: 'lavere', format: 'tid', stored: true, from: COROS, range: [1200, 7200], goalKinds: ['løb'] },
  { key: 'prognose_halvmaraton_sek', name: 'Prognose halvmaraton', unit: 'sek', better: 'lavere', format: 'tid', stored: true, from: COROS, range: [2700, 14400], goalKinds: ['løb'] },
  { key: 'prognose_maraton_sek', name: 'Prognose maraton', unit: 'sek', better: 'lavere', format: 'tid', stored: true, from: COROS, range: [6000, 28800], goalKinds: ['løb'] },
  { key: 'taerskeltempo_sek_km', name: 'Tærskeltempo', unit: 'sek/km', better: 'lavere', format: 'tempo', stored: true, from: COROS, range: [150, 600], goalKinds: ['løb'] },
  { key: 'taerskelpuls', name: 'Tærskelpuls', unit: 'bpm', better: 'neutral', format: 'heltal', stored: true, from: COROS, range: [100, 220], goalKinds: ['løb'] },
  { key: 'traeningsbelastning_7d', name: 'Træningsbelastning (7 d)', unit: 'point', better: 'neutral', format: 'heltal', stored: true, from: COROS, range: [0, 5000], goalKinds: ['proces'] },
  { key: 'belastningsratio', name: 'Belastningsratio', unit: 'ratio', better: 'neutral', format: 'decimal', stored: true, from: COROS, range: [0, 5], goalKinds: ['proces'] },
  // ─── Gemte: COROS sundhed ─────────────────────────────────────────────────
  { key: 'hvilepuls', name: 'Hvilepuls', unit: 'bpm', better: 'lavere', format: 'heltal', stored: true, from: COROS, range: [25, 120], goalKinds: ['proces'] },
  { key: 'hrv_nat', name: 'HRV (nat)', unit: 'ms', better: 'hoejere', format: 'heltal', stored: true, from: COROS, range: [5, 300], goalKinds: ['proces'] },
  { key: 'soevn_min', name: 'Søvn', unit: 'min', better: 'hoejere', format: 'minutter', stored: true, from: COROS, range: [0, 1200], goalKinds: ['proces'] },
  { key: 'soevn_score', name: 'Søvnscore', unit: 'point', better: 'hoejere', format: 'heltal', stored: true, from: COROS, range: [0, 100], goalKinds: ['proces'] },
  { key: 'restitution_pct', name: 'Restitution', unit: '%', better: 'hoejere', format: 'heltal', stored: true, from: COROS, range: [0, 100], goalKinds: ['proces'] },
  { key: 'kropsvaegt_kg', name: 'Kropsvægt', unit: 'kg', better: 'neutral', format: 'decimal', stored: true, from: 'Withings, COROS eller vægtindtastning i appen', fromWithoutCoros: 'Withings eller vægtindtastning i appen', range: [30, 250], goalKinds: ['vægt'] },
  // ─── Gemte: vægten (Withings) ─────────────────────────────────────────────
  { key: 'fedtprocent_pct', name: 'Fedtprocent', unit: '%', better: 'neutral', format: 'decimal', stored: true, from: 'Withings eller manuel', range: [3, 70], goalKinds: ['vægt'] },
  { key: 'muskelmasse_kg', name: 'Muskelmasse', unit: 'kg', better: 'neutral', format: 'decimal', stored: true, from: 'Withings eller manuel', range: [15, 150], goalKinds: ['vægt'] },
  // ─── Beregnede ────────────────────────────────────────────────────────────
  { key: 'kropsvaegt_7d_snit', name: 'Kropsvægt, 7-dages snit', unit: 'kg', better: 'neutral', format: 'decimal', stored: false, from: 'Beregnet af kropsvægt (manuel vinder over Withings, som vinder over COROS samme dag)', fromWithoutCoros: 'Beregnet af kropsvægt (manuel vinder over Withings samme dag)', goalKinds: ['vægt'] },
  { key: 'loebstid_sek', name: 'Løbstid', unit: 'sek', better: 'lavere', format: 'tid', stored: false, from: 'Løb i Træningsnav med COROS-aktivitet på løbsdagen', fromWithoutCoros: 'Det længste løb logget på løbsdagen', goalKinds: ['løb'] },
  { key: 'km_uge', name: 'Km pr. uge', unit: 'km', better: 'hoejere', format: 'decimal', stored: false, from: 'Løb i Træningsnav (mandag–søndag)', goalKinds: ['løb', 'proces'] },
  { key: 'langtur_km', name: 'Længste løb i ugen', unit: 'km', better: 'hoejere', format: 'decimal', stored: false, from: 'Løb i Træningsnav (mandag–søndag)', goalKinds: ['løb'] },
  { key: 'e1rm', name: 'Beregnet 1RM', unit: 'kg', better: 'hoejere', format: 'decimal', stored: false, param: 'exercise', from: 'Sæt i Træningsnav (Epley, kun sæt ≤ 10 reps)', goalKinds: ['styrke'] },
  { key: 'topsaet_kg', name: 'Topsæt', unit: 'kg', better: 'hoejere', format: 'decimal', stored: false, param: 'exercise', from: 'Sæt i Træningsnav (tungeste sæt)', goalKinds: ['styrke'] },
  { key: 'max_reps', name: 'Flest reps', unit: 'reps', better: 'hoejere', format: 'heltal', stored: false, param: 'exercise', from: 'Sæt i Træningsnav (flest reps i ét sæt)', goalKinds: ['styrke'] },
  { key: 'max_sek', name: 'Længste sæt', unit: 'sek', better: 'hoejere', format: 'heltal', stored: false, param: 'exercise', from: 'Sæt i Træningsnav (flest sekunder i ét sæt)', goalKinds: ['styrke'] },
  { key: 'mobilitet_diff', name: 'Forskel højre − venstre', unit: '', better: 'neutral', format: 'decimal', stored: false, param: 'mobilityTest', from: 'Mobilitetsmålinger i Træningsnav (enheden er testens)', goalKinds: ['mobilitet'] },
  { key: 'smerte_groen_andel', name: 'Grønne sessioner', unit: 'andel', better: 'hoejere', format: 'andel', stored: false, param: 'monitor', from: 'Smerte-trafiklys i Træningsnav (rullende 4 uger)', goalKinds: ['proces'] },
  { key: 'gennemfoert_andel', name: 'Gennemførte sessioner', unit: 'andel', better: 'hoejere', format: 'andel', stored: false, from: 'Planen og logs i Træningsnav (rullende 4 uger)', goalKinds: ['proces'] },
];

/** Det, vægten måler ud over kropsvægten. */
export const BODY_METRICS = ['fedtprocent_pct', 'muskelmasse_kg'] as const;

const BY_KEY = new Map(METRICS.map((m) => [m.key, m]));

export interface ParsedMetric {
  def: MetricDef;
  /** Parameteren for metrikker med parameter: exerciseId som tekst, test- og monitor-id som tal. */
  param: string | number | null;
}

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const ID = /^[1-9]\d{0,8}$/;

/** 'e1rm:hip-thrust' → { def: e1rm, param: 'hip-thrust' }. Null for en ukendt nøgle eller en forkert parameter. */
export function parseMetricKey(key: string): ParsedMetric | null {
  const i = key.indexOf(':');
  const def = BY_KEY.get(i < 0 ? key : key.slice(0, i));
  if (!def) return null;
  if (!def.param) return i < 0 ? { def, param: null } : null;
  if (i < 0) return null;
  const raw = key.slice(i + 1);
  if (def.param === 'exercise') return SLUG.test(raw) && raw.length <= 80 ? { def, param: raw } : null;
  return ID.test(raw) ? { def, param: Number(raw) } : null;
}

/** Nøglen for en metrik med eller uden parameter. */
export const metricKey = (key: string, param?: string | number | null) => (param == null ? key : `${key}:${param}`);

export const getMetric = (key: string) => parseMetricKey(key)?.def;

/** Metrikkerne for en atlet. Uden COROS falder dem, der kun måles af uret, væk. */
export const metricsForAthlete = (usesCoros: boolean | undefined): MetricDef[] =>
  usesCoros === false ? METRICS.filter((m) => m.from !== COROS).map((m) => (m.fromWithoutCoros ? { ...m, from: m.fromWithoutCoros } : m)) : [...METRICS];

/** Metrikker der kan gemmes (gem_coros_data, manuel indtastning). */
export const STORED_METRICS = METRICS.filter((m) => m.stored);

const decimal = (n: number, digits = 1) => String(Math.round(n * 10 ** digits) / 10 ** digits).replace('.', ',');

/** Værdien som tekst med enhed: "1:44:30", "4:52/km", "52,3 kg", "85 %", "7 t 25 min". */
export function formatMetric(key: string, value: number, unitOverride?: string): string {
  const def = getMetric(key);
  if (!def) return decimal(value);
  const unit = unitOverride ?? def.unit;
  switch (def.format) {
    case 'tid':
      return formatDuration(value);
    case 'tempo':
      return `${formatDuration(value)}/km`;
    case 'andel':
      return `${Math.round(value * 100)} %`;
    case 'minutter': {
      const m = Math.round(value);
      return m >= 60 ? `${Math.floor(m / 60)} t ${m % 60} min` : `${m} min`;
    }
    case 'heltal':
      return [String(Math.round(value)), unit === 'point' || unit === 'ratio' ? '' : unit].filter(Boolean).join(' ');
    case 'decimal':
      return [decimal(value, def.unit === 'ratio' ? 2 : 1), unit === 'ratio' ? '' : unit].filter(Boolean).join(' ');
  }
}

/** Om en værdi opfylder målet. min: på/under, max: på/over, hold: inden for ± tolerance. */
export function meetsTarget(direction: 'min' | 'max' | 'hold', value: number, target: number, tolerance?: number | null): boolean {
  if (direction === 'min') return value <= target;
  if (direction === 'max') return value >= target;
  return Math.abs(value - target) <= (tolerance ?? 0);
}

/** Retningen et nyt mål får, når den ikke er angivet: ud fra metrikkens "better". Neutrale metrikker kræver en retning. */
export const defaultDirection = (def: MetricDef): 'min' | 'max' | null => (def.better === 'lavere' ? 'min' : def.better === 'hoejere' ? 'max' : null);

/** Hvor gammel en COROS-måling må være, før den vises som gammel ("målt for 12 dage siden"). */
export const STALE_AFTER_DAYS = 10;
