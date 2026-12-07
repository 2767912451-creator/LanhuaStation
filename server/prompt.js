// AI 引擎：提示词组装、系统掷骰、模型回复解析与状态合并
const { id } = require('./store');

// ---------- 世界线状态初始化 ----------
function initState(script) {
  const state = {
    worldlineId: 'wl-' + Math.random().toString(36).slice(2, 8),
    turn: 1,
    entityValues: {}, // "组|名|属性组|属性名" -> 当前值（覆盖剧本初始值）
    dynamicEntities: [], // AI 在当前世界线中动态新建的实体/属性（不污染原剧本模板）
    ledgers: {}, // 持续状态账本：标题 -> 运行时实时记录（初始留空，不把作者写给 AI 的协议规则直接暴露给玩家）
    plotStatus: {}, // 一次性剧情点：标题 -> 状态
    lexiconUnlocked: script.lexicon.filter((l) => l.visible).map((l) => l.title),
    worldline: { name: '', divergence: '' },
    turnRecaps: [], // 每回合 1 句核心事实纪要（状态驱动长期记忆，免去重发几十回合原文）
  };
  for (const s of script.states) state.ledgers[s.title] = '';
  for (const p of script.plotPoints) state.plotStatus[p.title] = '未触发';
  return state;
}

function allEntities(script, state) {
  const base = script.entities || [];
  const dyn = (state && Array.isArray(state.dynamicEntities)) ? state.dynamicEntities : [];
  return dyn.length ? base.concat(dyn) : base;
}

// 取实体当前值（优先状态覆盖值）
function entityValue(script, state, e) {
  const key = `${e.group}|${e.name}|${e.attrGroup}|${e.attrName}`;
  if (Object.prototype.hasOwnProperty.call(state.entityValues, key)) return state.entityValues[key];
  return e.value;
}

// ---------- 系统掷骰 ----------
function rollOnce(count, faces, modifier) {
  let total = modifier;
  const detail = [];
  for (let i = 0; i < Math.max(1, count || 1); i++) {
    const r = 1 + Math.floor(Math.random() * Math.max(2, faces || 20));
    detail.push(r);
    total += r;
  }
  return { total, detail };
}

function rollDice(script, diceEnabled) {
  const results = [];
  if (!diceEnabled) return results;
  for (const m of script.randomMechanics) {
    const roll = rollOnce(m.diceCount, m.diceFaces, m.modifier);
    const ranges = script.randomRanges.filter((r) => r.mechName === m.name);
    const hit = ranges.find((r) => roll.total >= r.min && roll.total <= r.max);
    results.push({
      name: m.name,
      notation: `${m.diceCount}d${m.diceFaces}${m.modifier ? (m.modifier > 0 ? '+' + m.modifier : m.modifier) : ''}`,
      detail: roll.detail.join('+') + (m.modifier ? (m.modifier > 0 ? '+' + m.modifier : m.modifier) : ''),
      total: roll.total,
      hit: hit ? hit.hit : '',
      min: hit ? hit.min : null,
      max: hit ? hit.max : null,
    });
  }
  return results;
}

// ---------- 实体上下文（支持 full / lite / eco 三档按需精简，大幅降低长剧本 Token 消耗） ----------
function clipText(str, maxLen) {
  const s = String(str ?? '').replace(/\s+/g, ' ').trim();
  if (!maxLen || s.length <= maxLen) return s;
  return s.slice(0, maxLen) + '…';
}

