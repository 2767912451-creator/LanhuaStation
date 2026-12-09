// AI 调用：OpenAI 兼容协议（支持流式/非流式 + 思考标签剥离 + 按需检索 Tool Calling + 低思考控费 + 防重复计费重试）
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

function buildBody(ai, messages, stream, allowReasoningEffort = true, tools = null) {
  const body = {
    model: ai.model,
    messages,
    stream,
    temperature: Number(ai.temperature ?? 0.9),
  };
  if (ai.maxTokens) body.max_tokens = Number(ai.maxTokens);
  if (allowReasoningEffort && ai.lowThinking !== false) {
    body.reasoning_effort = 'low';
  }
  if (Array.isArray(tools) && tools.length) {
    body.tools = tools;
    body.tool_choice = 'auto';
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
  return /\b(429|502|503)\b/.test(msg) || /fetch failed|ECONNRESET|EAI_AGAIN/i.test(msg);
}

function isUnsupportedField(status, errText, fieldRe) {
  return (status === 400 || status === 404 || status === 422) && fieldRe.test(String(errText || ''));
}

// 非流式：返回 { text, toolCalls, usage }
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
    const err = new Error(`AI 接口返回 ${resp.status}：${errText.slice(0, 500)}`);
    err.status = resp.status;
    err.rawBody = errText;
    throw err;
  }
  const j = await resp.json();
  if (j.error) throw new Error('AI 接口错误：' + JSON.stringify(j.error).slice(0, 500));
  const ch = j.choices && j.choices[0];
  const msg = (ch && ch.message) || {};
  const toolCalls = Array.isArray(msg.tool_calls) ? msg.tool_calls : [];
  const text = stripThinkTags(msg.content || '');

  if (toolCalls.length > 0) {
    return { text, toolCalls, usage: j.usage || null };
  }

  if (!text) {
    const reason = ch && ch.finish_reason ? `（结束原因: ${ch.finish_reason}）` : '';
    throw new Error(`AI 返回了空白内容${reason}，请重推或调大最大输出 tokens 后再试。`);
  }
  for (const chunk of text.match(/[\s\S]{1,24}/g) || []) {
    if (signal?.aborted) throw new Error('已取消推演');
    onDelta(chunk);
    await new Promise((r) => setTimeout(r, 8));
  }
  return { text, toolCalls: [], usage: j.usage || null };
}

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
  const deltaToolCalls = delta && Array.isArray(delta.tool_calls) ? delta.tool_calls : null;
  return { piece, deltaToolCalls, usage: j.usage || null };
}

