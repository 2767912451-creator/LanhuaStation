// 兰花小站 (wanglanhua) Web 平台服务端
const express = require('express');
const path = require('path');
const fs = require('fs');
const os = require('os');
const store = require('./store');
const auth = require('./auth');
const privacy = require('./privacy');
const { importFromExcel, exportToExcel, generateCover } = require('./importer');
const { initState, rollDice, buildSystemPrompt, buildHistoryMessages, createHistoryRetriever, HISTORY_TOOLS, parseAIResponse, applyUpdates, allEntities } = require('./prompt');
const { streamChat, queryBalance } = require('./ai');

const app = express();
const PORT = process.env.PORT || 3210;

app.set('trust proxy', true);
app.use(express.json({ limit: '20mb' }));
app.use(auth.attachUser);

// ---------- 用户认证 ----------
app.get('/api/auth/me', (req, res) => {
  res.json({
    user: auth.publicUser(req.user),
    hasUsers: store.listUsers().length > 0,
  });
});

app.post('/api/auth/register', (req, res) => {
  const { username = '', password = '', displayName = '' } = req.body || {};
  const uname = String(username).trim();
  const pwd = String(password);
  if (!/^[\w\u4e00-\u9fa5-]{2,32}$/.test(uname)) {
    return res.status(400).json({ error: '用户名需为 2~32 位中英文、数字、下划线或连字符' });
  }
  if (pwd.length < 4 || pwd.length > 100) {
    return res.status(400).json({ error: '密码长度需在 4~100 位之间' });
  }
  if (store.getUserByUsername(uname)) {
    return res.status(409).json({ error: '该用户名已被注册' });
  }
  const user = store.createUser({
    username: uname,
    displayName: String(displayName || uname).trim().slice(0, 32) || uname,
    passwordHash: auth.hashPassword(pwd),
  });
  auth.setSessionCookie(req, res, user);
  res.json({ user: auth.publicUser(user) });
});

app.post('/api/auth/login', (req, res) => {
  const { username = '', password = '' } = req.body || {};
  const user = store.getUserByUsername(username);
  if (!user || !auth.verifyPassword(password, user.passwordHash)) {
    return res.status(401).json({ error: '用户名或密码错误' });
  }
  auth.setSessionCookie(req, res, user);
  res.json({ user: auth.publicUser(user) });
});

app.post('/api/auth/logout', (req, res) => {
  auth.clearSessionCookie(res);
  res.json({ ok: true });
});

// ---------- 剧本列表与权限 ----------
app.get('/api/scripts', (req, res) => {
  const all = store.listScripts();
  const visible = [];
  for (const s of all) {
    const owner = auth.isScriptOwner(req.user, s);
    if (!s.isPublic && !owner) continue;
    visible.push({
      ...s,
      isOwner: owner,
      canEdit: owner,
      canExport: owner,
    });
  }
  res.json(visible);
});

// 我的剧本（创作中心列表，仅展示当前登录用户拥有管理权的剧本）
app.get('/api/my/scripts', auth.requireAuth, (req, res) => {
  const mine = store
    .listScripts()
    .filter((s) => auth.isScriptOwner(req.user, s))
    .map((s) => ({ ...s, isOwner: true, canEdit: true, canExport: true }));
  res.json(mine);
});

app.get('/api/scripts/:id', (req, res) => {
  const s = store.getScript(req.params.id);
  if (!s) return res.status(404).json({ error: '剧本不存在' });
  const owner = auth.isScriptOwner(req.user, s);
  if (s.isPublic === false && !owner) {
    return res.status(403).json({ error: '该剧本为作者私密剧本，暂未公开' });
  }
  if (owner) {
    return res.json({ ...s, isPublic: s.isPublic !== false, isOwner: true, canEdit: true, canExport: true });
  }
  const save = req.user ? store.getActiveSave(s.id, req.user) : null;
  res.json(privacy.sanitizeScriptForPlayer(s, save));
});

// 编辑器专用：严格校验作者权限
app.get('/api/scripts/:id/full', auth.requireAuth, (req, res) => {
  const s = store.getScript(req.params.id);
  if (!s) return res.status(404).json({ error: '剧本不存在' });
  if (!auth.isScriptOwner(req.user, s)) {
    return res.status(403).json({ error: '无权查看他人剧本的详细设定' });
  }
  res.json({ ...s, isPublic: s.isPublic !== false, isOwner: true, canEdit: true, canExport: true });
});

