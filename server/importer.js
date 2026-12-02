// Excel 导入/导出：与 Omnimundia 导出的 10 工作表格式互转
const XLSX = require('xlsx');
const fs = require('fs');
const path = require('path');
const { id } = require('./store');

// 读取单元格辅助：xlsx 的 sheet_to_json 以首行为表头
function rows(sheetName, wb) {
  const ws = wb.Sheets[sheetName];
  if (!ws) return [];
  return XLSX.utils.sheet_to_json(ws, { defval: '' });
}

function str(v) {
  if (v === null || v === undefined) return '';
  return String(v).trim();
}

function bool(v, dflt) {
  const s = str(v).toLowerCase();
  if (['开启', '是', '允许', 'true', '1', 'yes'].includes(s)) return true;
  if (['关闭', '否', '禁止', 'false', '0', 'no'].includes(s)) return false;
  return dflt;
}

function num(v, dflt) {
  const n = Number(v);
  return Number.isFinite(n) ? n : dflt;
}

// xlsx → 剧本 JSON
function parseWorkbook(filePath) {
  const wb = XLSX.readFile(filePath, { cellDates: false });
  const script = {
    id: id(),
    name: '',
    author: '本地旅者',
    description: '',
    category: '脑洞',
    tags: [],
    cover: '',
    plays: 0,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    version: {},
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

  // 基本信息（字段/内容 两列）
  for (const r of rows('基本信息', wb)) {
    const k = str(r['字段']);
    const v = str(r['内容']);
    if (!k) continue;
    if (k === '版本名称') script.version.name = v;
    else if (k === '版本描述') { script.version.description = v; script.description = v; }
    else if (k === '开局时间') script.version.startTime = v;
    else if (k === '世界背景') script.version.worldBackground = v;
    else if (k === '骰子检定') script.version.diceDefault = bool(v, true);
    else if (k === '玩家自主开关骰子检定') script.version.dicePlayerToggle = bool(v, true);
    else if (k === '固定开局') script.version.fixedOpenDefault = bool(v, true);
    else if (k === '玩家自主开关固定开局') script.version.fixedOpenPlayerToggle = bool(v, true);
  }

  // 固定开局选项：A1=标签"固定开局描述"、B1=描述正文；A2/B2=标签"选项/后果"；其后每行 = 选项/后果
  {
    const ws = wb.Sheets['固定开局选项'];
    if (ws) {
      const grid = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });
      for (const row of grid) {
        const a = str(row[0]);
        const b = str(row[1]);
        if (!a && !b) continue;
        if (a === '固定开局描述') script.fixedOpenings.description = b;
        else if (a === '选项' && b === '后果') continue;
        else if (a && b) script.fixedOpenings.options.push({ option: a, consequence: b });
      }
    }
  }

  // 随机机制
  for (const r of rows('随机机制', wb)) {
    const name = str(r['名称']);
    if (!name) continue;
    script.randomMechanics.push({
      name,
      note: str(r['补充说明']),
      timing: str(r['生效时机']),
      diceCount: num(r['骰子数量'], 1),
      diceFaces: num(r['骰子面数'], 20),
      modifier: num(r['修正值'], 0),
    });
  }

  // 随机项结果区间
  for (const r of rows('随机项结果区间', wb)) {
    const name = str(r['随机项名称']);
    if (!name) continue;
    script.randomRanges.push({
      mechName: name,
      min: num(r['最小值（含）'], 1),
      max: num(r['最大值（含）'], 20),
      hit: str(r['命中说明']),
    });
  }

  // 实体与属性
  for (const r of rows('实体与属性', wb)) {
    const group = str(r['实体组']);
    const name = str(r['实体名称']);
    if (!group || !name) continue;
    script.entities.push({
      group,
      name,
      isPlayer: bool(r['是否玩家'], false),
      hidden: bool(r['是否隐藏'], false),
      attrGroup: str(r['属性组']),
      attrName: str(r['属性名称']),
      value: str(r['属性初始值']),
      rule: str(r['属性规则']),
    });
  }

  // 持续状态
  for (const r of rows('持续状态', wb)) {
    const title = str(r['标题']);
    if (!title) continue;
    script.states.push({
      title,
      desc: str(r['描述']),
      expire: str(r['过期时间']),
      hidden: bool(r['是否隐藏'], false),
    });
  }

  // 循环事件
  for (const r of rows('循环事件', wb)) {
    const title = str(r['标题']);
    if (!title) continue;
    script.loopEvents.push({
      title,
      desc: str(r['描述']),
      freqUnit: str(r['频率单位']) || '天',
      freqValue: num(r['频率值'], 1),
      nextTrigger: str(r['下次触发时间']),
      expire: str(r['过期时间']),
    });
  }

  // 一次性剧情点
  for (const r of rows('一次性剧情点', wb)) {
    const title = str(r['标题']);
    if (!title) continue;
    script.plotPoints.push({
      title,
      desc: str(r['描述']),
      triggerTime: str(r['触发时间']),
      status: '未触发',
    });
  }

  // 词条库
  for (const r of rows('词条库', wb)) {
    const title = str(r['词条标题']);
    if (!title) continue;
    script.lexicon.push({
      title,
      desc: str(r['描述']),
      visible: bool(r['初始可见'], false),
      order: num(r['显示顺序'], script.lexicon.length + 1),
      image: str(r['图片标识']),
    });
  }
  script.lexicon.sort((a, b) => a.order - b.order);

  // 预设行动
  for (const r of rows('预设行动', wb)) {
    const name = str(r['名称']);
    if (!name) continue;
    script.presetActions.push({
      name,
      content: str(r['内容']),
      note: str(r['说明']),
      type: str(r['类型']),
    });
  }

  return script;
}

