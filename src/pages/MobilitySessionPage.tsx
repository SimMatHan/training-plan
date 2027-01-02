import { useState } from 'react';
import { Redirect, useLocation } from 'wouter';
import type { Plan } from '../../shared/plan.schema';
import { getSession } from '../../shared/resolve';
import { MobilityContent } from '../components/MobilityContent';
import { useMobility } from '../components/today/Mobility';
import { finishMobility } from '../data/workouts';
import { useDayTone } from '../data/today';
import { withBack, type Back } from '../lib/back';
import { formatLong, todayIso } from '../lib/dates';
import { sessionTitle } from '../lib/sessions';
import { Ambient } from '../ui/Ambient';
import { PrimaryButton } from '../ui/Button';
import { Screen } from '../ui/Screen';

/** Dagens mobilitet, før den er begyndt: hvad den består af, og to måder at få den logget på: med afspilleren eller bare som lavet. */
export function MobilitySessionPage({ plan, back }: { plan: Plan; back: Back }) {
  const { workout, ensure, start, busy } = useMobility(plan, back.href);
  const [, navigate] = useLocation();
  const [saving, setSaving] = useState(false);
  const tone = useDayTone();

  async function done() {
    setSaving(true);
    await finishMobility(plan, await ensure(), todayIso());
    navigate(back.href, { replace: true });
  }

  if (workout === undefined) return null;
  // Er den i gang eller lavet, er det den træning, man vil se.
  if (workout && !saving) return <Redirect to={withBack(`/session/${workout.uuid}`, back.href)} replace />;
  return (
    <Screen
      title={sessionTitle(getSession(plan, 'mobilitet')!)}
      subtitle={formatLong(todayIso()).replace(/^./, (c) => c.toUpperCase())}
      back={back}
      tabbar={false}
      accessory={
        <button
          type="button"
          onClick={() => void done()}
          disabled={busy || saving}
          className="glass-float min-h-11 rounded-full px-[18px] text-secondary font-semibold transition-transform duration-100 ease-ios active:scale-[.97]"
        >
          Jeg har lavet den
        </button>
      }
    >
      {tone !== 'pain' && <Ambient own tone="mobility" />}
      <MobilityContent plan={plan} />
      <div className="sticky bottom-[max(18px,calc(var(--safe-bottom)-10px))] z-10 mt-3">
        <PrimaryButton onClick={() => void start()} disabled={busy || saving}>
          Start mobilitet
        </PrimaryButton>
      </div>
    </Screen>
  );
}