// 新建剧本
app.post('/api/scripts', auth.requireAuth, (req, res) => {
  const { name, description = '', category = '脑洞', tags = [], mode = 'basic', isPublic = true } = req.body || {};
  if (!name) return res.status(400).json({ error: '剧本名称必填' });
  const script = {
    id: store.id(),
    name: String(name).trim(),
    author: req.user.displayName || req.user.username,
    ownerId: req.user.id,
    isPublic: isPublic !== false,
    description,
    category,
    tags: Array.isArray(tags) ? tags : String(tags).split(/[\s,，]+/).filter(Boolean),
    cover: '',
    plays: 0,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    version: {
      name: 'v1.0',
      description,
      startTime: '',
      worldBackground: '',
      diceDefault: true,
      dicePlayerToggle: true,
      fixedOpenDefault: true,
      fixedOpenPlayerToggle: true,
    },
    fixedOpenings: { description: '', options: [] },
    randomMechanics: [],
    randomRanges: [],
    entities: [],
    states: [],
    loopEvents: [],
    plotPoints: [],
    lexicon: [],
    presetActions: [],
  };
  if (mode === 'example') {
    script.version.startTime = '新历元年 08:00:00';
    script.version.worldBackground =
      '这是一座漂浮在云海之上的机械钟表城「艾瑟兰」。城中时间由中央钟塔驱动，普通市民按发条配额生活。\n\n' +
      '推演原则：\n1. 注重环境细节与人物微表情描写；\n2. 涉及搜查、潜行、交涉时遵循系统掷骰结果。';
    script.fixedOpenings = {
      description:
        '铜制齿轮的轻响把你从浅眠中唤醒。窗外正飘着细碎的铁灰雪，桌上摊开着一张没有署名的邀请函——「今晚子夜，钟塔底层见。」',
      options: [
        { option: '拆开火漆，仔细检查邀请函背面的暗记', consequence: '可能发现发件人线索或暗语' },
        { option: '推开木窗，观察街角是否有盯梢的人影', consequence: '确认周围安全状况' },
        { option: '收拾随身工具，立刻前往钟塔外围探路', consequence: '提前抵达现场，消耗时间' },
      ],
    };
    script.randomMechanics = [
      { name: '行动检定', note: '关键探索、交涉与危机应对', timing: '高风险行动时', diceCount: 1, diceFaces: 20, modifier: 0 },
    ];
    script.randomRanges = [
      { mechName: '行动检定', min: 1, max: 5, hit: '失利：遭遇意外阻碍或暴露踪迹' },
      { mechName: '行动检定', min: 6, max: 14, hit: '勉强成功：达成目的但付出代价' },
      { mechName: '行动检定', min: 15, max: 20, hit: '大成功：完美达成并获得额外线索' },
    ];
    script.entities = [
      { group: '玩家', name: '旅者', isPlayer: true, hidden: false, attrGroup: '基础状态', attrName: '所在位置', value: '下城区旅馆房间', rule: '位置变化时更新' },
      { group: '玩家', name: '旅者', isPlayer: true, hidden: false, attrGroup: '基础状态', attrName: '持有物品', value: '黄铜怀表、邀请函', rule: '物品增减时更新' },
      { group: '人物', name: '修表匠凯尔', isPlayer: false, hidden: false, attrGroup: '关系与状态', attrName: '态度', value: '谨慎中立', rule: '互动后更新' },
    ];
    script.states = [
      { title: '时间与事件账本', desc: '记录当前日期时间及关键线索变动。', expire: '', hidden: false },
    ];
    script.loopEvents = [
      { title: '钟塔报时', desc: '整点钟声响起，城内巡逻队换岗。', freqUnit: '小时', freqValue: 6, nextTrigger: '', expire: '' },
    ];
    script.plotPoints = [
      { title: '子夜钟塔密会', desc: '在子夜前查明邀请函来源并前往钟塔底层。', triggerTime: '新历元年 24:00', status: '未触发' },
    ];
    script.lexicon = [
      { title: '艾瑟兰钟塔', desc: '驱动全城时间流速与齿轮机关的核心高塔。', visible: true, order: 1, image: '' },
      { title: '逆时发条', desc: '传说中可以拨回一小段时光的禁忌零件。', visible: false, order: 2, image: '' },
    ];
    script.presetActions = [
      { name: '观察四周', content: '放慢呼吸，仔细观察周围环境与人群动向。', note: '通用侦察', type: '探索' },
    ];
  }
  generateCover(script, store.DIRS.uploads);
  store.saveScript(script);
  res.json({ ...script, isOwner: true, canEdit: true, canExport: true });
});

