import { useEffect, useState } from 'react';
import type { McpAuditEntry } from '../../shared/proposals';
import { usePlan, useUsesCoros } from '../data/plan';
import { athleteApi, OfflineError } from '../lib/api';
import { useMe } from '../lib/auth';
import { ButtonLink, smallButton } from '../ui/Button';
import { Switch } from '../ui/Field';
import { Group, Subheading } from '../ui/InsetList';
import { groupProps, SECTIONS } from './settingsSections';
import { ErrorText, Muted } from '../ui/Screen';

const TIME = new Intl.DateTimeFormat('da-DK', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

const ERRORS: Record<NonNullable<McpAuditEntry['error']>, string> = {
  'ugyldigt-input': 'ugyldigt input',
  'ikke-fundet': 'ikke fundet',
  konflikt: 'konflikt',
  'ingen-adgang': 'ingen adgang',
  serverfejl: 'serverfejl',
};

/**
 * Indstillinger → Claude: én connector-adresse pr. atlet (egen og dem man er træner for),
 * forslag og de seneste 20 MCP-kald på egen træning.
 */
export function ClaudeSection() {
  const me = useMe();
  const usesCoros = useUsesCoros();
  const { slug, profile, refresh } = usePlan();
  const [audit, setAudit] = useState<McpAuditEntry[]>();
  const [error, setError] = useState<string>();
  const [copied, setCopied] = useState<string>();

  useEffect(() => {
    athleteApi<McpAuditEntry[]>(slug, '/mcp/audit').then(setAudit, (e: Error) => setError(e instanceof OfflineError ? 'Offline — loggen vises, når der er net.' : e.message));
  }, [slug]);

  async function copy(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(url);
      setTimeout(() => setCopied(undefined), 2000);
    } catch {
      setError('Kunne ikke kopiere. Markér adressen og kopiér den manuelt.');
    }
  }

  async function setClaudeCoros(claudeCoros: boolean) {
    setError(undefined);
    try {
      await athleteApi(slug, '/profile', { method: 'PATCH', json: { claudeCoros } });
      await refresh();
    } catch (e) {
      setError(e instanceof OfflineError ? 'Kræver net. Prøv igen, når der er forbindelse.' : (e as Error).message);
    }
  }

  return (
    <Group {...groupProps(SECTIONS.claude)}>
      <Subheading className="mt-0">Forbindelser</Subheading>
      <Muted className="mb-4 px-1">
        Tilføj adressen i claude.ai (Indstillinger → Connectors → Tilføj brugerdefineret
        connector, i en browser) og log ind med din passkey, når claude.ai beder om det.
      </Muted>
      <ul className="mb-4 flex flex-col gap-3">
        {me.athletes.map((a) => {
          const url = `${location.origin}/mcp/${a.slug}`;
          return (
            <li key={a.slug}>
              <p className="mb-1.5 px-1 text-footnote text-ink-2">
                Træningsnav – {a.name}
                {a.role === 'traener' && <span> (du er træner)</span>}
              </p>
              <div className="flex gap-2">
                <p className="num min-w-0 flex-1 rounded-card bg-surface p-3 text-secondary break-all select-all">{url}</p>
                <button type="button" onClick={() => void copy(url)} className={smallButton('secondary', 'shrink-0 self-center')}>
                  {copied === url ? 'Kopieret ✓' : 'Kopiér'}
                </button>
              </div>
            </li>
          );
        })}
      </ul>
      {profile?.claudeCoros !== undefined && usesCoros && (
        <>
          <Subheading>COROS</Subheading>
          <div className="mb-2 rounded-card bg-surface px-4 py-1.5">
            <Switch label="COROS på min Claude-konto er mit eget ur" checked={profile.claudeCoros} onChange={(v) => void setClaudeCoros(v)} />
          </div>
          <Muted className="mb-4 px-1">Slå det kun til, hvis uret er dit. Deler I Claude-konto, kan COROS være den andens. Slået fra kan Claude ikke gemme målinger eller løb derfra hos dig.</Muted>
        </>
      )}
      <Subheading>Forslag</Subheading>
      <ButtonLink href="/forslag">Alle forslag</ButtonLink>
      <Subheading>Seneste kald fra Claude på din træning</Subheading>
      <ErrorText>{error}</ErrorText>
      {audit && audit.length === 0 && <Muted className="px-1">Ingen kald endnu.</Muted>}
      {audit && audit.length > 0 && (
        <ul className="inset-list overflow-hidden rounded-card bg-surface text-footnote">
          {audit.map((a, i) => (
            <li key={i} className="flex min-h-11 items-center gap-3 px-4 py-1.5">
              <span className="num w-28 shrink-0 text-ink-2">{TIME.format(new Date(a.at))}</span>
              <span className="min-w-0 flex-1 font-mono text-xs break-all">
                {a.tool}
                {a.user && a.user !== me.user.name && <span className="font-sans text-ink-2"> · {a.user}</span>}
              </span>
              <span className={a.ok ? 'text-ink' : 'text-danger'}>{a.ok ? 'ok' : a.error ? ERRORS[a.error] : 'fejl'}</span>
            </li>
          ))}
        </ul>
      )}
    </Group>
  );
}
