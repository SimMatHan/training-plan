import { Component, lazy, Suspense, useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import { useLocation } from 'wouter';
import { useDayTone } from '../data/today';
import { useDesktop } from '../lib/media';
import { Ambient } from '../ui/Ambient';
import { BottomNav } from './BottomNav';

const DesktopNav = lazy(() => import('../desktop/DesktopNav'));

/** Kan sidemenuen ikke hentes (offline før første fulde hentning), bruges fanebjælken i stedet. */
class NavBoundary extends Component<{ hideTabs: boolean; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    // Ingen sidemenu, så siderne skal heller ikke rykkes ind.
    document.documentElement.style.setProperty('--nav-w', '0px');
  }
  render() {
    if (this.state.failed) return this.props.hideTabs ? null : <BottomNav />;
    return this.props.children;
  }
}

/**
 * En ny side starter øverst. Browseren gør det ikke selv i en enkeltsides app: et tryk langt nede på en liste
 * åbnede ellers detaljen midt på siden. Frem og tilbage i historikken beholder browserens egen position.
 */
function useScrollToTop() {
  const [path] = useLocation();
  const popped = useRef(false);
  const last = useRef(path);
  useEffect(() => {
    const onPop = () => (popped.current = true);
    addEventListener('popstate', onPop);
    return () => removeEventListener('popstate', onPop);
  }, []);
  useLayoutEffect(() => {
    if (path !== last.current && !popped.current && !location.hash) scrollTo(0, 0);
    last.current = path;
    popped.current = false;
  }, [path]);
}

/**
 * Rammen om siderne, med dagens farve bagest. Telefon: fanebjælke i bunden (ikke under logning, hvor pausetimeren ligger dér).
 * Computer (≥1024 px): fast sidemenu til venstre i bredden --nav-w; siderne rykkes tilsvarende ind.
 */
export function AppFrame({ hideTabs, children }: { hideTabs: boolean; children: ReactNode }) {
  const desktop = useDesktop();
  const tone = useDayTone();
  useScrollToTop();
  return (
    <>
      <Ambient tone={tone} />
      {desktop && (
        <NavBoundary hideTabs={hideTabs}>
          <div className="fixed inset-y-0 left-0 isolate w-[var(--nav-w)] border-r-[0.5px] border-separator bg-surface">
            <Suspense>
              <DesktopNav />
            </Suspense>
          </div>
        </NavBoundary>
      )}
      <div className="pl-[var(--nav-w)]">{children}</div>
      {!desktop && !hideTabs && <BottomNav />}
    </>
  );
}
