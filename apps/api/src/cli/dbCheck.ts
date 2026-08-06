/**
 * Verify the Atlas connection and report what is stored.
 *
 *   npm run db:check --workspace=@bible/api
 *
 * The first thing to run after setting MONGODB_URI. Connection problems with
 * Atlas are almost always one of three things — a password that was rotated and
 * not updated, an IP missing from the access list, or a URI pasted without the
 * database name — and a generic driver timeout points at none of them. This
 * turns each into a sentence you can act on.
 */

import { chapters, closeMongo, companions, getDb, isMongoConfigured } from '../db/mongo.js';
import { getConfig } from '../config.js';
import { describeStorage } from '../storage.js';

async function main(): Promise<void> {
  console.log(`\nStorage: ${describeStorage()}`);

  if (!isMongoConfigured()) {
    console.log('\nMONGODB_URI is not set, so there is nothing to check.');
    console.log('The app is reading Scripture and companions from data/ on disk.\n');
    return;
  }

  const config = getConfig();
  // Never print the URI: it contains the password.
  const host = config.MONGODB_URI?.replace(/^mongodb(\+srv)?:\/\/[^@]*@/, '') ?? '';
  console.log(`Host:    ${host.split('/')[0] ?? 'unknown'}`);
  console.log(`Database: ${config.MONGODB_DB}\n`);

  const startedAt = Date.now();
  const db = await getDb();
  await db.command({ ping: 1 });
  console.log(`Connected in ${Date.now() - startedAt}ms.\n`);

  const [chapterCollection, companionCollection] = await Promise.all([chapters(), companions()]);
  const [chapterCount, companionCount] = await Promise.all([
    chapterCollection.countDocuments(),
    companionCollection.countDocuments(),
  ]);

  console.log(`  chapters   ${chapterCount}`);
  console.log(`  companions ${companionCount}`);

  if (chapterCount === 0) {
    console.log('\nNo Scripture stored yet. Run:');
    console.log('  npm run ingest');
    console.log('  npm run push:scripture --workspace=@bible/api');
  } else {
    const byTranslation = await chapterCollection
      .aggregate<{ _id: string; count: number }>([
        { $group: { _id: '$translationId', count: { $sum: 1 } } },
        { $sort: { _id: 1 } },
      ])
      .toArray();
    console.log('\n  by translation:');
    for (const row of byTranslation) {
      const complete = row.count === 1189 ? 'complete' : `INCOMPLETE — expected 1189`;
      console.log(`    ${row._id.padEnd(6)} ${String(row.count).padStart(5)}  ${complete}`);
    }
  }
  console.log('');
}

main()
  .catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`\nCould not connect: ${message}\n`);

    if (/ECONNRESET|socket hang up|TLS/i.test(message)) {
      // Atlas accepts the TCP connection at its load balancer and only then
      // drops it, so a plain port check succeeds while the driver still fails.
      console.error(
        'The connection was accepted and then reset. On Atlas this almost always\n' +
          'means the source IP is not on the access list — the TCP port answers even\n' +
          'when the IP is blocked, so reachability tests are misleading here.\n\n' +
          'Check Atlas > Network Access:\n' +
          '  - Is your current public IP listed, and is its status "Active"?\n' +
          '  - Entries added with a temporary duration expire. Look for that.\n' +
          '  - On a VPN, traffic can leave through a different exit node than the one\n' +
          '    a browser shows, so the entry Atlas added may not match this process.\n\n' +
          'To confirm it is the access list, temporarily allow 0.0.0.0/0. If that\n' +
          'works, it was the IP. Do not leave it open once you know.',
      );
    } else if (/ENOTFOUND|querySrv/i.test(message)) {
      console.error('The hostname did not resolve. Check the connection string for typos.');
    } else if (/authentication failed|bad auth/i.test(message)) {
      console.error(
        'Authentication failed. If you rotated the password, update MONGODB_URI in .env.\n' +
          'A password containing @ : / ? # or % must be percent-encoded in the URI.',
      );
    } else if (/timed out|ServerSelection/i.test(message)) {
      console.error(
        'Could not reach the cluster. Usually this means your IP is not on the Atlas\n' +
          'access list — Atlas > Network Access > Add IP Address > Add Current IP.\n' +
          'It can also mean the cluster is still provisioning.',
      );
    }
    process.exitCode = 1;
  })
  .finally(() => closeMongo());
