import { useEffect, useState } from 'react';
import type { PlanVersionMeta } from '../../shared/records.schema';
import { AccountSection, MonitoringSection, SecuritySection, SharingSection, UsersSection } from '../components/AccountSections';
import { CalendarSection } from '../components/CalendarSection';
import { ClaudeSection } from '../components/ClaudeSection';
import { CorosSection } from '../components/CorosSection';
import { ReminderSection } from '../components/ReminderSection';
import { PrimaryButton, SecondaryButton, smallButton } from '../ui/Button';
import { Card, Group, InsetList, InsetRow, RowText, SectionIcon, Subheading } from '../ui/InsetList';
import { groupProps, SECTIONS, visibleSections } from '../components/settingsSections';
import { ErrorText, Muted, Screen } from '../ui/Screen';
import { usePlan, useUsesCoros } from '../data/plan';
import { athleteApi } from '../lib/api';
import { useMe } from '../lib/auth';
import { formatWithYear } from '../lib/dates';
import { BUILD, useAppUpdate } from '../lib/appUpdate';
import { exportData } from '../lib/export';
import { useReducedTransparency } from '../lib/transparency';
import { Switch } from '../ui/Field';

const sourceLabel: Record<PlanVersionMeta['source'], string> = {
  seed: 'fra Excel',
  manual: 'manuel',
  claude: 'fra Claude',
};

