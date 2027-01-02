import { Sparkle } from '@phosphor-icons/react';
import { usePendingGoalProposals } from '../data/goals';
import { usePendingProposals } from '../data/proposals';
import { InsetList, InsetRow, RowText } from '../ui/InsetList';

/** På I dag: alle forslag fra Claude på én linje (planen og målene for sig). */
export function ProposalLine() {
  const plan = usePendingProposals();
  const goals = usePendingGoalProposals();
  const rows = [
    { list: plan, one: (id: string) => `/forslag/${id}`, all: '/forslag', what: 'til planen' },
    { list: goals, one: (id: string) => `/maal/forslag/${id}`, all: '/maal/forslag', what: 'til dine mål' },
  ].filter((r) => r.list.length > 0);
  if (!rows.length) return null;
  return (
    <InsetList label="Forslag fra Claude">
      {rows.map(({ list, one, all, what }) => (
        <InsetRow key={all} href={list.length === 1 ? one(String(list[0].id)) : all} className="gap-2!">
          <Sparkle size={18} weight="fill" className="shrink-0 text-cat-arms" aria-hidden="true" />
          <span className="shrink-0 text-row">{list.length === 1 ? 'Forslag' : `${list.length} forslag`}</span>
          <span className="min-w-0 flex-1 truncate text-right text-secondary text-ink-2">{list.length === 1 ? list[0].summary : what}</span>
        </InsetRow>
      ))}
    </InsetList>
  );
}

/** På I dag, når Claude har foreslået en ændring til planen, der venter på godkendelse. */
export function ProposalBanner() {
  const pending = usePendingProposals();
  if (!pending.length) return null;
  const one = pending.length === 1;

  return (
    <InsetList className="mb-3">
      <InsetRow href={one ? `/forslag/${pending[0].id}` : '/forslag'}>
        <span className="grid size-9 shrink-0 place-items-center rounded-tile bg-surface-2 text-cat-arms" aria-hidden="true">
          <Sparkle size={20} weight="fill" />
        </span>
        <RowText
          title={one ? 'Claude foreslår en ændring til planen' : `Claude foreslår ${pending.length} ændringer til planen`}
          detail={one ? pending[0].summary : 'Se forslagene og godkend eller afvis'}
        />
      </InsetRow>
    </InsetList>
  );
}