function entityContext(script, state, mode, activeHintsText = '') {
  const isEco = mode === 'eco';
  const isLite = mode === 'lite';
  const entityValues = (state && state.entityValues) || {};
  const dynamicList = (state && state.dynamicEntities) || [];
  const dynSet = new Set(dynamicList.map((d) => `${d.group}|${d.name}`));
  const hints = String(activeHintsText || '');

  // 先标记哪些实体处于"活跃状态"（玩家主控、属性值曾发生变化、动态新增、或在最近对话中提及）
  const activeEntities = new Set();
  const groups = [];
  for (const e of allEntities(script, state)) {
    if (e.hidden) continue;
    const key = `${e.group}|${e.name}|${e.attrGroup}|${e.attrName}`;
    const entKey = `${e.group}|${e.name}`;
    const changed = Object.prototype.hasOwnProperty.call(entityValues, key);
    if (e.isPlayer || e.group === '玩家' || e.group === '玩家主控面板' || changed || dynSet.has(entKey) || (hints && e.name && hints.includes(e.name))) {
      activeEntities.add(entKey);
    }

    let g = groups.find((x) => x.group === e.group);
    if (!g) { g = { group: e.group, entities: [] }; groups.push(g); }
    let ent = g.entities.find((x) => x.name === e.name);
    if (!ent) { ent = { name: e.name, entKey, isPlayer: e.isPlayer, attrGroups: [] }; g.entities.push(ent); }
    const agName = e.attrGroup || '基础';
    let ag = ent.attrGroups.find((x) => x.name === agName);
    if (!ag) { ag = { name: agName, attrs: [] }; ent.attrGroups.push(ag); }

    let value = entityValue(script, state, e);
    if (isEco) {
      value = clipText(value, activeEntities.has(entKey) ? 140 : 60);
    } else if (isLite) {
      value = clipText(value, activeEntities.has(entKey) ? 260 : 120);
    }
    ag.attrs.push({ attrName: e.attrName, value, rule: e.rule, changed });
  }

  const lines = [];
  for (const g of groups) {
    lines.push(`#### 实体组「${g.group}」`);
    for (const ent of g.entities) {
      const isAct = activeEntities.has(ent.entKey);
      // eco 模式下，未出场也未变动的背景实体压成 1 行索引（保留组名/实体名与首条概要，省去 70%+ Token）
      if (isEco && !isAct) {
        const firstAttr = ent.attrGroups[0]?.attrs[0];
        const brief = firstAttr ? `${firstAttr.attrName}:${firstAttr.value}` : '待出场';
        lines.push(`◆ ${ent.name}｜${clipText(brief, 70)}`);
        continue;
      }
      lines.push(`◆ ${ent.name}${ent.isPlayer ? '（玩家主控）' : ''}`);
      for (const ag of ent.attrGroups) {
        if (isLite || isEco) {
          const inline = ag.attrs.map((a) => `${a.attrName}:${a.value}`).join('；');
          lines.push(`  [${ag.name}] ${inline}`);
        } else {
          lines.push(`  [${ag.name}]`);
          for (const a of ag.attrs) {
            lines.push(`    - ${a.attrName}: ${a.value}${a.rule ? ` 〈规则：${a.rule}〉` : ''}`);
          }
        }
      }
    }
  }
  return lines.join('\n');
}

function compactBackground(bgText, turn, mode) {
  const s = String(bgText || '').trim();
  if (!s) return '（无）';
  if (mode === 'full') return s;
  const limit = mode === 'eco' ? (turn <= 1 ? 5500 : 2400) : (turn <= 1 ? 10000 : 5200);
  if (s.length <= limit) return s;
  const head = Math.floor(limit * 0.62);
  const tail = limit - head;
  return s.slice(0, head) + '\n……（中间部分设定已记入状态记忆，此处略约 ' + (s.length - limit) + ' 字）……\n' + s.slice(-tail);
}

