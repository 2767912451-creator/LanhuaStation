// 剧本隐私与防剧透脱敏：非剧本作者游玩他人剧本时，剥离世界背景、隐藏实体/状态、维护规则、未解锁词条与未触发剧情点
const { allEntities } = require('./prompt');

function sanitizeScriptForPlayer(script, save) {
  if (!script) return null;
  const unlockedLexSet = new Set((save && save.state && save.state.lexiconUnlocked) || []);
  const plotStatus = (save && save.state && save.state.plotStatus) || {};

  const plotPoints = [];
  let lockedPlotCount = 0;
  for (const p of script.plotPoints || []) {
    const st = plotStatus[p.title];
    if (st && st !== '未触发') {
      plotPoints.push({ title: p.title, desc: p.desc, triggerTime: p.triggerTime });
    } else {
      lockedPlotCount++;
    }
  }

  const lexicon = (script.lexicon || []).map((l) => {
    const isOpen = l.visible || unlockedLexSet.has(l.title);
    if (!isOpen) return { locked: true, visible: false, order: l.order };
    return { title: l.title, desc: l.desc, visible: l.visible, order: l.order, image: l.image };
  });

  return {
    id: script.id,
    name: script.name,
    author: script.author,
    ownerId: script.ownerId || '',
    isPublic: script.isPublic !== false,
    description: script.description,
    category: script.category,
    tags: script.tags || [],
    cover: script.cover || '',
    plays: script.plays || 0,
    createdAt: script.createdAt,
    updatedAt: script.updatedAt,
    isOwner: false,
    canEdit: false,
    canExport: false,
    entityCount: (script.entities || []).length,
    lexiconCount: (script.lexicon || []).length,
    plotPointCount: (script.plotPoints || []).length,
    version: {
      name: (script.version && script.version.name) || 'v1.0',
      description: (script.version && script.version.description) || '',
      startTime: (script.version && script.version.startTime) || '',
      diceDefault: script.version ? script.version.diceDefault !== false : true,
      dicePlayerToggle: script.version ? script.version.dicePlayerToggle !== false : true,
      fixedOpenDefault: script.version ? script.version.fixedOpenDefault !== false : true,
      fixedOpenPlayerToggle: script.version ? script.version.fixedOpenPlayerToggle !== false : true,
    },
    fixedOpenings: {
      description: (script.fixedOpenings && script.fixedOpenings.description) || '',
      options: ((script.fixedOpenings && script.fixedOpenings.options) || []).map((o) => ({ option: o.option })),
    },
    randomMechanics: (script.randomMechanics || []).map((m) => ({
      name: m.name,
      note: m.note,
      timing: m.timing,
      diceCount: m.diceCount,
      diceFaces: m.diceFaces,
      modifier: m.modifier,
    })),
    randomRanges: [],
    entities: (script.entities || [])
      .filter((e) => !e.hidden)
      .map((e) => ({
        group: e.group,
        name: e.name,
        isPlayer: !!e.isPlayer,
        hidden: false,
        attrGroup: e.attrGroup,
        attrName: e.attrName,
        value: e.value,
        rule: '',
      })),
    states: (script.states || [])
      .filter((s) => !s.hidden)
      .map((s) => ({
        title: s.title,
        desc: '',
        expire: s.expire,
        hidden: false,
      })),
    loopEvents: [],
    hiddenLoopCount: (script.loopEvents || []).length,
    plotPoints,
    lockedPlotCount,
    lexicon,
    presetActions: (script.presetActions || []).map((p) => ({
      name: p.name,
      content: p.content,
      note: p.note,
      type: p.type,
    })),
  };
}

function sanitizeSaveForClient(script, save, isOwner) {
  if (!save) return null;
  const hiddenEntityKeys = new Set();
  const hiddenStateTitles = new Set();

  if (!isOwner && script) {
    for (const e of allEntities(script, save.state)) {
      if (e.hidden) hiddenEntityKeys.add(`${e.group}|${e.name}|${e.attrGroup}|${e.attrName}`);
    }
    for (const s of script.states || []) {
      if (s.hidden) hiddenStateTitles.add(s.title);
    }
  }

  const turns = (save.turns || []).map((t) => ({
    role: t.role,
    content: t.content,
    source: t.source,
    isSystem: t.isSystem,
    dice: t.dice,
    options: t.options,
    ts: t.ts,
  }));

  const state = save.state || {};
  const entityValues = {};
  for (const [k, v] of Object.entries(state.entityValues || {})) {
    if (!hiddenEntityKeys.has(k)) entityValues[k] = v;
  }

  const ledgers = {};
  for (const [k, v] of Object.entries(state.ledgers || {})) {
    if (!hiddenStateTitles.has(k)) ledgers[k] = v;
  }

  const plotStatus = {};
  for (const [k, v] of Object.entries(state.plotStatus || {})) {
    if (isOwner || (v && v !== '未触发')) plotStatus[k] = v;
  }

  const dynamicEntities = (state.dynamicEntities || [])
    .filter((e) => isOwner || !e.hidden)
    .map((e) => (isOwner ? e : { ...e, rule: '' }));

  return {
    id: save.id,
    scriptId: save.scriptId,
    name: save.name,
    worldlineId: save.worldlineId,
    options: save.options,
    createdAt: save.createdAt,
    updatedAt: save.updatedAt,
    turns,
    state: {
      worldlineId: state.worldlineId,
      turn: state.turn,
      entityValues,
      dynamicEntities,
      ledgers,
      plotStatus,
      lexiconUnlocked: state.lexiconUnlocked || [],
      worldline: state.worldline || { name: '', divergence: '' },
    },
  };
}

function revealedForTurn(script, save, isOwner) {
  if (isOwner || !script || !save) return null;
  const s = sanitizeScriptForPlayer(script, save);
  return {
    plotPoints: s.plotPoints,
    lockedPlotCount: s.lockedPlotCount,
    lexicon: s.lexicon,
  };
}

module.exports = {
  sanitizeScriptForPlayer,
  sanitizeSaveForClient,
  revealedForTurn,
};