// 流式：解析 SSE（支持正文流 + tool_calls 分片累积 + <think> 剥离）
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
    let lastUsage = null;
    const tcMap = new Map();

    const flushDelta = () => {
      // 若本轮已开始走 tool_calls，暂停向外吐字
      if (tcMap.size > 0) return;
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

    const mergeToolCalls = (list) => {
      for (let i = 0; i < list.length; i++) {
        const tc = list[i];
        const idx = tc.index !== undefined ? tc.index : i;
        let cur = tcMap.get(idx);
        if (!cur) {
          cur = {
            id: tc.id || `call_${idx}_${Date.now()}`,
            type: 'function',
            function: { name: '', arguments: '' },
          };
          tcMap.set(idx, cur);
        }
        if (tc.id) cur.id = tc.id;
        if (tc.function) {
          if (tc.function.name) cur.function.name += tc.function.name;
          if (tc.function.arguments) cur.function.arguments += tc.function.arguments;
        }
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
      if (parsed.usage) lastUsage = parsed.usage;
      if (parsed.deltaToolCalls) mergeToolCalls(parsed.deltaToolCalls);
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

    const toolCalls = [...tcMap.entries()].sort((a, b) => a[0] - b[0]).map(([, v]) => v);
    const cleaned = stripThinkTags(rawFull);
    if (toolCalls.length === 0 && cleaned.length > emittedLen) {
      onDelta(cleaned.slice(emittedLen));
    }
    return { text: cleaned, toolCalls, usage: lastUsage, emittedAny: emittedLen > 0 };
  } catch (e) {
    if (ts.isTimedOut()) throw new Error('AI 流式响应超时，请重试或到「设置」中关闭流式输出。');
    throw e;
  } finally {
    ts.cleanup();
  }
}

// 支持按需 Tool Calling（历史检索）与流式输出的主入口
async function streamChat({ settings, messages, tools = null, onToolCall = null, onStatus = null, onResetStream = null, onToolsUnsupported = null, onDelta, onUsage, signal }) {
  const ai = settings.ai || {};
  if (!ai.apiKey || !ai.baseURL) {
    throw new Error('尚未配置 AI 接口与 API Key，请前往右上角「设置」填写后重试。');
  }

  const base = ai.baseURL.replace(/\/+$/, '');
  const url = base.endsWith('/chat/completions') ? base : base + '/chat/completions';
  const headers = { 'Content-Type': 'application/json', Authorization: 'Bearer ' + ai.apiKey };

  const convo = messages.map((m) => ({ ...m }));
  let allowReasoning = true;
  let allowTools = Array.isArray(tools) && tools.length > 0 && typeof onToolCall === 'function';
  let totalPromptTokens = 0;
  let totalCompletionTokens = 0;
  let totalTokensSum = 0;
  let hasRealUsage = false;

  const addUsage = (u) => {
    if (!u) return;
    hasRealUsage = true;
    totalPromptTokens += Number(u.prompt_tokens || 0);
    totalCompletionTokens += Number(u.completion_tokens || 0);
    totalTokensSum += Number(u.total_tokens || ((u.prompt_tokens || 0) + (u.completion_tokens || 0)));
  };

  const runSingleHop = async (hopTools) => {
    const body = buildBody(ai, convo, true, allowReasoning, hopTools);
    if (ai.stream === false) {
      return chatNonStream(url, headers, body, onDelta, signal);
    }

    let emittedAny = false;
    const wrappedDelta = (piece) => {
      if (piece) emittedAny = true;
      onDelta(piece);
    };

    try {
      const res = await chatStream(url, headers, body, wrappedDelta, signal);
      if (res.toolCalls.length === 0 && !res.text.trim()) {
        console.log('[ai] 流式返回为空，自动降级为非流式重试');
        return chatNonStream(url, headers, body, onDelta, signal);
      }
      return res;
    } catch (e) {
      if (signal?.aborted) throw e;
      if (isUnsupportedField(e.status, e.rawBody, /reasoning_effort/i) || isUnsupportedField(e.status, e.rawBody, /tool|function/i)) {
        throw e;
      }
      if (!emittedAny && !String(e.message || '').includes('超时')) {
        console.log('[ai] 流式失败且未吐出正文，自动降级非流式重试:', e.message);
        return chatNonStream(url, headers, body, onDelta, signal);
      }
      throw e;
    }
  };

  const MAX_TOOL_HOPS = 3;
  for (let hop = 0; hop <= MAX_TOOL_HOPS; hop++) {
    const hopTools = allowTools && hop < MAX_TOOL_HOPS ? tools : null;
    let res;
    while (true) {
      try {
        res = await runSingleHop(hopTools);
        break;
      } catch (e) {
        if (signal?.aborted) throw e;
        if (allowReasoning && isUnsupportedField(e.status, e.rawBody, /reasoning_effort/i)) {
          allowReasoning = false;
          continue;
        }
        if (hopTools && isUnsupportedField(e.status, e.rawBody, /tool|function/i)) {
          allowTools = false;
          const injected = await onToolsUnsupported?.();
          if (injected) convo.push({ role: 'user', content: injected });
          // 无工具模式重新跑本跳
          res = await runSingleHop(null);
          break;
        }
        if (!isTransientNetworkError(e)) throw e;
        await new Promise((r) => setTimeout(r, 800));
        if (signal?.aborted) throw e;
        res = await runSingleHop(hopTools);
        break;
      }
    }

    addUsage(res.usage);

    if (res.toolCalls && res.toolCalls.length > 0 && hop < MAX_TOOL_HOPS && allowTools) {
      if (res.emittedAny) onResetStream?.();
      onStatus?.('正在按需检索更早回合历史记录…');
      convo.push({
        role: 'assistant',
        content: res.text || null,
        tool_calls: res.toolCalls,
      });
      for (const tc of res.toolCalls) {
        let parsedArgs = {};
        try {
          parsedArgs = JSON.parse(tc.function?.arguments || '{}');
        } catch (err) {
          parsedArgs = {};
        }
        const toolResult = await onToolCall(tc.function?.name, parsedArgs, tc);
        convo.push({
          role: 'tool',
          tool_call_id: tc.id || `call_${hop}`,
          content: String(toolResult || ''),
        });
      }
      continue;
    }

    if (hasRealUsage && onUsage) {
      onUsage({
        prompt_tokens: totalPromptTokens,
        completion_tokens: totalCompletionTokens,
        total_tokens: totalTokensSum,
      });
    }
    return res.text;
  }

  if (hasRealUsage && onUsage) {
    onUsage({
      prompt_tokens: totalPromptTokens,
      completion_tokens: totalCompletionTokens,
      total_tokens: totalTokensSum,
    });
  }
  return '';
}

function normalizeRootURL(baseURL) {
  let u = String(baseURL || 'https://api.deepseek.com').trim().replace(/\/+$/, '');
  u = u.replace(/\/chat\/completions$/i, '');
  u = u.replace(/\/v1beta\/openai$/i, '');
  u = u.replace(/\/v1$/i, '');
  return u.replace(/\/+$/, '');
}

async function fetchJsonSafe(url, headers, timeoutMs = 10000) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(new Error('请求超时')), timeoutMs);
  try {
    const resp = await fetch(url, { method: 'GET', headers, signal: ac.signal });
    const text = await resp.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch (_) {}
    return { ok: resp.ok, status: resp.status, json, text };
  } catch (e) {
    return { ok: false, status: 0, json: null, text: String(e?.message || e) };
  } finally {
    clearTimeout(timer);
  }
}