// 仅携带最近几轮完整对话；若历史存档尚无 turnRecaps，则自动生成极简兜底摘要
function buildHistoryMessages(scriptName, turns, historyTurns, mode, stateRecaps = []) {
  const list = Array.isArray(turns) ? turns : [];
  const keepPairs = Number(historyTurns ?? 2);
  let kept = list;
  const out = [];
  const hasStateRecaps = Array.isArray(stateRecaps) && stateRecaps.length > 0;

  if (keepPairs > 0 && list.length > keepPairs * 2) {
    const dropped = list.slice(0, list.length - keepPairs * 2);
    kept = list.slice(-keepPairs * 2);
    if (!hasStateRecaps) {
      const digestLines = [];
      let roundIdx = 1;
      for (let i = 0; i < dropped.length; i++) {
        const t = dropped[i];
        if (t.role === 'user') {
          const next = dropped[i + 1];
          const act = clipText(t.content, 40);
          const res = next && next.role === 'assistant' ? clipText(next.content, 85) : '';
          digestLines.push(`R${roundIdx}: ${act} → ${res}`);
          roundIdx++;
          if (next && next.role === 'assistant') i++;
        } else {
          digestLines.push(`开局: ${clipText(t.content, 100)}`);
        }
      }
      const recentDigest = digestLines.slice(-14).join('\n');
      out.push({
        role: 'user',
        content: `（前期剧情摘要）\n${clipText(recentDigest, mode === 'eco' ? 1100 : 1600)}`,
      });
      out.push({
        role: 'assistant',
        content: `已根据《${scriptName}》当前实体状态、账本与摘要继续推演。`,
      });
    }
  }

  for (let i = 0; i < kept.length; i++) {
    const t = kept[i];
    let content = String(t.content || '');
    if (mode !== 'full' && t.role === 'assistant' && i < kept.length - 2 && content.length > 1800) {
      content = content.slice(0, 1200) + '\n…（前轮后半略）';
    }
    out.push({ role: t.role, content });
  }

  // 确保角色交替合法（预设开局第 1 条为 assistant 时补前置 user 指令）
  if (out.length > 0 && out[0].role === 'assistant') {
    out.unshift({ role: 'user', content: `（系统指令）请严格按照《${scriptName}》当前剧本设定输出开局回合。` });
  }
  return out;
}

