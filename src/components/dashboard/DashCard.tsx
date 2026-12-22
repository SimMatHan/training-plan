import { CaretRight, type Icon } from '@phosphor-icons/react';
import { useId, type ReactNode } from 'react';
import { Link } from 'wouter';

/** Kompakt kort på I dag: lille overskrift med ikon, evt. dato til højre, og indholdet. Hele overskriften er linket. */
export function DashCard({ title, icon: Glyph, note, href, children, className = '' }: { title: string; icon: Icon; note?: ReactNode; href?: string; children: ReactNode; className?: string }) {
  const id = useId();
  const head = (
    <>
      <Glyph size={18} weight="fill" className="shrink-0 text-brand-red" aria-hidden="true" />
      <h2 id={id} className="min-w-0 flex-1 truncate text-secondary font-semibold">
        {title}
      </h2>
      {note && <span className="num shrink-0 text-footnote text-ink-2">{note}</span>}
      {href && <CaretRight size={14} weight="bold" className="shrink-0 text-ink-3" aria-hidden="true" />}
    </>
  );
  return (
    <section aria-labelledby={id} className={`rounded-card bg-surface p-4 ${className}`}>
      {href ? (
        <Link href={href} className="-m-3 mb-0 flex min-h-11 items-center gap-2 rounded-[12px] px-3 transition-colors duration-150 hover:bg-hover active:bg-surface-2">
          {head}
        </Link>
      ) : (
        <div className="mb-2 flex min-h-6 items-center gap-2">{head}</div>
      )}
      {children}
    </section>
  );
}

/** Tallet på et kort: 28/700 i --ink. Heltallet i gradient er forbeholdt dagens pas. */
export function Stat({ value, unit, label, className = '' }: { value: ReactNode; unit?: string; label?: ReactNode; className?: string }) {
  return (
    <div className={`min-w-0 ${className}`}>
      {label && <p className="truncate text-footnote text-ink-2">{label}</p>}
      <p className="num whitespace-nowrap">
        <span className="text-title">{value}</span>
        {unit && <span className="ml-1 text-footnote text-ink-2">{unit}</span>}
      </p>
    </div>
  );
}

export const Empty = ({ children }: { children: ReactNode }) => <p className="text-secondary text-ink-2">{children}</p>;
