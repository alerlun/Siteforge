// generate-project entry point: wires the real dependencies into the handler
// (handler.ts holds the logic and is tested in handler.test.ts).
import { adminClient } from '../_shared/auth.ts';
import { enforce } from '../_shared/ratelimit.ts';
import { errorResponse } from '../_shared/guards.ts';
import { createHandler } from './handler.ts';

const apiKey = Deno.env.get('ANTHROPIC_API_KEY');

const handler = apiKey
  ? createHandler({
    supabase: adminClient(),
    anthropicFetch: fetch,
    apiKey,
    rateLimit: (key) => enforce('generate', key),
    model: Deno.env.get('ANTHROPIC_PROJECT_MODEL') ?? Deno.env.get('ANTHROPIC_MODEL') ?? undefined,
    smallModel: Deno.env.get('ANTHROPIC_CLASSIFY_MODEL') ?? undefined,
  })
  : () => Promise.resolve(errorResponse(500, 'api_key_missing'));

Deno.serve(handler);
