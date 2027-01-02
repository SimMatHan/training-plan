// Små byggesten til Mål: smerte-først-banneret, fremdriftens tilstand, COROS-alderen og vægtindtastningen.
import { Scales, Sparkle } from '@phosphor-icons/react';
import { useState } from 'react';
import { dayLabel, type ProgressState } from '../../shared/goals';
import { formatMetric, SOURCE_LABEL, STALE_AFTER_DAYS, type PointSource } from '../../shared/metrics';
import { useUsesCoros } from '../data/plan';
import type { CorosAge, GoalProgress, PainNow } from '../../shared/progress';
import { saveManualMeasurement, useLastWeight, usePendingGoalProposals } from '../data/goals';
import { todayIso } from '../lib/dates';
import { PrimaryButton, SmallButton } from '../ui/Button';
import { InsetList, InsetRow, RowText } from '../ui/InsetList';
import { ErrorText } from '../ui/Screen';
import { Sheet } from '../ui/Sheet';
import { Wheel } from '../ui/Wheel';

/** "Venstre lyske gul siden 18. dec — fremdrift kommer efter". Står øverst, før al fremdrift. */
export function PainFirst({ pain, className = 'mb-6' }: { pain: PainNow[]; className?: string }) {
  if (!pain.length) return null;
  return (
    <div role="status" className={`space-y-2 ${className}`}>
      {pain.map((p) => (
        <p key={p.monitorId} className="flex items-start gap-3 rounded-card bg-surface px-4 py-3 text-body ring-1 ring-separator ring-inset">
          <span aria-hidden="true" className={`mt-1 size-3.5 shrink-0 rounded-full ${p.light === 'rød' ? 'bg-status-red' : 'bg-status-yellow'}`} />
          <span>
            <span className="font-semibold">
              {p.label} {p.light} siden {dayLabel(p.since, false)}
            </span>
            <span className="text-ink-2"> — fremdrift kommer efter</span>
          </span>
        </p>
      ))}
    </div>
  );
}

const STATE_DOT: Record<ProgressState, string> = {
  'på sporet': 'bg-status-green',
  'tæt på': 'bg-status-yellow',
  bagud: 'bg-status-red',
  'for lidt data': 'border-2 border-dashed border-ink-3',
  opnået: 'bg-status-green',
};

/** Tilstanden altid med ord; prikken er kun en ekstra markering. */
export function StateLabel({ progress, className = '' }: { progress: GoalProgress; className?: string }) {
  const state = progress.projection?.state;
  if (!state) return <span className={`text-footnote text-ink-2 ${className}`}>{progress.processGoals.length ? 'Se procesmål' : 'Intet tal'}</span>;
  return (
    <span className={`inline-flex items-center gap-1.5 text-footnote font-semibold whitespace-nowrap ${className}`}>
      <span aria-hidden="true" className={`size-2.5 rounded-full ${STATE_DOT[state]}`} />
      {state.replace(/^./, (c) => c.toUpperCase())}
    </span>
  );
}

/** "12 dage", "i dag", "for 3 dage siden". */
export function daysLeftText(days: number): string {
  if (days === 0) return 'i dag';
  if (days === 1) return 'i morgen';
  if (days > 0) return `om ${days} dage`;
  return days === -1 ? 'i går' : `for ${-days} dage siden`;
}

/** Alderen på en måling: "i dag", "i går", "3 dage siden". */
export const ageText = (days: number) => (days <= 0 ? 'i dag' : days === 1 ? 'i går' : `${days} dage siden`);

export const valueText = (metricKey: string, value: number, unit?: string) => formatMetric(metricKey, value, unit || undefined);

export const sourceText = (s: PointSource | null) => (s ? SOURCE_LABEL[s] : 'sat ved oprettelsen');

