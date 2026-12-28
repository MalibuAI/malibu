import { chatStream } from './api.js';
import { executeTool, extractToolCallsFromContent, normalizeToolCallForReplay } from './tools.js';

const MAX_AGENT_STEPS = 8;
export const DEFAULT_MODEL = 'glm-5.3-flash-uncensored';

export function createToolAccumulator() {
  const acc = {};
  return {
    merge(deltaToolCalls) {
      for (const tc of deltaToolCalls || []) {
        const i = tc.index ?? 0;
        if (!acc[i]) acc[i] = { id: '', type: 'function', function: { name: '', arguments: '' } };
        if (tc.id) acc[i].id = tc.id;
        if (tc.type) acc[i].type = tc.type;
        if (tc.function?.name) acc[i].function.name += tc.function.name;
        if (tc.function?.arguments != null) acc[i].function.arguments += tc.function.arguments;
      }
    },
    list() {
      return Object.keys(acc)
        .sort((a, b) => Number(a) - Number(b))
        .map((k) => ({ ...acc[k] }));
    },
    reset() {
      for (const k of Object.keys(acc)) delete acc[k];
    },
  };
}

export function apiMessagesFromConversation(conversation) {
  return conversation.map((m) => {
    if (m.role === 'assistant' && m.tool_calls) {
      return { role: 'assistant', content: m.content ?? null, tool_calls: m.tool_calls };
    }
    if (m.role === 'tool') {
      return { role: 'tool', tool_call_id: m.tool_call_id, content: m.content };
    }
    if (Array.isArray(m.content)) {
      const flattened = m.content
        .map((part) => {
          if (part?.type === 'text' && typeof part.text === 'string') return part.text;
          if (part?.type === 'image_url' || part?.type === 'image_ref') {
            return `[Attached image: ${part.name || 'Image'}]`;
          }
          return '';
        })
        .filter(Boolean)
        .join('\n');
      return { role: m.role, content: flattened };
    }
    return { role: m.role, content: m.content };
  });
}

export function agentMessagesFromConversation(conversation) {
  return apiMessagesFromConversation(conversation).filter((m) => m.role !== 'system');
}

/**
 * Stream one model turn. Yields chatStream events plus:
 * { type: 'tool_status', toolCalls } when complete with tools.
 */
export async function* streamTurn({
  model,
  messages,
  maxTokens,
  conversationId,
  tools,
  responseFormat,
  reasoningEffort,
  signal,
  onToolDelta,
}) {
  let content = '';
  let reasoning = '';
  let usage = null;
  let meta = {};
  let finishReason = '';
  let effectiveMaxTokens = maxTokens;
  let isDemo = false;
  let lastToolCalls = [];

  for await (const event of chatStream({
    model,
    messages,
    maxTokens,
    conversationId,
    tools,
    toolChoice: tools?.length ? 'auto' : undefined,
    responseFormat,
    reasoningEffort,
    signal,
  })) {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    if (event.type === 'tool_delta') {
      lastToolCalls = event.toolCalls || [];
      onToolDelta?.(lastToolCalls);
      yield event;
    } else if (event.type === 'reasoning') {
      reasoning += event.text;
      yield event;
    } else if (event.type === 'delta') {
      content += event.text;
      yield event;
    } else if (event.type === 'done') {
      usage = event.usage;
      meta = event.meta || {};
      finishReason = event.finishReason || '';
      effectiveMaxTokens = event.maxTokens ?? effectiveMaxTokens;
      isDemo = Boolean(event.isDemo);
      const toolCalls = event.toolCalls?.length ? event.toolCalls : lastToolCalls;
      yield {
        type: 'done',
        content: event.content ?? content,
        reasoning,
        usage,
        meta,
        finishReason,
        maxTokens: effectiveMaxTokens,
        isDemo,
        toolCalls,
      };
    }
  }
}

export async function requestToolApproval(toolCalls, { autoApprove, signal }) {
  if (autoApprove) return true;
  if (signal?.aborted) return false;
  return new Promise((resolve) => {
    const onAbort = () => {
      resolve(false);
      cleanup();
    };
    const cleanup = () => {
      signal?.removeEventListener('abort', onAbort);
    };
    signal?.addEventListener('abort', onAbort, { once: true });
    const evt = new CustomEvent('malibu:tool-approval', {
      detail: {
        toolCalls,
        resolve: (approved) => {
          cleanup();
          resolve(approved);
        },
      },
    });
    window.dispatchEvent(evt);
  });
}

