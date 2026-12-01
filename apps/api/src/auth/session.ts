import { createHmac, timingSafeEqual } from 'node:crypto';

import { getConfig } from '../config.js';

/**
 * Session tokens.
 *
 * A payload and an HMAC-SHA256 signature, base64url-encoded. Written by hand
 * rather than reaching for a JWT library on purpose: JWT's flexibility is where
 * its famous vulnerabilities live — the `alg: none` trick and algorithm
 * confusion both come from letting the token tell the verifier how to check it.
 * Here there is one algorithm, chosen by us, and nothing in the token can change
 * that.
 *
 * The token is a bearer credential in an httpOnly cookie. It is not encrypted,
 * so it holds only an id and an expiry — never anything private.
 */

const ALGORITHM = 'sha256';
/** Long enough that readers are not constantly signed out; short enough to matter. */
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export const SESSION_COOKIE = 'bible_session';

interface SessionPayload {
  /** User id. */
  sub: string;
  /** Expiry, epoch milliseconds. */
  exp: number;
}

function base64url(input: Buffer | string): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function fromBase64url(input: string): Buffer {
  return Buffer.from(input.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
}

function sign(body: string, secret: string): string {
  return base64url(createHmac(ALGORITHM, secret).update(body).digest());
}

export function createSessionToken(userId: string): string {
  const payload: SessionPayload = { sub: userId, exp: Date.now() + SESSION_TTL_MS };
  const body = base64url(JSON.stringify(payload));
  return `${body}.${sign(body, requireSecret())}`;
}

/** Returns the user id, or undefined for anything malformed, forged, or expired. */
export function readSessionToken(token: string | undefined): string | undefined {
  if (!token) return undefined;

  const [body, signature] = token.split('.');
  if (!body || !signature) return undefined;

  const expected = sign(body, requireSecret());

  // Constant-time compare so the signature cannot be discovered a byte at a
  // time by measuring how long a rejection takes.
  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return undefined;

  try {
    const payload = JSON.parse(fromBase64url(body).toString('utf8')) as SessionPayload;
    if (typeof payload.sub !== 'string' || typeof payload.exp !== 'number') return undefined;
    if (payload.exp < Date.now()) return undefined;
    return payload.sub;
  } catch {
    return undefined;
  }
}

export const SESSION_MAX_AGE_SECONDS = Math.floor(SESSION_TTL_MS / 1000);

function requireSecret(): string {
  const secret = getConfig().SESSION_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error(
      'SESSION_SECRET must be set to at least 32 characters before anyone can sign in. ' +
        'Generate one with: node -e "console.log(require(\'crypto\').randomBytes(48).toString(\'hex\'))"',
    );
  }
  return secret;
}
