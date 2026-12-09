// 后端 API 封装
async function req(url, options = {}) {
  const resp = await fetch(url, {
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    ...options,
  });
  if (!resp.ok) {
    let msg = resp.statusText;
    try {
      const j = await resp.json();
      msg = j.error || msg;
    } catch (e) {}
    const err = new Error(msg);
    err.status = resp.status;
    throw err;
  }
  return resp.json();
}

export const api = {
  // 认证
  me: () => req('/api/auth/me'),
  login: (data) => req('/api/auth/login', { method: 'POST', body: JSON.stringify(data) }),
  register: (data) => req('/api/auth/register', { method: 'POST', body: JSON.stringify(data) }),
  logout: () => req('/api/auth/logout', { method: 'POST', body: '{}' }),

  // 剧本
  listScripts: () => req('/api/scripts'),
  listMyScripts: () => req('/api/my/scripts'),
  getScript: (id) => req(`/api/scripts/${id}`),
  getScriptForEdit: (id) => req(`/api/scripts/${id}/full`),
  createScript: (data) => req('/api/scripts', { method: 'POST', body: JSON.stringify(data) }),
  updateScript: (id, data) => req(`/api/scripts/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteScript: (id) => req(`/api/scripts/${id}`, { method: 'DELETE' }),
  importXlsx: async (file) => {
    const buf = await file.arrayBuffer();
    const resp = await fetch(`/api/scripts/import-xlsx?name=${encodeURIComponent(file.name.replace(/\.xlsx$/i, ''))}`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: buf,
    });
    let data = null;
    try { data = await resp.json(); } catch (e) {}
    if (!resp.ok) throw new Error((data && data.error) || `导入失败（HTTP ${resp.status}）`);
    return data;
  },
  exportXlsx: (id) => `/api/scripts/${id}/export-xlsx`,
  uploadCover: async (id, file) => {
    const buf = await file.arrayBuffer();
    const resp = await fetch(`/api/scripts/${id}/cover`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': file.type || 'application/octet-stream' },
      body: buf,
    });
    let data = null;
    try { data = await resp.json(); } catch (e) {}
    if (!resp.ok) throw new Error((data && data.error) || `封面上传失败（HTTP ${resp.status}）`);
    return data;
  },
  resetCover: (id) => req(`/api/scripts/${id}/cover/reset`, { method: 'POST', body: '{}' }),

  // 世界线
  newWorldline: (id, opts) => req(`/api/scripts/${id}/worldlines`, { method: 'POST', body: JSON.stringify(opts || {}) }),
  getActive: (id) => req(`/api/scripts/${id}/active`),
  listSaves: (id) => req(`/api/scripts/${id}/saves`),
  saveWorldline: (id, name) => req(`/api/scripts/${id}/save-worldline`, { method: 'POST', body: JSON.stringify({ name }) }),
  loadWorldline: (id, file) => req(`/api/scripts/${id}/load-worldline`, { method: 'POST', body: JSON.stringify({ file }) }),
  deleteSave: (id, file) => req(`/api/scripts/${id}/saves/${file}`, { method: 'DELETE' }),
  undo: (id) => req(`/api/scripts/${id}/undo`, { method: 'POST', body: '{}' }),
  regenerate: (id) => req(`/api/scripts/${id}/regenerate`, { method: 'POST', body: '{}' }),

  // 设置与多 API 方案切换
  getSettings: () => req('/api/settings'),
  saveSettings: (data) => req('/api/settings', { method: 'POST', body: JSON.stringify(data) }),
  savePersonalProfile: (data) => req('/api/settings/profiles', { method: 'POST', body: JSON.stringify(data) }),
  deletePersonalProfile: (pid) => req(`/api/settings/profiles/${pid}`, { method: 'DELETE' }),
  selectModel: (key) => req('/api/settings/select-model', { method: 'POST', body: JSON.stringify({ key }) }),
  testAI: (data) => req('/api/settings/test-ai', { method: 'POST', body: JSON.stringify(data || {}) }),
  checkPersonalBalance: (data) => req('/api/settings/balance', { method: 'POST', body: JSON.stringify(data || {}) }),

  // 管理员后台
  getAdminOverview: () => req('/api/admin/overview'),
  setUserSharedAI: (userId, arg) => {
    const body = typeof arg === 'object' ? arg : { allowSharedAI: !!arg };
    return req(`/api/admin/users/${userId}/shared-ai`, { method: 'PATCH', body: JSON.stringify(body) });
  },
  saveSharedAIProfile: (data) => req('/api/admin/shared-ai/profiles', { method: 'POST', body: JSON.stringify(data) }),
  deleteSharedAIProfile: (pid) => req(`/api/admin/shared-ai/profiles/${pid}`, { method: 'DELETE' }),
  testSharedAI: (data) => req('/api/admin/shared-ai/test', { method: 'POST', body: JSON.stringify(data || {}) }),
  checkSharedBalance: (data) => req('/api/admin/shared-ai/balance', { method: 'POST', body: JSON.stringify(data || {}) }),
};

// 回合推演走 SSE 流
export function streamTurn(scriptId, action, handlers) {
  const ctrl = new AbortController();
  const payload = { action };
  if (handlers.isSystem) payload.isSystem = true;
  if (handlers.regenerate) payload.regenerate = true;
  if (handlers.aiProfileKey) payload.aiProfileKey = handlers.aiProfileKey;
  let settled = false;

  const dispatchLine = (line) => {
    const t = line.trim();
    if (!t.startsWith('data:')) return;
    try {
      const evt = JSON.parse(t.slice(5));
      if (evt.type === 'delta') handlers.onDelta?.(evt.text);
      else if (evt.type === 'status') handlers.onStatus?.(evt.text);
      else if (evt.type === 'reset') handlers.onReset?.();
      else if (evt.type === 'dice') handlers.onDice?.(evt.dice);
      else if (evt.type === 'done') {
        settled = true;
        handlers.onDone?.(evt.save, evt.stats, evt.parsed, evt.changes, evt.revealed, evt.usage);
      } else if (evt.type === 'error') {
        settled = true;
        handlers.onError?.(evt.message, evt.code || '');
      }
    } catch (e) {}
  };

  fetch(`/api/scripts/${scriptId}/turn`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal: ctrl.signal,
  }).then(async (resp) => {
    if (!resp.ok || !resp.body) {
      let msg = '推演请求失败';
      let code = '';
      try {
        const j = await resp.json();
        msg = j.error || msg;
        code = j.code || '';
      } catch (e) {}
      settled = true;
      handlers.onError?.(msg, code);
      return;
    }
    const reader = resp.body.getReader();
    const decoder = new TextDecoder();
    let buf = '';
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      const lines = buf.split(/\r?\n/);
      buf = lines.pop() || '';
      for (const line of lines) dispatchLine(line);
    }
    if (buf.trim()) dispatchLine(buf);
    if (!settled && !ctrl.signal.aborted) {
      settled = true;
      handlers.onError?.('推演连接意外中断（未收到完成信号），请重试或在「设置」中关闭流式输出。', 'STREAM_INTERRUPTED');
    }
    handlers.onEnd?.();
  }).catch((e) => {
    if (!settled && e.name !== 'AbortError') {
      settled = true;
      handlers.onError?.(String(e.message || e));
    }
  });
  return ctrl;
}

export const CATEGORIES = ['历史', '奇幻', '科幻', '现实', '言情', '脑洞', '玄幻', '仙侠', '怪谈', '悬疑'];