app.put('/api/scripts/:id', auth.requireAuth, (req, res) => {
  const existing = store.getScript(req.params.id);
  if (!existing) return res.status(404).json({ error: '剧本不存在' });
  if (!auth.isScriptOwner(req.user, existing)) {
    return res.status(403).json({ error: '无权修改他人剧本' });
  }
  const body = { ...(req.body || {}) };
  delete body.id;
  delete body.ownerId;
  delete body.isOwner;
  delete body.canEdit;
  delete body.canExport;
  const script = { ...existing, ...body, id: existing.id, ownerId: existing.ownerId || req.user.id, updatedAt: Date.now() };
  store.saveScript(script);
  res.json({ ...store.summary(script), isOwner: true, canEdit: true, canExport: true });
});

app.delete('/api/scripts/:id', auth.requireAuth, (req, res) => {
  const existing = store.getScript(req.params.id);
  if (!existing) return res.status(404).json({ error: '剧本不存在' });
  if (!auth.isScriptOwner(req.user, existing)) {
    return res.status(403).json({ error: '无权删除他人剧本' });
  }
  store.deleteScript(req.params.id);
  res.json({ ok: true });
});

// Excel 导入（raw body 上传 xlsx）
app.post('/api/scripts/import-xlsx', auth.requireAuth, express.raw({ type: () => true, limit: '30mb' }), (req, res) => {
  let tmp = null;
  try {
    if (!req.body || !req.body.length) return res.status(400).json({ error: '没有收到文件内容' });
    const name = req.query.name ? String(req.query.name) : undefined;
    tmp = path.join(store.DIRS.uploads, `tmp-${Date.now()}.xlsx`);
    fs.writeFileSync(tmp, req.body);
    const script = importFromExcel(tmp, name);
    fs.rmSync(tmp, { force: true });
    tmp = null;
    if (!script.name) return res.status(400).json({ error: '解析失败：文件名或内容为空' });
    script.ownerId = req.user.id;
    script.author = req.user.displayName || req.user.username;
    script.isPublic = true;
    generateCover(script, store.DIRS.uploads);
    store.saveScript(script);
    res.json({
      ...store.summary(script),
      isOwner: true,
      canEdit: true,
      canExport: true,
      entityCount: script.entities.length,
      lexiconCount: script.lexicon.length,
      plotPointCount: script.plotPoints.length,
    });
  } catch (e) {
    if (tmp) fs.rmSync(tmp, { force: true });
    res.status(500).json({ error: '导入失败：' + e.message });
  }
});

