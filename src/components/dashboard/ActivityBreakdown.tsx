// En træning fra uret brudt ned: tempo pr. km, puls over tid og tid i pulszoner. Bruges kompakt på I dag og med tabel
// på dagssiden. Viser kun det, uret har målt.
import { zoneTimes, type CorosActivity, type CorosLap } from '../../../shared/coros';
import { formatDecimal } from '../../logic/numbers';
import { formatDuration } from '../../logic/pace';
import { ShareBar, Spark } from '../../ui/MiniCharts';
import { useWidth } from '../../ui/TimeChart';

const paceOf = (l: CorosLap) => l.sek / (l.m / 1000);
/** Et split på under 200 m siger intet om tempoet; det står kun i tabellen. */
const comparable = (laps: CorosLap[]) => laps.filter((l) => l.m >= 200);
const isKm = (l: CorosLap) => Math.abs(l.m - 1000) <= 10;
const lapName = (l: CorosLap, i: number, allKm: boolean) => (allKm ? (isKm(l) ? `${i + 1}` : `${formatDecimal(l.m / 1000)}`) : `${i + 1}`);

/** Tempo pr. split: højere er hurtigere. Med op til 8 splits står tallet ved hvert punkt, ellers ved hurtigste og langsomste. */
function PaceChart({ laps }: { laps: CorosLap[] }) {
  const { ref, width } = useWidth<HTMLDivElement>(326);
  const list = comparable(laps);
  if (list.length < 2) return null;
  const allKm = laps.slice(0, -1).every(isKm);
  const H = 76;
  const paces = list.map(paceOf);
  const fast = Math.min(...paces);
  const slow = Math.max(...paces);
  const x = (i: number) => 18 + (i / (list.length - 1)) * (width - 36);
  const y = (p: number) => (slow === fast ? 34 : 22 + ((p - fast) / (slow - fast)) * 28);
  const show = (i: number) => list.length <= Math.floor(width / 40) || paces[i] === fast || paces[i] === slow;
  return (
    <div ref={ref}>
      <svg width={width} height={H} role="img" aria-label={`Tempo pr. ${allKm ? 'km' : 'omgang'}: ${list.map((l, i) => `${lapName(l, i, allKm)}: ${formatDuration(paces[i])}`).join(', ')}`} className="block">
        <polyline points={paces.map((p, i) => `${x(i).toFixed(1)},${y(p).toFixed(1)}`).join(' ')} fill="none" stroke="var(--ink-3)" strokeWidth={2} strokeLinejoin="round" />
        {paces.map((p, i) => (
          <g key={i}>
            <circle cx={x(i)} cy={y(p)} r={4} fill={p === fast ? 'var(--brand-red)' : 'var(--ink-2)'} stroke="var(--surface)" strokeWidth={2} />
            {show(i) && (
              <>
                <text x={x(i)} y={y(p) - 9} textAnchor="middle" className={`num fill-ink text-[11px] ${p === fast ? 'font-semibold' : ''}`}>
                  {formatDuration(p)}
                </text>
                <text x={x(i)} y={H - 3} textAnchor="middle" className="num fill-ink-2 text-[11px]">
                  {lapName(list[i], i, allKm)}
                </text>
              </>
            )}
          </g>
        ))}
      </svg>
    </div>
  );
}

const Label = ({ children, right }: { children: string; right?: string }) => (
  <p className="num mb-1 flex justify-between gap-3 text-footnote text-ink-2">
    <span>{children}</span>
    {right && <span>{right}</span>}
  </p>
);

