/**
 * Verify the OpenAI key, the configured model, and that credits are available.
 *
 *   npm run openai:check --workspace=@bible/api
 *
 * Three separate questions get three separate answers, because they fail for
 * completely different reasons and a full generation conflates them into one
 * slow, expensive error:
 *
 *   1. Is the key valid?            — free, lists models
 *   2. Does the model exist for us? — free, looks it up
 *   3. Are there credits?           — a few tokens, the only paid step
 */

import OpenAI from 'openai';

import { getConfig } from '../config.js';

async function main(): Promise<void> {
  const config = getConfig();

  if (!config.OPENAI_API_KEY) {
    console.error('OPENAI_API_KEY is not set. Add it to .env.');
    process.exitCode = 1;
    return;
  }

  const keyKind = config.OPENAI_API_KEY.startsWith('sk-proj-')
    ? 'project key (scoped to one project)'
    : 'organization key';

  console.log(`\nKey:   ${keyKind}`);
  console.log(`Model: ${config.OPENAI_MODEL}\n`);

  const client = new OpenAI({ apiKey: config.OPENAI_API_KEY, maxRetries: 0, timeout: 30_000 });

  // 1. Authentication
  let available: string[];
  try {
    const models = await client.models.list();
    available = models.data.map((model) => model.id);
    console.log(`  auth      OK — ${available.length} models visible`);
  } catch (error) {
    const status = (error as { status?: number }).status;
    console.error(`  auth      FAILED (${status ?? '?'}): ${(error as Error).message}`);
    if (status === 401) console.error('\nThe key is invalid or was revoked. Generate a new one.');
    process.exitCode = 1;
    return;
  }

  // 2. Model availability
  if (available.includes(config.OPENAI_MODEL)) {
    console.log(`  model     OK — "${config.OPENAI_MODEL}" is available`);
  } else {
    console.error(`  model     NOT FOUND — "${config.OPENAI_MODEL}" is not available to this key`);
    const suggestions = available
      .filter((id) => id.startsWith('gpt-'))
      .sort()
      .slice(0, 25);
    console.error(`\nAvailable gpt-* models:\n  ${suggestions.join('\n  ')}`);
    process.exitCode = 1;
    return;
  }

  // 3. Credits. The only step that costs anything, kept as small as possible.
  try {
    const response = await client.responses.create({
      model: config.OPENAI_MODEL,
      input: 'Reply with the single word: ok',
      max_output_tokens: 16,
    });
    const used = response.usage?.total_tokens ?? 0;
    console.log(`  credits   OK — test call succeeded (${used} tokens)\n`);
    console.log('Ready to generate.\n');
  } catch (error) {
    const status = (error as { status?: number }).status;
    const message = (error as Error).message;
    console.error(`  credits   FAILED (${status ?? '?'}): ${message}\n`);

    if (status === 429 && /quota|billing|credit/i.test(message)) {
      console.error(
        'The account has no usable balance for this key. Credits are held per\n' +
          'organization, and a project key can only spend what its project allows.\n\n' +
          'Check both:\n' +
          '  1. Billing  — platform.openai.com/settings/organization/billing\n' +
          '                Is the credit balance above zero?\n' +
          '  2. Project  — platform.openai.com/settings/proj_.../limits\n' +
          '                Does this project have a budget limit of $0?\n\n' +
          'Also confirm the key belongs to the organization you funded — keys\n' +
          'created under a personal account do not see a work org\'s credits.',
      );
    }
    process.exitCode = 1;
  }
}

main().catch((error: unknown) => {
  console.error(`\nCheck failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