// 从文件名导入（文件名即剧本名）
function importFromExcel(filePath, nameOverride) {
  const script = parseWorkbook(filePath);
  const base = path.basename(filePath, '.xlsx');
  script.name = nameOverride || base;
  return script;
}

// 剧本 JSON → xlsx buffer（与 O站导出格式一致，便于再导入）
function exportToExcel(script) {
  const wb = XLSX.utils.book_new();

  const basic = [
    ['字段', '内容'],
    ['版本名称', script.version.name || 'v1.0'],
    ['版本描述', script.version.description || ''],
    ['开局时间', script.version.startTime || ''],
    ['世界背景', script.version.worldBackground || ''],
    ['骰子检定', script.version.diceDefault === false ? '关闭' : '默认开启'],
    ['玩家自主开关骰子检定', script.version.dicePlayerToggle === false ? '禁止' : '允许'],
    ['固定开局', script.version.fixedOpenDefault === false ? '关闭' : '默认开启'],
    ['玩家自主开关固定开局', script.version.fixedOpenPlayerToggle === false ? '禁止' : '允许'],
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(basic), '基本信息');

  const fo = [];
  fo.push(['固定开局描述', script.fixedOpenings.description || '']);
  fo.push(['选项', '后果']);
  for (const o of script.fixedOpenings.options) fo.push([o.option, o.consequence]);
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(fo), '固定开局选项');

  const rm = [['名称', '补充说明', '生效时机', '骰子数量', '骰子面数', '修正值']];
  for (const m of script.randomMechanics) rm.push([m.name, m.note, m.timing, m.diceCount, m.diceFaces, m.modifier]);
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rm), '随机机制');

  const rr = [['随机项名称', '最小值（含）', '最大值（含）', '命中说明']];
  for (const r of script.randomRanges) rr.push([r.mechName, r.min, r.max, r.hit]);
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rr), '随机项结果区间');

  const en = [['实体组', '实体名称', '是否玩家', '是否隐藏', '属性组', '属性名称', '属性初始值', '属性规则']];
  for (const e of script.entities) en.push([e.group, e.name, e.isPlayer ? '是' : '否', e.hidden ? '是' : '否', e.attrGroup, e.attrName, e.value, e.rule]);
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(en), '实体与属性');

  const st = [['标题', '描述', '过期时间', '是否隐藏']];
  for (const s of script.states) st.push([s.title, s.desc, s.expire, s.hidden ? '是' : '否']);
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(st), '持续状态');

  const le = [['标题', '描述', '频率单位', '频率值', '下次触发时间', '过期时间']];
  for (const e of script.loopEvents) le.push([e.title, e.desc, e.freqUnit, e.freqValue, e.nextTrigger, e.expire]);
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(le), '循环事件');

  const pp = [['标题', '描述', '触发时间']];
  for (const p of script.plotPoints) pp.push([p.title, p.desc, p.triggerTime]);
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(pp), '一次性剧情点');

  const lx = [['词条标题', '描述', '初始可见', '显示顺序', '图片标识']];
  for (const l of script.lexicon) lx.push([l.title, l.desc, l.visible ? '是' : '否', l.order, l.image]);
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(lx), '词条库');

  const pa = [['名称', '内容', '说明', '类型']];
  for (const p of script.presetActions) pa.push([p.name, p.content, p.note, p.type]);
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(pa), '预设行动');

  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
}

function escXml(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// 生成 SVG 封面（按剧本名生成渐变底 + 标题字）
function generateCover(script, uploadsDir) {
  let hash = 0;
  for (const ch of script.name) hash = (hash * 31 + ch.codePointAt(0)) >>> 0;
  const hue = hash % 360;
  const hue2 = (hue + 60) % 360;
  const chars = script.name.slice(0, 4);
  const fontPx = chars.length >= 4 ? 64 : 80;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="640">
<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
<stop offset="0" stop-color="hsl(${hue},45%,22%)"/>
<stop offset="1" stop-color="hsl(${hue2},55%,38%)"/>
</linearGradient></defs>
<rect width="480" height="640" fill="url(#g)"/>
<circle cx="90" cy="120" r="150" fill="hsl(${hue2},60%,50%)" opacity="0.18"/>
<circle cx="400" cy="520" r="180" fill="hsl(${hue},60%,60%)" opacity="0.14"/>
<text x="240" y="340" font-size="${fontPx}" fill="#fff" text-anchor="middle" font-family="'Noto Sans SC',sans-serif" font-weight="700">${escXml(chars)}</text>
<text x="240" y="580" font-size="22" fill="#ffffffaa" text-anchor="middle" font-family="'Noto Sans SC',sans-serif" letter-spacing="2">WANGLANHUA</text>
</svg>`;
  const file = `cover-${script.id}.svg`;
  fs.writeFileSync(path.join(uploadsDir, file), svg, 'utf-8');
  script.cover = '/uploads/' + file;
}

module.exports = { importFromExcel, exportToExcel, generateCover, parseWorkbook };
