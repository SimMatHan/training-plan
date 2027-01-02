import { useState, type ReactNode } from 'react';
import { illustrationFor } from '../logic/illustrations';
import { Figure } from '../ui/Figure';
import { Sheet } from '../ui/Sheet';

const SIZE = { lg: 'w-[150px] max-w-[42%]', sm: 'w-14 rounded-[12px] bg-bg p-1', md: 'w-28 rounded-[12px] bg-surface p-1', stage: 'grid h-13 w-16 place-items-center rounded-field bg-surface px-[5px]' };

/**
 * Lille illustration af en øvelse (stillestående: slutstillingen med starten svagt bagved).
 * Tryk åbner et ark, hvor figuren laver bevægelsen, med dosering og udførelse under.
 * Viser intet, hvis øvelsen ikke har en illustration.
 */
export function ExerciseIllustration({
  id,
  name,
  details,
  size = 'md',
}: {
  id: string;
  name: string;
  /** Dosering, tempo og udførelse til arket. */
  details?: ReactNode;
  size?: 'sm' | 'md' | 'lg' | 'stage';
}) {
  const [open, setOpen] = useState(false);
  const illustration = illustrationFor(id, name);
  if (!illustration) return null;

  return (
    <>
      {/* Lille: i hvide lister (grå bund). Mellem og logningen: på siden (hvid bund). */}
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={`Se hvordan ${name} udføres`}
        className={`shrink-0 transition-transform duration-100 ease-ios active:scale-[.97] ${SIZE[size]}`}
      >
        <Figure illustration={illustration} label="" className="block h-auto w-full" />
      </button>
      <IllustrationSheet id={id} name={name} details={details} open={open} onClose={() => setOpen(false)} />
    </>
  );
}

/** Arket med bevægelsen, og dosering og udførelse under. */
export function IllustrationSheet({ id, name, details, open, onClose }: { id: string; name: string; details?: ReactNode; open: boolean; onClose: () => void }) {
  const illustration = illustrationFor(id, name);
  if (!illustration) return null;
  return (
    <Sheet open={open} onClose={onClose} title={name}>
      <div className="mb-4 rounded-card bg-bg p-2">
        {open && <Figure illustration={illustration} animate label={`${name}: bevægelsen vist som tændstiksmand`} className="block h-auto w-full" />}
      </div>
      {details}
    </Sheet>
  );
}
