// ⌘K / Ctrl+K: hop til en side, et mål, en øvelse eller en indstilling. Alt er lokalt, så den virker offline.
import { CommandPalette, CommandPaletteInput } from '@astryxdesign/core/CommandPalette';
import { createStaticSource, type SearchableItem } from '@astryxdesign/core/Typeahead';
import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo, type KeyboardEvent } from 'react';
import { useLocation } from 'wouter';
import { DESTINATIONS } from '../components/navigation';
import { visibleSections } from '../components/settingsSections';
import { db } from '../data/db';
import { usePlan, useUsesCoros } from '../data/plan';
import { useMe } from '../lib/auth';

type Entry = SearchableItem<{ href: string; group: string; keywords?: string[] }>;

const entry = (group: string, href: string, label: string, keywords?: string[]): Entry => ({ id: href, label, auxiliaryData: { href, group, keywords } });

export function CommandMenu({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const [, navigate] = useLocation();
  const { active, slug } = usePlan();
  const { user } = useMe();
  const coros = useUsesCoros();
  const goals = useLiveQuery(() => db.goals.filter((g) => !g.deleted_at).toArray(), [slug]);
  const plan = active?.plan;

  const source = useMemo(() => {
    const pages = [
      ...DESTINATIONS.map((d) => entry('Sider', d.href, d.label, d.keywords)),
      entry('Sider', '/maal/tidslinje', 'Tidslinje', ['mål', 'milepæl', 'blok']),
      entry('Sider', '/mobilitet', 'Mobilitetstests', ['bevægelighed', 'måling']),
      entry('Sider', '/forslag', 'Forslag fra Claude'),
      entry('Sider', '/datakilder', 'Datakilder', [...(coros ? ['coros', 'ur'] : []), 'withings', 'vægt', 'synkronisering']),
      entry('Sider', '/indstillinger', 'Indstillinger'),
    ];
    const all = createStaticSource<Entry>(
      [
        ...pages,
        ...(goals ?? []).map((g) => entry('Mål', `/maal/${g.uuid}`, g.title)),
        ...(plan?.exercises ?? []).map((e) => entry('Øvelser', `/historik/oevelse/${encodeURIComponent(e.id)}`, e.name)),
        ...visibleSections({ admin: user.isAdmin, coros }).map((s) => entry('Indstillinger', `/indstillinger#${s.id}`, s.title)),
      ],
      { keywords: (i) => i.auxiliaryData?.keywords ?? [] },
    );
    return { search: all.search, bootstrap: () => pages };
  }, [goals, plan, user.isAdmin, coros]);

  // Astryx vælger intet på forhånd. Enter efter en søgning går til det øverste resultat, som man er vant til.
  async function openFirst(e: KeyboardEvent) {
    const input = e.target;
    if (e.key !== 'Enter' || !(input instanceof HTMLInputElement) || input.hasAttribute('aria-activedescendant') || !input.value.trim()) return;
    e.preventDefault();
    e.stopPropagation();
    const [first] = await source.search(input.value.trim());
    if (!first) return;
    onOpenChange(false);
    navigate(first.id);
  }

  return (
    <div onKeyDownCapture={(e) => void openFirst(e)}>
      <CommandPalette
        isOpen={open}
        onOpenChange={onOpenChange}
        label="Søg i Træningsnav"
        searchSource={source}
        input={<CommandPaletteInput label="Søg i Træningsnav" placeholder="Søg efter side, øvelse, mål eller indstilling" />}
        emptySearchText="Ingen resultater"
        onValueChange={(href) => navigate(href)}
      />
    </div>
  );
}
