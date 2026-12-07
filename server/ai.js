// AI 调用：OpenAI 兼容协议（支持流式/非流式 + 思考标签剥离 + 低思考控费 + 防重复计费重试）
// 兼容 Gemini（https://generativelanguage.googleapis.com/v1beta/openai）、DeepSeek、Kimi、中转站等

const AI_TIMEOUT_MS = 180000;

function stripThinkTags(text) {
  let s = String(text || '');
  s = s.replace(/<think>[\s\S]*?<\/think>/gi, '');
  const openIdx = s.search(/<think>/i);
  if (openIdx >= 0) {
    s = s.slice(0, openIdx);
  }
  return s.trim();
}

function buildBody(ai, messages, stream, allowReasoningEffort = true) {
  const body = {
    model: ai.model,
    messages,
    stream,
    temperature: Number(ai.temperature ?? 0.9),
  };
  if (ai.maxTokens) body.max_tokens = Number(ai.maxTokens);
  // 降低思考模型（如 Gemini 2.5/3/4、OpenAI o/gpt-5 等）的隐形推理 Token 耗费，默认开启以控制成本
  if (allowReasoningEffort && ai.lowThinking !== false) {
    body.reasoning_effort = 'low';
  }
  return body;
}

function createTimeoutSignal(userSignal, ms = AI_TIMEOUT_MS) {
  const ctrl = new AbortController();
  let timedOut = false;
  const onUserAbort = () => ctrl.abort(userSignal.reason);
  if (userSignal) {
    if (userSignal.aborted) ctrl.abort(userSignal.reason);
    else userSignal.addEventListener('abort', onUserAbort, { once: true });
  }
  const timer = setTimeout(() => {
    timedOut = true;
    ctrl.abort(new Error('AI_TIMEOUT'));
  }, ms);
  return {
    signal: ctrl.signal,
    isTimedOut: () => timedOut,
    cleanup: () => {
      clearTimeout(timer);
      if (userSignal) userSignal.removeEventListener('abort', onUserAbort);
    },
  };
}

function isTransientNetworkError(err) {
  const msg = String(err?.message || err || '');
  // 仅对 429/502/503 或断网重试；不对 504/超时重试，避免长提示词在上游已被处理造成双倍扣费
  return /\b(429|502|503)\b/.test(msg) || /fetch failed|ECONNRESET|EAI_AGAIN/i.test(msg);
}

function isUnsupportedReasoningField(status, errText) {
  return status === 400 && /reasoning_effort|unknown field|unrecognized|not supported/i.test(String(errText || ''));
}

// 非流式：整段返回，按打字机效果吐给前端
async function chatNonStream(url, headers, body, onDelta, onUsage, signal) {
  const ts = createTimeoutSignal(signal);
  let resp;
  try {
    resp = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify({ ...body, stream: false }),
      signal: ts.signal,
    });
  } catch (e) {
    ts.cleanup();
    if (ts.isTimedOut()) throw new Error('AI 接口响应超时，请重试或更换更快的模型。');
    throw e;
  }
  ts.cleanup();

  if (!resp.ok) {
    const errText = await resp.text().catch(() => '');
    const err = new Error(`AI 接口返回 ${resp.status}：${errText.slice(0, 500)}`);
    err.status = resp.status;
    err.rawBody = errText;
    throw err;
  }
  const j = await resp.json();
  if (j.error) throw new Error('AI 接口错误：' + JSON.stringify(j.error).slice(0, 500));
  if (j.usage && onUsage) onUsage(j.usage);
  const ch = j.choices && j.choices[0];
  const raw = (ch && ch.message && (ch.message.content || '')) || '';
  const text = stripThinkTags(raw);
  if (!text) {
    const reason = ch && ch.finish_reason ? `（结束原因: ${ch.finish_reason}）` : '';
    throw new Error(`AI 返回了空白内容${reason}，请重推或调大最大输出 tokens 后再试。`);
  }
  for (const chunk of text.match(/[\s\S]{1,24}/g) || []) {
    if (signal?.aborted) throw new Error('已取消推演');
    onDelta(chunk);
    await new Promise((r) => setTimeout(r, 8));
  }
  return text;
}

// 解析单条 SSE data 行
function parseSseDataLine(line) {
  const t = line.trim();
  if (!t.startsWith('data:')) return null;
  const payload = t.slice(5).trim();
  if (!payload || payload === '[DONE]') return null;
  const j = JSON.parse(payload);
  if (j.error) {
    return { error: typeof j.error === 'string' ? j.error : (j.error.message || JSON.stringify(j.error).slice(0, 400)) };
  }
  const delta = j.choices && j.choices[0] && (j.choices[0].delta || j.choices[0].message);
  const piece = delta && typeof delta.content === 'string' ? delta.content : '';
  return { piece, usage: j.usage || null };
}