// Excel 导出（仅剧本所有者可导出）
app.get('/api/scripts/:id/export-xlsx', auth.requireAuth, (req, res) => {
  const s = store.getScript(req.params.id);
  if (!s) return res.status(404).json({ error: '剧本不存在' });
  if (!auth.isScriptOwner(req.user, s)) {
    return res.status(403).json({ error: '他人上传的剧本不可导出' });
  }
  const buf = exportToExcel(s);
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(s.name + '.xlsx')}`);
  res.send(buf);
});

function detectImageExt(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return '';
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'png';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.subarray(0, 4).toString('ascii') === 'GIF8') return 'gif';
  if (buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') return 'webp';
  return '';
}

// 上传剧本本地封面图片（仅作者本人，支持 PNG/JPG/WebP/GIF，最大 5MB）
app.post('/api/scripts/:id/cover', auth.requireAuth, express.raw({ type: () => true, limit: '5mb' }), (req, res) => {
  const existing = store.getScript(req.params.id);
  if (!existing) return res.status(404).json({ error: '剧本不存在' });
  if (!auth.isScriptOwner(req.user, existing)) {
    return res.status(403).json({ error: '无权修改他人剧本封面' });
  }
  const buf = req.body;
  if (!Buffer.isBuffer(buf) || !buf.length) return res.status(400).json({ error: '没有收到图片文件' });
  const ext = detectImageExt(buf);
  if (!ext) return res.status(400).json({ error: '仅支持 PNG / JPG / WebP / GIF 格式图片' });

  const oldCover = existing.cover;
  const filename = `cover-${existing.id}-${Date.now()}.${ext}`;
  fs.writeFileSync(path.join(store.DIRS.uploads, filename), buf);
  existing.cover = '/uploads/' + filename;
  store.saveScript(existing);
  if (oldCover && oldCover !== existing.cover) store.removeCoverFile(oldCover);
  res.json({ cover: existing.cover });
});

// 恢复默认生成的 SVG 封面
app.post('/api/scripts/:id/cover/reset', auth.requireAuth, (req, res) => {
  const existing = store.getScript(req.params.id);
  if (!existing) return res.status(404).json({ error: '剧本不存在' });
  if (!auth.isScriptOwner(req.user, existing)) {
    return res.status(403).json({ error: '无权修改他人剧本封面' });
  }
  const oldCover = existing.cover;
  generateCover(existing, store.DIRS.uploads);
  store.saveScript(existing);
  if (oldCover && oldCover !== existing.cover) store.removeCoverFile(oldCover);
  res.json({ cover: existing.cover });
});

// ---------- 世界线（游玩，按用户隔离存档） ----------
function loadScriptAndActive(scriptId, user) {
  const script = store.getScript(scriptId);
  const save = user ? store.getActiveSave(scriptId, user) : null;
  return { script, save };
}

function checkPlayPermission(req, res, script) {
  if (!script) {
    res.status(404).json({ error: '剧本不存在' });
    return { ok: false, owner: false };
  }
  const owner = auth.isScriptOwner(req.user, script);
  if (script.isPublic === false && !owner) {
    res.status(403).json({ error: '该剧本为私密剧本，无权游玩' });
    return { ok: false, owner: false };
  }
  return { ok: true, owner };
}

// 世界线规则设定（新世界线弹窗）
app.post('/api/scripts/:id/worldlines', auth.requireAuth, (req, res) => {
  const script = store.getScript(req.params.id);
  const perm = checkPlayPermission(req, res, script);
  if (!perm.ok) return;
  const owner = perm.owner;

  const { diceEnabled = script.version?.diceDefault !== false, firstTurnSource = 'preset' } = req.body || {};
  const state = initState(script);
  const newSave = {
    id: store.id(),
    scriptId: script.id,
    name: '当前世界线',
    worldlineId: state.worldlineId,
    options: { diceEnabled: !!diceEnabled, firstTurnSource },
    createdAt: Date.now(),
    updatedAt: Date.now(),
    turns: [],
    state,
  };
  let needGenerate = false;
  if (firstTurnSource === 'preset' && script.fixedOpenings && script.fixedOpenings.description) {
    newSave.turns.push({
      role: 'assistant',
      content: script.fixedOpenings.description,
      source: 'preset',
      options: (script.fixedOpenings.options || []).map((o) => o.option),
      choicesConsequences: (script.fixedOpenings.options || []).map((o) => o.consequence),
      ts: Date.now(),
      stateAfter: structuredClone(state),
    });
  } else {
    needGenerate = true;
  }
  script.plays = (script.plays || 0) + 1;
  store.saveScript(script);
  store.writeActiveSave(script.id, newSave, req.user);
  res.json({ needGenerate, save: privacy.sanitizeSaveForClient(script, newSave, owner) });
});

// 防止同一用户在同一剧本上并发推演导致存档串线/互相覆盖
const activeTurnLocks = new Set();

// SSE 回合推演
app.post('/api/scripts/:id/turn', auth.requireAuth, express.json({ limit: '2mb' }), async (req, res) => {
  const lockKey = `${req.user.id}:${req.params.id}`;
  if (activeTurnLocks.has(lockKey)) {
    return res.status(409).json({ error: '当前世界线正在推演中，请等待本回合完成后再提交。', code: 'TURN_IN_PROGRESS' });
  }

  const { script, save: loadedSave } = loadScriptAndActive(req.params.id, req.user);
  const perm = checkPlayPermission(req, res, script);
  if (!perm.ok) return;
  const owner = perm.owner;
  if (!loadedSave) return res.status(400).json({ error: '没有进行中的世界线' });

  // 在内存副本上推演，确认生成成功后才回写存档；支持安全重推（失败时不破坏原回合）
  const save = structuredClone(loadedSave);
  let action = String(req.body.action || '').trim();
  let isSystem = Boolean(req.body.isSystem);
  const isRegenerate = Boolean(req.body.regenerate);

  if (isRegenerate) {
    if (save.turns.length < 2 || save.turns[save.turns.length - 1].role !== 'assistant' || save.turns[save.turns.length - 2].role !== 'user') {
      return res.status(400).json({ error: '没有可重新推演的回合' });
    }
    const lastUserTurn = save.turns[save.turns.length - 2];
    action = String(lastUserTurn.content || '').trim();
    isSystem = Boolean(lastUserTurn.isSystem || action.startsWith('（系统指令）'));
    save.turns.splice(-2, 2);
    if (save.turns.length >= 1 && save.turns[save.turns.length - 1].stateAfter) {
      save.state = structuredClone(save.turns[save.turns.length - 1].stateAfter);
    } else {
      save.state = initState(script);
    }
  } else {
    if (!action) return res.status(400).json({ error: '行动内容不能为空' });
    if (save.turns.length === 0 && action.startsWith('（系统指令）')) isSystem = true;
  }

  const settings = store.getEffectiveAISettings(req.user, req.body.aiProfileKey);
  if (!settings.ai || !settings.ai.apiKey || !settings.ai.baseURL) {
    return res.status(400).json({
      error: '尚未配置 AI 接口与 API Key，请前往右上角「设置」填写你自己的 API 后再开始推演。',
      code: 'NO_API_CONFIG',
    });
  }
  const quota = store.checkSharedQuota(req.user, settings);
  if (!quota.ok) {
    return res.status(429).json({ error: quota.msg, code: 'SHARED_QUOTA_EXCEEDED' });
  }
  const opts = {
    diceEnabled: save.options.diceEnabled,
    fixedOpenEnabled: save.options.firstTurnSource === 'preset',
    entityMode: settings.ai.entityMode || 'eco',
  };
  const dice = rollDice(script, opts.diceEnabled);

  activeTurnLocks.add(lockKey);
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();
  const send = (obj) => {
    if (!res.writableEnded) res.write(`data: ${JSON.stringify(obj)}\n\n`);
  };
  send({ type: 'dice', dice });

  // 每 15s 发送 SSE 注释心跳，防止思考型模型耗时较长时被反向代理掐断连接
  const keepalive = setInterval(() => {
    if (!res.writableEnded) res.write(': keepalive\n\n');
  }, 15000);

  const ac = new AbortController();
  const cleanupTurn = () => {
    clearInterval(keepalive);
    activeTurnLocks.delete(lockKey);
  };
  res.on('close', () => {
    cleanupTurn();
    if (!res.writableEnded) ac.abort();
  });

  try {
    const lastAssist = save.turns.slice(-2).map((t) => String(t.content || '').slice(0, 800)).join('\n');
    const ledgerHints = Object.values(save.state.ledgers || {}).filter(Boolean).join('\n');
    const historyTurns = Number(settings.ai.historyTurns ?? 3);
    const retriever = historyTurns > 0 ? createHistoryRetriever(save.turns, historyTurns) : null;
    const systemPrompt = buildSystemPrompt(script, save.state, dice, {
      ...opts,
      historyTurns,
      olderPairs: retriever ? retriever.olderPairs : [],
      activeHintsText: action + '\n' + lastAssist + '\n' + ledgerHints,
    });
    const recent = buildHistoryMessages(script.name, save.turns, historyTurns, opts.entityMode, save.state.turnRecaps, Boolean(retriever && retriever.hasOlder));
    const reminder =
      `\n\n（系统提醒：当前剧本为《${script.name}》，请务必严格遵守世界背景中的人称视角、字数要求与全部协议；` +
      (retriever && retriever.hasOlder ? '若涉及3回合之前的细节可调用 search_history/get_turns 工具检索；' : '') +
      '请用简体中文输出，并在末尾 ```json 块中逐字匹配实体与账本名称同步全部变更与一句 recap。）';
    const messages = [
      { role: 'system', content: systemPrompt },
      ...recent,
      { role: 'user', content: action + reminder },
    ];

    let full = '';
    let apiUsage = null;
    try {
      full = await streamChat({
        settings,
        messages,
        tools: retriever && retriever.hasOlder ? HISTORY_TOOLS : null,
        onToolCall: retriever ? (name, args) => retriever.runTool(name, args) : null,
        onStatus: (text) => send({ type: 'status', text }),
        onResetStream: () => send({ type: 'reset' }),
        onToolsUnsupported: () => {
          const fb = retriever ? retriever.recallFallback(action) : '';
          return fb ? `（模型接口不支持工具调用，系统已自动为你召回相关更早回合供参考）\n${fb}` : '';
        },
        onDelta: (piece) => send({ type: 'delta', text: piece }),
        onUsage: (u) => { apiUsage = u; },
        signal: ac.signal,
      });
    } catch (e) {
      if (ac.signal.aborted) return;
      send({ type: 'error', message: String(e.message || e) });
      res.end();
      return;
    }
    if (ac.signal.aborted) return;

    const { narrative, updates } = parseAIResponse(full);
    if (!String(narrative || '').trim()) {
      send({ type: 'error', message: 'AI 未生成有效剧情正文（可能模型返回为空或仅输出思考内容），请点击重试或切换模型。' });
      res.end();
      return;
    }

    // 防止推演期间用户新开/读取了另一条世界线导致串存档
    const latestActive = store.getActiveSave(script.id, req.user);
    if (latestActive && latestActive.worldlineId !== save.worldlineId) {
      send({ type: 'error', message: '检测到世界线已切换，本次旧推演结果已丢弃以防串设定。' });
      res.end();
      return;
    }

    const totalInputChars = messages.reduce((a, m) => a + String(m.content || '').length, 0);
    const estimatedTokens = Math.round((totalInputChars + full.length) * 1.15);
    const totalTokens = Number(apiUsage?.total_tokens || ((apiUsage?.prompt_tokens || 0) + (apiUsage?.completion_tokens || 0)) || estimatedTokens);
    store.recordUserUsage(req.user.id, totalTokens, Boolean(settings._isSharedAI));

    const stats = applyUpdates(script, save.state, updates, narrative);
    save.state.turn = (save.state.turn || 1) + 1;

    const userTurn = { role: 'user', content: action, ts: Date.now(), ...(isSystem ? { isSystem: true } : {}) };
    const aiTurn = {
      role: 'assistant',
      content: narrative,
      source: isSystem ? 'ai-first' : 'ai',
      dice,
      options: Array.isArray(updates?.options) ? updates.options.slice(0, 4) : [],
      rawUpdates: updates || null,
      changes: stats.changes || [],
      ts: Date.now(),
      stateAfter: structuredClone(save.state),
    };
    save.turns.push(userTurn, aiTurn);
    store.writeActiveSave(script.id, save, req.user);

    // 非作者玩家时过滤掉隐藏实体的变更提示，并下发本回合新解锁的词条/剧情点信息
    const visibleChanges = owner
      ? (stats.changes || [])
      : (stats.changes || []).filter((c) => {
          if (c.kind === 'entity') {
            const row = allEntities(script, save.state).find((e) => `${e.group}|${e.name}|${e.attrGroup}|${e.attrName}` === c.key);
            return !row || !row.hidden;
          }
          if (c.kind === 'ledger') {
            const st = (script.states || []).find((s) => s.title === c.key);
            return !st || !st.hidden;
          }
          return true;
        });

    send({
      type: 'done',
      stats,
      parsed: !!updates,
      usage: {
        totalTokens,
        promptTokens: apiUsage?.prompt_tokens || null,
        completionTokens: apiUsage?.completion_tokens || null,
        estimated: !apiUsage?.total_tokens,
      },
      changes: visibleChanges,
      save: privacy.sanitizeSaveForClient(script, save, owner),
      revealed: privacy.revealedForTurn(script, save, owner),
    });
    res.end();
  } finally {
    cleanupTurn();
  }
});

