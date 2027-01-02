import type { Plan } from '../../shared/plan.schema';
import { InsetList } from '../ui/InsetList';
import { ExerciseIllustration } from './ExerciseIllustration';
import { mobilityMinutes } from './today/Mobility';

/** Hvad mobiliteten består af: længden, planens indledning og hver øvelse med dosering og udførelse. Et tryk på figuren viser bevægelsen. */
export function MobilityContent({ plan }: { plan: Plan }) {
  const block = plan.mobility;
  if (!block) return null;
  const minutes = mobilityMinutes(plan);
  return (
    <div className="flex flex-col gap-3">
      <p className="num text-secondary text-ink-2">{[`${block.items.length} øvelser`, minutes && `ca. ${minutes} min`].filter(Boolean).join(' · ')}</p>
      {block.intro && <p className="rounded-card bg-surface px-4 py-3 text-secondary">{block.intro}</p>}
      <InsetList inset={84} label={block.name}>
        {block.items.map((item) => (
          <li key={item.id} className="flex items-start gap-3 px-4 py-3">
            <ExerciseIllustration
              id={item.id}
              name={item.name}
              size="sm"
              details={
                <div className="flex flex-col gap-1 px-1">
                  <p className="num text-body">{item.dose}</p>
                  {item.cue && <p className="text-secondary text-ink-2">{item.cue}</p>}
                </div>
              }
            />
            <span className="min-w-0 flex-1">
              <span className="block text-row">{item.name}</span>
              <span className="num block text-secondary font-medium">{item.dose}</span>
              {item.cue && <span className="block text-footnote text-ink-2">{item.cue}</span>}
            </span>
          </li>
        ))}
      </InsetList>
    </div>
  );
}
