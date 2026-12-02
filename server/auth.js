// 用户认证与会话管理（零外部依赖，基于 Node crypto scrypt + HMAC-SHA256 Cookie）
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const store = require('./store');

const COOKIE_NAME = 'wanglanhua_session';
const SESSION_TTL_MS = 30 * 24 * 3600 * 1000; // 30 天

function getSessionSecret() {
  const envSecret = process.env.SESSION_SECRET;
  if (envSecret && envSecret.length >= 16) return envSecret;
  const file = path.join(store.DATA_DIR, '.session_secret');
  try {
    const existing = fs.readFileSync(file, 'utf-8').trim();
    if (existing.length >= 32) return existing;
  } catch (e) {}
  const secret = crypto.randomBytes(32).toString('hex');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, secret, { encoding: 'utf-8', mode: 0o600 });
  return secret;
}

const SECRET = getSessionSecret();

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(password, stored) {
  const parts = String(stored || '').split(':');
  if (parts.length !== 2) return false;
  const [salt, hashHex] = parts;
  const derived = crypto.scryptSync(String(password), salt, 64);
  const expected = Buffer.from(hashHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function signToken(payloadObj) {
  const payload = Buffer.from(JSON.stringify(payloadObj), 'utf-8').toString('base64url');
  const sig = crypto.createHmac('sha256', SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifyToken(token) {
  if (!token || typeof token !== 'string') return null;
  const dot = token.indexOf('.');
  if (dot <= 0) return null;
  const payload = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  const expected = crypto.createHmac('sha256', SECRET).update(payload).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const obj = JSON.parse(Buffer.from(payload, 'base64url').toString('utf-8'));
    if (!obj || !obj.uid || (obj.exp && Date.now() > obj.exp)) return null;
    return obj;
  } catch (e) {
    return null;
  }
}

function parseCookies(header) {
  const out = {};
  if (!header) return out;
  for (const part of String(header).split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    try {
      out[k] = decodeURIComponent(v);
    } catch (e) {
      out[k] = v;
    }
  }
  return out;
}

function setSessionCookie(req, res, user) {
  const token = signToken({ uid: user.id, exp: Date.now() + SESSION_TTL_MS });
  const isHttps = req.secure || String(req.headers['x-forwarded-proto'] || '').toLowerCase() === 'https';
  const parts = [
    `${COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`,
  ];
  if (isHttps) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

function clearSessionCookie(res) {
  res.setHeader('Set-Cookie', `${COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
}

function publicUser(u) {
  if (!u) return null;
  return {
    id: u.id,
    username: u.username,
    displayName: u.displayName || u.username,
    role: u.role || 'user',
    allowSharedAI: !!u.allowSharedAI,
    createdAt: u.createdAt,
  };
}

function attachUser(req, res, next) {
  const cookies = parseCookies(req.headers.cookie);
  const parsed = verifyToken(cookies[COOKIE_NAME]);
  if (parsed) {
    const user = store.getUserById(parsed.uid);
    if (user) req.user = user;
  }
  next();
}

function requireAuth(req, res, next) {
  if (!req.user) return res.status(401).json({ error: '请先登录后再操作' });
  next();
}

function requireAdmin(req, res, next) {
  if (!req.user) return res.status(401).json({ error: '请先登录后再操作' });
  if (req.user.role !== 'admin') return res.status(403).json({ error: '仅站点管理员可访问后台管理' });
  next();
}

function isScriptOwner(user, script) {
  if (!user || !script) return false;
  if (script.ownerId) return script.ownerId === user.id;
  // 历史导入的本地剧本（无 ownerId）：仅管理员可编辑/导出，普通玩家只能游玩
  return user.role === 'admin';
}

module.exports = {
  hashPassword,
  verifyPassword,
  setSessionCookie,
  clearSessionCookie,
  publicUser,
  attachUser,
  requireAuth,
  requireAdmin,
  isScriptOwner,
};
