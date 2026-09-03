/**
 * LLM Service — OpenAI-compatible chat completions.
 *
 * Works with any provider that exposes the OpenAI /v1/chat/completions format:
 *   - Groq (free tier, fast)     — default
 *   - OpenAI (paid)
 *   - Together AI, OpenRouter, etc.
 *
 * Configure via env vars:
 *   LLM_BASE_URL   — API base URL (default: Groq)
 *   LLM_API_KEY    — API key
 *   LLM_MODEL      — Model name   (default: llama-3.1-8b-instant)
 */

const BASE_URL = process.env.LLM_BASE_URL || 'https://api.groq.com/openai/v1';
const API_KEY = process.env.LLM_API_KEY || '';
const MODEL = process.env.LLM_MODEL || 'llama-3.1-8b-instant';

/**
 * Send a chat completion request.
 * @param {Array<{role: string, content: string}>} messages
 * @param {object} opts — optional { temperature, maxTokens }
 * @returns {Promise<string>} — the assistant's reply text
 */
export async function chatCompletion(messages, opts = {}) {
  if (!API_KEY) {
    throw new Error('LLM_API_KEY is not configured. Set it in server/.env');
  }

  const t0 = Date.now();

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 60000); // 60s timeout

  let res;
  try {
    res = await fetch(`${BASE_URL}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${API_KEY}`,
      },
      body: JSON.stringify({
        model: MODEL,
        messages,
        temperature: opts.temperature ?? 0.3,
        max_tokens: opts.maxTokens ?? 1024,
      }),
      signal: controller.signal,
    });
  } catch (err) {
    clearTimeout(timeout);
    if (err.name === 'AbortError') throw new Error('LLM request timed out after 60 seconds');
    throw err;
  }
  clearTimeout(timeout);

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(
      `LLM request failed (${res.status}): ${err.error?.message || res.statusText}`
    );
  }

  const data = await res.json();
  const reply = data.choices?.[0]?.message?.content || '';

  console.log(
    `[LLM] ${MODEL} — ${reply.length} chars, ${Date.now() - t0}ms, ` +
    `${data.usage?.total_tokens || '?'} tokens`
  );

  return reply;
}

/** Expose config for logging / diagnostics */
export const llmConfig = { BASE_URL, MODEL, hasKey: !!API_KEY };
