// 轻量级 XSS 安全 Markdown 渲染器（支持 GFM 表格、代码块、列表、引用、标题、粗斜体、删除线、链接）
// 附带 LRU 缓存，避免历史回合与面板切换重复解析

const CACHE_LIMIT = 120;
const renderCache = new Map();

function escapeHtml(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function safeUrl(url) {
  const u = String(url || '').trim();
  if (/^(https?:\/\/|\/|#)/i.test(u)) return u;
  return '#';
}

function formatInline(raw) {
  const codes = [];
  // 先保护行内代码，避免内部星号/下划线被误解析
  let s = raw.replace(/`([^`\n]+)`/g, (_, code) => {
    const idx = codes.length;
    codes.push(`<code>${escapeHtml(code)}</code>`);
    return `\u0000C${idx}\u0000`;
  });

  s = escapeHtml(s);

  // 链接 [text](url)
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label, url) => {
    const href = safeUrl(url);
    const ext = /^https?:\/\//i.test(href) ? ' target="_blank" rel="noopener noreferrer"' : '';
    return `<a href="${escapeHtml(href)}"${ext}>${label}</a>`;
  });

  // 粗斜体 / 粗体 / 斜体 / 删除线
  s = s.replace(/\*\*\*([^*\n]+)\*\*\*/g, '<strong><em>$1</em></strong>');
  s = s.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/__([^_\n]+)__/g, '<strong>$1</strong>');
  s = s.replace(/~~([^~\n]+)~~/g, '<del>$1</del>');
  s = s.replace(/(^|[^\w*])\*([^*\n]+)\*(?!\*)/g, '$1<em>$2</em>');
  s = s.replace(/(^|[^\w_])_([^_\n]+)_(?!_)/g, '$1<em>$2</em>');

  // 还原行内代码
  s = s.replace(/\u0000C(\d+)\u0000/g, (_, idx) => codes[Number(idx)] || '');
  return s;
}

function isTableSep(line) {
  return /^\s*\|?(\s*:?-{3,}:?\s*\|)+\s*:?-{3,}:?\s*\|?\s*$/.test(line) ||
    /^\s*\|(\s*:?-{3,}:?\s*\|)+\s*$/.test(line);
}

function splitTableRow(line) {
  let s = line.trim();
  if (s.startsWith('|')) s = s.slice(1);
  if (s.endsWith('|')) s = s.slice(0, -1);
  return s.split('|').map((c) => c.trim());
}

function isBlockStart(lines, i) {
  const line = lines[i];
  if (!line.trim()) return true;
  if (/^\s*```/.test(line)) return true;
  if (/^\s{0,3}#{1,6}\s+/.test(line)) return true;
  if (/^\s{0,3}([-*_])(\s*\1){2,}\s*$/.test(line)) return true;
  if (/^\s{0,3}>\s?/.test(line)) return true;
  if (/^\s*([-*+]|\d+\.)\s+/.test(line)) return true;
  if (i + 1 < lines.length && line.includes('|') && isTableSep(lines[i + 1])) return true;
  return false;
}

export function renderMarkdown(text) {
  const src = String(text ?? '');
  if (!src.trim()) return '';
  if (renderCache.has(src)) return renderCache.get(src);

  const norm = src.replace(/\r\n?/g, '\n');
  const lines = norm.split('\n');
  const out = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    // 空行
    if (!line.trim()) {
      i++;
      continue;
    }

    // 围栏代码块
    const fenceMatch = line.match(/^\s*```([\w-]*)\s*$/);
    if (fenceMatch) {
      const lang = fenceMatch[1] || '';
      const codeLines = [];
      i++;
      while (i < lines.length && !/^\s*```\s*$/.test(lines[i])) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++;
      const cls = lang ? ` class="lang-${escapeHtml(lang)}"` : '';
      out.push(`<pre><code${cls}>${escapeHtml(codeLines.join('\n'))}</code></pre>`);
      continue;
    }

    // 标题
    const hMatch = line.match(/^\s{0,3}(#{1,6})\s+(.*)$/);
    if (hMatch) {
      const level = hMatch[1].length;
      out.push(`<h${level}>${formatInline(hMatch[2].replace(/\s+#+\s*$/, ''))}</h${level}>`);
      i++;
      continue;
    }

    // 分割线
    if (/^\s{0,3}([-*_])(\s*\1){2,}\s*$/.test(line)) {
      out.push('<hr />');
      i++;
      continue;
    }

    // GFM 表格
    if (i + 1 < lines.length && line.includes('|') && isTableSep(lines[i + 1])) {
      const headers = splitTableRow(line);
      const aligns = splitTableRow(lines[i + 1]).map((sep) => {
        if (sep.startsWith(':') && sep.endsWith(':')) return 'center';
        if (sep.endsWith(':')) return 'right';
        return 'left';
      });
      i += 2;
      const bodyRows = [];
      while (i < lines.length && lines[i].trim() && lines[i].includes('|')) {
        bodyRows.push(splitTableRow(lines[i]));
        i++;
      }
      const ths = headers
        .map((h, idx) => `<th style="text-align:${aligns[idx] || 'left'}">${formatInline(h)}</th>`)
        .join('');
      const trs = bodyRows
        .map((r) => {
          const tds = headers
            .map((_, idx) => `<td style="text-align:${aligns[idx] || 'left'}">${formatInline(r[idx] || '')}</td>`)
            .join('');
          return `<tr>${tds}</tr>`;
        })
        .join('');
      out.push(`<table><thead><tr>${ths}</tr></thead><tbody>${trs}</tbody></table>`);
      continue;
    }

    // 引用块
    if (/^\s{0,3}>\s?/.test(line)) {
      const quoteLines = [];
      while (i < lines.length && /^\s{0,3}>\s?/.test(lines[i])) {
        quoteLines.push(lines[i].replace(/^\s{0,3}>\s?/, ''));
        i++;
      }
      out.push(`<blockquote>${renderMarkdown(quoteLines.join('\n'))}</blockquote>`);
      continue;
    }

    // 列表（支持基础无序/有序与简单任务列表）
    const listMatch = line.match(/^(\s*)([-*+]|\d+\.)\s+(.*)$/);
    if (listMatch) {
      const ordered = /^\d+\./.test(listMatch[2]);
      const tag = ordered ? 'ol' : 'ul';
      const items = [];
      while (i < lines.length) {
        const m = lines[i].match(/^(\s*)([-*+]|\d+\.)\s+(.*)$/);
        if (!m) break;
        const isOrd = /^\d+\./.test(m[2]);
        if (isOrd !== ordered && m[1].length === listMatch[1].length) break;
        let itemText = m[3];
        // 任务列表 [ ] / [x]
        const taskMatch = itemText.match(/^\[([ xX])\]\s+(.*)$/);
        if (taskMatch) {
          const checked = taskMatch[1].toLowerCase() === 'x' ? ' checked' : '';
          items.push(`<li class="task-item"><input type="checkbox" disabled${checked} />${formatInline(taskMatch[2])}</li>`);
        } else {
          items.push(`<li>${formatInline(itemText)}</li>`);
        }
        i++;
      }
      out.push(`<${tag}>${items.join('')}</${tag}>`);
      continue;
    }

    // 普通段落（单换行保留为 <br>，兼顾中文互动小说排版习惯）
    const paraLines = [];
    while (i < lines.length && !isBlockStart(lines, i)) {
      paraLines.push(lines[i]);
      i++;
    }
    if (paraLines.length === 0) {
      paraLines.push(lines[i]);
      i++;
    }
    out.push(`<p>${paraLines.map(formatInline).join('<br />')}</p>`);
  }

  const html = out.join('');
  if (renderCache.size >= CACHE_LIMIT) {
    const firstKey = renderCache.keys().next().value;
    renderCache.delete(firstKey);
  }
  renderCache.set(src, html);
  return html;
}

// 流式输出时剥离 <think> 思考过程并隐藏末尾状态更新 ```json 块，避免界面闪现英文思考或原始 JSON
export function splitStreamingNarrative(raw) {
  let s = String(raw || '').replace(/<think>[\s\S]*?<\/think>/gi, '');
  const openThink = s.search(/<think>/i);
  if (openThink >= 0) s = s.slice(0, openThink);
  const idx = s.search(/\n?```json\b/i);
  if (idx >= 0) {
    return {
      text: s.slice(0, idx).trimEnd(),
      syncingState: true,
    };
  }
  return { text: s, syncingState: false };
}
