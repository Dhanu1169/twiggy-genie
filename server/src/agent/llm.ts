import { config } from '../config.js';
import { McpToolDef } from './mcpClient.js';

export type LlmProvider = 'gemini' | 'groq' | 'openrouter' | 'openai';

export interface LlmConfig {
  provider: LlmProvider;
  apiKey: string;
  model: string;
  baseUrl: string;
}

export interface ChatMessageParam {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | null;
  tool_calls?: Array<{
    id: string;
    type: 'function';
    function: { name: string; arguments: string };
    extra_content?: unknown;
  }>;
  tool_call_id?: string;
  name?: string;
}

export interface LlmStreamResult {
  content: string;
  toolCalls: Array<{
    id: string;
    name: string;
    argumentsJson: string;
    extraContent?: unknown;
  }>;
  usage: {
    promptTokens: number;
    completionTokens: number;
    estimatedCostUsd: number;
  };
}

const PROVIDER_DEFAULTS: Record<
  LlmProvider,
  { baseUrl: string; defaultModel: string; costPer1MInput: number; costPer1MOutput: number }
> = {
  gemini: {
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    defaultModel: 'gemini-3.5-flash-lite',
    costPer1MInput: 0.1,
    costPer1MOutput: 0.4,
  },
  groq: {
    baseUrl: 'https://api.groq.com/openai/v1',
    defaultModel: 'llama-3.3-70b-versatile',
    costPer1MInput: 0.59,
    costPer1MOutput: 0.79,
  },
  openrouter: {
    baseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'google/gemini-2.0-flash-001',
    costPer1MInput: 0.1,
    costPer1MOutput: 0.4,
  },
  openai: {
    baseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
    costPer1MInput: 0.15,
    costPer1MOutput: 0.6,
  },
};

export function resolveLlmConfig(override?: {
  provider?: string;
  apiKey?: string;
  model?: string;
}): LlmConfig | null {
  const customKey = override?.apiKey?.trim();
  const requestedProvider = (override?.provider || config.llmProvider || 'auto').toLowerCase();

  const candidates: Array<{ provider: LlmProvider; key: string }> = [
    { provider: 'gemini', key: config.geminiApiKey },
    { provider: 'groq', key: config.groqApiKey },
    { provider: 'openrouter', key: config.openrouterApiKey },
    { provider: 'openai', key: config.openaiApiKey },
  ];

  let chosenProvider: LlmProvider | null = null;
  let chosenKey = '';

  if (customKey && requestedProvider !== 'auto' && requestedProvider in PROVIDER_DEFAULTS) {
    chosenProvider = requestedProvider as LlmProvider;
    chosenKey = customKey;
  } else if (requestedProvider !== 'auto' && requestedProvider in PROVIDER_DEFAULTS) {
    const match = candidates.find((c) => c.provider === requestedProvider);
    if (match?.key || customKey) {
      chosenProvider = requestedProvider as LlmProvider;
      chosenKey = customKey || match?.key || '';
    }
  } else {
    if (customKey) {
      chosenProvider = 'gemini';
      chosenKey = customKey;
    } else {
      const firstAvail = candidates.find((c) => Boolean(c.key));
      if (firstAvail) {
        chosenProvider = firstAvail.provider;
        chosenKey = firstAvail.key;
      }
    }
  }

  if (!chosenProvider || !chosenKey) return null;

  const meta = PROVIDER_DEFAULTS[chosenProvider];
  return {
    provider: chosenProvider,
    apiKey: chosenKey,
    model: override?.model?.trim() || config.llmModel || meta.defaultModel,
    baseUrl: meta.baseUrl,
  };
}

function sanitizeJsonSchemaForOpenAI(schema: Record<string, unknown>): Record<string, unknown> {
  // Remove $schema metadata which some OpenAI-compatible gateways (like Gemini OpenAI adapter) reject
  const copy = { ...schema };
  delete copy.$schema;
  return copy;
}

