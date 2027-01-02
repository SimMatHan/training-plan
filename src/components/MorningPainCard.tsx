import { useState } from 'react';
import { morningScale, thresholdsOf, trafficLight } from '../../shared/painRules';
import { getSession } from '../../shared/resolve';
import { saveMorningScore, useDuringScores, usePendingMorningChecks } from '../data/health';
import { useMonitors, usePlan } from '../data/plan';
import { sessionTitle } from '../lib/sessions';
import { morningWord } from '../logic/today';
import type { Workout } from '../../shared/records.schema';
import { SecondaryButton } from '../ui/Button';
import { Card } from '../ui/InsetList';
import { ScoreSlider } from '../ui/ScoreSlider';
import { LIGHT_TEXT } from '../ui/StatusLight';

/**
 * "Hvordan er venstre lyske i morges? Ømhed og stramhed tæller med" — én pr. monitor, dagen efter en træning,
 * indtil det er besvaret. Skalaen under spørgsmålet følger monitorens grænser (shared/painRules.ts).
 */
export function MorningPainCards() {
  const pending = usePendingMorningChecks();
  return (
    <>
      {pending.map((p) => (
        <MorningPainCard key={p.monitorId} monitorId={p.monitorId} workout={p.workout} />
      ))}
    </>
  );
}

function MorningPainCard({ monitorId, workout }: { monitorId: number; workout: Workout }) {
  const { active } = usePlan();
  const monitor = useMonitors().find((m) => m.id === monitorId);
  const during = useDuringScores(workout.uuid).find((s) => s.monitor_id === monitorId)?.score;
  const [score, setScore] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  if (!monitor) return null;

  const session = workout.planned_session_id && active ? getSession(active.plan, workout.planned_session_id) : undefined;
  const label = monitor.label.charAt(0).toLowerCase() + monitor.label.slice(1);
  const limits = thresholdsOf(monitor);
  // Farven for morgenscoren alene; det endelige lys regnes i shared/pain.ts, når den er gemt.
  const light = score === null ? undefined : trafficLight({ under: 0, morning: score }, limits);

  return (
    <Card>
      <ScoreSlider
        label={`Hvordan er ${label} i morges?`}
        value={score}
        onChange={setScore}
        light={light}
        words={light && `${LIGHT_TEXT[light]}: ${morningWord(score!, limits)}`}
        disabled={saving}
      />
      <p className="mt-1 text-footnote text-ink-2">
        Ømhed og stramhed tæller med. {morningScale(limits)}. Dagen efter {session ? sessionTitle(session) : (workout.activity ?? 'træningen')}
        {during != null && (
          <>
            {' '}
            (under: <span className="num">{during}</span>/10)
          </>
        )}
        .
      </p>
      {score !== null && (
        <SecondaryButton
          className="mt-3"
          disabled={saving}
          onClick={async () => {
            setSaving(true);
            try {
              await saveMorningScore(monitorId, workout.uuid, score);
            } finally {
              setSaving(false);
            }
          }}
        >
          Gem morgenscoren
        </SecondaryButton>
      )}
    </Card>
  );
}
