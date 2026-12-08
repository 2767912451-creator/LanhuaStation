// 数据层：所有数据以 JSON 文件形式存放在 data/ 目录，便于直接备份
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DATA_DIR = path.join(__dirname, '..', 'data');
const DIRS = {
  scripts: path.join(DATA_DIR, 'scripts'),
  saves: path.join(DATA_DIR, 'saves'),
  userSettings: path.join(DATA_DIR, 'user-settings'),
  uploads: path.join(DATA_DIR, 'uploads'),
};
for (const d of Object.values(DIRS)) fs.mkdirSync(d, { recursive: true });

// 内存缓存：避免每次请求重复读取并解析数百 KB 的剧本 JSON
const scriptCache = new Map(); // scriptId -> script object
let summaryListCache = null; // null 表示待重建
let siteSettingsCache = null;
const userSettingsCache = new Map(); // userId -> settings
let usersCache = null; // Array<user>

function id() {
  return crypto.randomUUID();
}

function safeId(raw) {
  const s = String(raw || '');
  return /^[\w-]+$/.test(s) ? s : '';
}

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf-8'));
  } catch (e) {
    return fallback;
  }
}

function writeJson(file, obj) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(obj, null, 2), 'utf-8');
}

// ---------- 用户 ----------
function usersFile() {
  return path.join(DATA_DIR, 'users.json');
}

function loadUsers() {
  if (usersCache) return usersCache;
  const list = readJson(usersFile(), []);
  usersCache = Array.isArray(list) ? list : [];
  return usersCache;
}

function saveUsers(list) {
  usersCache = list;
  writeJson(usersFile(), list);
}

function listUsers() {
  return loadUsers();
}

function getUserById(userId) {
  const uid = safeId(userId);
  if (!uid) return null;
  return loadUsers().find((u) => u.id === uid) || null;
}

function getUserByUsername(username) {
  const name = String(username || '').trim().toLowerCase();
  return loadUsers().find((u) => u.username.toLowerCase() === name) || null;
}

function createUser({ username, displayName, passwordHash, role }) {
  const users = loadUsers();
  const user = {
    id: id(),
    username: String(username).trim(),
    displayName: String(displayName || username).trim(),
    passwordHash,
    role: role || (users.length === 0 ? 'admin' : 'user'),
    allowSharedAI: false,
    createdAt: Date.now(),
  };
  users.push(user);
  saveUsers(users);
  return user;
}

function maskApiKey(k) {
  const s = String(k || '').trim();
  if (!s) return '';
  if (s.length <= 8) return s.slice(0, 2) + '••••';
  return s.slice(0, 4) + '••••' + s.slice(-4);
}

function getUserSharedProfileIds(user) {
  if (!user || user.role === 'admin') return [];
  if (Array.isArray(user.sharedProfileIds)) return user.sharedProfileIds.filter(Boolean);
  if (!user.allowSharedAI) return [];
  return [user.sharedAIProfileId || 'site'];
}

function getUserSharedAssignment(user) {
  const ids = getUserSharedProfileIds(user);
  return ids[0] || 'none';
}

function setUserSharedAI(userId, opts) {
  const uid = safeId(userId);
  if (!uid) return null;
  const users = loadUsers();
  const user = users.find((u) => u.id === uid);
  if (!user) return null;
  const site = getSiteSettings();
  const validSet = new Set((site.sharedProfiles || []).map((p) => p.id));

  let nextIds = [];
  if (typeof opts === 'boolean') {
    nextIds = opts ? (getUserSharedProfileIds(user).length ? getUserSharedProfileIds(user) : ['site']) : [];
  } else if (opts && Array.isArray(opts.profileIds)) {
    nextIds = [...new Set(opts.profileIds.map((x) => String(x || '').trim()))].filter(
      (pid) => pid && pid !== 'none' && (pid === 'site' || validSet.has(pid))
    );
  } else {
    const pid = String((opts && opts.profileId) || '').trim();
    if (!pid || pid === 'none' || opts?.allowSharedAI === false) {
      nextIds = [];
    } else if (pid === 'site' || validSet.has(pid)) {
      nextIds = [pid];
    } else {
      return null;
    }
  }

  user.sharedProfileIds = nextIds;
  user.allowSharedAI = nextIds.length > 0;
  user.sharedAIProfileId = nextIds[0] || '';
  saveUsers(users);
  return user;
}

// ---------- 剧本 ----------
function scriptFile(scriptId) {
  const sid = safeId(scriptId);
  if (!sid) return null;
  return path.join(DIRS.scripts, sid + '.json');
}

function listScripts() {
  if (summaryListCache) return summaryListCache;
  const out = [];
  for (const f of fs.readdirSync(DIRS.scripts)) {
    if (!f.endsWith('.json')) continue;
    const sid = f.slice(0, -5);
    let s = scriptCache.get(sid);
    if (!s) {
      s = readJson(path.join(DIRS.scripts, f), null);
      if (s && s.id) scriptCache.set(s.id, s);
    }
    if (s) out.push(summary(s));
  }
  out.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  summaryListCache = out;
  return out;
}

