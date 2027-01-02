import { useLocation } from 'wouter';
import { Segmented } from '../../ui/Segmented';

const VIEWS = [
  { value: '/uge', label: 'Uger' },
  { value: '/kalender', label: 'Måned' },
] as const;

/** Plans to visninger. Hver har sin egen adresse, så gamle links med uge, måned eller dato stadig rammer. */
export function PlanViews({ value }: { value: (typeof VIEWS)[number]['value'] }) {
  const [, navigate] = useLocation();
  return <Segmented glass label="Visning" options={VIEWS} value={value} onChange={(v) => v !== value && navigate(v, { replace: true })} />;
}
