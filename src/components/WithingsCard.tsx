// Datakilder → Withings: forbind vægten, hent nu, afbryd. Er serveren ikke sat op, står opskriften her med den adresse,
// der skal registreres hos Withings.
import { useState } from 'react';
import { connectWithings, disconnectWithings, type WithingsData } from '../data/withings';
import { PrimaryButton, SecondaryButton, TextButton } from '../ui/Button';
import { Card, Group } from '../ui/InsetList';
import { ErrorText } from '../ui/Screen';
import { ConnectionLine, when } from './dashboard/Dashboard';

export function WithingsCard({ slug, withings, today }: { slug: string; withings: WithingsData; today: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const c = withings.connection;
  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError(undefined);
    try {
      await action();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const disconnect = () =>
    confirm('Afbryd forbindelsen til Withings? Træningsnav henter ikke længere selv. Det, der allerede er hentet, bliver.') &&
    void run(async () => {
      await disconnectWithings(slug);
      withings.reload();
    });
  return (
    <Group title="Withings">
      <Card>
        <ConnectionLine name="Withings" source={withings} today={today} />
        {c?.lastError && c.status === 'aktiv' && <p className="mt-1 text-secondary text-ink-2">{c.lastError}</p>}
        {c?.lastError && c.lastAttempt && c.status === 'aktiv' && <p className="num text-footnote text-ink-2">Seneste forsøg {when(c.lastAttempt, today)}</p>}
        {c?.status === 'ingen' && c.ready && (
          <p className="mt-2 text-secondary text-ink-2">
            Log ind hos Withings én gang, så henter Træningsnav selv vægt, fedtprocent og muskelmasse, hver gang du har vejet dig. Dagens første vejning bruges. Appen læser kun; intet ændres hos Withings.
          </p>
        )}
        {c && !c.ready && <Setup callbackUrl={c.callbackUrl} />}
        {c?.ready && c.status !== 'aktiv' && (
          <PrimaryButton className="mt-4" disabled={busy} onClick={() => void run(() => connectWithings(slug))}>
            {busy ? 'Åbner Withings …' : c.status === 'ingen' ? 'Forbind Withings' : 'Log ind på Withings igen'}
          </PrimaryButton>
        )}
        {c?.ready && c.status === 'aktiv' && (
          <SecondaryButton className="mt-4" disabled={withings.syncing} onClick={() => void withings.sync()}>
            {withings.syncing ? 'Henter …' : 'Hent nu'}
          </SecondaryButton>
        )}
        <ErrorText className="mt-3">{error ?? withings.error}</ErrorText>
      </Card>
      {c && c.status !== 'ingen' && (
        <div className="mt-1 px-2">
          <TextButton danger disabled={busy} onClick={disconnect}>
            Afbryd forbindelsen
          </TextButton>
        </div>
      )}
    </Group>
  );
}

/** Engangsopsætningen, som kun den, der driver serveren, kan lave. */
function Setup({ callbackUrl }: { callbackUrl: string | null }) {
  return (
    <div className="mt-2 text-secondary text-ink-2">
      <p>Serveren skal først sættes op én gang:</p>
      <ol className="mt-2 list-decimal space-y-2 pl-5">
        <li>
          Opret en app af typen Public API på <span className="font-medium text-ink">developer.withings.com/dashboard</span> med denne callback-adresse:
          <span className="mt-1 block text-ink break-all select-all">{callbackUrl}</span>
        </li>
        <li>
          Gem appens Client ID og Secret i Cloudflare som <span className="text-ink break-all">WITHINGS_CLIENT_ID</span> og <span className="text-ink break-all">WITHINGS_CLIENT_SECRET</span>.
        </li>
        <li>Åbn denne side igen, og tryk Forbind Withings.</li>
      </ol>
    </div>
  );
}
