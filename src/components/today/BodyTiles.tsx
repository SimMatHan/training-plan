import { useState, type ReactNode } from 'react';
import { formatMetric } from '../../../shared/metrics';
import type { ProgressData } from '../../../shared/progress';
import type { CorosState } from '../../data/coros';
import { Card } from '../../ui/InsetList';
import { MiniBars, Spark } from '../../ui/MiniCharts';
import { Sheet } from '../../ui/Sheet';
import { CorosEmpty, dayName, meta, ReadinessCard, recent, SleepCard } from '../dashboard/Dashboard';

const DAYS = 7;

function Tile({ label, value, unit, onOpen, children }: { label: string; value: ReactNode; unit?: string; onOpen: () => void; children?: ReactNode }) {
  return (
    <button type="button" onClick={onOpen} className="flex min-w-0 flex-col rounded-card bg-surface px-4 py-3.5 text-left transition-transform duration-100 ease-ios active:scale-[.97]">
      <span className="block text-footnote text-ink-2">{label}</span>
      <span className="num block text-title">
        {value}
        {unit && <span className="text-footnote font-normal tracking-normal text-ink-2"> {unit}</span>}
      </span>
      <span className="mt-2 block w-full">{children}</span>
    </button>
  );
}

/** Søvn og HRV på telefonen. Et tryk åbner resten: søvnfaser, score, hvilepuls og restitution. */
export function BodyTiles({ data, coros }: { data: ProgressData; coros: CorosState }) {
  const [open, setOpen] = useState(false);
  const sleep = recent(data.snapshots, 'soevn_min', data.today, DAYS);
  const hrv = recent(data.snapshots, 'hrv_nat', data.today, DAYS);
  if (!sleep.last && !hrv.last)
    return (
      <Card>
        <CorosEmpty what="søvn eller HRV" days={DAYS} coros={coros} />
      </Card>
    );
  const { lav, hoej } = meta(hrv.last);
  const level = hrv.last && lav && hoej ? (hrv.last.value < lav ? 'ms, lav' : hrv.last.value > hoej ? 'ms, høj' : 'ms, normal') : 'ms';
  const old = (date: string) => (date === data.today ? '' : ` ${dayName(date, data.today)}`);
  return (
    <>
      <div className="grid grid-cols-2 gap-3">
        <Tile label={sleep.last ? (old(sleep.last.date) ? `Søvn${old(sleep.last.date)}` : 'Søvn i nat') : 'Søvn, ingen data'} value={sleep.last ? formatMetric('soevn_min', sleep.last.value) : '–'} onOpen={() => setOpen(true)}>
          <MiniBars wide height={30} points={sleep.points} color="var(--cat-calf)" format={(v) => formatMetric('soevn_min', v)} label={`Søvn de seneste ${DAYS} nætter`} />
        </Tile>
        <Tile label={hrv.last ? `HRV${old(hrv.last.date)}` : 'HRV, ingen data'} value={hrv.last ? Math.round(hrv.last.value) : '–'} unit={hrv.last ? level : undefined} onOpen={() => setOpen(true)}>
          <Spark height={30} points={hrv.points} color="var(--cat-back)" band={lav && hoej ? { low: lav, high: hoej } : null} label={`HRV de seneste ${DAYS} nætter`} />
        </Tile>
      </div>
      <Sheet open={open} onClose={() => setOpen(false)} title="Kroppen i dag">
        <div className="grid gap-3">
          <SleepCard data={data} coros={coros} />
          <ReadinessCard data={data} coros={coros} />
        </div>
      </Sheet>
    </>
  );
}
