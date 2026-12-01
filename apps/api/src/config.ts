import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { config as loadEnv } from 'dotenv';
import { z } from 'zod';

/**
 * Environment configuration, validated once at startup.
 *
 * Failing loudly here beats discovering a missing API key three seconds into a
 * generation run, and it keeps `process.env` from leaking into the rest of the
 * codebase where it would be untyped and untestable.
 */

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(8787),

  /**
   * Optional on purpose. Serving already-generated companions is the hot path
   * and must work on a machine that has no generation credentials at all — a
   * read replica, a CI job, or a contributor who only touches the reader.
   * Absence is enforced at the point of use, not at startup.
   */
  OPENAI_API_KEY: z.string().optional(),
  OPENAI_MODEL: z.string().default('gpt-5'),

  /** Generation is slow by design; the model is writing several thousand words. */
  OPENAI_TIMEOUT_MS: z.coerce.number().int().positive().default(180_000),

  /**
   * MongoDB Atlas connection string. Optional: without it the app falls back to
   * the filesystem, which keeps tests, CI, and a fresh clone working with no
   * database at all.
   */
  MONGODB_URI: z.string().optional(),
  MONGODB_DB: z.string().default('bible'),
  /**
   * How long the driver may spend selecting a server. The default is generous
   * because a first connection to Atlas does a TLS handshake against three
   * replica-set members, and over a VPN or a cold cluster that can take well
   * past ten seconds. Failing fast is only a virtue once you know the healthy
   * case fits inside the budget.
   */
  MONGODB_TIMEOUT_MS: z.coerce.number().int().positive().default(30_000),

  /**
   * Write the next chapter while the reader is on the current one. Costs real
   * money per chapter, so it is a switch rather than an assumption.
   */
  PREFETCH_NEXT_CHAPTER: z
    .enum(['true', 'false'])
    .default('true')
    .transform((value) => value === 'true'),

  /**
   * Whether the HTTP API may spend money at all.
   *
   * Defaults on in development and off everywhere else. An unauthenticated
   * endpoint that bills an OpenAI account per request is the kind of thing that
   * should have to be switched on deliberately, not left on by forgetting.
   */
  ALLOW_GENERATION: z
    .enum(['true', 'false'])
    .optional()
    .transform((value) => value === 'true'),

  /** Comma-separated origins allowed in production, e.g. a Netlify domain. */
  CORS_ORIGINS: z.string().optional(),

  /** Google OAuth client id. Sign-in is disabled until this is set. */
  GOOGLE_CLIENT_ID: z.string().optional(),

  /**
   * Secret for signing session cookies. Anyone who learns this can mint a
   * session for any account, so it belongs in the host's secret storage and
   * nowhere else. Rotating it signs everyone out, which is the correct
   * behaviour if it ever leaks.
   */
  SESSION_SECRET: z.string().optional(),
});

export const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
export const SCRIPTURE_DIR = resolve(REPO_ROOT, 'data', 'bible');
export const GENERATED_DIR = resolve(REPO_ROOT, 'data', 'generated');

/**
 * Load .env by absolute path, not by walking up from the current directory.
 *
 * In a workspace the cwd is wherever the command was invoked — `apps/api` for
 * `npm run generate --workspace=@bible/api`, the repo root for a top-level
 * script. Relying on cwd means the key is found in one and silently missing in
 * the other, which reads as "my key isn't working" rather than "you were in the
 * wrong folder".
 *
 * A package-local .env wins over the shared one, so a single service can
 * override a value without editing the root file.
 */
loadEnv({
  path: [
    resolve(REPO_ROOT, 'apps', 'api', '.env'),
    resolve(REPO_ROOT, '.env'),
  ],
  quiet: true,
});

let cached: z.infer<typeof EnvSchema> | undefined;

export function getConfig(): z.infer<typeof EnvSchema> {
  if (cached) return cached;

  const parsed = EnvSchema.safeParse(process.env);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `  ${issue.path.join('.')}: ${issue.message}`)
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${details}\n\nSee .env.example.`);
  }

  cached = parsed.data;
  return cached;
}
