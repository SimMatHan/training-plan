// Små kryptohjælpere (WebCrypto): tilfældige tokens, SHA-256 og konstant-tids sammenligning.

const toBase64Url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/** Tilfældigt token (base64url) fra `bytes` bytes. */
export function randomToken(bytes = 32): string {
  return toBase64Url(crypto.getRandomValues(new Uint8Array(bytes)));
}

export async function sha256Hex(s: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
  return [...digest].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Konstant-tids sammenligning af to hex-strenge af samme længde (fx SHA-256). */
export function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

const fromBase64Url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

/** PKCE: S256-udfordringen for en verifier. */
export async function pkceChallenge(verifier: string): Promise<string> {
  return toBase64Url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
}

const aesKey = (key: string, use: 'encrypt' | 'decrypt') => crypto.subtle.importKey('raw', fromBase64Url(key), 'AES-GCM', false, [use]);

/** Krypterer en tekst med AES-GCM. `key` er 32 bytes (randomToken()); `context` binder teksten til sit formål. */
export async function seal(key: string, text: string, context: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const enc = new TextEncoder();
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(context) }, await aesKey(key, 'encrypt'), enc.encode(text));
  return `${toBase64Url(iv)}.${toBase64Url(new Uint8Array(data))}`;
}

/** Omvendt af seal. Kaster, hvis nøglen, teksten eller formålet ikke passer. */
export async function unseal(key: string, sealed: string, context: string): Promise<string> {
  const [iv, data] = sealed.split('.');
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromBase64Url(iv), additionalData: new TextEncoder().encode(context) }, await aesKey(key, 'decrypt'), fromBase64Url(data));
  return new TextDecoder().decode(plain);
}
