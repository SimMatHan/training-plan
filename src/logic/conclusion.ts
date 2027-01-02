// Grafernes overskrift: konklusionen, når data bærer den, ellers null, og så står grafens neutrale navn der.
import { formatMetric, getMetric } from '../../shared/metrics';
import { formatShort } from '../lib/dates';
import { formatDecimal } from './numbers';

interface P {
  date: string;
  value: number;
}

/** Som fremdriftens tendens (shared/progress.ts): mindst 4 målinger og 2 uger. */
const MIN_POINTS = 4;
const MIN_DAYS = 14;
/** Under 1 % er støj, samme grænse som "står stille" i Fremgang. */
const NOISE = 0.01;

const days = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / 86_400_000;
const mean = (ps: readonly P[]) => ps.reduce((s, p) => s + p.value, 0) / ps.length;

/**
 * "3 min hurtigere siden 4. okt.", "1,2 kg lavere siden 20. sep.". Kun når der er nok målinger, ændringen er over støjen,
 * og den anden halvdel af målingerne peger samme vej som første til sidste.
 */
export function trendTitle(metricKey: string, points: readonly P[], unit?: string): string | null {
  if (points.length < MIN_POINTS) return null;
  const first = points[0];
  const last = points.at(-1)!;
  const diff = last.value - first.value;
  const half = Math.floor(points.length / 2);
  const shift = mean(points.slice(-half)) - mean(points.slice(0, half));
  if (days(first.date, last.date) < MIN_DAYS || Math.abs(diff) < Math.abs(first.value) * NOISE || Math.sign(diff) !== Math.sign(shift)) return null;
  const abs = Math.abs(diff);
  const def = getMetric(metricKey);
  const since = `siden ${formatShort(first.date)}`;
  if (def?.format === 'tid') return `${abs >= 90 ? `${Math.round(abs / 60)} min` : `${Math.round(abs)} sek`} ${diff < 0 ? 'hurtigere' : 'langsommere'} ${since}`;
  if (def?.format === 'tempo') return `${Math.round(abs)} sek/km ${diff < 0 ? 'hurtigere' : 'langsommere'} ${since}`;
  if (def?.format === 'andel') return `${Math.round(abs * 100)} procentpoint ${diff < 0 ? 'lavere' : 'højere'} ${since}`;
  return `${def ? formatMetric(metricKey, abs, unit) : formatDecimal(abs)} ${diff < 0 ? 'lavere' : 'højere'} ${since}`;
}
