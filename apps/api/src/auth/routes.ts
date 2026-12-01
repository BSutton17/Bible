import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';

import { getConfig } from '../config.js';
import {
  SESSION_COOKIE,
  SESSION_MAX_AGE_SECONDS,
  createSessionToken,
  readSessionToken,
} from './session.js';
import { InvalidCredentialError, findUser, isAuthConfigured, signInWithGoogle } from './users.js';

/**
 * Authentication endpoints.
 *
 * The session lives in an httpOnly cookie rather than localStorage, so a script
 * injected into the page cannot read it. SameSite=Lax blocks the cookie from
 * riding along on cross-site requests, which is what makes CSRF a non-issue for
 * the state-changing routes without a separate token dance.
 */

/** Reads the signed session cookie. Undefined for signed-out visitors. */
export function currentUserId(request: FastifyRequest): string | undefined {
  const raw = request.cookies[SESSION_COOKIE];
  return readSessionToken(raw);
}

/**
 * Guard for routes that touch a reader's own data. Replies 401 and returns
 * undefined when nobody is signed in, so callers can simply return.
 */
export function requireUserId(
  request: FastifyRequest,
  reply: FastifyReply,
): string | undefined {
  const userId = currentUserId(request);
  if (!userId) {
    void reply.status(401).send({ error: 'Sign in to do that.' });
    return undefined;
  }
  return userId;
}

function sessionCookieOptions() {
  const config = getConfig();
  return {
    httpOnly: true,
    // Netlify proxies the API under the site's own origin, so the cookie is
    // first-party in production and Lax is both safe and sufficient.
    sameSite: 'lax' as const,
    secure: config.NODE_ENV === 'production',
    path: '/',
    maxAge: SESSION_MAX_AGE_SECONDS,
  };
}

export function registerAuthRoutes(app: FastifyInstance): void {
  /** Lets the client decide whether to render a sign-in button at all. */
  app.get('/api/auth/config', () => ({
    enabled: isAuthConfigured(),
    googleClientId: getConfig().GOOGLE_CLIENT_ID ?? null,
  }));

  app.get('/api/auth/me', async (request) => {
    const userId = currentUserId(request);
    if (!userId) return { user: null };

    const user = await findUser(userId);
    return { user: user ?? null };
  });

  app.post<{ Body: { credential?: string } }>(
    '/api/auth/google',
    async (request, reply) => {
      if (!isAuthConfigured()) {
        return reply
          .status(503)
          .send({ error: 'Sign-in is not configured on this server.' });
      }

      const credential = request.body?.credential;
      if (typeof credential !== 'string' || credential.length === 0) {
        return reply.status(400).send({ error: 'Missing Google credential.' });
      }

      try {
        const user = await signInWithGoogle(credential);
        void reply.setCookie(SESSION_COOKIE, createSessionToken(user.id), sessionCookieOptions());
        return { user };
      } catch (error) {
        if (error instanceof InvalidCredentialError) {
          // Deliberately vague to the client, detailed in the log. A precise
          // reason tells an attacker which part of a forged token to fix.
          request.log.warn({ err: error }, 'rejected a Google credential');
          return reply.status(401).send({ error: 'That sign-in could not be verified.' });
        }
        throw error;
      }
    },
  );

  app.post('/api/auth/signout', (_request, reply) => {
    void reply.clearCookie(SESSION_COOKIE, { path: '/' });
    return { user: null };
  });
}