// 重新推演
app.post('/api/scripts/:id/regenerate', auth.requireAuth, (req, res) => {
  const { script, save } = loadScriptAndActive(req.params.id, req.user);
  if (!script || !save) return res.status(404).json({ error: '没有进行中的世界线' });
  const turns = save.turns;
  if (turns.length < 2 || turns[turns.length - 1].role !== 'assistant' || turns[turns.length - 2].role !== 'user') {
    return res.status(400).json({ error: '没有可重新推演的回合' });
  }
  const lastUserTurn = turns[turns.length - 2];
  turns.splice(-2, 2);
  if (turns.length >= 1 && turns[turns.length - 1].stateAfter) {
    save.state = structuredClone(turns[turns.length - 1].stateAfter);
  } else {
    save.state = initState(script);
  }
  store.writeActiveSave(script.id, save, req.user);
  res.json({ ok: true, action: lastUserTurn.content, isSystem: Boolean(lastUserTurn.isSystem || String(lastUserTurn.content || '').startsWith('（系统指令）')) });
});

// 回退一回合
app.post('/api/scripts/:id/undo', auth.requireAuth, (req, res) => {
  const { script, save } = loadScriptAndActive(req.params.id, req.user);
  const perm = checkPlayPermission(req, res, script);
  if (!perm.ok) return;
  const owner = perm.owner;
  if (!save) return res.status(404).json({ error: '没有进行中的世界线' });
  const turns = save.turns;
  const isOnlySystemFirstTurn =
    turns.length === 2 && (turns[0].isSystem || String(turns[0].content || '').startsWith('（系统指令）'));
  if (turns.length < 2 || isOnlySystemFirstTurn) {
    return res.status(400).json({ error: '已经是最早的回合了' });
  }
  turns.splice(-2, 2);
  if (turns.length >= 1 && turns[turns.length - 1].stateAfter) {
    save.state = structuredClone(turns[turns.length - 1].stateAfter);
  } else {
    save.state = initState(script);
  }
  store.writeActiveSave(script.id, save, req.user);
  res.json({
    save: privacy.sanitizeSaveForClient(script, save, owner),
    revealed: privacy.revealedForTurn(script, save, owner),
  });
});