function summary(s) {
  return {
    id: s.id,
    name: s.name,
    author: s.author,
    ownerId: s.ownerId || '',
    isPublic: s.isPublic !== false,
    description: s.description,
    category: s.category,
    tags: s.tags || [],
    cover: s.cover || '',
    plays: s.plays || 0,
    createdAt: s.createdAt,
    updatedAt: s.updatedAt,
    entityCount: (s.entities || []).length,
    lexiconCount: (s.lexicon || []).length,
    plotPointCount: (s.plotPoints || []).length,
  };
}

function getScript(scriptId) {
  const sid = safeId(scriptId);
  if (!sid) return null;
  if (scriptCache.has(sid)) return structuredClone(scriptCache.get(sid));
  const f = scriptFile(sid);
  const s = f ? readJson(f, null) : null;
  if (s) {
    scriptCache.set(sid, s);
    return structuredClone(s);
  }
  return null;
}

function saveScript(script) {
  const f = scriptFile(script.id);
  if (!f) throw new Error('非法剧本 ID');
  script.updatedAt = Date.now();
  writeJson(f, script);
  scriptCache.set(script.id, structuredClone(script));
  summaryListCache = null;
  return summary(script);
}

function removeCoverFile(coverUrl) {
  const m = String(coverUrl || '').match(/^\/uploads\/(cover-[\w-]+\.(?:svg|png|jpg|jpeg|webp|gif))$/i);
  if (m) fs.rmSync(path.join(DIRS.uploads, m[1]), { force: true });
}

function deleteScript(scriptId) {
  const sid = safeId(scriptId);
  if (!sid) return;
  const existing = getScript(sid);
  if (existing && existing.cover) removeCoverFile(existing.cover);
  const f = scriptFile(sid);
  if (f) fs.rmSync(f, { force: true });
  // 清理旧版路径及所有用户的该剧本存档
  fs.rmSync(path.join(DIRS.saves, sid), { recursive: true, force: true });
  for (const entry of fs.readdirSync(DIRS.saves, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      fs.rmSync(path.join(DIRS.saves, entry.name, sid), { recursive: true, force: true });
    }
  }
  fs.rmSync(path.join(DIRS.uploads, 'cover-' + sid + '.svg'), { force: true });
  scriptCache.delete(sid);
  summaryListCache = null;
}

// ---------- 世界线存档（按用户隔离：data/saves/<userId>/<scriptId>/） ----------
function legacySavesDir(scriptId) {
  const sid = safeId(scriptId);
  return sid ? path.join(DIRS.saves, sid) : null;
}

function savesDir(scriptId, user) {
  const sid = safeId(scriptId);
  const uid = safeId(user && user.id);
  if (!sid || !uid) return null;
  const userDir = path.join(DIRS.saves, uid, sid);
  // 若管理员首次读取，且存在未归档的旧版单机存档，则自动迁移过来以免丢失进度
  if (user.role === 'admin' && !fs.existsSync(userDir)) {
    const legacy = legacySavesDir(sid);
    if (legacy && fs.existsSync(legacy)) {
      fs.mkdirSync(path.dirname(userDir), { recursive: true });
      fs.cpSync(legacy, userDir, { recursive: true });
      fs.rmSync(legacy, { recursive: true, force: true });
    }
  }
  return userDir;
}

function activeSavePath(scriptId, user) {
  const dir = savesDir(scriptId, user);
  return dir ? path.join(dir, 'active.json') : null;
}

function listSaves(scriptId, user) {
  const dir = savesDir(scriptId, user);
  if (!dir || !fs.existsSync(dir)) return [];
  const out = [];
  for (const f of fs.readdirSync(dir)) {
    if (!/^save-.*\.json$/.test(f)) continue;
    const s = readJson(path.join(dir, f), null);
    if (s) {
      out.push({
        id: s.id,
        name: s.name,
        worldlineId: s.worldlineId,
        turnCount: s.turns ? s.turns.length : 0,
        createdAt: s.createdAt,
        updatedAt: s.updatedAt,
        file: f,
      });
    }
  }
  out.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  return out;
}

function getActiveSave(scriptId, user) {
  const p = activeSavePath(scriptId, user);
  return p ? readJson(p, null) : null;
}

function writeActiveSave(scriptId, save, user) {
  const p = activeSavePath(scriptId, user);
  if (!p) throw new Error('非法剧本或用户 ID');
  save.updatedAt = Date.now();
  writeJson(p, save);
}

function saveWorldlineSnapshot(scriptId, activeSave, name, user) {
  const dir = savesDir(scriptId, user);
  if (!dir) throw new Error('非法剧本或用户 ID');
  const snap = structuredClone(activeSave);
  snap.id = id();
  snap.name = name || ('世界线 ' + new Date().toLocaleString('zh-CN'));
  snap.savedAt = Date.now();
  writeJson(path.join(dir, 'save-' + snap.id + '.json'), snap);
  return snap;
}

function readSavedSave(scriptId, saveFile, user) {
  const dir = savesDir(scriptId, user);
  if (!dir || !/^save-[\w-]+\.json$/.test(saveFile)) return null;
  return readJson(path.join(dir, saveFile), null);
}

function deleteSavedSave(scriptId, saveFile, user) {
  const dir = savesDir(scriptId, user);
  if (!dir || !/^save-[\w-]+\.json$/.test(saveFile)) return;
  fs.rmSync(path.join(dir, saveFile), { force: true });
}

// ---------- 设置（站点默认设置 + 按用户隔离的个人设置） ----------
function settingsFile() {
  return path.join(DATA_DIR, 'settings.json');
}

