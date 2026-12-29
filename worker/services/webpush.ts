// Kryptering af indholdet i en push-besked (RFC 8291, aes128gcm), så kun enheden kan læse det og ikke
// push-tjenesten (Apple, Google, Mozilla). Enhedens nøgler kommer fra PushSubscription.getKey().

export const b64url = (bytes: ArrayBuffer | Uint8Array) =>
  btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

export const fromB64url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4)), (c) => c.charCodeAt(0));

export interface DeviceKeys {
  /** Enhedens offentlige nøgle (rå P-256-punkt, 65 bytes, base64url). */
  p256dh: string;
  /** Enhedens hemmelighed (16 bytes, base64url). */
  auth: string;
}

const utf8 = (s: string) => new TextEncoder().encode(s);

function concat(...parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

async function hkdf(salt: Uint8Array<ArrayBuffer>, ikm: Uint8Array<ArrayBuffer>, info: Uint8Array<ArrayBuffer>, bytes: number) {
  const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, bytes * 8));
}

const RECORD_SIZE = 4096;

/** Kroppen til push-tjenesten. `fixed` er kun til test: i drift er afsendernøgle og salt nye for hver besked. */
export async function encryptPush(text: string, device: DeviceKeys, fixed?: { sender: CryptoKeyPair; salt: Uint8Array<ArrayBuffer> }): Promise<Uint8Array<ArrayBuffer>> {
  const sender = fixed?.sender ?? ((await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])) as CryptoKeyPair);
  const salt = fixed?.salt ?? crypto.getRandomValues(new Uint8Array(16));
  const devicePublic = fromB64url(device.p256dh);
  const senderPublic = new Uint8Array((await crypto.subtle.exportKey('raw', sender.publicKey)) as ArrayBuffer);
  const deviceKey = await crypto.subtle.importKey('raw', devicePublic, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  // Cloudflares typer kalder feltet $public; både Workers og Node bruger "public" ved kørsel.
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: deviceKey } as unknown as SubtleCryptoDeriveKeyAlgorithm, sender.privateKey, 256));

  const ikm = await hkdf(fromB64url(device.auth), shared, concat(utf8('WebPush: info\0'), devicePublic, senderPublic), 32);
  const cek = await hkdf(salt, ikm, concat(utf8('Content-Encoding: aes128gcm\0')), 16);
  const nonce = await hkdf(salt, ikm, concat(utf8('Content-Encoding: nonce\0')), 12);

  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  // 0x02 markerer den sidste (og eneste) blok.
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, concat(utf8(text), new Uint8Array([2]))));
  const size = new Uint8Array(4);
  new DataView(size.buffer).setUint32(0, RECORD_SIZE);
  return concat(salt, size, new Uint8Array([senderPublic.length]), senderPublic, sealed);
}