// 流式：解析 SSE（自动跳过 <think>...</think>，确保不输出英文思考碎片）
async function chatStream(url, headers, body, onDelta, onUsage, signal) {
  const ts = createTimeoutSignal(signal);
  let resp;
  try {
    resp = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify({ ...body, stream: true }),
      signal: ts.signal,
    });
    if (!resp.ok) {
      const errText = await resp.text().catch(() => '');
      const err = new Error(`AI 接口返回 ${resp.status}：${errText.slice(0, 500)}`);
      err.status = resp.status;
      err.rawBody = errText;
      throw err;
    }
    const reader = resp.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let rawFull = '';
    let emittedLen = 0;

    const flushDelta = () => {
      let safe = rawFull.replace(/<think>[\s\S]*?<\/think>/gi, '');
      const openIdx = safe.search(/<think>/i);
      if (openIdx >= 0) safe = safe.slice(0, openIdx);
      const partialTag = safe.match(/<\/?[a-z]*$/i);
      if (partialTag && /^<\/?t(?:h(?:i(?:n(?:k)?)?)?)?$/i.test(partialTag[0])) {
        safe = safe.slice(0, safe.length - partialTag[0].length);
      }
      if (safe.length > emittedLen) {
        const piece = safe.slice(emittedLen);
        emittedLen = safe.length;
        onDelta(piece);
      }
    };

    const handleLine = (line) => {
      let parsed = null;
      try {
        parsed = parseSseDataLine(line);
      } catch (e) {
        return;
      }
      if (!parsed) return;
      if (parsed.error) throw new Error('AI 接口错误：' + parsed.error);
      if (parsed.usage && onUsage) onUsage(parsed.usage);
      if (parsed.piece) {
        rawFull += parsed.piece;
        flushDelta();
      }
    };

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() || '';
      for (const line of lines) handleLine(line);
    }
    if (buffer.trim()) handleLine(buffer);

    const cleaned = stripThinkTags(rawFull);
    if (cleaned.length > emittedLen) {
      onDelta(cleaned.slice(emittedLen));
    }
    return cleaned;
  } catch (e) {
    if (ts.isTimedOut()) throw new Error('AI 流式响应超时，请重试或到「设置」中关闭流式输出。');
    throw e;
  } finally {
    ts.cleanup();
  }
}

// 流式生成。onDelta(textChunk) 回调增量；onUsage(usage) 回调官方返回用量
async function streamChat({ settings, messages, onDelta, onUsage, signal }) {
  const ai = settings.ai || {};
  if (!ai.apiKey || !ai.baseURL) {
    throw new Error('尚未配置 AI 接口与 API Key，请前往右上角「设置」填写后重试。');
  }

  const base = ai.baseURL.replace(/\/+$/, '');
  const url = base.endsWith('/chat/completions') ? base : base + '/chat/completions';
  const headers = { 'Content-Type': 'application/json', Authorization: 'Bearer ' + ai.apiKey };

  const execute = async (allowReasoningEffort) => {
    const body = buildBody(ai, messages, true, allowReasoningEffort);
    if (ai.stream === false) {
      return chatNonStream(url, headers, body, onDelta, onUsage, signal);
    }

    let emittedAny = false;
    const wrappedDelta = (piece) => {
      if (piece) emittedAny = true;
      onDelta(piece);
    };

    try {
      const full = await chatStream(url, headers, body, wrappedDelta, onUsage, signal);
      if (!full.trim()) {
        console.log('[ai] 流式返回为空，自动降级为非流式重试');
        return chatNonStream(url, headers, body, onDelta, onUsage, signal);
      }
      return full;
    } catch (e) {
      if (signal?.aborted) throw e;
      if (isUnsupportedReasoningField(e.status, e.rawBody)) throw e;
      if (!emittedAny && !String(e.message || '').includes('超时')) {
        console.log('[ai] 流式失败且未吐出正文，自动降级非流式重试:', e.message);
        return chatNonStream(url, headers, body, onDelta, onUsage, signal);
      }
      throw e;
    }
  };

  try {
    return await execute(true);
  } catch (e) {
    if (signal?.aborted) throw e;
    // 若中转站不支持 reasoning_effort 参数，自动剥离该字段重发
    if (isUnsupportedReasoningField(e.status, e.rawBody)) {
      return execute(false);
    }
    if (!isTransientNetworkError(e)) throw e;
    await new Promise((r) => setTimeout(r, 800));
    if (signal?.aborted) throw e;
    return execute(true);
  }
}

module.exports = { streamChat, stripThinkTags };
