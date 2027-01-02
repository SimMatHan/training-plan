// Sektionerne i Indstillinger: titel, ikon og en kort forklaring. Bruges både af sektionernes
// overskrifter og af oversigten øverst, så de altid stemmer overens.
import { Bell, CalendarBlank, CircleHalf, ClipboardText, Database, DeviceMobile, Heartbeat, LockKey, Sparkle, UserCircle, UserPlus, Users, Watch, type Icon } from '@phosphor-icons/react';

export interface SettingsSection {
  id: string;
  title: string;
  icon: Icon;
  description: string;
}

const section = (id: string, title: string, icon: Icon, description: string): SettingsSection => ({ id, title, icon, description });

export const SECTIONS = {
  konto: section('konto', 'Konto', UserCircle, 'Hvem der er logget ind på denne enhed.'),
  plan: section('plan', 'Plan', ClipboardText, 'Den aktive planversion. Ret øvelserne i en session, eller skift tilbage til en tidligere version; loghistorikken bevares.'),
  overvaagning: section(
    'overvaagning',
    'Overvågning',
    Heartbeat,
    'Smerte-monitors får en score efter hver træning og et spørgsmål morgenen efter (trafiklys). Grænserne står under hver monitor; Claude kan foreslå at ændre dem. Mobilitetstests minder dig om en ny måling efter 14 dage.',
  ),
  deling: section('deling', 'Deling', Users, 'En træner kan se din uge, historik og Claudes forslag og bruge Claude til at lave dit program. Kun du kan logge og godkende forslag.'),
  paamindelser: section('paamindelser', 'Påmindelser', Bell, 'Notifikationer på denne enhed. Vælg, hvad du vil mindes om.'),
  kalender: section('kalender', 'Kalender', CalendarBlank, 'Abonnér på træningsplanen i din kalender. Den opdaterer sig selv, når planen ændres, når du logger en session, og når du flytter en.'),
  coros: section('coros', 'COROS', Watch, 'Målinger fra uret. Forbind COROS under Datakilder, så hentes de automatisk. Du kan også taste en værdi selv; samme dag bruges din.'),
  claude: section('claude', 'Claude', Sparkle, 'Én forbindelse pr. atlet, så Claude aldrig blander jeres data.'),
  sikkerhed: section('sikkerhed', 'Sikkerhed', LockKey, 'Du logger ind med en passkey (Face ID). Passkeys fra iCloud-nøgleringen virker på alle dine Apple-enheder.'),
  brugere: section('brugere', 'Brugere', UserPlus, 'Invitér nye brugere. Som admin kan du ikke se andres træning.'),
  data: section('data', 'Data', Database, 'Alle dine træninger, sæt, noter, smerte- og mobilitetsmålinger samt planversioner som én JSON-fil.'),
  udseende: section('udseende', 'Udseende', CircleHalf, 'Gælder kun på denne enhed.'),
  app: section('app', 'App', DeviceMobile, 'Version og opdateringer.'),
} satisfies Record<string, SettingsSection>;

/** Sektionerne, brugeren ser: Brugere kun for admin, og COROS kun for en atlet, der bruger det. */
export const visibleSections = (who: { admin: boolean; coros: boolean }): SettingsSection[] =>
  Object.values(SECTIONS).filter((s) => (who.admin || s.id !== 'brugere') && (who.coros || s.id !== 'coros'));

/** Props til <Group> for en sektion. */
export const groupProps = (s: SettingsSection) => ({ id: s.id, title: s.title, icon: s.icon, description: s.description });
