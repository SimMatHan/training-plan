import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { db } from '../data/db';
import { formatShort } from '../lib/dates';
import { formatDecimal } from '../logic/numbers';
import { formatDuration } from '../logic/pace';
import { PrimaryButton } from '../ui/Button';
import { Group, InsetList, InsetRow, RowText } from '../ui/InsetList';
import { AddActivitySheet } from './AddActivitySheet';

const SHOWN = 10;

/** Uden en plan er der ingen uge at logge i: en knap til løb og cardio og de seneste træninger. */
export function PlanlessLog() {
  const [open, setOpen] = useState(false);
  const recent = useLiveQuery(async () => {
    const rows = (await db.workouts.orderBy('date').reverse().toArray()).filter((w) => !w.deleted_at && !w.skipped_at);
    return rows.slice(0, SHOWN);
  }, []);
  return (
    <>
      <PrimaryButton onClick={() => setOpen(true)} className="mb-10">
        Log træning
      </PrimaryButton>
      <AddActivitySheet open={open} onClose={() => setOpen(false)} />
      {recent && recent.length > 0 && (
        <Group title="Seneste træninger">
          <InsetList>
            {recent.map((w) => (
              <InsetRow key={w.uuid} href={`/session/${w.uuid}`}>
                <RowText
                  title={w.activity ?? w.type.replace(/^./, (c) => c.toUpperCase())}
                  detail={[
                    formatShort(w.date),
                    w.distance_km != null && `${formatDecimal(w.distance_km)} km`,
                    w.duration_sec && formatDuration(w.duration_sec),
                    !w.finished_at && 'i gang',
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                />
              </InsetRow>
            ))}
          </InsetList>
        </Group>
      )}
    </>
  );
}