export async function runAgentLoop({
  model,
  conversation,
  maxTokens,
  conversationId,
  tools,
  responseFormat,
  reasoningEffort,
  autoApprove,
  signal,
  onTimeline,
  onStreamDelta,
  onStreamReasoning,
  onStreamToolDelta,
}) {
  let steps = 0;
  let lastUsage = null;
  let lastMeta = {};
  let lastContent = '';
  let lastReasoning = '';
  let lastFinishReason = '';
  let lastMaxTokens = maxTokens;
  let lastIsDemo = false;

  while (steps < MAX_AGENT_STEPS) {
    if (signal?.aborted) {
      return {
        content: lastContent || 'Generation stopped.',
        reasoning: lastReasoning,
        finishReason: lastFinishReason,
        maxTokens: lastMaxTokens,
        isDemo: lastIsDemo,
        usage: lastUsage,
        meta: lastMeta,
        cancelled: true,
        steps,
      };
    }

    steps += 1;
    onTimeline?.({ kind: 'step', label: `Model turn ${steps}`, status: 'running' });

    let content = '';
    let reasoning = '';
    let toolCalls = [];
    let finishReason = '';
    let turnMaxTokens = maxTokens;
    let turnIsDemo = false;

    for await (const event of streamTurn({
      model,
      messages: agentMessagesFromConversation(conversation),
      maxTokens,
      conversationId,
      tools,
      responseFormat,
      reasoningEffort,
      signal,
      onToolDelta: onStreamToolDelta,
    })) {
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      if (event.type === 'reasoning') {
        reasoning += event.text;
        onStreamReasoning?.(reasoning);
      } else if (event.type === 'delta') {
        content += event.text;
        onStreamDelta?.(content);
      } else if (event.type === 'done') {
        content = event.content ?? content;
        reasoning = event.reasoning ?? reasoning;
        toolCalls = event.toolCalls || [];
        finishReason = event.finishReason || '';
        turnMaxTokens = event.maxTokens ?? turnMaxTokens;
        turnIsDemo = Boolean(event.isDemo);
        lastUsage = event.usage;
        lastMeta = event.meta || {};
        lastReasoning = reasoning;
        lastFinishReason = finishReason;
        lastMaxTokens = turnMaxTokens;
        lastIsDemo = turnIsDemo;
      }
    }

    if (!toolCalls.length) {
      const extracted = extractToolCallsFromContent(content, tools);
      if (extracted.length) {
        toolCalls = extracted;
        content = '';
        onStreamDelta?.('');
        onStreamToolDelta?.(toolCalls);
      }
    }

    if (!toolCalls.length) {
      onTimeline?.({ kind: 'step', label: `Reply complete`, status: 'done' });
      return {
        content,
        reasoning,
        finishReason,
        maxTokens: turnMaxTokens,
        isDemo: turnIsDemo,
        usage: lastUsage,
        meta: lastMeta,
        toolCalls: null,
        steps,
      };
    }

    lastContent = content;
    const replayToolCalls = toolCalls.map((tc, i) => normalizeToolCallForReplay(tc, i));

    onTimeline?.({
      kind: 'tools',
      label: `${replayToolCalls.length} tool call${replayToolCalls.length === 1 ? '' : 's'}`,
      status: 'pending',
      toolCalls: replayToolCalls,
    });

    const approved = await requestToolApproval(replayToolCalls, { autoApprove, signal });
    if (!approved) {
      onTimeline?.({ kind: 'tools', label: 'Tool calls rejected', status: 'rejected', toolCalls: replayToolCalls });
      return {
        content: content || (signal?.aborted ? 'Generation stopped.' : 'Tool execution cancelled.'),
        reasoning: lastReasoning,
        finishReason: lastFinishReason,
        maxTokens: lastMaxTokens,
        isDemo: lastIsDemo,
        usage: lastUsage,
        meta: lastMeta,
        cancelled: true,
        steps,
      };
    }

    conversation.push({
      role: 'assistant',
      content: content || null,
      model,
      tool_calls: replayToolCalls,
    });

    for (const tc of replayToolCalls) {
      if (signal?.aborted) {
        return {
          content: lastContent || 'Generation stopped.',
          reasoning: lastReasoning,
          finishReason: lastFinishReason,
          maxTokens: lastMaxTokens,
          isDemo: lastIsDemo,
          usage: lastUsage,
          meta: lastMeta,
          cancelled: true,
          steps,
        };
      }
      const name = tc.function?.name;
      const args = tc.function?.arguments || '{}';
      onTimeline?.({ kind: 'tool', label: `${name}(…)`, status: 'running', tool: tc });

      let result;
      try {
        result = await executeTool(name, args);
        onTimeline?.({ kind: 'tool', label: `${name} ✓`, status: 'done', tool: tc, result });
      } catch (e) {
        result = JSON.stringify({ error: e.message });
        onTimeline?.({ kind: 'tool', label: `${name} failed`, status: 'error', tool: tc, result });
      }

      conversation.push({
        role: 'tool',
        tool_call_id: tc.id,
        name,
        content: result,
      });
    }
  }

  return {
    content: 'Agent stopped after maximum tool steps.',
    reasoning: lastReasoning,
    finishReason: lastFinishReason,
    maxTokens: lastMaxTokens,
    isDemo: lastIsDemo,
    usage: lastUsage,
    meta: lastMeta,
    maxSteps: true,
    steps,
  };
}

export function buildSdkSnippet({ model, threadId, apiKey }) {
  const key = apiKey || 'mp_YOUR_KEY';
  const conv = threadId ? `\n  default_headers={"X-MacProvider-Conversation": "${threadId}"},` : '';
  return `from openai import OpenAI

client = OpenAI(
    api_key="${key}",
    base_url="https://api.malibu.tech/v1",${conv}
)

# Agent loop: pass tools= and handle tool_calls in your client.
resp = client.chat.completions.create(
    model="${model || DEFAULT_MODEL}",
    messages=[{"role": "user", "content": "Hello"}],
    stream=True,
)
for chunk in resp:
    if chunk.choices[0].delta.content:
        print(chunk.choices[0].delta.content, end="")`;
}