function userSettingsFile(userId) {
  const uid = safeId(userId);
  return uid ? path.join(DIRS.userSettings, uid + '.json') : null;
}

function defaultSettings() {
  return {
    ai: {
      mode: 'api',
      baseURL: 'https://generativelanguage.googleapis.com/v1beta/openai',
      apiKey: '',
      model: 'gemini-2.5-flash',
      temperature: 0.9,
      maxTokens: 8192,
      stream: true,
      historyTurns: 2,
      entityMode: 'eco',
      lowThinking: true,
      allowGuestUse: false, // 管理员可开启：允许未配置 Key 的其他登录玩家使用站点默认 AI 进行推演（绝不回传 Key）
    },
    sharedProfiles: [], // 管理员可配多个共享 API 方案：[{ id, name, baseURL, apiKey, model, temperature, maxTokens, stream, historyTurns, entityMode, lowThinking, dailyTurnLimit }]
    display: {
      theme: 'dark',
      fontSize: 17,
      fontFamily: 'system',
      lineHeight: 'normal',
      showBackground: true,
    },
  };
}

// ---------- 用量与每日共享限额统计 ----------
function todayKey() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function usageFile() {
  return path.join(DATA_DIR, 'usage.json');
}

let usageCache = null;
function loadUsageMap() {
  if (usageCache) return usageCache;
  const obj = readJson(usageFile(), {});
  usageCache = obj && typeof obj === 'object' ? obj : {};
  return usageCache;
}

function getUserUsage(userId) {
  const all = loadUsageMap();
  const today = todayKey();
  const rec = all[userId] || { todayDate: today, todayTurns: 0, todaySharedTurns: 0, todayTokens: 0, totalTokens: 0, lastTurnTokens: 0 };
  if (rec.todayDate !== today) {
    return { ...rec, todayDate: today, todayTurns: 0, todaySharedTurns: 0, todayTokens: 0 };
  }
  return rec;
}

function recordUserUsage(userId, tokens, isShared) {
  if (!userId) return null;
  const all = loadUsageMap();
  const today = todayKey();
  let rec = all[userId] || { todayDate: today, todayTurns: 0, todaySharedTurns: 0, todayTokens: 0, totalTokens: 0, lastTurnTokens: 0 };
  if (rec.todayDate !== today) {
    rec = { ...rec, todayDate: today, todayTurns: 0, todaySharedTurns: 0, todayTokens: 0 };
  }
  const tk = Math.max(0, Math.round(Number(tokens) || 0));
  rec.todayTurns += 1;
  if (isShared) rec.todaySharedTurns += 1;
  rec.todayTokens += tk;
  rec.totalTokens = (rec.totalTokens || 0) + tk;
  rec.lastTurnTokens = tk;
  rec.updatedAt = Date.now();
  all[userId] = rec;
  usageCache = all;
  writeJson(usageFile(), all);
  return rec;
}

function checkSharedQuota(user, effectiveSettings) {
  if (!user || !effectiveSettings || !effectiveSettings._isSharedAI) return { ok: true };
  const limit = Number(effectiveSettings._dailyTurnLimit || 0);
  if (limit <= 0) return { ok: true };
  const u = getUserUsage(user.id);
  if (u.todaySharedTurns >= limit) {
    return {
      ok: false,
      msg: `今日共享 AI 额度已达上限（${u.todaySharedTurns}/${limit} 回合），请明天再来或到右上角「设置」填写你自己的 API Key。`,
    };
  }
  return { ok: true };
}

function ensurePersonalProfilesObj(s) {
  const ai = s.ai || {};
  let list = Array.isArray(s.aiProfiles) ? s.aiProfiles.map((p) => ({ ...p })) : [];
  if (list.length === 0 && (ai.apiKey || ai.baseURL || ai.model)) {
    list = [{
      id: 'default',
      name: ai.model ? `方案 1 (${ai.model})` : '我的默认方案',
      baseURL: ai.baseURL || '',
      apiKey: ai.apiKey || '',
      model: ai.model || '',
      temperature: Number(ai.temperature ?? 0.9),
      maxTokens: Number(ai.maxTokens || 8192),
      stream: ai.stream !== false,
      historyTurns: Number(ai.historyTurns ?? 2),
      entityMode: ai.entityMode || 'eco',
      lowThinking: ai.lowThinking !== false,
    }];
  }
  return list;
}

function getSiteSettings() {
  if (siteSettingsCache) return siteSettingsCache;
  const s = readJson(settingsFile(), null);
  if (s) {
    const merged = {
      ...defaultSettings(),
      ...s,
      ai: { ...defaultSettings().ai, ...(s.ai || {}) },
      sharedProfiles: Array.isArray(s.sharedProfiles) ? s.sharedProfiles : [],
      display: { ...defaultSettings().display, ...(s.display || {}) },
    };
    merged.aiProfiles = ensurePersonalProfilesObj(merged);
    if (!merged.activeAiKey && merged.aiProfiles.some((p) => p.apiKey && p.baseURL)) {
      const firstReady = merged.aiProfiles.find((p) => p.apiKey && p.baseURL);
      merged.activeAiKey = `personal:${firstReady.id}`;
    }
    siteSettingsCache = merged;
    return siteSettingsCache;
  }
  const d = defaultSettings();
  d.aiProfiles = [];
  d.activeAiKey = '';
  writeJson(settingsFile(), d);
  siteSettingsCache = d;
  return d;
}

