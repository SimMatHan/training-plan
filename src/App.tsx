import { lazy, Suspense, useEffect } from 'react';
import { Route, Switch, useLocation } from 'wouter';
import { AppFrame } from './components/AppFrame';
import { UpdateBanner } from './components/UpdateBanner';
import { openUserDb } from './data/db';
import { PlanProvider } from './data/plan';
import { forgetRevoked, startUserSession } from './data/session';
import { loadMe, ownAthlete, useAuth } from './lib/auth';
import { InvitePage, LoginPage, OnboardingPage, Splash } from './pages/AuthPages';
import { CalendarPage } from './pages/CalendarPage';
import { DayPage } from './pages/DayPage';
import { ExerciseHistoryPage } from './pages/ExerciseHistoryPage';
import { GoalEditPage } from './pages/GoalEditPage';
import { GoalProposalPage, GoalProposalsPage } from './pages/GoalProposalPage';
import { GoalChartPage, GoalDetailPage, GoalsPage, GoalTimelinePage } from './pages/GoalsPage';
import { HistoryPage } from './pages/HistoryPage';
import { LogPage } from './pages/LogPage';
import { MobilityPage } from './pages/MobilityPage';
import { PlanEditPage } from './pages/PlanEditPage';
import { ProposalPage, ProposalsPage } from './pages/ProposalPage';
import { SessionRoute } from './pages/SessionLinkPage';
import { SettingsPage } from './pages/SettingsPage';
import { SourcesPage } from './pages/SourcesPage';
import { TodayPage } from './pages/TodayPage';
import { TvPage } from './pages/TvPage';
import { WeekPage } from './pages/WeekPage';

// Primitiverne i lys og mørk. Kun i dev-build: import.meta.env.DEV er false i produktion, så
// Vite udelader siden helt.
const DevUi = import.meta.env.DEV ? lazy(() => import('./ui/DevUi')) : null;
const DevFigures = import.meta.env.DEV ? lazy(() => import('./ui/DevFigures')) : null;

export function App() {
  const auth = useAuth();
  const [location] = useLocation();
  const userId = auth.status === 'in' ? auth.me.user.id : undefined;

  // Brugeren og adgangene hentes ved start og igen, når appen får fokus (fx en ny trænerrolle).
  useEffect(() => {
    void loadMe();
    const onVisible = () => document.visibilityState === 'visible' && navigator.onLine && void loadMe();
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, []);

  useEffect(() => {
    if (auth.status === 'in') startUserSession(auth.me);
    // Kun når brugeren skifter, ikke ved hver opdatering af /api/me.
  }, [userId]);

  const access = auth.status === 'in' ? auth.me.athletes.map((a) => a.slug).join() : undefined;
  useEffect(() => {
    if (auth.status === 'in') void forgetRevoked(auth.me);
  }, [userId, access]);

  if (DevFigures && location === '/dev/figurer')
    return (
      <Suspense>
        <DevFigures />
      </Suspense>
    );
  if (DevUi && location === '/dev/ui')
    return (
      <Suspense>
        <DevUi />
      </Suspense>
    );

  // TV-visning af en yogarutine: uden login (koden eller tokenet fra telefonen giver adgang til netop den cast).
  const tv = location.match(/^\/tv(?:\/([0-9a-f]{32}))?\/?$/);
  if (tv) return <TvPage token={tv[1]} />;

  // /invite/<token> virker, uanset om nogen er logget ind.
  const invite = location.match(/^\/invite\/([^/?#]+)/);
  if (invite) return <InvitePage token={decodeURIComponent(invite[1])} />;
  if (auth.status === 'loading') return <Splash />;
  if (auth.status === 'out' || location === '/login') return <LoginPage />;
  if (!auth.me.user.onboarded) return <OnboardingPage me={auth.me} />;
  const own = ownAthlete(auth.me);
  if (!own) return <Splash />;

  // Den lokale database skal være åben, før skærmene læser fra den.
  openUserDb(auth.me.user.id);

  return (
    <PlanProvider key={own.slug} slug={own.slug}>
      <AppFrame hideTabs={location.startsWith('/session/')}>
        <Switch>
          <Route path="/session/:id" component={SessionRoute} />
          <Route path="/mobilitet" component={MobilityPage} />
          <Route path="/ankel" component={MobilityPage} />
          <Route path="/uge" component={WeekPage} />
          <Route path="/kalender" component={CalendarPage} />
          <Route path="/log" component={LogPage} />
          <Route path="/maal/ny" component={GoalEditPage} />
          <Route path="/maal/tidslinje" component={GoalTimelinePage} />
          <Route path="/maal/forslag/:id" component={GoalProposalPage} />
          <Route path="/maal/forslag" component={GoalProposalsPage} />
          <Route path="/maal/graf/:id" component={GoalChartPage} />
          <Route path="/maal/:id/ret" component={GoalEditPage} />
          <Route path="/maal/:id" component={GoalDetailPage} />
          <Route path="/maal" component={GoalsPage} />
          <Route path="/dag/:date" component={DayPage} />
          <Route path="/historik/oevelse/:id" component={ExerciseHistoryPage} />
          <Route path="/historik" component={HistoryPage} />
          <Route path="/plan/:sessionId" component={PlanEditPage} />
          <Route path="/forslag/:id" component={ProposalPage} />
          <Route path="/forslag" component={ProposalsPage} />
          <Route path="/indstillinger" component={SettingsPage} />
          <Route path="/datakilder" component={SourcesPage} />
          <Route component={TodayPage} />
        </Switch>
      </AppFrame>
      {/* Opdateringsbjælken vises ikke midt i en session. */}
      {!location.startsWith('/session/') && <UpdateBanner />}
    </PlanProvider>
  );
}
