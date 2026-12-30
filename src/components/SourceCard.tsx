// Datakilder: ét kort pr. kilde (COROS, Withings) med samme opbygning: navn og "Hent nu", tilstand, forklaring eller login,
// og nederst "Afbryd forbindelsen".
import { useState, type ReactNode } from 'react';
import { PrimaryButton, SmallButton, TextButton } from '../ui/Button';
import { Card } from '../ui/InsetList';
import { ErrorText } from '../ui/Screen';
import { ConnectionLine, when, type SourceState } from './dashboard/Dashboard';

export function SourceCard({
  name,
  source,
  today,
  intro,
  ready = true,
  connect,
  disconnect,
  children,
}: {
  name: string;
  source: SourceState & { error?: string; sync: () => Promise<unknown>; reload: () => void };
  today: string;
  /** Hvad der hentes; står, indtil kilden er forbundet. */
  intro: string;
  /** Serveren er sat op, så der kan logges ind. */
  ready?: boolean;
  connect: () => Promise<unknown>;
  disconnect: () => Promise<unknown>;
  children?: ReactNode;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const c = source.connection;
  const active = ready && c?.status === 'aktiv';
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
  return (
    <Card>
      <div className={`flex items-center justify-between gap-3 ${active ? 'min-h-11' : 'mb-1'}`}>
        <h3 className="text-headline">{name}</h3>
        {active && (
          <SmallButton disabled={source.syncing} onClick={() => void source.sync()} aria-label={`Hent fra ${name} nu`}>
            {source.syncing ? 'Henter …' : 'Hent nu'}
          </SmallButton>
        )}
      </div>
      <ConnectionLine name={name} source={source} today={today} bare />
      {c?.lastError && c.status === 'aktiv' && (
        <p className="num mt-1 text-footnote text-ink-2">
          {c.lastError}
          {c.lastAttempt && ` Seneste forsøg ${when(c.lastAttempt, today)}.`}
        </p>
      )}
      {c?.status === 'ingen' && ready && <p className="mt-2 text-secondary text-ink-2">{intro}</p>}
      {children}
      {ready && (c?.status === 'ingen' || c?.status === 'udløbet') && (
        <PrimaryButton className="mt-4" disabled={busy} onClick={() => void run(connect)}>
          {busy ? `Åbner ${name} …` : c.status === 'ingen' ? `Forbind ${name}` : `Log ind på ${name} igen`}
        </PrimaryButton>
      )}
      <ErrorText className="mt-3">{error ?? source.error}</ErrorText>
      {c && c.status !== 'ingen' && (
        <div className="mt-3 -mb-2 border-t-[0.5px] border-separator pt-1">
          <TextButton
            danger
            className="-ml-2 text-secondary"
            aria-label={`Afbryd forbindelsen til ${name}`}
            disabled={busy}
            onClick={() =>
              confirm(`Afbryd forbindelsen til ${name}? Træningsnav henter ikke længere selv. Det, der allerede er hentet, bliver.`) &&
              void run(async () => {
                await disconnect();
                source.reload();
              })
            }
          >
            Afbryd forbindelsen
          </TextButton>
        </div>
      )}
    </Card>
  );
}