// ---------- 提示词组装 ----------
function buildSystemPrompt(script, state, diceResults, opts) {
  const v = script.version || {};
  const groupNames = [...new Set(allEntities(script, state).filter((e) => !e.hidden).map((e) => e.group))];
  const parts = [];

  // 剧本数据协议：状态驱动记忆 + 严格语言与防串设定隔离
  parts.push(
    [
      '=== 剧本数据协议（最高优先级） ===',
      `【当前唯一生效剧本】《${script.name || '未命名剧本'}》（ID:${script.id}｜世界线:${state.worldlineId}）`,
      '【状态驱动记忆规范】系统只随附最近数回合完整对话，更早的剧情真相全部沉淀在下方的「前情关键纪要」「实体名录与属性」「持续状态账本」及「剧情点状态」中。推演前请依据这些客观状态判断当前局势，并在回复末尾 JSON 中同步变更与本回合一句纪要(recap)，让下一回合无需读取全量历史也能准确接续。',
      '【防串设定与中文铁律】严禁混入其他作品/无关剧本的人物或设定，不得照抄系统协议原文；除非剧本明确要求外语，全文正文、台词、账本、实体值、recap 与 options 必须 100% 使用【简体中文】，严禁输出 <think> 等英文思考！',
      `【同步义务】实体组(${groupNames.join('、') || '无'})更新须逐字使用既有【实体组/实体名/属性组/属性名】；账本输出完整最新内容；未解锁词条不可剧透。`,
    ].join('\n')
  );

  if (Array.isArray(state.turnRecaps) && state.turnRecaps.length) {
    const keepCount = Math.max(0, Number(opts.historyTurns || 2));
    const olderRecaps = state.turnRecaps.length > keepCount
      ? state.turnRecaps.slice(0, state.turnRecaps.length - keepCount)
      : state.turnRecaps;
    if (olderRecaps.length) {
      const recapText = olderRecaps.slice(-18).map((r) => `- 第${r.turn}回合：${r.text}`).join('\n');
      parts.push('=== 前情关键纪要（已发生事实，结合实体与账本判断当前局势） ===\n' + recapText);
    }
  }

  const bgLines = [];
  if (v.startTime) bgLines.push(`开局时间锚点：${v.startTime}`);
  if (state.worldline && (state.worldline.name || state.worldline.divergence)) {
    bgLines.push(`当前世界线：${state.worldline.name || state.worldlineId}${state.worldline.divergence ? `（变动率 ${state.worldline.divergence}）` : ''}`);
  }
  bgLines.push(compactBackground(v.worldBackground, state.turn || 1, opts.entityMode));
  parts.push('=== 世界背景 ===\n' + bgLines.join('\n'));

  const rules = [];
  rules.push(`- 骰子检定：${opts.diceEnabled ? '开启。涉及不确定结果与随机机制时，必须采用下方"系统掷骰结果"，不得自行编造骰子数值。' : '关闭。不使用骰子，直接以剧情合理性推演。'}`);
  rules.push(`- 固定开局：${opts.fixedOpenEnabled ? '开启。开局回合按剧本预设的固定开局内容推进。' : '关闭。开局由 AI 自由生成。'}`);
  rules.push('- 严格遵循世界背景中的所有禁则与输出格式要求；玩家主控角色的行动、台词、思想由玩家决定，AI 不得代写。');
  rules.push('- NPC 与世界保持自主性：可以拒绝、隐瞒、犯错；重大事件需有铺垫与后果。');
  if (opts.entityMode === 'eco') {
    rules.push('- 每回合正文凝练生动（约 600~1000 字），直入冲突与互动细节，避免冗长凑字。');
  } else {
    rules.push('- 每回合正文篇幅充实饱满：剧本另有规定时按规定，未规定时正文不少于 1000 字。');
  }
  parts.push('=== 核心规则 ===\n' + rules.join('\n'));

  parts.push('=== 实体与属性（当前世界线实时状态，推演后须同步更新） ===\n' + entityContext(script, state, opts.entityMode, opts.activeHintsText));

  if (script.randomMechanics.length) {
    const lines = [];
    for (const m of script.randomMechanics) {
      lines.push(`◆ ${m.name}（${m.diceCount}d${m.diceFaces}${m.modifier ? (m.modifier > 0 ? '+' + m.modifier : m.modifier) : ''}）｜时机：${m.timing || '—'}｜说明：${m.note || '—'}`);
      for (const r of script.randomRanges.filter((x) => x.mechName === m.name)) {
        lines.push(`   ${r.min}~${r.max}：${r.hit}`);
      }
    }
    parts.push('=== 随机机制与命中区间 ===\n' + lines.join('\n'));
  }

  if (diceResults.length) {
    const lines = diceResults.map((d) => `◆ ${d.name}：${d.detail} = ${d.total} → ${d.hit}`);
    parts.push('=== 本回合系统掷骰结果（必须采用，不得重掷或编造） ===\n' + lines.join('\n'));
  }

  if (script.states.length) {
    const lines = script.states.map((s) => {
      const cur = state.ledgers[s.title];
      const duty = opts.entityMode !== 'full' && cur ? clipText(s.desc || '—', 80) : (s.desc || '—');
      return `◆ ${s.title}\n  - 协议/职责：${duty}\n  - 当前记录：${cur || '（尚无动态记录，请按职责开始记录）'}`;
    });
    parts.push('=== 持续状态账本（遵守职责，并输出给玩家看的实时记录） ===\n' + lines.join('\n'));
  }

  if (script.loopEvents.length) {
    const lines = script.loopEvents.map((e) => `◆ ${e.title}（每 ${e.freqValue} ${e.freqUnit}）：${opts.entityMode === 'eco' ? clipText(e.desc, 80) : e.desc}`);
    parts.push('=== 循环事件 ===\n' + lines.join('\n'));
  }

  if (script.plotPoints.length) {
    const lines = script.plotPoints.map((p) => {
      const st = state.plotStatus[p.title] || '未触发';
      if (opts.entityMode !== 'full' && (st === '已完成' || st === '失效' || st === '被改变')) {
        return `◆ [${st}] ${p.title}`;
      }
      return `◆ [${st}] ${p.title}（触发时间：${p.triggerTime || '—'}）：${opts.entityMode === 'eco' ? clipText(p.desc, 100) : p.desc}`;
    });
    parts.push('=== 一次性剧情点（按条件触发，玩家改变前置后不得机械照搬） ===\n' + lines.join('\n'));
  }

  const locked = script.lexicon.filter((l) => !state.lexiconUnlocked.includes(l.title)).map((l) => l.title);
  if (script.lexicon.length) {
    parts.push('=== 图鉴词条 ===\n已解锁：' + (state.lexiconUnlocked.join('、') || '（无）') + '\n未解锁（不得提前向玩家透露内容）：' + (locked.join('、') || '（无）'));
  }

  if (script.presetActions.length) {
    const lines = script.presetActions.map((p) => `◆ ${p.name}：${p.content}`);
    parts.push('=== 预设行动（玩家可能直接选用） ===\n' + lines.join('\n'));
  }

  parts.push(
    [
      '=== 回合输出协议（严格执行） ===',
      '1. 先输出本回合剧情正文；正文末尾按世界背景要求的固定格式附上状态与线索账本等文本（若世界背景有此要求）。',
      '2. 正文结束后，输出一个 ```json 代码块，只包含本回合发生的变化，没有变化时输出 {}：',
      '```json',
      '{',
      '  "ledgers": { "账本标题": "更新后的完整内容" },',
      '  "entityUpdates": [ { "group": "实体组", "name": "实体名", "attrGroup": "属性组", "attrName": "属性名", "value": "新值" } ],',
      '  "plotPoints": [ { "title": "剧情点标题", "status": "进行中|已完成|被改变|失效" } ],',
      '  "lexiconUnlock": [ "新解锁词条" ],',
      '  "worldline": { "name": "世界线名", "divergence": "变动率" },',
      '  "recap": "用1句话总结本回合新发生的关键事实/状态变动，供后续回合低消耗记忆",',
      '  "options": [ "为下一回合提供的可选行动建议，2~4 条，每条一句话" ]',
      '}',
      '```',
      '3. ledgers 必须给出该账本"完整的最新内容"（不是增量）；entityUpdates 只列发生变化的属性，其中 group/name/attrGroup/attrName 必须逐字复制【实体与属性】中的既有写法，不得自创或改写成英文组名；剧情中新出现的人物/事物可新增行。',
      '4. json 之后不得再输出任何正文。',
      '5. 全文正文、对话、账本内容、实体值与 options 均须使用简体中文，严禁输出英文思考或引入其他剧本的设定。',
    ].join('\n')
  );

  return parts.join('\n\n');
}

