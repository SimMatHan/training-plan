import { useState } from 'react';
import { useLocation } from 'wouter';
import type { CorosActivity } from '../../../shared/coros';
import { logCorosActivity } from '../../data/coros';
import { SmallButton } from '../../ui/Button';
import { ErrorText } from '../../ui/Screen';

/** Føjer et løb, der kun er på uret, til loggen og åbner det, så smerte og RPE kan gives. */
export function LogRunButton({ slug, activity }: { slug: string; activity: CorosActivity }) {
  const [, navigate] = useLocation();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  return (
    <div className="mt-4">
      <p className="mb-2 text-footnote text-ink-2">Løbet er kun på uret. Føj det til loggen, og giv smertescore og RPE.</p>
      <SmallButton
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError(undefined);
          try {
            const { workoutUuid } = await logCorosActivity(slug, activity.id);
            navigate(`/session/${workoutUuid}`);
          } catch (e) {
            setError((e as Error).message);
            setBusy(false);
          }
        }}
      >
        {busy ? 'Føjer til …' : 'Føj til loggen'}
      </SmallButton>
      <ErrorText className="mt-2">{error}</ErrorText>
    </div>
  );
}
