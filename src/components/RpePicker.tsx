import { useId } from 'react';
import { formatDecimal } from '../logic/numbers';

/** Hele tal øverst, og de halve under, hver mellem sine to. */
const WHOLE = [6, 7, 8, 9, 10];
const HALF = [6.5, 7.5, 8.5, 9.5];

/** RPE 6–10 i halve trin. Tryk på det valgte tal for at fjerne det. */
export function RpePicker({ value, onChange, label, target }: { value: number | null; onChange: (v: number | null) => void; label: string; target?: string }) {
  const id = useId();
  const option = (v: number, half: boolean) => (
    <button
      key={v}
      type="button"
      aria-pressed={v === value}
      aria-label={`RPE ${formatDecimal(v)}`}
      onClick={() => onChange(v === value ? null : v)}
      className={`num min-w-0 flex-1 rounded-[16px] transition-[background-color,transform] duration-100 ease-ios active:scale-[.97] ${half ? 'h-11 text-secondary' : 'h-12 text-headline'} ${v === value ? 'bg-ink font-semibold text-surface' : half ? 'text-ink-2 inset-ring inset-ring-separator' : 'bg-fill text-ink'}`}
    >
      {formatDecimal(v)}
    </button>
  );
  return (
    <div role="group" aria-labelledby={id}>
      <p id={id} className="mb-3 text-headline">
        {label} {target && <span className="num font-normal text-ink-2">{target}</span>}
      </p>
      <div className="flex gap-2">{WHOLE.map((v) => option(v, false))}</div>
      <div className="mt-2 flex gap-2 px-[10%]">{HALF.map((v) => option(v, true))}</div>
    </div>
  );
}