// 解析该普通用户当前可用的全部共享 API（不暴露给未授权用户，也不泄 Key）
function getSharedAIsForUser(user) {
  const ids = getUserSharedProfileIds(user);
  if (!ids.length) return [];
  const site = getSiteSettings();
  const out = [];
  for (const pid of ids) {
    if (pid === 'site') {
      if (site.ai && site.ai.apiKey && site.ai.baseURL) {
        out.push({ profileId: 'site', key: 'shared:site', label: '旧版站点共享 AI', ai: site.ai });
      }
      continue;
    }
    const profile = (site.sharedProfiles || []).find((p) => p.id === pid);
    if (profile && profile.apiKey && profile.baseURL) {
      out.push({ profileId: profile.id, key: `shared:${profile.id}`, label: profile.name || profile.model || '共享方案', ai: profile });
    }
  }
  return out;
}

function getSharedAIForUser(user) {
  const list = getSharedAIsForUser(user);
  return list[0] || null;
}

function getAdminSharedConfig() {
  const site = getSiteSettings();
  const users = loadUsers();
  const countUsers = (pid) => users.filter((u) => u.role !== 'admin' && getUserSharedProfileIds(u).includes(pid)).length;
  return {
    legacySiteAssignedCount: countUsers('site'),
    siteDefault: {
      id: 'site',
      name: '管理员个人设置中的 AI（旧版默认）',
      baseURL: site.ai.baseURL || '',
      model: site.ai.model || '',
      keyMask: maskApiKey(site.ai.apiKey),
      hasKey: Boolean(site.ai.apiKey),
      ready: Boolean(site.ai.apiKey && site.ai.baseURL),
      temperature: Number(site.ai.temperature ?? 0.9),
      maxTokens: Number(site.ai.maxTokens || 8192),
      historyTurns: Number(site.ai.historyTurns ?? 2),
      entityMode: site.ai.entityMode || 'eco',
      lowThinking: site.ai.lowThinking !== false,
      stream: site.ai.stream !== false,
      assignedCount: countUsers('site'),
    },
    profiles: (site.sharedProfiles || []).map((p) => ({
      id: p.id,
      name: p.name || '未命名方案',
      baseURL: p.baseURL || '',
      model: p.model || '',
      keyMask: maskApiKey(p.apiKey),
      hasKey: Boolean(p.apiKey),
      ready: Boolean(p.apiKey && p.baseURL),
      temperature: Number(p.temperature ?? 0.9),
      maxTokens: Number(p.maxTokens || 8192),
      historyTurns: Number(p.historyTurns ?? 2),
      entityMode: p.entityMode || 'eco',
      lowThinking: p.lowThinking !== false,
      dailyTurnLimit: Number(p.dailyTurnLimit || 0),
      stream: p.stream !== false,
      assignedCount: countUsers(p.id),
    })),
  };
}

function saveAdminSharedProfile(data = {}) {
  const cur = getSiteSettings();
  const profiles = Array.isArray(cur.sharedProfiles) ? cur.sharedProfiles.map((p) => ({ ...p })) : [];
  const pid = safeId(data.id) || '';
  const name = String(data.name || '').trim().slice(0, 40);
  const baseURL = String(data.baseURL || '').trim();
  const model = String(data.model || '').trim();
  if (!name) throw new Error('请填写共享 API 方案名称');
  if (!baseURL) throw new Error('请填写接口地址 baseURL');

  const existing = pid ? profiles.find((p) => p.id === pid) : null;
  let apiKey = existing ? existing.apiKey : '';
  const rawKey = String(data.apiKey || '').trim();
  if (rawKey && rawKey !== '***' && !rawKey.includes('••••')) {
    apiKey = rawKey;
  }

  const validMode = ['eco', 'lite', 'full'].includes(data.entityMode) ? data.entityMode : 'eco';
  const entry = {
    id: existing ? existing.id : id(),
    name,
    baseURL,
    apiKey,
    model,
    temperature: Number(data.temperature ?? 0.9),
    maxTokens: Math.max(512, Number(data.maxTokens || 8192)),
    historyTurns: Math.max(1, Number(data.historyTurns || 2)),
    entityMode: validMode,
    lowThinking: data.lowThinking !== false,
    dailyTurnLimit: Math.max(0, Number(data.dailyTurnLimit || 0)),
    stream: data.stream !== false,
  };

  if (existing) {
    const idx = profiles.findIndex((p) => p.id === existing.id);
    profiles[idx] = entry;
  } else {
    profiles.push(entry);
  }
  const merged = { ...cur, sharedProfiles: profiles };
  writeJson(settingsFile(), merged);
  siteSettingsCache = merged;
  return getAdminSharedConfig();
}

function deleteAdminSharedProfile(profileId) {
  const pid = safeId(profileId);
  if (!pid) return getAdminSharedConfig();
  const cur = getSiteSettings();
  const profiles = (cur.sharedProfiles || []).filter((p) => p.id !== pid);
  const merged = { ...cur, sharedProfiles: profiles };
  writeJson(settingsFile(), merged);
  siteSettingsCache = merged;

  // 从所有用户的共享方案列表中移除已删除的方案，防止回退到管理员私人 Key
  const users = loadUsers();
  let changed = false;
  for (const u of users) {
    const ids = getUserSharedProfileIds(u);
    if (ids.includes(pid) || u.sharedAIProfileId === pid) {
      const next = ids.filter((x) => x !== pid);
      u.sharedProfileIds = next;
      u.allowSharedAI = next.length > 0;
      u.sharedAIProfileId = next[0] || '';
      changed = true;
    }
  }
  if (changed) saveUsers(users);
  return getAdminSharedConfig();
}