// ---------- 回复解析 ----------
function tryParseJsonLoose(raw) {
  const candidates = [raw];
  // 容错：去掉尾随逗号，兼容模型偶尔多写逗号的 JSON
  candidates.push(raw.replace(/,\s*([}\]])/g, '$1'));
  for (const s of candidates) {
    try { return JSON.parse(s); } catch (e) {}
    const i = s.indexOf('{');
    const j = s.lastIndexOf('}');
    if (i >= 0 && j > i) {
      try { return JSON.parse(s.slice(i, j + 1)); } catch (e2) {}
    }
  }
  return null;
}

function parseAIResponse(text) {
  let clean = String(text || '').replace(/<think>[\s\S]*?<\/think>/gi, '');
  const openThink = clean.search(/<think>/i);
  if (openThink >= 0) {
    const rest = clean.slice(openThink);
    const jsonPos = rest.search(/```json\b/i);
    clean = jsonPos >= 0 ? (clean.slice(0, openThink) + rest.slice(jsonPos)) : clean.slice(0, openThink);
  }
  clean = clean.trim();

  const out = { narrative: clean, updates: null };
  const fence = /```(?:json)?\s*([\s\S]*?)```/gi;
  let last = null;
  let m;
  while ((m = fence.exec(clean)) !== null) last = m;
  if (last) {
    const raw = last[1].trim();
    out.narrative = (clean.slice(0, last.index) + clean.slice(last.index + last[0].length)).trim();
    out.updates = tryParseJsonLoose(raw);
    out.narrative = out.narrative.replace(/\n{3,}/g, '\n\n').trim();
  }
  return out;
}

// ---------- 状态合并（带同组优先 + 模糊匹配容错，防止跨组/跨设定污染） ----------
function stripBrackets(s) {
  return String(s || '').trim().replace(/^[【\[「『"'《]+|[】\]」』"'》]+$/g, '').trim();
}

function normName(s) {
  // 去掉括号注释与空白："玩家（玩家主控）" → "玩家"
  return String(s || '').replace(/[（(][^)）]*[)）]/g, '').replace(/\s+/g, '');
}

const EN_GROUP_FALLBACK = {
  player: '玩家',
  protagonist: '玩家',
  character: '人物',
  characters: '人物',
  npc: '人物',
  npcs: '人物',
  location: '地点',
  locations: '地点',
  place: '地点',
  item: '物品',
  items: '物品',
  faction: '组织',
  organization: '组织',
  world: '世界线',
  worldline: '世界线',
};

function normalizeGroupName(rawGroup, existingGroups) {
  const g = stripBrackets(rawGroup);
  if (!g) return '人物';
  if (existingGroups.has(g)) return g;
  const mapped = EN_GROUP_FALLBACK[g.toLowerCase()];
  if (mapped) {
    if (mapped === '玩家' && existingGroups.has('玩家主控面板')) return '玩家主控面板';
    return mapped;
  }
  return g;
}

function resolveCanonicalTitle(rawTitle, knownList) {
  const t = String(rawTitle || '').trim();
  if (!t || !knownList.length) return t;
  if (knownList.includes(t)) return t;
  const stripped = stripBrackets(t);
  const hit = knownList.find((k) => stripBrackets(k) === stripped);
  return hit || t;
}

function buildLookups(script, state) {
  const exact = new Map(); // "组|名|属性组|属性名" -> entity row
  const groupNameAttr = new Map(); // "组|名|属性名" -> entity row
  const byGroupName = new Map(); // "组|名" -> [entity rows]
  const nameAttr = new Map(); // "名|属性名" -> entity row
  const byName = new Map(); // "名" -> [entity rows]
  const normNameMap = new Map(); // 归一化名 -> [entity rows]
  const existingGroups = new Set();
  for (const e of allEntities(script, state)) {
    if (e.group) existingGroups.add(e.group);
    exact.set(`${e.group}|${e.name}|${e.attrGroup}|${e.attrName}`, e);
    if (!groupNameAttr.has(`${e.group}|${e.name}|${e.attrName}`)) groupNameAttr.set(`${e.group}|${e.name}|${e.attrName}`, e);
    if (!byGroupName.has(`${e.group}|${e.name}`)) byGroupName.set(`${e.group}|${e.name}`, []);
    byGroupName.get(`${e.group}|${e.name}`).push(e);
    if (!nameAttr.has(`${e.name}|${e.attrName}`)) nameAttr.set(`${e.name}|${e.attrName}`, e);
    if (!byName.has(e.name)) byName.set(e.name, []);
    byName.get(e.name).push(e);
    const nn = normName(e.name);
    if (!normNameMap.has(nn)) normNameMap.set(nn, []);
    normNameMap.get(nn).push(e);
  }
  return { exact, groupNameAttr, byGroupName, nameAttr, byName, normNameMap, existingGroups };
}

function resolveEntity(lookups, u) {
  const group = normalizeGroupName(u.group || '', lookups.existingGroups);
  const name = String(u.name || '').trim();
  const attrGroup = String(u.attrGroup || '').trim();
  const attrName = String(u.attrName || '').trim();
  const hasExplicitGroup = Boolean(String(u.group || '').trim());

  // 1. 完全一致
  let e = lookups.exact.get(`${group}|${name}|${attrGroup}|${attrName}`);
  if (e) return { row: e, matched: true, normGroup: group };
  // 2. 同组同名同属性名（属性组写法略异）
  if (hasExplicitGroup) {
    e = lookups.groupNameAttr.get(`${group}|${name}|${attrName}`);
    if (e) return { row: e, matched: true, normGroup: group };
    const sameGroupRows = lookups.byGroupName.get(`${group}|${name}`);
    if (sameGroupRows && sameGroupRows.length) {
      return { row: sameGroupRows[0], matched: true, appendNewAttr: true, normGroup: group };
    }
  }
  // 3. 归一化名字优先匹配同组，其次跨组
  const nn = normName(name);
  const normList = lookups.normNameMap.get(nn) || [];
  if (normList.length) {
    const scoped = hasExplicitGroup ? normList.filter((x) => x.group === group) : normList;
    const pool = scoped.length ? scoped : (!hasExplicitGroup ? normList : []);
    if (pool.length) {
      const hit = pool.find((x) => x.attrName === attrName);
      if (hit) return { row: hit, matched: true, normGroup: group };
      return { row: pool[0], matched: true, appendNewAttr: true, normGroup: group };
    }
  }
  // 4. 若未指定冲突组名，按跨组同名属性回退（保持向后兼容，但不跨有冲突的明确分组）
  if (!hasExplicitGroup || !lookups.existingGroups.has(group)) {
    e = lookups.nameAttr.get(`${name}|${attrName}`);
    if (e) return { row: e, matched: true, normGroup: e.group };
    const list = lookups.byName.get(name);
    if (list && list.length) return { row: list[0], matched: true, appendNewAttr: true, normGroup: list[0].group };
  }
  return { row: null, matched: false, normGroup: group };
}

function registerLookupRow(lookups, row) {
  const key = `${row.group}|${row.name}|${row.attrGroup}|${row.attrName}`;
  if (row.group) lookups.existingGroups.add(row.group);
  lookups.exact.set(key, row);
  if (!lookups.groupNameAttr.has(`${row.group}|${row.name}|${row.attrName}`)) lookups.groupNameAttr.set(`${row.group}|${row.name}|${row.attrName}`, row);
  if (!lookups.byGroupName.has(`${row.group}|${row.name}`)) lookups.byGroupName.set(`${row.group}|${row.name}`, []);
  lookups.byGroupName.get(`${row.group}|${row.name}`).push(row);
  if (!lookups.nameAttr.has(`${row.name}|${row.attrName}`)) lookups.nameAttr.set(`${row.name}|${row.attrName}`, row);
  if (!lookups.byName.has(row.name)) lookups.byName.set(row.name, []);
  lookups.byName.get(row.name).push(row);
  const nn = normName(row.name);
  if (!lookups.normNameMap.has(nn)) lookups.normNameMap.set(nn, []);
  lookups.normNameMap.get(nn).push(row);
  return key;
}

function applyUpdates(script, state, updates, narrativeFallback = '') {
  if (!Array.isArray(state.turnRecaps)) state.turnRecaps = [];
  if (!updates || typeof updates !== 'object') {
    const fb = clipText(narrativeFallback, 85);
    if (fb) {
      state.turnRecaps.push({ turn: state.turn || 1, text: fb });
      if (state.turnRecaps.length > 24) state.turnRecaps.splice(0, state.turnRecaps.length - 24);
    }
    return { parsed: false, ledgers: 0, entities: 0, plots: 0, lexicon: 0, changes: [] };
  }
  if (!Array.isArray(state.dynamicEntities)) state.dynamicEntities = [];
  const stats = { parsed: true, ledgers: 0, entities: 0, plots: 0, lexicon: 0, changes: [] };
  const lookups = buildLookups(script, state);
  const stateTitles = (script.states || []).map((s) => s.title);
  const plotTitles = (script.plotPoints || []).map((p) => p.title);
  const lexiconTitles = (script.lexicon || []).map((l) => l.title);

  if (updates.ledgers && typeof updates.ledgers === 'object') {
    for (const [rawK, v] of Object.entries(updates.ledgers)) {
      const k = resolveCanonicalTitle(rawK, stateTitles);
      const old = state.ledgers[k] ?? '';
      const now = String(v);
      state.ledgers[k] = now;
      stats.ledgers++;
      if (now !== old) {
        stats.changes.push({ kind: 'ledger', key: k, label: k + (now.trim() ? '' : '（清空）'), del: !now.trim() && !!old.trim(), old, now });
      }
    }
  }

  if (Array.isArray(updates.entityUpdates)) {
    for (const u of updates.entityUpdates) {
      if (!u || !u.name) continue;
      const { row, appendNewAttr, normGroup } = resolveEntity(lookups, u);
      const now = String(u.value ?? '');
      let key, rec;
      if (row && !appendNewAttr) {
        // 精确命中：覆盖该行当前值
        key = `${row.group}|${row.name}|${row.attrGroup}|${row.attrName}`;
        const old = entityValue(script, state, row);
        state.entityValues[key] = now;
        rec = { kind: 'entity', key, group: row.group, name: row.name, attrGroup: row.attrGroup, attrName: row.attrName, old, now, del: !now.trim() && !!String(old).trim(), isNew: false };
      } else if (row && appendNewAttr) {
        // 同名实体存在但无此属性：在当前世界线动态实体表补一个新属性行
        const newRow = {
          group: row.group,
          name: row.name,
          isPlayer: row.isPlayer && row.group === (normGroup || row.group) ? row.isPlayer : false,
          hidden: false,
          attrGroup: u.attrGroup || '',
          attrName: u.attrName || '',
          value: now,
          rule: '由 AI 推演动态创建',
        };
        state.dynamicEntities.push(newRow);
        key = registerLookupRow(lookups, newRow);
        state.entityValues[key] = now;
        rec = { kind: 'entity', key, group: newRow.group, name: newRow.name, attrGroup: newRow.attrGroup, attrName: newRow.attrName, old: '', now, del: false, isNew: true };
      } else {
        // 全新实体：写入当前世界线 dynamicEntities，不修改原剧本模板
        const newRow = {
          group: normGroup || '人物',
          name: String(u.name).trim(),
          isPlayer: false,
          hidden: false,
          attrGroup: u.attrGroup || '基础信息',
          attrName: u.attrName || '状态',
          value: now,
          rule: '由 AI 推演动态创建',
        };
        state.dynamicEntities.push(newRow);
        key = registerLookupRow(lookups, newRow);
        state.entityValues[key] = now;
        rec = { kind: 'entity', key, group: newRow.group, name: newRow.name, attrGroup: newRow.attrGroup, attrName: newRow.attrName, old: '', now, del: false, isNew: true };
      }
      stats.entities++;
      if (rec.now !== rec.old) stats.changes.push(rec);
    }
  }

  if (Array.isArray(updates.plotPoints)) {
    for (const p of updates.plotPoints) {
      if (p && p.title) {
        const title = resolveCanonicalTitle(p.title, plotTitles);
        const old = state.plotStatus[title] || '未触发';
        const now = String(p.status || '进行中');
        if (now !== old) {
          stats.changes.push({ kind: 'plot', key: title, label: title + ' → ' + now, del: now === '失效' || now === '被改变', old, now });
        }
        state.plotStatus[title] = now;
        stats.plots++;
      }
    }
  }
  if (Array.isArray(updates.lexiconUnlock)) {
    for (const rawT of updates.lexiconUnlock) {
      const t = resolveCanonicalTitle(rawT, lexiconTitles);
      if (t && !state.lexiconUnlocked.includes(t)) {
        state.lexiconUnlocked.push(t);
        stats.lexicon++;
        stats.changes.push({ kind: 'lexicon', key: t, label: '解锁词条「' + t + '」', del: false, old: '', now: t });
      }
    }
  }
  if (updates.worldline && typeof updates.worldline === 'object') {
    const oldName = state.worldline.name;
    const oldDiv = state.worldline.divergence;
    if (updates.worldline.name) state.worldline.name = String(updates.worldline.name);
    if (updates.worldline.divergence) state.worldline.divergence = String(updates.worldline.divergence);
    if (state.worldline.name !== oldName || state.worldline.divergence !== oldDiv) {
      stats.changes.push({ kind: 'worldline', key: 'main', label: '世界线变动' + (state.worldline.divergence ? '（' + state.worldline.divergence + '）' : ''), del: false, old: oldName, now: state.worldline.name });
    }
  }
  const recapRaw = updates.recap ? clipText(updates.recap, 110) : clipText(narrativeFallback, 85);
  if (recapRaw) {
    state.turnRecaps.push({ turn: state.turn || 1, text: recapRaw });
    if (state.turnRecaps.length > 24) state.turnRecaps.splice(0, state.turnRecaps.length - 24);
  }
  return stats;
}

module.exports = { initState, rollDice, buildSystemPrompt, buildHistoryMessages, parseAIResponse, applyUpdates, entityValue, rollOnce, allEntities };
