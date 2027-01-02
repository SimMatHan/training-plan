import type { NumRange, ScheduledSession, Session } from '../../shared/plan.schema';
import { formatRange } from '../../shared/resolve';

/** Titel på et sessionskort: løb vises ved type ("Tærskel"), styrke ved navn. */
export function sessionTitle(session: Session): string {
  if ((session.kind === 'løb' || session.kind === 'cardio') && session.code && session.code !== 'LØB')
    return session.workoutType.replace(/\s*\(.*\)$/, '');
  return session.name;
}

/**
 * Passets side: hvad det går ud på, uden at noget startes. Er det allerede i gang eller lavet, åbner den træningen.
 * `plannedDay` er planens dag og skelner, når sessionen står flere gange i ugen.
 */
export const sessionHref = (sessionId: string, weekNo: number, plannedDay: number) => `/session/${sessionId}?uge=${weekNo}&dag=${plannedDay}`;

const KM = /(×\s*)?(\d+(?:[.,]\d+)?)(?:\s*[–-]\s*(\d+(?:[.,]\d+)?))?\s*km\b(?!\s*\/)/g;
const toNumber = (s: string) => Number(s.replace(',', '.'));

/** Kilometerne i ugeplanens tekst og det, der følger efter: "6 km inkl. 3 × 1 km tærskel" → 6 km og "inkl. 3 × 1 km tærskel". */
function kmInLabel(label: string): { km: NumRange; extra: string | null } | null {
  // "3 × 1 km" er intervaller, ikke løbets længde.
  const m = [...label.matchAll(KM)].find((x) => !x[1]);
  if (!m) return null;
  const rest = label.slice(m.index + m[0].length).trim();
  // "2 km + 5 km": længden er summen af flere dele, og den gættes der ikke på.
  if (/^\+\s*\d+(?:[.,]\d+)?\s*km\b/.test(rest)) return null;
  const min = toNumber(m[2]);
  return { km: { min, max: m[3] ? toNumber(m[3]) : min }, extra: /^(inkl\b|\+)/.test(rest) ? rest : null };
}

/** Løbets planlagte kilometer: måldistancen, ellers tallet i ugeplanens tekst ("Rolig 5 km"). Null, når planen ikke siger det. */
export function plannedKm(scheduled: ScheduledSession, session: Session): NumRange | null {
  if (session.kind !== 'løb' && session.kind !== 'cardio') return null;
  return scheduled.targetKm ?? (session.kind === 'løb' && !scheduled.targetMin ? (kmInLabel(scheduled.label)?.km ?? null) : null);
}

/**
 * Detaljelinje: kode og mål for løb ("T2 · 3 × 10 min", "R · 5 km"), "let" for lette styrkeuger. `km: false` udelader
 * kilometerne, når de står for sig; `mainSet: false` udelader hovedsættet.
 */
export function sessionDetail(scheduled: ScheduledSession, session: Session, { km: showKm = true, mainSet = true } = {}): string {
  const parts: string[] = [];
  if (session.kind === 'løb' || session.kind === 'cardio') {
    if (session.code && session.code !== 'LØB') parts.push(session.code);
    const km = plannedKm(scheduled, session);
    if (km) {
      if (showKm) parts.push(formatRange(km, ' km'));
      const extra = !scheduled.targetKm && kmInLabel(scheduled.label)?.extra;
      if (extra) parts.push(extra);
    } else if (scheduled.targetMin) parts.push(formatRange(scheduled.targetMin, ' min'));
    else if (session.code && mainSet) parts.push(session.mainSet);
    if (/strides/.test(scheduled.label) && !/strides/.test(parts.join(' '))) parts.push('strides');
  } else if (/\(let\)/.test(scheduled.label)) {
    parts.push('let uge');
  }
  if (scheduled.optional) parts.push('valgfri');
  if (scheduled.condition) parts.push(scheduled.condition.toLowerCase());
  return parts.join(' · ');
}
