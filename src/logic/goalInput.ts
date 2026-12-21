// Målværdier som tekst i målformularen, i metrikkens eget format: "1:45:00", "4:52" (/km), "85" (%), "79,5".
import { formatDuration } from '../../shared/pace';
import { getMetric } from '../../shared/metrics';
import { formatDecimal, parseDecimal } from './numbers';

/** "1:45:00" → 6300, "45:30" → 2730. Kræver kolon (ellers er det uklart, om det er minutter eller sekunder). */
export function parseClock(text: string): number | null {
  const s = text.trim();
  if (!/^\d{1,3}(:\d{1,2}){1,2}$/.test(s)) return null;
  const parts = s.split(':').map(Number);
  if (parts.slice(1).some((p) => p >= 60)) return null;
  return parts.reduce((acc, p) => acc * 60 + p, 0);
}

/** Tekst → værdi i metrikkens enhed. Null for tom eller ugyldig tekst. */
export function parseMetricInput(key: string, text: string): number | null {
  const def = getMetric(key);
  const s = text.trim().replace(/\s*(%|kg|km|bpm|ms|min|\/km)$/i, '');
  if (!s) return null;
  switch (def?.format) {
    case 'tid':
    case 'tempo':
      return parseClock(s);
    case 'andel': {
      const n = parseDecimal(s);
      return n == null || n > 100 ? null : Math.round(n * 10) / 1000;
    }
    case 'minutter': {
      const clock = /:/.test(s) ? parseClock(s) : null;
      if (clock != null) return clock; // "7:30" = 7 t 30 min = 450 min
      return parseDecimal(s);
    }
    default:
      return parseDecimal(s);
  }
}

/** Værdi → tekst til feltet (det modsatte af parseMetricInput). */
export function formatMetricInput(key: string, value: number | null): string {
  if (value == null) return '';
  const def = getMetric(key);
  switch (def?.format) {
    case 'tid':
    case 'tempo':
      return formatDuration(value);
    case 'andel':
      return formatDecimal(Math.round(value * 1000) / 10);
    case 'minutter':
      return `${Math.floor(value / 60)}:${String(Math.round(value % 60)).padStart(2, '0')}`;
    default:
      return formatDecimal(value);
  }
}

/** Pladsholder og hjælpetekst til feltet. */
export function inputHint(key: string): { placeholder: string; hint: string; inputMode: 'decimal' | 'text' } {
  const def = getMetric(key);
  switch (def?.format) {
    case 'tid':
      return { placeholder: '1:45:00', hint: 'Timer:minutter:sekunder, eller minutter:sekunder', inputMode: 'text' };
    case 'tempo':
      return { placeholder: '4:52', hint: 'Minutter:sekunder pr. km', inputMode: 'text' };
    case 'andel':
      return { placeholder: '85', hint: 'Procent', inputMode: 'decimal' };
    case 'minutter':
      return { placeholder: '7:30', hint: 'Timer:minutter', inputMode: 'text' };
    default:
      return { placeholder: def?.format === 'heltal' ? '52' : '79,5', hint: def?.unit && def.unit !== 'ratio' && def.unit !== 'point' ? def.unit : '', inputMode: 'decimal' };
  }
}