export function SettingsPage() {
  const { slug, active, offline, refresh } = usePlan();
  const me = useMe();
  const usesCoros = useUsesCoros();
  const [versions, setVersions] = useState<PlanVersionMeta[]>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState<number>();
  const [exporting, setExporting] = useState(false);
  const [exportMsg, setExportMsg] = useState<string>();

  const load = () =>
    athleteApi<PlanVersionMeta[]>(slug, '/plan/versions')
      .then(setVersions)
      .catch((e: Error) => setError(e.message));

  useEffect(() => {
    void load();
  }, []);

  async function activate(v: PlanVersionMeta) {
    if (!confirm(`Skift til planversion ${v.version}? Loghistorikken bevares.`)) return;
    setBusy(v.version);
    try {
      await athleteApi(slug, `/plan/versions/${v.version}/activate`, { method: 'POST' });
      await Promise.all([load(), refresh()]);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(undefined);
    }
  }

  async function runExport() {
    setExporting(true);
    setExportMsg(undefined);
    try {
      const source = await exportData(slug);
      setExportMsg(source === 'lokal' ? 'Offline: eksporterede den lokale kopi. Eksportér igen med net for den fulde version fra serveren.' : 'Eksporteret fra serveren.');
    } catch (e) {
      setExportMsg(`Eksport fejlede: ${(e as Error).message}`);
    } finally {
      setExporting(false);
    }
  }

  const meta = active?.meta;

  return (
    <Screen wide title="Indstillinger">
      <div className="lg:grid lg:grid-cols-[212px_minmax(0,640px)] lg:items-start lg:gap-10">
        <Overview admin={me.user.isAdmin} />
        <div className="min-w-0">
          <AccountSection />

          <Group {...groupProps(SECTIONS.plan)}>
            <Card className="mb-3">
              {meta ? (
                <p className="text-body">
                  Aktiv: <span className="num font-semibold">version {meta.version}</span>{' '}
                  <span className="text-ink-2">
                    · {sourceLabel[meta.source]} · {formatWithYear(meta.created_at)}
                  </span>
                </p>
              ) : (
                <Muted>Ingen plan hentet endnu.</Muted>
              )}
            </Card>
            {active && active.plan.sessions.some((s) => s.kind === 'styrke') && (
              <>
                <Subheading>Ret øvelserne</Subheading>
                <InsetList className="mb-3" label="Styrkesessioner">
                  {active.plan.sessions.map((s) =>
                    s.kind === 'styrke' ? (
                      <InsetRow key={s.id} href={`/plan/${s.id}`}>
                        <RowText title={s.name} detail="Dosering, byt, tilføj, fjern og rækkefølge" />
                      </InsetRow>
                    ) : null,
                  )}
                </InsetList>
              </>
            )}
            {offline && <Muted className="mb-3 px-1">Offline — versioner kan skiftes, når der er net.</Muted>}
            <ErrorText className="mb-3">{error}</ErrorText>
            {versions && versions.length > 0 && <Subheading>Versioner</Subheading>}
            {versions && versions.length > 0 && (
              <ul className="inset-list overflow-hidden rounded-card bg-surface">
                {versions.map((v) => (
                  <li key={v.version} className="flex min-h-14 items-center gap-3 px-4 py-2">
                    <div className="flex-1">
                      <div className="num text-row">Version {v.version}</div>
                      <div className="text-footnote text-ink-2">
                        {sourceLabel[v.source]} · {formatWithYear(v.created_at)}
                        {v.note && ` · ${v.note}`}
                      </div>
                    </div>
                    {v.is_active ? (
                      <span className="text-secondary font-medium text-ink-2">Aktiv</span>
                    ) : (
                      <button type="button" onClick={() => void activate(v)} disabled={busy !== undefined} className={smallButton('secondary')}>
                        {busy === v.version ? 'Skifter …' : 'Brug denne'}
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Group>

          <MonitoringSection />

          <SharingSection />

          <ReminderSection />

          <CalendarSection />

          {usesCoros && <CorosSection />}

          <ClaudeSection />

          <SecuritySection />

          {me.user.isAdmin && <UsersSection />}

          <Group {...groupProps(SECTIONS.data)}>
            <SecondaryButton onClick={() => void runExport()} disabled={exporting}>
              {exporting ? 'Eksporterer …' : 'Eksportér alle data (JSON)'}
            </SecondaryButton>
            {exportMsg && (
              <p role="status" className="mt-2 px-1 text-footnote text-ink-2">
                {exportMsg}
              </p>
            )}
          </Group>

          <AppearanceSection />

          <AppSection />
        </div>
      </div>
    </Screen>
  );
}

const scrollToSection = (id: string, smooth = true) =>
  document.getElementById(id)?.scrollIntoView({ block: 'start', behavior: smooth && !matchMedia('(prefers-reduced-motion: reduce)').matches ? 'smooth' : 'auto' });

/** Sektionen øverst i vinduet, så menuen på computer viser, hvor man er. */
function useCurrentSection(ids: string[]): string | undefined {
  const [current, setCurrent] = useState<string>();
  const key = ids.join();
  useEffect(() => {
    const visible = new Set<string>();
    const order = key.split(',');
    const observer = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) visible.add(e.target.id);
          else visible.delete(e.target.id);
        }
        const first = order.find((id) => visible.has(id));
        if (first) setCurrent(first);
      },
      { rootMargin: '-64px 0px -55% 0px' },
    );
    for (const id of order) {
      const el = document.getElementById(id);
      if (el) observer.observe(el);
    }
    return () => observer.disconnect();
  }, [key]);
  return current;
}

/**
 * Sektionerne: et tryk springer til en af dem, så de mange indstillinger er lette at finde.
 * Telefon: gitter øverst. Computer: fast menu ved siden af.
 */
function Overview({ admin }: { admin: boolean }) {
  const sections = visibleSections({ admin, coros: useUsesCoros() });
  const current = useCurrentSection(sections.map((s) => s.id));

  // /indstillinger#coros (søgningen på computer): spring til sektionen, også når siden allerede er åben.
  useEffect(() => {
    // Sektionerne hentes hver for sig og skubber til hinanden: bliv ved målet, til siden står stille,
    // eller brugeren selv ruller.
    let until = 0;
    const hold = () => performance.now() < until && scrollToSection(location.hash.slice(1), false);
    const release = () => (until = 0);
    const go = () => {
      if (!location.hash) return;
      until = performance.now() + 2000;
      hold();
    };
    const growth = new ResizeObserver(hold);
    growth.observe(document.body);
    const inputs = ['wheel', 'touchstart', 'pointerdown', 'keydown'];
    inputs.forEach((t) => addEventListener(t, release, { passive: true }));
    go();
    addEventListener('pushState', go);
    addEventListener('hashchange', go);
    return () => {
      growth.disconnect();
      inputs.forEach((t) => removeEventListener(t, release));
      removeEventListener('pushState', go);
      removeEventListener('hashchange', go);
    };
  }, []);
  return (
    <nav aria-label="Sektioner" className="mb-12 grid grid-cols-2 gap-2 lg:sticky lg:top-16 lg:mb-0 lg:grid-cols-1 lg:gap-0.5">
      {sections.map((s) => (
        <button
          key={s.id}
          type="button"
          onClick={() => scrollToSection(s.id)}
          aria-current={current === s.id ? 'location' : undefined}
          className="flex min-h-12 items-center gap-2.5 rounded-[12px] bg-surface px-3 text-left text-row transition-colors duration-150 hover:bg-hover active:bg-surface-2 lg:min-h-10 lg:rounded-[10px] lg:bg-transparent lg:px-2 lg:text-secondary lg:hover:bg-hover lg:aria-[current]:bg-fill lg:aria-[current]:font-semibold"
        >
          <SectionIcon icon={s.icon} size={28} />
          <span className="truncate">{s.title}</span>
        </button>
      ))}
    </nav>
  );
}

/** Glas eller faste flader. */
function AppearanceSection() {
  const [solid, setSolid] = useReducedTransparency();
  return (
    <Group {...groupProps(SECTIONS.udseende)}>
      <Card>
        <Switch label="Reducér gennemsigtighed" checked={solid} onChange={setSolid} />
        <Muted className="mt-1">Knapper, bjælker og ark får en fast flade i stedet for glas.</Muted>
      </Card>
    </Group>
  );
}

/** Version og manuel søgning efter opdateringer. */
function AppSection() {
  const { ready, apply, check } = useAppUpdate();
  const [state, setState] = useState<'idle' | 'checking' | 'none' | 'offline'>('idle');

  async function search() {
    setState('checking');
    const result = await check();
    setState(result === 'found' ? 'idle' : result);
  }

  return (
    <Group {...groupProps(SECTIONS.app)}>
      <Muted className="mb-3 px-1">
        Version <span className="num font-medium text-ink">{BUILD.id}</span> · bygget {formatWithYear(BUILD.time)}
      </Muted>
      {ready ? (
        <PrimaryButton onClick={apply}>Opdater til ny version</PrimaryButton>
      ) : (
        <SecondaryButton onClick={() => void search()} disabled={state === 'checking'}>
          {state === 'checking' ? 'Søger …' : 'Søg efter opdatering'}
        </SecondaryButton>
      )}
      {!ready && state === 'none' && (
        <p role="status" className="mt-2 px-1 text-footnote text-ink-2">
          Du har den nyeste version.
        </p>
      )}
      {!ready && state === 'offline' && (
        <p role="status" className="mt-2 px-1 text-footnote text-ink-2">
          Ingen forbindelse. Prøv igen med net.
        </p>
      )}
    </Group>
  );
}
