// Smerte-trafiklysets regel. Det ene sted reglen står: appen, services, MCP og kalenderfeedet bruger
// disse funktioner, og grænserne gemmes pr. monitor (monitors.green_max_under osv., migration 0014).
//
// Pr. monitor og pr. session (standardgrænserne i parentes):
//   grøn      under ≤ grøn-grænsen (3) OG morgen ≤ grøn-grænsen (2)
//   gul       under over grøn op til gul-grænsen (4–5) ELLER morgen over grøn op til gul-grænsen (3–4)
//   rød       under over gul-grænsen (≥ 6) ELLER morgen over gul-grænsen (≥ 5) ELLER gul to sessioner i træk
//   afventer  morgenscoren mangler (og scoren under er grøn)
//   ukendt    scoren under træning mangler (og morgenscoren er grøn eller mangler)
// En kendt score i det gule eller røde område afgør farven, selv om den anden mangler.
//
// Tendens (en advarsel, ikke en farve): "stigende", når gennemsnittet af morgenscorerne de sidste 7 dage
// er mindst 1 højere end i de 7 dage før.
//
// Handlinger: grøn → fortsæt og progressér; gul → ét trin tilbage; rød → stop, nogen skal se på det.
// Uden zod, så frontenden kan importere den direkte.

export type PainLight = 'grøn' | 'gul' | 'rød' | 'afventer' | 'ukendt';

/** Grænserne for én monitor, 0–10. Højeste score der stadig er grøn, og højeste der stadig er gul. */
export interface PainThresholds {
  greenMaxUnder: number;
  greenMaxMorning: number;
  yellowMaxUnder: number;
  yellowMaxMorning: number;
}

/** Standardværdierne (samme som kolonnernes DEFAULT i migrations/0014_smertegraenser.sql). */
export const DEFAULT_THRESHOLDS: PainThresholds = { greenMaxUnder: 3, greenMaxMorning: 2, yellowMaxUnder: 5, yellowMaxMorning: 4 };

/** En monitors grænser; en monitor fra før migrationen (fx en gammel cache i appen) har standardværdierne. */
export const thresholdsOf = (monitor?: { thresholds?: PainThresholds | null } | null): PainThresholds => monitor?.thresholds ?? DEFAULT_THRESHOLDS;

/** Grænserne skal være hele tal 0–10, og grøn højst lig gul. Fejlbeskeden, eller null når de er gyldige. */
export function thresholdsProblem(t: PainThresholds): string | null {
  const values = Object.values(t);
  if (!values.every((v) => Number.isInteger(v) && v >= 0 && v <= 10)) return 'Grænserne skal være hele tal fra 0 til 10';
  if (t.greenMaxUnder > t.yellowMaxUnder) return 'Grøn-grænsen under træning må ikke være over gul-grænsen';
  if (t.greenMaxMorning > t.yellowMaxMorning) return 'Grøn-grænsen for morgenen må ikke være over gul-grænsen';
  return null;
}

type Level = 'grøn' | 'gul' | 'rød';

/** Farven for én score: grøn til og med greenMax, gul til og med yellowMax, ellers rød. Null uden score. */
function level(score: number | null | undefined, greenMax: number, yellowMax: number): Level | null {
  if (score == null) return null;
  return score <= greenMax ? 'grøn' : score <= yellowMax ? 'gul' : 'rød';
}

/**
 * Trafiklyset for én session og én monitor ud fra scoren under træningen og morgenen efter.
 * `previous` er samme monitors lys for den forrige session; gul efter gul (eller rød) er rød.
 */
export function trafficLight(score: { under: number | null; morning: number | null }, t: PainThresholds, previous?: PainLight | null): PainLight {
  const under = level(score.under, t.greenMaxUnder, t.yellowMaxUnder);
  const morning = level(score.morning, t.greenMaxMorning, t.yellowMaxMorning);
  let light: PainLight;
  if (under === 'rød' || morning === 'rød') light = 'rød';
  else if (under === 'gul' || morning === 'gul') light = 'gul';
  else if (under === null) light = 'ukendt';
  else if (morning === null) light = 'afventer';
  else light = 'grøn';
  if (light === 'gul' && (previous === 'gul' || previous === 'rød')) light = 'rød';
  return light;
}