function resolveAdminTestAI(body = {}) {
  const site = getSiteSettings();
  const pid = String(body.profileId || '').trim();
  if (pid === 'site') return { ai: { ...site.ai } };
  const existing = pid ? (site.sharedProfiles || []).find((p) => p.id === pid) : null;
  const patch = body.ai || body;
  const rawKey = String(patch.apiKey || '').trim();
  const apiKey = rawKey && rawKey !== '***' && !rawKey.includes('••••')
    ? rawKey
    : (existing ? existing.apiKey : '');
  return {
    ai: {
      baseURL: String(patch.baseURL || (existing && existing.baseURL) || '').trim(),
      apiKey,
      model: String(patch.model || (existing && existing.model) || '').trim(),
      temperature: Number(patch.temperature ?? (existing && existing.temperature) ?? 0.9),
      maxTokens: Number(patch.maxTokens || (existing && existing.maxTokens) || 32768),
      stream: patch.stream !== undefined ? patch.stream !== false : (existing ? existing.stream !== false : true),
    },
  };
}

function getSettings(user) {
  const site = getSiteSettings();
  if (!user || user.role === 'admin') return site;
  if (userSettingsCache.has(user.id)) return userSettingsCache.get(user.id);
  const f = userSettingsFile(user.id);
  const raw = f ? readJson(f, null) : null;
  const d = defaultSettings();
  const merged = raw
    ? {
        ...d,
        ...raw,
        ai: { ...d.ai, ...(raw.ai || {}), allowGuestUse: false },
        aiProfiles: Array.isArray(raw.aiProfiles) ? raw.aiProfiles : [],
        activeAiKey: String(raw.activeAiKey || ''),
        display: { ...d.display, ...(raw.display || {}) },
      }
    : { ...d, ai: { ...d.ai, mode: 'api', apiKey: '', allowGuestUse: false }, aiProfiles: [], activeAiKey: '' };
  merged.aiProfiles = ensurePersonalProfilesObj(merged);
  if (!merged.activeAiKey && merged.aiProfiles.some((p) => p.apiKey && p.baseURL)) {
    const firstReady = merged.aiProfiles.find((p) => p.apiKey && p.baseURL);
    merged.activeAiKey = `personal:${firstReady.id}`;
  }
  userSettingsCache.set(user.id, merged);
  return merged;
}

// 个人多 API 方案管理（所有登录用户包括站长均可用）
function persistUserOrAdminSettings(user, merged) {
  if (!user || user.role === 'admin') {
    writeJson(settingsFile(), merged);
    siteSettingsCache = merged;
    return merged;
  }
  const f = userSettingsFile(user.id);
  if (f) writeJson(f, merged);
  userSettingsCache.set(user.id, merged);
  return merged;
}

function getAvailableModelsForUser(user) {
  if (!user) return { activeAiKey: '', models: [] };
  const userSet = getSettings(user);
  const site = getSiteSettings();
  const models = [];

  for (const p of userSet.aiProfiles || []) {
    if (!p || !p.apiKey || !p.baseURL) continue;
    models.push({
      key: `personal:${p.id}`,
      source: 'personal',
      label: p.name || p.model || '个人方案',
      model: p.model || '',
      entityMode: p.entityMode || 'eco',
      historyTurns: Number(p.historyTurns ?? 2),
    });
  }

  if (user.role === 'admin') {
    for (const sp of site.sharedProfiles || []) {
      if (!sp || !sp.apiKey || !sp.baseURL) continue;
      models.push({
        key: `shared:${sp.id}`,
        source: 'shared',
        label: `共享池 · ${sp.name || sp.model}`,
        model: sp.model || '',
        entityMode: sp.entityMode || 'eco',
        historyTurns: Number(sp.historyTurns ?? 2),
      });
    }
  } else {
    for (const s of getSharedAIsForUser(user)) {
      models.push({
        key: s.key,
        source: 'shared',
        label: `共享 · ${s.label}`,
        model: s.ai.model || '',
        entityMode: s.ai.entityMode || 'eco',
        historyTurns: Number(s.ai.historyTurns ?? 2),
      });
    }
  }

  let active = userSet.activeAiKey || '';
  if (!models.some((m) => m.key === active)) {
    active = models[0] ? models[0].key : '';
  }
  return { activeAiKey: active, models };
}

