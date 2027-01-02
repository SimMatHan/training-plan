import type { ReactNode } from 'react';
import { AthletePicker } from '../components/AthletePicker';
import { PlanlessLog } from '../components/PlanlessLog';
import { SecondaryButton } from '../ui/Button';
import { Muted, Screen } from '../ui/Screen';
import { usePlan } from '../data/plan';

/** Vises mens planen hentes første gang, hvis den ikke kan hentes, eller hvis der ingen plan er endnu. */
export function PlanStatus({ title, picker = false, accessory }: { title: string; picker?: boolean; accessory?: ReactNode }) {
  const { slug, loading, offline, error, none, refresh } = usePlan();
  return (
    <Screen title={title} accessory={accessory}>
      {picker && <AthletePicker value={slug} />}
      {none && !loading ? (
        <>
          <Muted className="mb-4">Ingen plan endnu. Den første plan kommer som et forslag fra Claude, som du godkender på I dag. Indtil da kan du logge løb og anden træning.</Muted>
          <PlanlessLog />
        </>
      ) : loading ? (
        <Muted>Henter planen …</Muted>
      ) : (
        <div className="flex flex-col items-start gap-3">
          <Muted>
            {offline ? 'Ingen forbindelse, og planen er ikke hentet på denne enhed endnu.' : `Planen kunne ikke hentes: ${error}`}
          </Muted>
          <SecondaryButton onClick={() => void refresh()}>Prøv igen</SecondaryButton>
        </div>
      )}
    </Screen>
  );
}
