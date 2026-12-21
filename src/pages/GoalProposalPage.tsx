// Claudes målforslag: læsbar diff med Godkend/Afvis. Uafhængige af planforslagene; flere kan vente på én gang, og et
// forslag, der rører et mål, som er ændret siden, bliver forældet.
import { useEffect, useState } from 'react';
import { useLocation, useRoute } from 'wouter';
import type { GoalProposal, GoalProposalStatus } from '../../shared/goals';
import { decideGoalProposal, fetchGoalProposal, fetchGoalProposals } from '../data/goals';
import { OfflineError } from '../lib/api';
import { formatWithYear } from '../lib/dates';
import { PrimaryButton, SecondaryButton } from '../ui/Button';
import { Card, Group, InsetList, InsetRow, RowText } from '../ui/InsetList';
import { ErrorText, Muted, Screen } from '../ui/Screen';
import { useGoalAthlete } from './GoalsPage';
import { ReadOnlyNote } from './ProposalPage';

const STATUS: Record<GoalProposalStatus, { label: string; className: string }> = {
  afventer: { label: 'Venter på dig', className: 'text-ink' },
  godkendt: { label: 'Godkendt', className: 'text-ink' },
  afvist: { label: 'Afvist', className: 'text-ink-2' },
  forældet: { label: 'Forældet', className: 'text-ink-2' },
};

const errorText = (e: unknown) => (e instanceof OfflineError ? 'Ingen forbindelse. Forslag kan kun ses og godkendes med net.' : (e as Error).message);

export function GoalProposalPage() {
  const [, params] = useRoute('/maal/forslag/:id');
  const id = params?.id ?? '';
  const [, navigate] = useLocation();
  const who = useGoalAthlete();
  const [proposal, setProposal] = useState<GoalProposal>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState<'approve' | 'reject'>();

  useEffect(() => {
    fetchGoalProposal(who.slug, id).then(setProposal, (e) => setError(errorText(e)));
  }, [who.slug, id]);

  async function decide(decision: 'approve' | 'reject') {
    if (!confirm(decision === 'reject' ? 'Afvis forslaget? Intet ændres.' : 'Godkend forslaget? Målene og milepælene ændres med det samme, og kalenderen følger med.')) return;
    setBusy(decision);
    setError(undefined);
    try {
      const updated = await decideGoalProposal(who.slug, id, decision);
      setProposal(updated);
      if (decision === 'approve') navigate('/maal');
    } catch (e) {
      setError(errorText(e));
      fetchGoalProposal(who.slug, id).then(setProposal, () => undefined);
    } finally {
      setBusy(undefined);
    }
  }

  return (
    <Screen title="Målforslag" back={{ href: `/maal/forslag${who.query}`, label: 'Forslag' }}>
      {who.readOnly && <ReadOnlyNote name={who.name} />}
      <ErrorText className="mb-4">{error}</ErrorText>
      {!proposal && !error && <Muted>Henter …</Muted>}
      {proposal && (
        <>
          <p className={`mb-1 px-1 text-footnote font-semibold ${STATUS[proposal.status].className}`}>
            {STATUS[proposal.status].label}
            <span className="font-normal text-ink-2"> · Mål · {formatWithYear(proposal.createdAt)}</span>
          </p>
          <h2 className="mb-6 px-1 text-title">{proposal.summary}</h2>
          <Group title="Ændringer">
            <ul className="inset-list overflow-hidden rounded-card bg-surface">
              {proposal.diff.map((line, i) => (
                <li key={i} className="num px-4 py-3 text-secondary">
                  {line}
                </li>
              ))}
            </ul>
          </Group>
          <Group title="Hvorfor">
            <Card className="whitespace-pre-line text-body">{proposal.rationale}</Card>
          </Group>
          {proposal.status === 'afventer' && who.readOnly && <Muted className="px-1">Venter på, at {who.name} godkender eller afviser.</Muted>}
          {proposal.status === 'afventer' && !who.readOnly && (
            <div className="flex gap-2">
              <SecondaryButton onClick={() => void decide('reject')} disabled={busy !== undefined}>
                {busy === 'reject' ? 'Afviser …' : 'Afvis'}
              </SecondaryButton>
              <PrimaryButton onClick={() => void decide('approve')} disabled={busy !== undefined}>
                {busy === 'approve' ? 'Godkender …' : 'Godkend'}
              </PrimaryButton>
            </div>
          )}
          {proposal.status === 'forældet' && <p className="px-1 text-secondary text-ink-2">Et af målene er ændret, siden forslaget blev lavet. Bed Claude om et nyt forslag.</p>}
        </>
      )}
    </Screen>
  );
}

export function GoalProposalsPage() {
  const who = useGoalAthlete();
  const [list, setList] = useState<GoalProposal[]>();
  const [error, setError] = useState<string>();
  useEffect(() => {
    fetchGoalProposals(who.slug).then(setList, (e) => setError(errorText(e)));
  }, [who.slug]);
  return (
    <Screen title="Målforslag" back={{ href: `/maal${who.query}`, label: 'Mål' }}>
      {who.readOnly && <ReadOnlyNote name={who.name} />}
      <ErrorText className="mb-4">{error}</ErrorText>
      {!list && !error && <Muted>Henter …</Muted>}
      {list && list.length === 0 && <Muted>Ingen målforslag endnu. Claude foreslår mål med foreslaa_maal; de venter her på godkendelse.</Muted>}
      {list && list.length > 0 && (
        <InsetList>
          {list.map((p) => (
            <InsetRow key={p.id} href={`/maal/forslag/${p.id}${who.query}`}>
              <RowText
                title={p.summary}
                detail={
                  <>
                    <span className={STATUS[p.status].className}>{who.readOnly && p.status === 'afventer' ? 'Venter' : STATUS[p.status].label}</span> · {formatWithYear(p.createdAt)}
                  </>
                }
              />
            </InsetRow>
          ))}
        </InsetList>
      )}
    </Screen>
  );
}
