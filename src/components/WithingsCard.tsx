// Datakilder → Withings: forbind vægten, hent nu, afbryd. Er serveren ikke sat op, står opskriften her med den adresse,
// der skal registreres hos Withings.
import { connectWithings, disconnectWithings, type WithingsData } from '../data/withings';
import { SourceCard } from './SourceCard';

export function WithingsCard({ slug, withings, today }: { slug: string; withings: WithingsData; today: string }) {
  const c = withings.connection;
  return (
    <SourceCard
      name="Withings"
      source={withings}
      today={today}
      ready={!!c?.ready}
      intro="Log ind hos Withings én gang, så henter Træningsnav selv vægt, fedtprocent og muskelmasse, hver gang du har vejet dig. Dagens første vejning bruges. Appen læser kun; intet ændres hos Withings."
      connect={() => connectWithings(slug)}
      disconnect={() => disconnectWithings(slug)}
    >
      {c && !c.ready && <Setup callbackUrl={c.callbackUrl} />}
    </SourceCard>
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