function saveUserPersonalProfile(user, data = {}) {
  const cur = getSettings(user);
  const profiles = (cur.aiProfiles || []).map((p) => ({ ...p }));
  const pid = safeId(data.id) || '';
  const name = String(data.name || '').trim().slice(0, 40) || String(data.model || '').trim() || '我的 API';
  const baseURL = String(data.baseURL || '').trim();
  const model = String(data.model || '').trim();
  if (!baseURL) throw new Error('请填写接口地址 baseURL');

  const existing = pid ? profiles.find((p) => p.id === pid) : null;
  let apiKey = existing ? existing.apiKey : '';
  const rawKey = String(data.apiKey || '').trim();
  if (rawKey && rawKey !== '***' && !rawKey.includes('••••')) {
    apiKey = rawKey;
  }

  const validMode = ['eco', 'lite', 'full'].includes(data.entityMode) ? data.entityMode : 'eco';
  const entry = {
    id: existing ? existing.id : id(),
    name,
    baseURL,
    apiKey,
    model,
    temperature: Number(data.temperature ?? 0.9),
    maxTokens: Math.max(512, Number(data.maxTokens || 8192)),
    historyTurns: Math.max(0, Number(data.historyTurns ?? 2)),
    entityMode: validMode,
    lowThinking: data.lowThinking !== false,
    stream: data.stream !== false,
  };

  if (existing) {
    const idx = profiles.findIndex((p) => p.id === existing.id);
    profiles[idx] = entry;
  } else {
    profiles.push(entry);
  }

  const merged = { ...cur, aiProfiles: profiles };
  if (data.setActive || !merged.activeAiKey || merged.activeAiKey === `personal:${entry.id}`) {
    merged.activeAiKey = `personal:${entry.id}`;
    merged.ai = { ...cur.ai, ...entry, mode: 'api' };
  }
  return persistUserOrAdminSettings(user, merged);
}

function deleteUserPersonalProfile(user, profileId) {
  const pid = safeId(profileId);
  const cur = getSettings(user);
  const profiles = (cur.aiProfiles || []).filter((p) => p.id !== pid);
  const merged = { ...cur, aiProfiles: profiles };
  if (merged.activeAiKey === `personal:${pid}`) {
    const firstReady = profiles.find((p) => p.apiKey && p.baseURL) || profiles[0];
    merged.activeAiKey = firstReady ? `personal:${firstReady.id}` : '';
    if (firstReady) {
      merged.ai = { ...cur.ai, ...firstReady, mode: 'api' };
    } else {
      merged.ai = { ...cur.ai, apiKey: '', model: '', baseURL: '' };
    }
  }
  return persistUserOrAdminSettings(user, merged);
}

function selectUserActiveModel(user, key) {
  const { models } = getAvailableModelsForUser(user);
  const hit = models.find((m) => m.key === key);
  if (!hit) throw new Error('无权选择或不存在该 API 方案');
  const cur = getSettings(user);
  const merged = { ...cur, activeAiKey: hit.key };
  if (hit.source === 'personal') {
    const pid = hit.key.slice('personal:'.length);
    const prof = (cur.aiProfiles || []).find((p) => p.id === pid);
    if (prof) merged.ai = { ...cur.ai, ...prof, mode: 'api' };
  }
  return persistUserOrAdminSettings(user, merged);
}

function resolveUserTestAI(user, body = {}) {
  const cur = getSettings(user);
  const pid = safeId(body.profileId) || '';
  const existing = pid ? (cur.aiProfiles || []).find((p) => p.id === pid) : null;
  const patch = body.ai || body;
  const rawKey = String(patch.apiKey || '').trim();
  const apiKey = rawKey && rawKey !== '***' && !rawKey.includes('••••')
    ? rawKey
    : (existing ? existing.apiKey : (cur.ai && cur.ai.apiKey) || '');
  return {
    ai: {
      baseURL: String(patch.baseURL || (existing && existing.baseURL) || (cur.ai && cur.ai.baseURL) || '').trim(),
      apiKey,
      model: String(patch.model || (existing && existing.model) || (cur.ai && cur.ai.model) || '').trim(),
      temperature: Number(patch.temperature ?? (existing && existing.temperature) ?? 0.9),
      maxTokens: Number(patch.maxTokens || (existing && existing.maxTokens) || 8192),
      lowThinking: patch.lowThinking !== undefined ? patch.lowThinking !== false : (existing ? existing.lowThinking !== false : true),
      stream: patch.stream !== undefined ? patch.stream !== false : (existing ? existing.stream !== false : true),
    },
  };
}

// 实际执行推演时解析生效的 AI 配置：支持显式指定个人方案(personal:id)或管理员授权的共享方案(shared:id)
function clampMode(userMode, capMode) {
  const rank = { eco: 0, lite: 1, full: 2 };
  const cap = capMode || 'eco';
  const req = userMode || cap;
  return (rank[req] ?? 1) <= (rank[cap] ?? 1) ? req : cap;
}

function wrapSharedEffective(userSet, site, sharedObj) {
  const pAi = sharedObj.ai;
  const capHist = Number(pAi.historyTurns || 2);
  const uHist = Number(userSet.ai.historyTurns ?? capHist);
  const effectiveHistory = capHist > 0 ? (uHist > 0 ? Math.min(uHist, capHist) : capHist) : uHist;
  const capTokens = Number(pAi.maxTokens || 8192);
  const uTokens = Number(userSet.ai.maxTokens || capTokens);
  return {
    ...userSet,
    _isSharedAI: true,
    _dailyTurnLimit: Number(pAi.dailyTurnLimit || 0),
    _resolvedKey: sharedObj.key,
    ai: {
      ...site.ai,
      ...pAi,
      historyTurns: effectiveHistory,
      entityMode: clampMode(userSet.ai.entityMode, pAi.entityMode || 'eco'),
      maxTokens: Math.min(capTokens, uTokens),
      lowThinking: pAi.lowThinking !== false,
    },
  };
}