/** Altid synlig: alderen på nyeste COROS-måling, og at den er gammel efter 10 dage. */
export function CorosAgeLine({ coros, className = 'mb-6', inline = false }: { coros: CorosAge | null | undefined; className?: string; /** Inde i en fodnote (som allerede er et afsnit). */ inline?: boolean }) {
  if (coros === undefined) return null;
  const Tag = inline ? 'span' : 'p';
  return (
    <Tag className={`px-1 text-footnote ${coros?.stale ? 'font-medium text-ink' : 'text-ink-2'} ${className}`}>
      {!coros
        ? 'Ingen målinger fra COROS endnu. Forbind uret under Datakilder.'
        : coros.stale
          ? `Nyeste COROS-måling er ${coros.ageDays} dage gammel (${dayLabel(coros.date, false)}), ældre end ${STALE_AFTER_DAYS} dage. Se Datakilder.`
          : `Nyeste COROS-måling: ${dayLabel(coros.date, false)} (${ageText(coros.ageDays)})`}
    </Tag>
  );
}

/** "Sidst opdateret" for data vist fra den lokale kopi (offline, trænervisning). */
export function SavedAtLine({ savedAt, offline }: { savedAt?: string; offline: boolean }) {
  if (!offline || !savedAt) return null;
  const d = new Date(savedAt);
  return (
    <p className="mb-4 rounded-[10px] bg-surface-2 px-3 py-2 text-footnote text-ink-2">
      Ingen forbindelse. Viser data sidst opdateret {d.toLocaleDateString('da-DK', { day: 'numeric', month: 'short' })} kl. {d.toLocaleTimeString('da-DK', { hour: '2-digit', minute: '2-digit' })}.
    </p>
  );
}

/** Banner på I dag (og i Mål), når Claude har foreslået en ændring til målene. Uafhængigt af planforslagene. */
export function GoalProposalBanner({ className = 'mb-10' }: { className?: string }) {
  const pending = usePendingGoalProposals();
  if (!pending.length) return null;
  const one = pending.length === 1;
  return (
    <InsetList className={className}>
      <InsetRow href={one ? `/maal/forslag/${pending[0].id}` : '/maal/forslag'}>
        <span className="grid size-9 shrink-0 place-items-center rounded-tile bg-surface-2 text-cat-arms" aria-hidden="true">
          <Sparkle size={20} weight="fill" />
        </span>
        <RowText title={one ? 'Claude foreslår en ændring til dine mål' : `Claude foreslår ${pending.length} ændringer til dine mål`} detail={one ? pending[0].summary : 'Se forslagene og godkend eller afvis'} />
      </InsetRow>
    </InsetList>
  );
}

// ─── Vægt: talhjul med én decimal ───────────────────────────────────────────

const kg1 = (v: number) => v.toFixed(1).replace('.', ',');
const WEIGHTS = Array.from({ length: (180 - 40) * 10 + 1 }, (_, i) => Math.round((40 + i / 10) * 10) / 10);

/** Knap i Mål-fanen, der åbner talhjulet. */
export function WeightButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <SmallButton onClick={() => setOpen(true)} aria-label="Indtast vægt">
        <span className="inline-flex items-center gap-1.5">
          <Scales size={18} weight="fill" aria-hidden="true" />
          Indtast vægt
        </span>
      </SmallButton>
      <WeightSheet open={open} onClose={() => setOpen(false)} />
    </>
  );
}

export function WeightSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const last = useLastWeight();
  const usesCoros = useUsesCoros();
  const [value, setValue] = useState<number | null>(null);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const shown = value ?? last ?? 80;
  const today = todayIso();

  async function save() {
    setBusy(true);
    setError(undefined);
    try {
      await saveManualMeasurement(today, 'kropsvaegt_kg', shown);
      setValue(null);
      onClose();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet open={open} onClose={onClose} title="Vægt i dag">
      <p className="mb-3 text-secondary text-ink-2">
        {dayLabel(today)}. Én vejning pr. dag; en ny i dag erstatter den forrige. Har Withings{usesCoros && ' eller COROS'} også en vægt i dag, bruges din.
      </p>
      <div className="mx-auto flex max-w-[220px] items-center gap-3">
        <Wheel className="flex-1" values={WEIGHTS} value={shown} onChange={(v) => setValue(v)} label="Vægt i kg" decimal format={(v) => (v == null ? '–' : kg1(v))} />
        <span className="text-unit text-ink-2">kg</span>
      </div>
      <ErrorText className="mt-3">{error}</ErrorText>
      <PrimaryButton className="mt-5" onClick={() => void save()} disabled={busy}>
        {busy ? 'Gemmer …' : `Gem ${kg1(shown)} kg`}
      </PrimaryButton>
    </Sheet>
  );
}
