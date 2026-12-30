// Pæne trin til grafernes y-akse.

export function niceStep(raw: number): number {
  if (!(raw > 0)) return 1;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const n = raw / pow;
  // 2,5 kun fra 25 og op: ellers får aksen tal, etiketten må runde af (61,75 vist som 61,8).
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 && pow >= 10 ? 2.5 : n <= 5 ? 5 : 10) * pow;
}

/** Trin til tider i sekunder: hele 5, 10, 15, 30 sekunder, minutter og timer. */
const TIME_STEPS = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600];
export const niceTimeStep = (raw: number) => TIME_STEPS.find((s) => raw <= s) ?? niceStep(raw / 3600) * 3600;

/** 3–5 pæne trin der dækker [min, max]. */
export function niceTicks(min: number, max: number, count = 3, step?: number): number[] {
  if (min === max) {
    const d = Math.abs(min) * 0.05 || 1;
    min -= d;
    max += d;
  }
  let s = step ?? niceStep((max - min) / count);
  // Fylder kurven under halvdelen af aksen, tages et finere trin, så ændringen kan ses.
  if (step == null && (max - min) / (Math.ceil(max / s) * s - Math.floor(min / s) * s) < 0.5) s = niceStep((max - min) / (count + 1.5));
  const lo = Math.floor(min / s) * s;
  const hi = Math.ceil(max / s) * s;
  const out: number[] = [];
  for (let v = lo; v <= hi + s * 1e-6; v += s) out.push(Math.round(v * 1e6) / 1e6);
  return out;
}