// 世界线保存/读取
app.get('/api/scripts/:id/active', (req, res) => {
  if (!req.user) return res.json(null);
  const { script, save } = loadScriptAndActive(req.params.id, req.user);
  if (!script || !save) return res.json(null);
  const owner = auth.isScriptOwner(req.user, script);
  if (script.isPublic === false && !owner) return res.json(null);
  res.json(privacy.sanitizeSaveForClient(script, save, owner));
});

app.get('/api/scripts/:id/saves', auth.requireAuth, (req, res) => {
  res.json(store.listSaves(req.params.id, req.user));
});

app.post('/api/scripts/:id/save-worldline', auth.requireAuth, (req, res) => {
  const { save } = loadScriptAndActive(req.params.id, req.user);
  if (!save) return res.status(400).json({ error: '没有进行中的世界线' });
  const snap = store.saveWorldlineSnapshot(req.params.id, save, req.body.name, req.user);
  res.json({ ok: true, id: snap.id, name: snap.name });
});

app.post('/api/scripts/:id/load-worldline', auth.requireAuth, (req, res) => {
  const script = store.getScript(req.params.id);
  const perm = checkPlayPermission(req, res, script);
  if (!perm.ok) return;
  const owner = perm.owner;
  const snap = store.readSavedSave(req.params.id, String(req.body.file || ''), req.user);
  if (!snap) return res.status(404).json({ error: '存档不存在' });
  snap.name = '当前世界线';
  delete snap.savedAt;
  store.writeActiveSave(req.params.id, snap, req.user);
  res.json({ save: privacy.sanitizeSaveForClient(script, snap, owner) });
});