function getEffectiveAISettings(user, requestedKey = '') {
  const userSet = getSettings(user);
  const site = getSiteSettings();
  const key = String(requestedKey || userSet.activeAiKey || '').trim();

  if (key.startsWith('personal:')) {
    const pid = key.slice('personal:'.length);
    const prof = (userSet.aiProfiles || []).find((p) => p.id === pid);
    if (prof && prof.apiKey && prof.baseURL) {
      return { ...userSet, _resolvedKey: key, ai: { ...userSet.ai, ...prof } };
    }
  }

  if (key.startsWith('shared:')) {
    const sid = key.slice('shared:'.length);
    if (user && user.role === 'admin') {
      const sp = (site.sharedProfiles || []).find((p) => p.id === sid);
      if (sp && sp.apiKey && sp.baseURL) {
        return { ...userSet, _resolvedKey: key, ai: { ...site.ai, ...sp } };
      }
    } else if (user) {
      const hit = getSharedAIsForUser(user).find((s) => s.profileId === sid);
      if (hit) return wrapSharedEffective(userSet, site, hit);
    }
  }

  // 自动回退：先看是否有可用的个人方案，再看是否有可用的授权共享方案
  const firstPersonal = (userSet.aiProfiles || []).find((p) => p.apiKey && p.baseURL);
  if (firstPersonal) {
    return { ...userSet, _resolvedKey: `personal:${firstPersonal.id}`, ai: { ...userSet.ai, ...firstPersonal } };
  }
  if (userSet.ai && userSet.ai.apiKey && userSet.ai.baseURL) {
    return userSet;
  }
  const shared = getSharedAIForUser(user);
  if (shared) return wrapSharedEffective(userSet, site, shared);
  return userSet;
}

// 管理员统计全站用户注册与游玩信息（严格不包含任何用户的 API Key / 接口配置）
function getAdminOverview() {
  const users = loadUsers();
  const scripts = listScripts();
  const scriptById = new Map(scripts.map((s) => [s.id, s]));

  let totalActiveWorldlines = 0;
  let totalSnapshots = 0;
  let totalPlayedTurns = 0;

  const userRows = users.map((u) => {
    const createdScripts = scripts
      .filter((s) => (s.ownerId ? s.ownerId === u.id : u.role === 'admin'))
      .map((s) => ({
        id: s.id,
        name: s.name,
        isPublic: s.isPublic,
        plays: s.plays,
        createdAt: s.createdAt,
      }));

    // 确保管理员能统计到尚未迁移的遗留存档
    if (u.role === 'admin') {
      for (const s of scripts) savesDir(s.id, u);
    }

    const userSaveRoot = path.join(DIRS.saves, u.id);
    const playedScripts = [];
    let userTurns = 0;
    let userSnapshots = 0;
    let lastActiveAt = u.createdAt || 0;

    if (fs.existsSync(userSaveRoot)) {
      for (const entry of fs.readdirSync(userSaveRoot, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue;
        const sid = entry.name;
        const dir = path.join(userSaveRoot, sid);
        const active = readJson(path.join(dir, 'active.json'), null);
        const snapFiles = fs.readdirSync(dir).filter((f) => /^save-.*\.json$/.test(f));
        let turnCount = 0;
        let updatedAt = 0;
        let worldlineId = '';
        let worldlineName = '';
        let diceEnabled = true;

        if (active) {
          totalActiveWorldlines++;
          worldlineId = active.worldlineId || '';
          worldlineName = active.state?.worldline?.name || '';
          diceEnabled = active.options?.diceEnabled !== false;
          updatedAt = active.updatedAt || active.createdAt || 0;
          turnCount = (active.turns || []).filter(
            (t) => t.role === 'user' && !t.isSystem && !String(t.content || '').startsWith('（系统指令）')
          ).length;
        }
        for (const sf of snapFiles) {
          const snap = readJson(path.join(dir, sf), null);
          if (snap && (snap.updatedAt || snap.savedAt || 0) > updatedAt) {
            updatedAt = snap.updatedAt || snap.savedAt || updatedAt;
          }
        }
        if (updatedAt > lastActiveAt) lastActiveAt = updatedAt;
        userTurns += turnCount;
        userSnapshots += snapFiles.length;
        totalPlayedTurns += turnCount;
        totalSnapshots += snapFiles.length;

        const meta = scriptById.get(sid);
        if (active || snapFiles.length > 0) {
          playedScripts.push({
            scriptId: sid,
            scriptName: meta ? meta.name : '（已删除剧本）',
            worldlineId,
            worldlineName,
            turnCount,
            snapshotCount: snapFiles.length,
            diceEnabled,
            updatedAt,
          });
        }
      }
    }

    playedScripts.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));

    const assignedIds = getUserSharedProfileIds(u);
    const sharedList = u.role === 'admin' ? [] : getSharedAIsForUser(u);
    const sharedLabels = u.role === 'admin'
      ? ['仅自用个人方案']
      : sharedList.map((s) => s.label);

    const usageRec = getUserUsage(u.id);
    return {
      id: u.id,
      username: u.username,
      displayName: u.displayName || u.username,
      role: u.role || 'user',
      allowSharedAI: !!u.allowSharedAI,
      sharedProfileIds: assignedIds,
      sharedAIProfileId: assignedIds[0] || 'none',
      sharedAILabel: sharedLabels.join('、') || '未开启',
      sharedAIReady: u.role === 'admin' ? Boolean(getSiteSettings().ai.apiKey && getSiteSettings().ai.baseURL) : sharedList.length > 0,
      todayTurns: usageRec.todayTurns || 0,
      todayTokens: usageRec.todayTokens || 0,
      totalTokens: usageRec.totalTokens || 0,
      lastTurnTokens: usageRec.lastTurnTokens || 0,
      createdAt: u.createdAt,
      lastActiveAt,
      createdScriptCount: createdScripts.length,
      playedScriptCount: playedScripts.length,
      totalTurns: userTurns,
      totalSnapshots: userSnapshots,
      createdScripts,
      playedScripts,
    };
  });

  userRows.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

  return {
    summary: {
      userCount: users.length,
      scriptCount: scripts.length,
      publicScriptCount: scripts.filter((s) => s.isPublic !== false).length,
      privateScriptCount: scripts.filter((s) => s.isPublic === false).length,
      totalActiveWorldlines,
      totalSnapshots,
      totalPlayedTurns,
    },
    sharedConfig: getAdminSharedConfig(),
    users: userRows,
    scripts: scripts.map((s) => ({
      id: s.id,
      name: s.name,
      author: s.author,
      category: s.category,
      isPublic: s.isPublic !== false,
      plays: s.plays || 0,
      entityCount: s.entityCount,
      lexiconCount: s.lexiconCount,
      plotPointCount: s.plotPointCount,
      updatedAt: s.updatedAt,
    })),
  };
}

