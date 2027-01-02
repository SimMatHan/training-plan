// Ny eller ret milepæl: checkpoint, test, løb, blokering (flere dage) eller aftale. Kun ejeren.
import { useUsesCoros } from '../data/plan';
import { useState } from 'react';
import { MILESTONE_EMOJI, MILESTONE_KIND_LABEL, MILESTONE_KINDS, type GoalMilestone, type MilestoneKind } from '../../shared/goals';
import { deleteMilestone, milestoneProblems, saveMilestone, type MilestoneDraft } from '../data/goals';
import { PrimaryButton, TextButton } from '../ui/Button';
import { Select, TextArea, TextField } from '../ui/Field';
import { ErrorText } from '../ui/Screen';
import { Sheet } from '../ui/Sheet';

export function MilestoneSheet({
  open,
  onClose,
  milestone,
  goalUuid,
  defaultDate,
  goals,
}: {
  open: boolean;
  onClose: () => void;
  milestone: GoalMilestone | null;
  /** Målet milepælen hører til (null: ingen, fx en skiferie). */
  goalUuid: string | null;
  defaultDate: string;
  /** Valgfrit: lad brugeren vælge målet. */
  goals?: { uuid: string; title: string }[];
}) {
  const usesCoros = useUsesCoros();
  const [draft, setDraft] = useState<MilestoneDraft>(() =>
    milestone
      ? { uuid: milestone.uuid, goal_uuid: milestone.goal_uuid, date: milestone.date, end_date: milestone.end_date, kind: milestone.kind, title: milestone.title, criteria: milestone.criteria, outcome: milestone.outcome }
      : { goal_uuid: goalUuid, date: defaultDate, end_date: null, kind: 'checkpoint', title: '', criteria: null, outcome: null },
  );
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<MilestoneDraft>) => setDraft((d) => ({ ...d, ...patch }));
  const text = (v: string) => (v.trim() === '' ? null : v);

  async function save() {
    const clean: MilestoneDraft = { ...draft, title: draft.title.trim(), end_date: draft.kind === 'blokering' ? draft.end_date : null };
    const problems = milestoneProblems(clean);
    if (!clean.title) problems.unshift('Giv milepælen en titel');
    setErrors(problems);
    if (problems.length) return;
    setBusy(true);
    try {
      await saveMilestone(clean);
      onClose();
    } catch (e) {
      setErrors([(e as Error).message]);
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!milestone || !confirm(`Slet milepælen "${milestone.title}"? Den forsvinder også fra kalenderen.`)) return;
    await deleteMilestone(milestone.uuid);
    onClose();
  }

  return (
    <Sheet open={open} onClose={onClose} title={milestone ? 'Ret milepæl' : 'Ny milepæl'}>
      <div className="space-y-4">
        <Select label="Type" value={draft.kind} onChange={(e) => set({ kind: e.target.value as MilestoneKind })}>
          {MILESTONE_KINDS.map((k) => (
            <option key={k} value={k}>
              {MILESTONE_EMOJI[k]} {MILESTONE_KIND_LABEL[k]}
            </option>
          ))}
        </Select>
        <TextField label="Titel" value={draft.title} maxLength={120} onChange={(e) => set({ title: e.target.value })} placeholder={draft.kind === 'blokering' ? 'Skiferie' : draft.kind === 'løb' ? 'Halvmaraton' : '5 km test'} />
        <div className="grid grid-cols-2 gap-3">
          <TextField label={draft.kind === 'blokering' ? 'Fra' : 'Dato'} type="date" value={draft.date} onChange={(e) => set({ date: e.target.value })} />
          {draft.kind === 'blokering' && <TextField label="Til og med" type="date" value={draft.end_date ?? ''} onChange={(e) => set({ end_date: e.target.value || null })} />}
        </div>
        {goals && (
          <Select label="Hører til" value={draft.goal_uuid ?? ''} onChange={(e) => set({ goal_uuid: e.target.value || null })}>
            <option value="">Intet mål</option>
            {goals.map((g) => (
              <option key={g.uuid} value={g.uuid}>
                {g.title}
              </option>
            ))}
          </Select>
        )}
        <TextArea label="Kriterier (valgfrit)" value={draft.criteria ?? ''} maxLength={1000} onChange={(e) => set({ criteria: text(e.target.value) })} />
        <TextArea label="Udfald (når den er overstået)" value={draft.outcome ?? ''} maxLength={1000} onChange={(e) => set({ outcome: text(e.target.value) })} />
        {draft.kind === 'løb' && <p className="text-footnote text-ink-2">{usesCoros ? 'Den faktiske tid hentes fra løbet med en COROS-aktivitet på dagen.' : 'Den faktiske tid hentes fra det længste løb, du logger på dagen.'}</p>}
        {errors.map((e) => (
          <ErrorText key={e}>{e}</ErrorText>
        ))}
        <PrimaryButton onClick={() => void save()} disabled={busy}>
          {busy ? 'Gemmer …' : 'Gem milepæl'}
        </PrimaryButton>
        {milestone && (
          <div className="text-center">
            <TextButton danger onClick={() => void remove()}>
              Slet milepæl
            </TextButton>
          </div>
        )}
      </div>
    </Sheet>
  );
}
