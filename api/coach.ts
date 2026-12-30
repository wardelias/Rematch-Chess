import Anthropic from '@anthropic-ai/sdk'
import { jsonSchemaOutputFormat } from '@anthropic-ai/sdk/helpers/json-schema'
import { getCache, ipAddress } from '@vercel/functions'
import { handleCoach, MAX_TOKENS, SCHEMA, SYSTEM, type Setup } from '../src/server/coach.ts'

export const config = { maxDuration: 60 }

const DEFAULT_MONTHLY = 5

/** Words the findings with Claude. The API key only ever lives here, in Vercel's settings. */
const call: Setup['call'] = async (prompt) => {
  const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, timeout: 25_000, maxRetries: 0 })
  const message = await client.messages.parse({
    model: 'claude-haiku-5-5',
    max_tokens: MAX_TOKENS,
    system: SYSTEM,
    messages: [{ role: 'user', content: prompt }],
    output_config: { effort: 'low', format: jsonSchemaOutputFormat(SCHEMA) },
  })
  return {
    // A refusal or a cut-off answer is no answer.
    draft: message.stop_reason === 'end_turn' ? message.parsed_output : null,
    usage: { input: message.usage.input_tokens, output: message.usage.output_tokens },
  }
}

export default {
  fetch(request: Request): Promise<Response> {
    const monthly = Number(process.env.AI_MONTHLY_USD ?? DEFAULT_MONTHLY)
    return handleCoach(request, {
      store: getCache(), key: process.env.ANTHROPIC_API_KEY || null, monthly: Number.isFinite(monthly) ? monthly : 0,
      visitor: ipAddress(request) ?? 'unknown', now: new Date(), call,
    })
  },
}
