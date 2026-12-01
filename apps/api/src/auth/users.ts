import type { User } from '@bible/shared';
import { OAuth2Client } from 'google-auth-library';

import { getConfig } from '../config.js';
import { getDb } from '../db/mongo.js';

/**
 * Google sign-in and the user record.
 *
 * The client uses Google Identity Services, which hands back a signed ID token
 * rather than sending us through a redirect dance. We verify that token against
 * Google's public keys and check it was issued for *our* client id — that
 * audience check is the part that matters, because a valid Google token minted
 * for some other application is not proof that anyone intended to sign in here.
 */

export interface UserDoc {
  _id: string; // Google's subject id
  email: string;
  name: string;
  picture: string | null;
  createdAt: string;
  lastSeenAt: string;
}

let client: OAuth2Client | undefined;

function getClient(): OAuth2Client {
  const { GOOGLE_CLIENT_ID } = getConfig();
  if (!GOOGLE_CLIENT_ID) {
    throw new Error(
      'GOOGLE_CLIENT_ID is not set, so sign-in is unavailable. See DEPLOY.md for how to ' +
        'create OAuth credentials in the Google Cloud console.',
    );
  }
  client ??= new OAuth2Client(GOOGLE_CLIENT_ID);
  return client;
}

export function isAuthConfigured(): boolean {
  const config = getConfig();
  return Boolean(config.GOOGLE_CLIENT_ID && config.SESSION_SECRET);
}

export class InvalidCredentialError extends Error {
  constructor(detail: string) {
    super(`Sign-in failed: ${detail}`);
    this.name = 'InvalidCredentialError';
  }
}

export async function users() {
  return (await getDb()).collection<UserDoc>('users');
}

/**
 * Verifies a Google ID token and upserts the user.
 *
 * Returns the application's own user record — Google is an identity provider,
 * not the source of truth for who our readers are.
 */
export async function signInWithGoogle(credential: string): Promise<User> {
  const config = getConfig();

  let payload;
  try {
    const ticket = await getClient().verifyIdToken({
      idToken: credential,
      audience: config.GOOGLE_CLIENT_ID as string,
    });
    payload = ticket.getPayload();
  } catch (error) {
    throw new InvalidCredentialError(error instanceof Error ? error.message : String(error));
  }

  if (!payload?.sub) throw new InvalidCredentialError('the token carried no subject');
  if (payload.email_verified === false) {
    // An unverified address can be anyone's; treating it as an identity would
    // let someone claim another person's account by registering their email.
    throw new InvalidCredentialError('the Google account has an unverified email address');
  }

  const now = new Date().toISOString();
  const collection = await users();

  await collection.updateOne(
    { _id: payload.sub },
    {
      $set: {
        email: payload.email ?? '',
        name: payload.name ?? payload.email ?? 'Reader',
        picture: payload.picture ?? null,
        lastSeenAt: now,
      },
      $setOnInsert: { createdAt: now },
    },
    { upsert: true },
  );

  const doc = await collection.findOne({ _id: payload.sub });
  if (!doc) throw new Error('User record vanished immediately after being written');
  return toUser(doc);
}

export async function findUser(id: string): Promise<User | undefined> {
  const doc = await (await users()).findOne({ _id: id });
  return doc ? toUser(doc) : undefined;
}

function toUser(doc: UserDoc): User {
  return {
    id: doc._id,
    email: doc.email,
    name: doc.name,
    picture: doc.picture,
    createdAt: doc.createdAt,
  };
}