function fmtDateUTC(d) {
  return d.toISOString().slice(0, 10);
}

/**
 * 查询官方或兼容中转站 API Key 剩余额度（仅服务端代理调用）
 * 支持：DeepSeek、Moonshot/Kimi、NewAPI/OneAPI/YAPI（/api/usage/token 与 /v1/dashboard/billing）
 */
async function queryBalance(ai) {
  const apiKey = String(ai?.apiKey || '').trim();
  const baseURL = String(ai?.baseURL || 'https://api.deepseek.com').trim();
  if (!apiKey) {
    return { ok: false, supported: false, error: '未配置 API Key' };
  }

  let host = '';
  try {
    host = new URL(baseURL).hostname.toLowerCase();
  } catch (_) {}
  const rootURL = normalizeRootURL(baseURL);
  const authHeaders = { Authorization: `Bearer ${apiKey}` };

  // 1. Google Gemini 官方不支持用 API Key 查余额
  if (host.includes('generativelanguage.googleapis.com')) {
    return {
      ok: false,
      supported: false,
      provider: 'gemini',
      error: 'Google Gemini 官方 API Key 不支持接口查余额，请前往 Google AI Studio 控制台查看。',
    };
  }

  // 2. DeepSeek 官方
  if (host === 'api.deepseek.com' || host.endsWith('.deepseek.com')) {
    const r = await fetchJsonSafe(`${rootURL}/user/balance`, authHeaders);
    if (r.ok && r.json && Array.isArray(r.json.balance_infos) && r.json.balance_infos.length > 0) {
      const info = r.json.balance_infos[0];
      const currency = info.currency || 'CNY';
      const sym = currency === 'USD' ? '$' : '¥';
      const rem = Number(info.total_balance || 0);
      return {
        ok: true,
        supported: true,
        provider: 'deepseek',
        currency,
        unlimited: false,
        remaining: rem,
        total: rem,
        used: null,
        summary: `剩余 ${sym}${rem.toFixed(2)} (${currency})`,
      };
    }
    return {
      ok: false,
      supported: false,
      provider: 'deepseek',
      error: r.json?.error?.message || r.text?.slice(0, 120) || `HTTP ${r.status || '网络错误'}`,
    };
  }

  // 3. Moonshot / Kimi 官方
  if (host === 'api.moonshot.cn' || host.endsWith('.moonshot.cn') || host.endsWith('.moonshot.ai')) {
    const r = await fetchJsonSafe(`${rootURL}/v1/users/me/balance`, authHeaders);
    const avail = r.json?.data?.available_balance;
    if (r.ok && avail !== undefined && Number.isFinite(Number(avail))) {
      const rem = Number(avail);
      return {
        ok: true,
        supported: true,
        provider: 'moonshot',
        currency: 'CNY',
        unlimited: false,
        remaining: rem,
        total: rem,
        used: null,
        summary: `剩余 ¥${rem.toFixed(2)}`,
      };
    }
    return {
      ok: false,
      supported: false,
      provider: 'moonshot',
      error: r.json?.error?.message || r.text?.slice(0, 120) || `HTTP ${r.status || '网络错误'}`,
    };
  }

  // 4. 通用中转站（OneAPI / NewAPI / Veloera / YAPI 等）
  // 4a. 优先尝试 NewAPI / OneAPI 令牌额度接口 /api/usage/token
  let lastError = '';
  const tokRes = await fetchJsonSafe(`${rootURL}/api/usage/token`, authHeaders);
  if (tokRes.ok && tokRes.json && tokRes.json.code === true && tokRes.json.data) {
    const d = tokRes.json.data;
    const unlimited = Boolean(d.unlimited_quota);
    const used = Number.isFinite(Number(d.total_used)) ? Number(d.total_used) : 0;
    const granted = Number.isFinite(Number(d.total_granted)) ? Number(d.total_granted) : 0;
    const avail = Number.isFinite(Number(d.total_available))
      ? Number(d.total_available)
      : Math.max(0, granted - used);
    const expiresAt = Number(d.expires_at || 0) || 0;
    return {
      ok: true,
      supported: true,
      provider: 'newapi-token',
      currency: 'USD',
      unlimited,
      remaining: unlimited ? null : avail,
      used,
      total: unlimited ? null : granted,
      expiresAt,
      summary: unlimited
        ? `无限额度（已用 $${used.toFixed(2)}）`
        : `剩余 $${avail.toFixed(2)} / 总额 $${granted.toFixed(2)}（已用 $${used.toFixed(2)}）`,
    };
  } else if (tokRes.status && tokRes.status !== 404) {
    lastError = tokRes.json?.message || tokRes.json?.error?.message || '';
  }

  // 4b. 回退 OpenAI / OneAPI 兼容账单接口 /v1/dashboard/billing/subscription + usage
  const subRes = await fetchJsonSafe(`${rootURL}/v1/dashboard/billing/subscription`, authHeaders);
  const sub = subRes.json;
  const hardLimit = sub && (sub.hard_limit_usd ?? sub.system_hard_limit_usd);
  if (subRes.ok && hardLimit !== undefined && Number.isFinite(Number(hardLimit))) {
    const total = Number(hardLimit);
    const unlimited = total >= 10000000; // OneAPI/NewAPI 无限额度哨兵值（1e8）
    const now = new Date();
    const start = new Date(now.getTime() - 99 * 86400 * 1000);
    const end = new Date(now.getTime() + 1 * 86400 * 1000);
    const usageUrl = `${rootURL}/v1/dashboard/billing/usage?start_date=${fmtDateUTC(start)}&end_date=${fmtDateUTC(end)}`;
    const usageRes = await fetchJsonSafe(usageUrl, authHeaders);
    const hasUsage = usageRes.ok && usageRes.json && Number.isFinite(Number(usageRes.json.total_usage));
    const used = hasUsage ? Number(usageRes.json.total_usage) / 100 : null;
    const avail = unlimited ? null : Math.max(0, total - (used || 0));
    const expiresAt = Number(sub.access_until || 0) || 0;
    return {
      ok: true,
      supported: true,
      provider: 'oneapi-billing',
      currency: 'USD',
      unlimited,
      remaining: avail,
      used,
      total: unlimited ? null : total,
      expiresAt,
      summary: unlimited
        ? (used !== null ? `无限额度（近期已用 $${used.toFixed(2)}）` : '无限额度')
        : (used !== null
          ? `剩余 $${avail.toFixed(2)} / 总额 $${total.toFixed(2)}（已用 $${used.toFixed(2)}）`
          : `总额 $${total.toFixed(2)}`),
    };
  }
  if (!lastError) {
    lastError = subRes.json?.error?.message || subRes.json?.message || '';
  }

  return {
    ok: false,
    supported: false,
    provider: 'relay',
    error: lastError
      ? `该中转站未开放余额查询（${String(lastError).slice(0, 80)}）`
      : '该中转站未开放 API Key 查余额接口，请前往中转站控制台查看',
  };
}

module.exports = { streamChat, stripThinkTags, queryBalance };
