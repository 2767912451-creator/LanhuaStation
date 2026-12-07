// AI 调用：OpenAI 兼容协议（支持流式/非流式，流式失败自动降级 + 瞬态重试 + 思考标签剥离）
// 兼容 Gemini（https://generativelanguage.googleapis.com/v1beta/openai）、DeepSeek、Kimi、中转站等

const AI_TIMEOUT_MS = 180000;

function stripThinkTags(text) {
  let s = String(text || '');
  s = s.replace(/<think>[\s\S]*?<\/think>/gi, '');
  // 若模型在截断前只开了 <think> 未闭合，移除未闭合思考片段
  const openIdx = s.search(/<think>/i);
  if (openIdx >= 0) {
    s = s.slice(0, openIdx);
  }
  return s.trim();
}

function buildBody(ai, messages, stream) {
  const body = {
    model: ai.model,
    messages,
    stream,
    temperature: Number(ai.temperature ?? 0.9),
  };
  if (ai.maxTokens) body.max_tokens = Number(ai.maxTokens);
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

function isRetryableError(err) {
  const msg = String(err?.message || err || '');
  return /\b(429|502|503|504|520|522|524)\b/.test(msg) || /fetch failed|ECONNRESET|ETIMEDOUT|EAI_AGAIN|network/i.test(msg);
}

// 非流式：整段返回，按打字机效果吐给前端
async function chatNonStream(url, headers, body, onDelta, signal) {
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
    throw new Error(`AI 接口返回 ${resp.status}：${errText.slice(0, 500)}`);
  }
  const j = await resp.json();
  if (j.error) throw new Error('AI 接口错误：' + JSON.stringify(j.error).slice(0, 500));
  const ch = j.choices && j.choices[0];
  const raw = (ch && ch.message && (ch.message.content || '')) || '';
  const text = stripThinkTags(raw);
  if (!text) {
    const reason = ch && ch.finish_reason ? `（结束原因: ${ch.finish_reason}）` : '';
    throw new Error(`AI 返回了空白内容${reason}，请重推或调大最大输出 tokens / 关闭思考后再试。`);
  }
  for (const chunk of text.match(/[\s\S]{1,24}/g) || []) {
    if (signal?.aborted) throw new Error('已取消推演');
    onDelta(chunk);
    await new Promise((r) => setTimeout(r, 8));
  }
  return text;
}

// 解析单条 SSE data 行，返回 { piece, error }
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
  return { piece };
}

// 流式：解析 SSE（自动跳过 <think>...</think>，确保不输出英文思考碎片）
async function chatStream(url, headers, body, onDelta, signal) {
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
      throw new Error(`AI 接口返回 ${resp.status}：${errText.slice(0, 500)}`);
    }
    const reader = resp.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let rawFull = '';
    let emittedLen = 0;

    const flushDelta = () => {
      // 将目前为止已闭合的思考标签去除；若正处于未闭合 <think> 中，先暂停吐字
      let safe = rawFull.replace(/<think>[\s\S]*?<\/think>/gi, '');
      const openIdx = safe.search(/<think>/i);
      if (openIdx >= 0) safe = safe.slice(0, openIdx);
      // 避免把拆碎的 "<thi" 标签头提前吐到前端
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

// 流式生成。onDelta(textChunk) 回调增量；resolve 完整文本
async function streamChat({ settings, messages, onDelta, signal }) {
  const ai = settings.ai || {};
  if (!ai.apiKey || !ai.baseURL) {
    throw new Error('尚未配置 AI 接口与 API Key，请前往右上角「设置」填写后重试。');
  }

  const base = ai.baseURL.replace(/\/+$/, '');
  const url = base.endsWith('/chat/completions') ? base : base + '/chat/completions';
  const headers = { 'Content-Type': 'application/json', Authorization: 'Bearer ' + ai.apiKey };
  const body = buildBody(ai, messages, true);

  const runOnce = async () => {
    // 用户关闭流式 → 直接非流式
    if (ai.stream === false) {
      return chatNonStream(url, headers, body, onDelta, signal);
    }

    let emittedAny = false;
    const wrappedDelta = (piece) => {
      if (piece) emittedAny = true;
      onDelta(piece);
    };

    try {
      const full = await chatStream(url, headers, body, wrappedDelta, signal);
      if (!full.trim()) {
        console.log('[ai] 流式返回为空，自动降级为非流式重试');
        return chatNonStream(url, headers, body, onDelta, signal);
      }
      return full;
    } catch (e) {
      if (signal?.aborted) throw e;
      // 若流式尚未吐出任何有效正文就断开，自动降级非流式重试一次
      if (!emittedAny) {
        console.log('[ai] 流式失败且未吐出正文，自动降级非流式重试:', e.message);
        return chatNonStream(url, headers, body, onDelta, signal);
      }
      throw e;
    }
  };

  try {
    return await runOnce();
  } catch (e) {
    if (signal?.aborted || !isRetryableError(e)) throw e;
    await new Promise((r) => setTimeout(r, 800));
    if (signal?.aborted) throw e;
    return runOnce();
  }
}

module.exports = { streamChat, stripThinkTags };
