import { useEffect, useState } from 'react';
import { REMINDER_KINDS, REMINDERS, type ReminderKind, type ReminderSettings } from '../../shared/reminders';
import { OfflineError } from '../lib/api';
import { currentReminders, disablePush, pushSupport, saveReminders, testPush } from '../lib/push';
import { SecondaryButton } from '../ui/Button';
import { Switch, TextField } from '../ui/Field';
import { Card, Group } from '../ui/InsetList';
import { ErrorText, Muted } from '../ui/Screen';
import { groupProps, SECTIONS } from './settingsSections';

const message = (e: unknown) => (e instanceof OfflineError ? 'Ingen forbindelse.' : (e as Error).message);
const OFF: ReminderSettings = { kinds: [], until: null };

/** Indstillinger → Påmindelser: hvilke notifikationer denne enhed får. Slås den sidste fra, afmeldes enheden. */
export function ReminderSection() {
  const support = pushSupport();
  const [settings, setSettings] = useState<ReminderSettings>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [status, setStatus] = useState<string>();
  const kinds = settings?.kinds ?? [];
  const repeating = kinds.filter((k) => REMINDERS[k].repeats);

  useEffect(() => {
    if (support !== 'ok') return;
    currentReminders()
      .then((s) => setSettings(s ?? OFF))
      // Valgene er ukendte: vis fejlen i stedet for "alt slået fra", så et tryk ikke overskriver dem.
      .catch((e) => setError(message(e)));
  }, [support]);

  async function run(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError(undefined);
    setStatus(undefined);
    try {
      await action();
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }

  const toggle = (kind: ReminderKind, on: boolean) =>
    run(async () => {
      const next = REMINDER_KINDS.filter((k) => (k === kind ? on : kinds.includes(k)));
      if (next.length) return setSettings(await saveReminders({ kinds: next }));
      await disablePush();
      setSettings(OFF);
    });

  const setUntil = (until: string) => run(async () => setSettings(await saveReminders({ until })));

  const test = () =>
    run(async () => {
      await testPush();
      setStatus('Sendt. Den kommer om et øjeblik.');
    });

  return (
    <Group {...groupProps(SECTIONS.paamindelser)}>
      {support === 'ok' ? (
        <>
          <Card className="mb-3 flex flex-col gap-3">
            {REMINDER_KINDS.map((kind) => (
              <Switch
                key={kind}
                checked={kinds.includes(kind)}
                onChange={(on) => settings && void toggle(kind, on)}
                label={
                  <>
                    {REMINDERS[kind].label}
                    <span className="block text-footnote text-ink-2">{REMINDERS[kind].when}</span>
                  </>
                }
              />
            ))}
            {repeating.length > 0 && (
              <TextField
                label="Til og med"
                hint={`Gælder ${repeating.map((k) => REMINDERS[k].label.toLowerCase()).join(', ')}. Derefter stopper de.`}
                type="date"
                value={settings?.until ?? ''}
                onChange={(e) => e.target.value && void setUntil(e.target.value)}
              />
            )}
          </Card>
          {kinds.length > 0 && (
            <SecondaryButton onClick={() => void test()} disabled={busy}>
              Send en prøve nu
            </SecondaryButton>
          )}
          {status && (
            <p role="status" className="mt-2 px-1 text-footnote text-ink-2">
              {status}
            </p>
          )}
          <ErrorText className="mt-2 px-1">{error}</ErrorText>
        </>
      ) : support === 'hjemmeskaerm' ? (
        <Muted className="px-1">Føj appen til hjemmeskærmen (Del → Føj til hjemmeskærm) og åbn den derfra for at få påmindelser.</Muted>
      ) : (
        <Muted className="px-1">Denne browser kan ikke modtage påmindelser.</Muted>
      )}
    </Group>
  );
}