app.delete('/api/scripts/:id/saves/:file', auth.requireAuth, (req, res) => {
  store.deleteSavedSave(req.params.id, req.params.file, req.user);
  res.json({ ok: true });
});

// ---------- 设置（按用户隔离，支持个人多 API 方案随时切换） ----------
function sanitizeSettingsResponse(req, s) {
  const shared = store.getSharedAIForUser(req.user);
  const sharedList = req.user ? store.getSharedAIsForUser(req.user) : [];
  const personalProfiles = (s.aiProfiles || []).map((p) => ({
    ...p,
    keyMask: store.maskApiKey(p.apiKey),
    hasKey: Boolean(p.apiKey),
    ready: Boolean(p.apiKey && p.baseURL),
    apiKey: p.apiKey ? '***' : '',
  }));
  const avail = store.getAvailableModelsForUser(req.user);
  const hasApiConfigured = personalProfiles.some((p) => p.ready) || Boolean(s.ai && s.ai.apiKey && s.ai.baseURL);
  const siteAiAvailable = sharedList.length > 0;
  return {
    ...s,
    ai: { ...s.ai, mode: 'api', apiKey: s.ai.apiKey ? '***' : '' },
    aiProfiles: personalProfiles,
    activeAiKey: avail.activeAiKey,
    availableModels: avail.models,
    hasApiConfigured,
    siteAiAvailable,
    sharedAiLabel: sharedList.map((x) => x.label).join('、') || (shared ? shared.label : ''),
    isAdmin: Boolean(req.user && req.user.role === 'admin'),
  };
}

app.get('/api/settings', (req, res) => {
  const s = store.getSettings(req.user);
  res.json(sanitizeSettingsResponse(req, s));
});

app.post('/api/settings', auth.requireAuth, (req, res) => {
  const patch = req.body || {};
  if (patch.ai) {
    patch.ai.mode = 'api';
    if (patch.ai.apiKey === '***') delete patch.ai.apiKey;
  }
  const merged = store.saveSettings(patch, req.user);
  res.json(sanitizeSettingsResponse(req, merged));
});

app.post('/api/settings/profiles', auth.requireAuth, (req, res) => {
  try {
    const merged = store.saveUserPersonalProfile(req.user, req.body || {});
    res.json(sanitizeSettingsResponse(req, merged));
  } catch (e) {
    res.status(400).json({ error: String(e.message || e) });
  }
});

app.delete('/api/settings/profiles/:pid', auth.requireAuth, (req, res) => {
  const merged = store.deleteUserPersonalProfile(req.user, req.params.pid);
  res.json(sanitizeSettingsResponse(req, merged));
});

app.post('/api/settings/select-model', auth.requireAuth, (req, res) => {
  try {
    const merged = store.selectUserActiveModel(req.user, String(req.body?.key || ''));
    res.json(sanitizeSettingsResponse(req, merged));
  } catch (e) {
    res.status(400).json({ error: String(e.message || e) });
  }
});