export async function streamLlmCompletion(
  llmConfig: LlmConfig,
  messages: ChatMessageParam[],
  tools: McpToolDef[],
  onTextDelta?: (delta: string) => void,
  toolChoice: 'auto' | 'none' = 'auto',
  opts?: { signal?: AbortSignal; onStatus?: (message: string) => void; fastFail?: boolean }
): Promise<LlmStreamResult> {
  const toolSpecs = tools.map((t) => ({
    type: 'function' as const,
    function: {
      name: t.name,
      description: t.description,
      parameters: sanitizeJsonSchemaForOpenAI(t.inputSchema),
    },
  }));

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${llmConfig.apiKey}`,
  };
  if (llmConfig.provider === 'openrouter') {
    headers['HTTP-Referer'] = 'https://twiggy-genie.local';
    headers['X-Title'] = 'Twiggy Genie';
  }

  const body: Record<string, unknown> = {
    model: llmConfig.model,
    messages,
    temperature: 0.2,
    stream: true,
  };
  if (toolSpecs.length > 0) {
    body.tools = toolSpecs;
    body.tool_choice = toolChoice;
  }
  if (llmConfig.provider === 'openai' || llmConfig.provider === 'openrouter') {
    body.stream_options = { include_usage: true };
  }

  const maxAttempts = opts?.fastFail ? 3 : 5;
  const reqTimeoutMs = opts?.fastFail ? 25000 : 45000;
  let lastErr: Error | null = null;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    if (opts?.signal?.aborted) {
      throw new Error('Request cancelled by user.');
    }
    try {
      const timeoutSignal = AbortSignal.timeout(reqTimeoutMs);
      const combinedSignal = opts?.signal
        ? AbortSignal.any([opts.signal, timeoutSignal])
        : timeoutSignal;

      const resp = await fetch(`${llmConfig.baseUrl}/chat/completions`, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
        signal: combinedSignal,
      });

      if (resp.status === 429 || resp.status === 503) {
        const errBody = await resp.text().catch(() => '');
        const retryAfterSec = Number(resp.headers.get('retry-after') || 0);
        const delayMatch = errBody.match(/"retryDelay"\s*:\s*"(\d+)s"/);
        const parsedSec = delayMatch ? Number(delayMatch[1]) : retryAfterSec;
        const maxWait = opts?.fastFail ? 8000 : 35000;
        const waitMs = parsedSec > 0 ? Math.min(maxWait, (parsedSec + 1) * 1000) : Math.min(maxWait, 2500 * (attempt + 1));
        lastErr = new Error(`LLM API error (${resp.status} ${llmConfig.provider}): ${errBody.slice(0, 400)}`);
        opts?.onStatus?.(`Provider busy (${resp.status}), retrying in ${Math.round(waitMs / 1000)}s...`);
        await new Promise((r) => setTimeout(r, waitMs));
        continue;
      }

      if (!resp.ok || !resp.body) {
        const errText = await resp.text().catch(() => '');
        throw new Error(`LLM API error (${resp.status} ${llmConfig.provider}): ${errText.slice(0, 400)}`);
      }

      const reader = resp.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let content = '';
      const toolCallMap = new Map<
        number,
        { id: string; name: string; argumentsJson: string; extraContent?: unknown }
      >();
      let promptTokens = 0;
      let completionTokens = 0;

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const lines = buffer.split(/\r?\n/);
        buffer = lines.pop() || '';

        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (!line.startsWith('data:')) continue;
          const dataStr = line.slice(5).trim();
          if (!dataStr || dataStr === '[DONE]') continue;

          let parsed: any;
          try {
            parsed = JSON.parse(dataStr);
          } catch {
            continue;
          }

          if (parsed.usage) {
            promptTokens = Number(parsed.usage.prompt_tokens || promptTokens);
            completionTokens = Number(parsed.usage.completion_tokens || completionTokens);
          }

          const choice = parsed.choices?.[0];
          if (!choice) continue;
          const delta = choice.delta;
          if (!delta) continue;

          if (typeof delta.content === 'string' && delta.content.length > 0) {
            content += delta.content;
            onTextDelta?.(delta.content);
          }

          if (Array.isArray(delta.tool_calls)) {
            for (const tc of delta.tool_calls) {
              const idx = typeof tc.index === 'number' ? tc.index : 0;
              const existing: {
                id: string;
                name: string;
                argumentsJson: string;
                extraContent?: unknown;
              } = toolCallMap.get(idx) || {
                id: tc.id || `call_${idx}_${Date.now()}`,
                name: '',
                argumentsJson: '',
              };
              if (tc.id) existing.id = tc.id;
              if (tc.function?.name) existing.name += tc.function.name;
              if (tc.function?.arguments) existing.argumentsJson += tc.function.arguments;
              if (tc.extra_content) existing.extraContent = tc.extra_content;
              toolCallMap.set(idx, existing);
            }
          }
        }
      }

      if (promptTokens === 0) {
        const inputChars = messages.reduce((s, m) => s + (m.content?.length || 0), 0);
        promptTokens = Math.ceil(inputChars / 4);
      }
      if (completionTokens === 0) {
        completionTokens = Math.ceil(content.length / 4) + toolCallMap.size * 25;
      }

      const meta = PROVIDER_DEFAULTS[llmConfig.provider];
      const estimatedCostUsd =
        (promptTokens / 1_000_000) * meta.costPer1MInput +
        (completionTokens / 1_000_000) * meta.costPer1MOutput;

      return {
        content,
        toolCalls: Array.from(toolCallMap.entries())
          .sort((a, b) => a[0] - b[0])
          .map(([, v]) => v),
        usage: {
          promptTokens,
          completionTokens,
          estimatedCostUsd,
        },
      };
    } catch (err: any) {
      if (opts?.signal?.aborted) {
        throw new Error('Request cancelled by user.');
      }
      lastErr = err instanceof Error ? err : new Error(String(err));
      if (lastErr.message.startsWith('LLM API error (4') && !lastErr.message.includes('(429')) {
        throw lastErr;
      }
      opts?.onStatus?.(`Connection hiccup, retrying (${attempt + 1}/5)...`);
      await new Promise((r) => setTimeout(r, 2000 * (attempt + 1)));
    }
  }

  throw lastErr || new Error('LLM completion failed after retries');
}
