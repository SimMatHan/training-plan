import { Warning } from '@phosphor-icons/react';
import type { CSSProperties } from 'react';
import type { RunSession, ScheduledSession } from '../../shared/plan.schema';

import { ACTION, thresholdsOf } from '../../shared/painRules';
import { formatRange } from '../../shared/resolve';
import { useMonitors } from '../data/plan';
import { outlineText, runOutline, type BlockKind, type RunBlock } from '../logic/runBlocks';

const COLOR: Record<BlockKind, string> = { rolig: 'var(--run-easy)', hurtig: 'var(--run)', pause: 'var(--run-pause)' };
const HEIGHT: Record<BlockKind, number> = { rolig: 34, hurtig: 96, pause: 20 };

/** Passet som blokke: bredden er varigheden, højden er indsatsen. */
function Blocks({ blocks, label }: { blocks: RunBlock[]; label: string }) {
  return (
    <div role="img" aria-label={label} className="flex h-24 items-end gap-0.5">
      {blocks.map((b, i) => (
        <span key={i} className="min-w-[3px] rounded-[8px]" style={{ flex: `${b.seconds} 1 0`, height: b.kind === 'hurtig' && b.seconds < 60 ? 56 : HEIGHT[b.kind], background: COLOR[b.kind], borderRadius: b.seconds < 180 ? 5 : undefined }} />
      ))}
    </div>
  );
}

/**
 * Planens løb. Helten siger hovedsættet og tegner blokkene, når varighederne står i planens tekst; ellers står teksten der
 * uden figur. Under den trinene, betingelsen, formålet og hvad man gør, hvis det gør ondt.
 */
export function RunPlan({ session, scheduled, quiet = false }: { session: RunSession; scheduled?: ScheduledSession; /** Når løbet er logget: på --surface, så løbets egne tal er siden helt. */ quiet?: boolean }) {
  const outline = runOutline(session);
  const target = scheduled?.targetKm ? formatRange(scheduled.targetKm, ' km') : scheduled?.targetMin ? formatRange(scheduled.targetMin, ' min') : undefined;
  // "4–7 km, se Ugeplan": ugens eget tal er det, der gælder.
  const main = target && session.mainSet && /se ugeplan/i.test(session.mainSet) ? target : (session.mainSet ?? target);
  const total = target ?? session.totalApprox ?? undefined;
  const second = total && main && !main.startsWith(total.replace(/^~/, '').replace(/ (km|min)$/, '')) ? (['I alt', total] as const) : session.targetPace && !outline ? (['Fart', session.targetPace] as const) : null;
  const size = [main, second?.[1]].some((t) => t && t.length > 12) ? 'text-title' : 'text-card-title';
  const rows = outline
    ? []
    : ([
        ['Pause', session.rest],
        ['Målfart', second?.[0] === 'Fart' ? undefined : session.targetPace],
        ['Opvarmning', session.warmup],
      ].filter((r) => r[1]) as [string, string][]);

  return (
    <div className="flex flex-col gap-3">
      {scheduled?.condition && <p className="rounded-card bg-surface px-4 py-3 text-headline">{scheduled.condition}</p>}
      {main && (
        <section aria-label="Planens løb" className={`rounded-hero px-4 pt-4 pb-4 ${quiet ? 'bg-surface' : 'glass-hero'}`}>
          <dl className="flex flex-wrap gap-x-7 gap-y-2">
            <div>
              <dt className="text-footnote text-ink-2">{outline ? 'Hovedsæt' : 'Planen'}</dt>
              <dd className={`num ${size}`}>{main}</dd>
            </div>
            {second && (
              <div>
                <dt className="text-footnote text-ink-2">{second[0]}</dt>
                <dd className={`num ${size}`}>{second[1]}</dd>
              </div>
            )}
          </dl>
          {outline?.blocks && (
            <div className="mt-4">
              <Blocks blocks={outline.blocks} label={outlineText(outline)} />
            </div>
          )}
        </section>
      )}
      {(outline || rows.length > 0 || session.purpose) && (
        <div className="rounded-card bg-surface px-4 py-2">
          {outline && (
            <ul className="inset-list" style={{ '--sep-inset': '18px' } as CSSProperties}>
              {outline.steps.map((s) => (
                <li key={s.title} className="flex min-h-[52px] items-center gap-3 py-1">
                  <span aria-hidden="true" className="h-[34px] w-1.5 shrink-0 rounded-full" style={{ background: COLOR[s.kind] }} />
                  <span className="min-w-0 flex-1">
                    <span className="block text-row">{s.title}</span>
                    {s.detail && <span className="num block text-secondary text-ink-2">{s.detail}</span>}
                  </span>
                  <span className="num shrink-0 text-headline">{s.value}</span>
                </li>
              ))}
            </ul>
          )}
          {rows.length > 0 && (
            <dl className="num grid grid-cols-[6rem_1fr] gap-x-3 gap-y-2 py-2 text-secondary">
              {rows.map(([k, v]) => (
                <div key={k} className="contents">
                  <dt className="text-ink-2">{k}</dt>
                  <dd>{v}</dd>
                </div>
              ))}
            </dl>
          )}
          {session.purpose && <p className={`py-2 text-secondary text-ink-2 ${outline ? 'border-t-[0.5px] border-separator' : ''}`}>{session.purpose}</p>}
        </div>
      )}
    </div>
  );
}

/** Hvad man gør, hvis det gør ondt undervejs. Grænserne og handlingerne er monitorens egne (shared/painRules.ts). */
export function PainRuleNote() {
  const monitors = useMonitors();
  if (!monitors.length) return null;
  return (
    <div className="flex items-start gap-3 rounded-card bg-surface px-4 py-3.5 text-secondary">
      <Warning size={24} className="shrink-0" aria-hidden="true" />
      <div className="flex min-w-0 flex-col gap-2">
      {monitors.map((m) => {
        const t = thresholdsOf(m);
        return (
          <p key={m.id} className="num">
            <strong className="font-semibold">Mærker du {m.label.toLowerCase()} undervejs?</strong>{' '}
            {t.yellowMaxUnder > t.greenMaxUnder && `Over ${t.greenMaxUnder} af 10: ${ACTION.gul.toLowerCase()}. `}
            {t.yellowMaxUnder < 10 && `Over ${t.yellowMaxUnder}: ${ACTION.rød.toLowerCase()}.`}
          </p>
        );
      })}
      </div>
    </div>
  );
}
