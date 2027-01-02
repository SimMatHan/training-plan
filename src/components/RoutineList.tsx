import type { YogaRoutine } from '../../shared/plan.schema';
import { catalogPose, poseCue, poseName, poseSides, SIDE_LABEL } from '../../shared/yoga';
import { illustrationFor } from '../logic/illustrations';
import { Figure } from '../ui/Figure';
import { Group, InsetList } from '../ui/InsetList';

/** Rutinens stillinger med figur og tid: før start i afspilleren og på passets side. */
export function RoutineList({ routine }: { routine: YogaRoutine }) {
  return (
    <Group title="Rutinen">
      <InsetList inset={84}>
        {routine.poses.map((p, i) => {
          const ill = illustrationFor(p.poseId, poseName(p));
          const sides = poseSides(p);
          const time =
            sides.length === 1
              ? `${p.seconds} s`
              : sides[0].seconds === sides[1].seconds
                ? `${p.seconds} s/side`
                : sides.map((s) => `${s.side === 'H' ? 'H' : 'V'} ${s.seconds} s`).join(' · ');
          return (
            <li key={`${p.poseId}-${i}`} className="flex min-h-16 items-center gap-3 px-4 py-2">
              <span className="grid h-12 w-[60px] shrink-0 place-items-center overflow-hidden rounded-tile bg-fill">
                {ill && <Figure illustration={ill} label={poseName(p)} className="h-12 w-[60px]" />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-row">{poseName(p)}</span>
                {/* Punkter fra mobilitetsblokken (ikke i yogakataloget): doseringen, fx "2 × 8/side". */}
                {!catalogPose(p.poseId) && poseCue(p) && <span className="block truncate text-footnote text-ink-2">{poseCue(p)}</span>}
                {sides.length > 1 && sides[0].seconds !== sides[1].seconds && (
                  <span className="block text-footnote text-ink-2">Start med {SIDE_LABEL[sides[0].side!]} (strammest)</span>
                )}
              </span>
              <span className="num shrink-0 text-secondary text-ink-2">{time}</span>
            </li>
          );
        })}
      </InsetList>
    </Group>
  );
}
