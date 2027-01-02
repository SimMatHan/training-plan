import { Link } from 'wouter';
import { useCalendar } from '../../data/calendar';
import { formatLong, fromIsoDate, todayIso, weekday, WEEKDAYS_SHORT } from '../../lib/dates';
import { addDays, mondayOf } from '../../logic/calendar';
import { dayDots, type DotKind, type Tone } from '../../logic/today';

const COLOR: Record<Tone, string> = { strength: 'var(--cat-legs)', run: 'var(--cat-cardio)', mobility: 'var(--cat-mobility)', rest: 'var(--ink-3)', pain: 'var(--ink-3)' };

/** Fyldt: lavet. Ring: planlagt. Grå: misset eller sprunget over. */
function Dot({ kind, tone }: { kind: DotKind; tone: Tone }) {
  const color = kind === 'missed' ? 'var(--ink-3)' : COLOR[tone];
  return <span className="size-2 rounded-full border-2" style={{ borderColor: color, background: kind === 'planned' ? undefined : color }} />;
}

/** Ugen mandag til søndag med en prik pr. pas. Et tryk åbner dagen. */
export function WeekStrip() {
  const today = todayIso();
  const monday = mondayOf(today);
  const month = useCalendar(monday, addDays(monday, 6));
  return (
    <nav aria-label="Ugen" className="grid grid-cols-7 gap-1">
      {Array.from({ length: 7 }, (_, i) => addDays(monday, i)).map((date) => {
        const { dots, text } = dayDots(month?.entries.get(date) ?? []);
        const isToday = date === today;
        return (
          <Link
            key={date}
            href={`/dag/${date}?tilbage=/`}
            aria-current={isToday ? 'date' : undefined}
            aria-label={`${formatLong(date)}${isToday ? ', i dag' : ''}${month ? `: ${text}` : ''}`}
            className={`flex flex-col items-center gap-[5px] rounded-[16px] pt-1.5 pb-[7px] transition-transform duration-100 ease-ios active:scale-[.97] ${isToday ? 'bg-ink text-bg' : 'text-ink/85'}`}
          >
            <span className="text-[12px] leading-[15px] font-medium">{WEEKDAYS_SHORT[weekday(date)].replace(/^./, (c) => c.toUpperCase())}</span>
            <span className="num text-[17px] leading-[21px] font-semibold">{fromIsoDate(date).getDate()}</span>
            <span aria-hidden="true" className="flex h-2 gap-0.5">
              {dots.map((d, j) => (
                <Dot key={j} {...d} />
              ))}
            </span>
          </Link>
        );
      })}
    </nav>
  );
}