// ---------- 管理员后台（严格仅 admin 可访问，绝不包含用户个人 API Key 等信息） ----------
app.get('/api/admin/overview', auth.requireAuth, auth.requireAdmin, (req, res) => {
  res.json(store.getAdminOverview());
});

app.patch('/api/admin/users/:id/shared-ai', auth.requireAuth, auth.requireAdmin, (req, res) => {
  const body = req.body || {};
  const arg = (body.profileIds !== undefined || body.profileId !== undefined) ? body : Boolean(body.allowSharedAI);
  const updated = store.setUserSharedAI(req.params.id, arg);
  if (!updated) return res.status(404).json({ error: '用户或指定共享方案不存在' });
  res.json({
    ok: true,
    user: {
      ...auth.publicUser(updated),
      sharedProfileIds: store.getUserSharedProfileIds(updated),
      sharedAIProfileId: store.getUserSharedAssignment(updated),
    },
    sharedConfig: store.getAdminSharedConfig(),
  });
});

app.post('/api/admin/shared-ai/profiles', auth.requireAuth, auth.requireAdmin, (req, res) => {
  try {
    const sharedConfig = store.saveAdminSharedProfile(req.body || {});
    res.json({ ok: true, sharedConfig });
  } catch (e) {
    res.status(400).json({ error: String(e.message || e) });
  }
});

app.delete('/api/admin/shared-ai/profiles/:pid', auth.requireAuth, auth.requireAdmin, (req, res) => {
  store.deleteAdminSharedProfile(req.params.pid);
  res.json({ ok: true, overview: store.getAdminOverview() });
});

app.post('/api/admin/shared-ai/test', auth.requireAuth, auth.requireAdmin, async (req, res) => {
  const settings = store.resolveAdminTestAI(req.body || {});
  try {
    let reply = '';
    await streamChat({
      settings,
      messages: [{ role: 'user', content: '请只回复两个汉字：连通' }],
      onDelta: (t) => (reply += t),
    });
    res.json({ ok: true, reply: reply.slice(0, 50) });
  } catch (e) {
    res.json({ ok: false, error: String(e.message || e) });
  }
});

// 管理员：代理查询共享 API 余额/剩余额度（绝不向前端暴露真实 Key）
app.post('/api/admin/shared-ai/balance', auth.requireAuth, auth.requireAdmin, async (req, res) => {
  try {
    const settings = store.resolveAdminTestAI(req.body || {});
    const result = await queryBalance(settings.ai);
    res.json(result);
  } catch (e) {
    res.json({ ok: false, supported: false, error: String(e?.message || e) });
  }
});

// 用户：代理查询个人 API 余额/剩余额度
app.post('/api/settings/balance', auth.requireAuth, async (req, res) => {
  try {
    const settings = store.resolveUserTestAI(req.user, req.body || {});
    const result = await queryBalance(settings.ai);
    res.json(result);
  } catch (e) {
    res.json({ ok: false, supported: false, error: String(e?.message || e) });
  }
});

// AI 连接测试
app.post('/api/settings/test-ai', auth.requireAuth, async (req, res) => {
  const settings = store.resolveUserTestAI(req.user, req.body || {});
  try {
    let reply = '';
    await streamChat({
      settings,
      messages: [{ role: 'user', content: '请只回复两个汉字：连通' }],
      onDelta: (t) => (reply += t),
    });
    res.json({ ok: true, reply: reply.slice(0, 50) });
  } catch (e) {
    res.json({ ok: false, error: String(e.message || e) });
  }
});

// ---------- 静态资源 ----------
app.use('/uploads', express.static(store.DIRS.uploads, { maxAge: '7d' }));

const distDir = path.join(__dirname, '..', 'dist');
if (fs.existsSync(distDir)) {
  const assetsDir = path.join(distDir, 'assets');
  if (fs.existsSync(assetsDir)) {
    app.use('/assets', express.static(assetsDir, { maxAge: '7d', immutable: true }));
  }
  app.use(express.static(distDir, { maxAge: 0 }));
  app.get(/^(?!\/api|\/uploads).*/, (req, res) => {
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

function getLanUrls(port) {
  const urls = [];
  const nets = os.networkInterfaces();
  for (const list of Object.values(nets)) {
    for (const info of list || []) {
      if (info.family === 'IPv4' && !info.internal) {
        urls.push(`http://${info.address}:${port}`);
      }
    }
  }
  return urls;
}

app.listen(PORT, '0.0.0.0', () => {
  console.log(`兰花小站 (wanglanhua) 已启动:`);
  console.log(`  本机访问: http://localhost:${PORT}`);
  for (const u of getLanUrls(PORT)) {
    console.log(`  局域网(手机/电脑): ${u}`);
  }
});
