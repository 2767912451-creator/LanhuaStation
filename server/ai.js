// AI 调用：OpenAI 兼容协议（支持流式/非流式，流式失败自动降级）
// 兼容 Gemini（https://generativelanguage.googleapis.com/v1beta/openai）、DeepSeek、Kimi、中转站等
// mock 模式由调用方直接传 mockText，这里按打字机效果流出

async function streamMock(mockText, onDelta, signal) {
  for (const chunk of mockText.match(/[\s\S]{1,24}/g) || []) {
    if (signal?.aborted) throw new Error('已取消推演');
    onDelta(chunk);
    await new Promise((r) => setTimeout(r, 10));
  }
  return mockText;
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

// 非流式：整段返回，按打字机效果吐给前端
async function chatNonStream(url, headers, body, onDelta, signal) {
  const resp = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify({ ...body, stream: false }),
    signal,
  });
  if (!resp.ok) {
    const errText = await resp.text().catch(() => '');
    throw new Error(`AI 接口返回 ${resp.status}：${errText.slice(0, 500)}`);
  }
  const j = await resp.json();
  if (j.error) throw new Error('AI 接口错误：' + JSON.stringify(j.error).slice(0, 500));
  const ch = j.choices && j.choices[0];
  const text = (ch && ch.message && (ch.message.content || '')) || '';
  for (const chunk of text.match(/[\s\S]{1,24}/g) || []) {
    if (signal?.aborted) throw new Error('已取消推演');
    onDelta(chunk);
    await new Promise((r) => setTimeout(r, 8));
  }
  return text;
}

// 流式：解析 SSE
async function chatStream(url, headers, body, onDelta, signal) {
  const resp = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify({ ...body, stream: true }),
    signal,
  });
  if (!resp.ok) {
    const errText = await resp.text().catch(() => '');
    throw new Error(`AI 接口返回 ${resp.status}：${errText.slice(0, 500)}`);
  }
  const reader = resp.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let full = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() || '';
    for (const line of lines) {
      const t = line.trim();
      if (!t.startsWith('data:')) continue;
      const payload = t.slice(5).trim();
      if (payload === '[DONE]') continue;
      try {
        const j = JSON.parse(payload);
        const delta = j.choices && j.choices[0] && (j.choices[0].delta || j.choices[0].message);
        const piece = delta && (delta.content || '');
        if (piece) {
          full += piece;
          onDelta(piece);
        }
      } catch (e) {
        // 忽略无法解析的行
      }
    }
  }
  return full;
}

// 流式生成。onDelta(textChunk) 回调增量；resolve 完整文本
async function streamChat({ settings, messages, onDelta, signal, mockText }) {
  const ai = settings.ai || {};
  if (ai.mode !== 'api' || !ai.apiKey || !ai.baseURL) {
    return streamMock(mockText || '（未配置 AI 接口，请在右上角"设置"里填写。）', onDelta, signal);
  }

  const base = ai.baseURL.replace(/\/+$/, '');
  const url = base.endsWith('/chat/completions') ? base : base + '/chat/completions';
  const headers = { 'Content-Type': 'application/json', Authorization: 'Bearer ' + ai.apiKey };
  const body = buildBody(ai, messages, true);

  // 用户关闭流式 → 直接非流式
  if (ai.stream === false) {
    return chatNonStream(url, headers, body, onDelta, signal);
  }

  const full = await chatStream(url, headers, body, onDelta, signal);
  // 流式返回空（部分中转站长提示词会掐断流）→ 自动降级为非流式重试一次
  if (!full.trim()) {
    console.log('[ai] 流式返回为空，自动降级为非流式重试');
    return chatNonStream(url, headers, body, onDelta, signal);
  }
  return full;
}

module.exports = { streamChat };