export function ActivityBreakdown({ activity: a, thresholdHr, table = false }: { activity: CorosActivity; thresholdHr: number | null; table?: boolean }) {
  const zones = zoneTimes(a.hr, thresholdHr);
  const measured = a.hr.filter((v) => v != null).length;
  const hasPace = comparable(a.laps).length >= 2;
  const allKm = a.laps.slice(0, -1).every(isKm);
  if (!a.detailed) return <p className="text-footnote text-ink-2">Splits og puls er ikke hentet fra COROS endnu.</p>;
  if (!hasPace && measured < 2) return <p className="text-footnote text-ink-2">Uret har hverken splits eller pulskurve for denne træning.</p>;
  return (
    <div className="space-y-4">
      {hasPace && (
        <div>
          <Label right="højere er hurtigere">{allKm ? 'Tempo pr. km' : 'Tempo pr. omgang'}</Label>
          <PaceChart laps={a.laps} />
        </div>
      )}
      {table && a.laps.length > 0 && (
        <table className="num w-full text-secondary">
          <thead className="text-footnote text-ink-2">
            <tr>
              <th scope="col" className="pb-1 text-left font-normal">{allKm ? 'Km' : 'Omgang'}</th>
              <th scope="col" className="pb-1 text-right font-normal">Tid</th>
              <th scope="col" className="pb-1 text-right font-normal">Tempo</th>
              <th scope="col" className="pb-1 text-right font-normal">Puls</th>
              <th scope="col" className="pb-1 text-right font-normal">Maks.</th>
            </tr>
          </thead>
          <tbody>
            {a.laps.map((l, i) => (
              <tr key={i} className="border-t-[0.5px] border-separator">
                <td className="py-1.5">{lapName(l, i, allKm)}</td>
                <td className="py-1.5 text-right">{formatDuration(l.sek)}</td>
                <td className="py-1.5 text-right">{formatDuration(paceOf(l))}</td>
                <td className="py-1.5 text-right">{l.puls ?? '–'}</td>
                <td className="py-1.5 text-right">{l.max ?? '–'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {measured >= 2 && (
        <div>
          <Label right={[a.avgHr && `snit ${a.avgHr}`, a.maxHr && `maks. ${a.maxHr}`].filter(Boolean).join(' · ')}>Puls pr. minut</Label>
          <Spark height={48} color="var(--brand-red)" points={a.hr.map((value, i) => ({ date: String(i), value }))} label={`Puls over ${a.hr.length} minutter${a.avgHr ? `, gennemsnit ${a.avgHr}` : ''}${a.maxHr ? `, højest ${a.maxHr}` : ''}`} />
        </div>
      )}
      {zones ? (
        <div>
          <Label right="skøn">Tid i pulszoner</Label>
          <ShareBar label={zones.map((z) => `Zone ${z.zone} ${z.name}: ${z.minutes} min`).join(', ')} parts={zones.map((z) => ({ key: String(z.zone), share: z.share, color: 'var(--brand-red)', opacity: [0.18, 0.36, 0.56, 0.78, 1][z.zone - 1] }))} />
          <ul className="num mt-2 grid grid-cols-5 gap-1 text-footnote">
            {zones.map((z) => (
              <li key={z.zone} className="min-w-0">
                <span className="flex items-center gap-1 text-ink-2">
                  <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-brand-red" style={{ opacity: [0.18, 0.36, 0.56, 0.78, 1][z.zone - 1] }} />Z{z.zone}
                </span>
                <span className="font-semibold">{z.minutes} min</span>
                {table && <span className="block text-caption text-ink-2">{z.low == null ? `≤ ${z.high}` : z.high == null ? `≥ ${z.low}` : `${z.low}–${z.high}`}</span>}
              </li>
            ))}
          </ul>
          <p className="mt-2 text-footnote text-ink-2">
            Skøn ud fra puls pr. minut og tærskelpuls {thresholdHr}.{measured < a.hr.length * 0.8 ? ` Uret har puls i ${measured} af ${a.hr.length} minutter.` : ''}
          </p>
        </div>
      ) : (
        measured >= 5 && !thresholdHr && <p className="text-footnote text-ink-2">Pulszoner kræver en tærskelpuls i din profil eller fra COROS.</p>
      )}
    </div>
  );
}
