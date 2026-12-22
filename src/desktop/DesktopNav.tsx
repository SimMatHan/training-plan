// Sidemenuen på computer og iPad på tværs (≥1024 px), bygget med Astryx. Modulet hentes kun dér, så telefonen
// hverken henter Astryx' JavaScript eller stylesheet for at vise appen.
//
// Kun navigationen er Astryx' ramme, ikke AppShell: siderne ligger i samme React-træ ved alle bredder, så en træning
// under logning ikke nulstilles, når en iPad drejes eller vinduet gøres smallere.
import '@astryxdesign/core/astryx.css';
import { InternationalizationProvider } from '@astryxdesign/core/i18n';
import { Kbd } from '@astryxdesign/core/Kbd';
import { LinkProvider } from '@astryxdesign/core/Link';
import daDK from '@astryxdesign/core/locales/da-DK.generated.js';
import { SideNav, SideNavHeading, SideNavItem, SideNavSection } from '@astryxdesign/core/SideNav';
import { Theme } from '@astryxdesign/core/theme';
import { GearSix, MagnifyingGlass } from '@phosphor-icons/react';
import { useEffect, useState, type ComponentProps } from 'react';
import { Link, useLocation } from 'wouter';
import { DESTINATIONS } from '../components/navigation';
import { SyncBadge } from '../components/SyncBadge';
import { useMe } from '../lib/auth';
import { CommandMenu } from './CommandMenu';
import { traeningsnavTheme } from './theme';

const messages = { 'da-DK': daDK };

/** Astryx' links gennem appens router. */
function RouterLink({ href = '/', ...rest }: ComponentProps<'a'>) {
  return <Link href={href} {...rest} />;
}

export default function DesktopNav() {
  const [location] = useLocation();
  const { user } = useMe();
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearching((s) => !s);
      }
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, []);

  return (
    <InternationalizationProvider locale="da-DK" messages={messages}>
      <Theme theme={traeningsnavTheme}>
        <LinkProvider component={RouterLink}>
          <SideNav
            aria-label="Hovedmenu"
            className="h-dvh w-full"
            header={<SideNavHeading heading="Træningsnav" headingHref="/" icon={<img src="/icon.svg" alt="" width={32} height={32} className="rounded-[8px]" />} />}
            topContent={<SideNavItem label="Søg" icon={<MagnifyingGlass size={20} />} onClick={() => setSearching(true)} endContent={<Kbd keys="mod+k" />} />}
            footer={
              <>
                <SideNavItem label="Indstillinger" icon={<GearSix size={20} />} selectedIcon={<GearSix size={20} weight="fill" />} href="/indstillinger" isSelected={location.startsWith('/indstillinger') || location.startsWith('/plan/')} />
                <p className="flex items-center justify-between gap-2 px-3 pt-2 text-footnote text-ink-2">
                  <span className="truncate">{user.name}</span>
                  <SyncBadge />
                </p>
              </>
            }
          >
            <SideNavSection title="Sider" isHeaderHidden>
              {DESTINATIONS.map(({ href, label, icon: Glyph, match }) => (
                <SideNavItem key={href} label={label} href={href} icon={<Glyph size={20} />} selectedIcon={<Glyph size={20} weight="fill" />} isSelected={match(location)} />
              ))}
            </SideNavSection>
          </SideNav>
          {searching && <CommandMenu open onOpenChange={setSearching} />}
        </LinkProvider>
      </Theme>
    </InternationalizationProvider>
  );
}