/** Dage pr. vindue og hvor meget højere gennemsnittet skal være, før tendensen er "stigende". */
export const TREND_DAYS = 7;
export const TREND_RISE = 1;

export interface MorningTrend {
  /** Gennemsnittet af morgenscorerne de sidste TREND_DAYS dage (med i dag), og i dagene før. Null uden scorer. */
  recent: number | null;
  before: number | null;
  /** Gennemsnittet er steget med mindst TREND_RISE. Kræver scorer i begge vinduer. */
  rising: boolean;
}

const shift = (iso: string, days: number) => new Date(Date.parse(iso + 'T00:00:00Z') + days * 86_400_000).toISOString().slice(0, 10);
const mean = (xs: number[]) => (xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 100) / 100 : null);

/** Tendensen i én monitors morgenscorer: de sidste 7 dage mod de 7 dage før. */
export function morningTrend(scores: { date: string; score: number }[], today: string): MorningTrend {
  const recentFrom = shift(today, -(TREND_DAYS - 1));
  const beforeFrom = shift(today, -(2 * TREND_DAYS - 1));
  const recent = mean(scores.filter((s) => s.date >= recentFrom && s.date <= today).map((s) => s.score));
  const before = mean(scores.filter((s) => s.date >= beforeFrom && s.date < recentFrom).map((s) => s.score));
  return { recent, before, rising: recent != null && before != null && recent - before >= TREND_RISE - 1e-9 };
}

/** Handlingen pr. farve (uændret fra fase 1). */
export const ACTION: Record<'grøn' | 'gul' | 'rød', string> = {
  grøn: 'Fortsæt og progressér',
  gul: 'Ét trin tilbage',
  rød: 'Stop – nogen skal se på det',
};

/** Reglen i ord for en monitors grænser: { grøn: "under højst 3/10 og morgen højst 2/10", … }. */
export function ruleText(t: PainThresholds): Record<'grøn' | 'gul' | 'rød', string> {
  const range = (from: number, to: number) => (from === to ? `${from}/10` : `${from}–${to}/10`);
  return {
    grøn: `under højst ${t.greenMaxUnder}/10 og morgenen efter højst ${t.greenMaxMorning}/10`,
    gul: `under ${range(t.greenMaxUnder + 1, t.yellowMaxUnder)} eller morgenen efter ${range(t.greenMaxMorning + 1, t.yellowMaxMorning)}`,
    rød: `under mindst ${t.yellowMaxUnder + 1}/10, morgenen efter mindst ${t.yellowMaxMorning + 1}/10, eller gul to sessioner i træk`,
  };
}

/** Hele reglen på én linje, til MCP-beskrivelser og instruktioner. */
export function ruleSummary(t: PainThresholds = DEFAULT_THRESHOLDS): string {
  const r = ruleText(t);
  return (
    `grøn = ${r.grøn}; gul = ${r.gul}; rød = ${r.rød}; afventer = morgenscoren mangler; ukendt = scoren under træning mangler. ` +
    `Tendens "stigende" = morgenscorernes gennemsnit de sidste ${TREND_DAYS} dage er mindst ${TREND_RISE} højere end de ${TREND_DAYS} dage før. ` +
    `Handling: grøn → ${ACTION.grøn.toLowerCase()}, gul → ${ACTION.gul.toLowerCase()}, rød → ${ACTION.rød.toLowerCase()}.`
  );
}

/** Skalaen under morgenspørgsmålet: "0–2 normal ømhed · 3–4 mere end normalt · 5+ smerte". */
export function morningScale(t: PainThresholds): string {
  const range = (from: number, to: number) => (from === to ? `${from}` : `${from}–${to}`);
  return [
    `${range(0, t.greenMaxMorning)} normal ømhed`,
    t.yellowMaxMorning > t.greenMaxMorning && `${range(t.greenMaxMorning + 1, t.yellowMaxMorning)} mere end normalt`,
    t.yellowMaxMorning < 10 && `${t.yellowMaxMorning + 1}+ smerte`,
  ]
    .filter(Boolean)
    .join(' · ');
}