function saveSettings(patch, user) {
  if (!user || user.role === 'admin') {
    const cur = getSiteSettings();
    const merged = {
      ...cur,
      ...patch,
      ai: { ...cur.ai, ...(patch.ai || {}) },
      display: { ...cur.display, ...(patch.display || {}) },
    };
    if (patch.ai) {
      const profiles = (cur.aiProfiles || []).map((p) => ({ ...p }));
      const activeId = (merged.activeAiKey || '').startsWith('personal:')
        ? merged.activeAiKey.slice('personal:'.length)
        : (profiles[0]?.id || 'default');
      const idx = profiles.findIndex((p) => p.id === activeId);
      const updatedProf = {
        id: activeId,
        name: (idx >= 0 && profiles[idx].name) || (merged.ai.model ? `方案 1 (${merged.ai.model})` : '我的默认方案'),
        ...merged.ai,
      };
      if (idx >= 0) profiles[idx] = updatedProf;
      else if (merged.ai.apiKey || merged.ai.baseURL) profiles.push(updatedProf);
      merged.aiProfiles = profiles;
      if (!merged.activeAiKey && updatedProf.apiKey && updatedProf.baseURL) {
        merged.activeAiKey = `personal:${updatedProf.id}`;
      }
    }
    writeJson(settingsFile(), merged);
    siteSettingsCache = merged;
    return merged;
  }
  const cur = getSettings(user);
  const safeAiPatch = { ...(patch.ai || {}) };
  delete safeAiPatch.allowGuestUse;
  const merged = {
    ...cur,
    ...patch,
    ai: { ...cur.ai, ...safeAiPatch },
    display: { ...cur.display, ...(patch.display || {}) },
  };
  if (patch.ai) {
    const profiles = (cur.aiProfiles || []).map((p) => ({ ...p }));
    const activeId = (merged.activeAiKey || '').startsWith('personal:')
      ? merged.activeAiKey.slice('personal:'.length)
      : (profiles[0]?.id || 'default');
    const idx = profiles.findIndex((p) => p.id === activeId);
    const updatedProf = {
      id: activeId,
      name: (idx >= 0 && profiles[idx].name) || (merged.ai.model ? `方案 1 (${merged.ai.model})` : '我的默认方案'),
      ...merged.ai,
    };
    if (idx >= 0) profiles[idx] = updatedProf;
    else if (merged.ai.apiKey || merged.ai.baseURL) profiles.push(updatedProf);
    merged.aiProfiles = profiles;
    if (!merged.activeAiKey && updatedProf.apiKey && updatedProf.baseURL) {
      merged.activeAiKey = `personal:${updatedProf.id}`;
    }
  }
  const f = userSettingsFile(user.id);
  if (f) writeJson(f, merged);
  userSettingsCache.set(user.id, merged);
  return merged;
}

module.exports = {
  DATA_DIR,
  DIRS,
  id,
  maskApiKey,
  listUsers,
  getUserById,
  getUserByUsername,
  createUser,
  setUserSharedAI,
  getUserSharedProfileIds,
  removeCoverFile,
  listScripts,
  getScript,
  saveScript,
  deleteScript,
  summary,
  listSaves,
  getActiveSave,
  writeActiveSave,
  saveWorldlineSnapshot,
  readSavedSave,
  deleteSavedSave,
  getSiteSettings,
  getSettings,
  getEffectiveAISettings,
  getSharedAIForUser,
  getSharedAIsForUser,
  getUserSharedAssignment,
  getAvailableModelsForUser,
  saveUserPersonalProfile,
  deleteUserPersonalProfile,
  selectUserActiveModel,
  resolveUserTestAI,
  getAdminSharedConfig,
  saveAdminSharedProfile,
  deleteAdminSharedProfile,
  resolveAdminTestAI,
  getUserUsage,
  recordUserUsage,
  checkSharedQuota,
  saveSettings,
  getAdminOverview,
};
