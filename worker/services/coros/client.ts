// En lille MCP-klient til COROS (JSON-RPC over Streamable HTTP): initialize og tools/call. Kun de læsende værktøjer
// kaldes. Alt fra COROS er utroværdigt: adresser, størrelser og indhold tjekkes.
import { z } from 'zod';

/** Login virker ikke længere (udløbet eller trukket tilbage). */
export class CorosAuthError extends Error {}
/** COROS svarede ikke, eller svarede noget uventet. */
export class CorosError extends Error {}
/** Loftet for kald i én kørsel er nået; resten hentes næste gang. */
export class CorosBudgetError extends Error {}

/** De værktøjer serveren må kalde. Ingen af dem ændrer noget i COROS. */
export type CorosTool =
  | 'querySleepOverview'
  | 'querySleepHrv'
  | 'queryDailyHealthData'
  | 'queryEvoLab'
  | 'querySportRecords'
  | 'queryActivityLapData'
  | 'queryHeartRateTimeSeries';

export const MAX_RESPONSE = 1_000_000;
const TIMEOUT_MS = 20_000;
const PROTOCOL = '2025-06-18';

/** Kun https hos COROS, så et ændret svar ikke kan få serveren til at sende tokens andre steder hen. */
export function corosUrl(raw: string): string {
  const url = new URL(raw);
  if (url.protocol !== 'https:' || url.port || url.username || !(url.hostname === 'coros.com' || url.hostname.endsWith('.coros.com'))) throw new CorosError('Uventet adresse fra COROS');
  return url.href;
}

/** fetch til COROS med tidsgrænse, uden omdirigeringer og med et loft over svarets størrelse. */
export async function corosFetch(url: string, init: RequestInit, fetcher: typeof fetch = fetch): Promise<{ status: number; headers: Headers; text: string }> {
  let res: Response;
  let text: string;
  try {
    res = await fetcher(corosUrl(url), { ...init, redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (Number(res.headers.get('Content-Length') ?? 0) > MAX_RESPONSE) throw new CorosError('Svaret fra COROS er for stort');
    text = await res.text();
  } catch (e) {
    if (e instanceof CorosError) throw e;
    throw new CorosError('COROS svarer ikke');
  }
  if (text.length > MAX_RESPONSE) throw new CorosError('Svaret fra COROS er for stort');
  return { status: res.status, headers: res.headers, text };
}

const RpcReply = z.object({
  id: z.union([z.string(), z.number()]).nullish(),
  result: z.unknown().optional(),
  error: z.object({ code: z.number(), message: z.string() }).optional(),
});
const ToolResult = z.object({
  content: z.array(z.object({ type: z.string(), text: z.string().optional() })),
  isError: z.boolean().optional(),
});

/** Svaret på vores kald: ren JSON eller en SSE-strøm med én besked pr. data-blok. */
function readReply(text: string, contentType: string, id: number) {
  const messages = contentType.includes('text/event-stream')
    ? text
        .split(/\r?\n\r?\n/)
        .map((block) => block.split(/\r?\n/).filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trimStart()).join('\n'))
        .filter(Boolean)
    : [text];
  for (const m of messages) {
    let json: unknown;
    try {
      json = JSON.parse(m);
    } catch {
      continue;
    }
    const reply = RpcReply.safeParse(json);
    if (reply.success && reply.data.id === id) return reply.data;
  }
  throw new CorosError('Uventet svar fra COROS');
}

export interface CorosClient {
  call(tool: CorosTool, args: Record<string, unknown>): Promise<string>;
}

/** `budget`: højst så mange HTTP-kald (Cloudflare har et loft pr. kørsel). */
export function corosClient(resource: string, accessToken: string, opts: { fetcher?: typeof fetch; budget?: number } = {}): CorosClient {
  let left = opts.budget ?? 40;
  let nextId = 1;
  let session: string | null = null;
  let ready = false;

  async function post(body: Record<string, unknown>) {
    if (left <= 0) throw new CorosBudgetError('Loftet for kald er nået');
    left--;
    const res = await corosFetch(
      resource,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream',
          ...(ready && { 'MCP-Protocol-Version': PROTOCOL }),
          ...(session && { 'Mcp-Session-Id': session }),
        },
        body: JSON.stringify({ jsonrpc: '2.0', ...body }),
      },
      opts.fetcher,
    );
    if (res.status === 401) throw new CorosAuthError('COROS afviste adgangen');
    if (res.status < 200 || res.status >= 300) throw new CorosError(`COROS svarede ${res.status}`);
    return res;
  }

  async function request(method: string, params: Record<string, unknown>) {
    const id = nextId++;
    const res = await post({ id, method, params });
    const reply = readReply(res.text, res.headers.get('Content-Type') ?? '', id);
    if (reply.error) throw new CorosError(`COROS: ${reply.error.message.slice(0, 200)}`);
    return { result: reply.result, headers: res.headers };
  }

  async function connect() {
    const { headers } = await request('initialize', { protocolVersion: PROTOCOL, capabilities: {}, clientInfo: { name: 'training-log', version: '1' } });
    session = headers.get('Mcp-Session-Id');
    ready = true;
    await post({ method: 'notifications/initialized' });
  }

  return {
    async call(tool, args) {
      if (!ready) await connect();
      const { result } = await request('tools/call', { name: tool, arguments: args });
      const parsed = ToolResult.safeParse(result);
      if (!parsed.success) throw new CorosError('Uventet svar fra COROS');
      const text = parsed.data.content.map((c) => (c.type === 'text' ? (c.text ?? '') : '')).join('\n');
      if (parsed.data.isError) throw new CorosError(`COROS: ${text.slice(0, 200)}`);
      // Teksten kommer som en JSON-streng ("…\n…"); nogle værktøjer sender ren tekst eller et JSON-objekt.
      if (text.startsWith('"')) {
        try {
          const inner: unknown = JSON.parse(text);
          if (typeof inner === 'string') return inner;
        } catch {
          // Ikke JSON: brug teksten, som den er.
        }
      }
      return text;
    },
  };
}
