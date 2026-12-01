import crypto from 'node:crypto';

function formatBeijingDate(iso) {
  const d = iso ? new Date(iso) : new Date();
  const parts = new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(d);
  const m = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  return `${m.year}-${m.month}-${m.day}`;
}

function formatBeijingDateTime(iso) {
  const d = iso ? new Date(iso) : new Date();
  const parts = new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  }).formatToParts(d);
  const m = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  return `${m.year}-${m.month}-${m.day} ${m.hour}:${m.minute}`;
}

/**
 * 清理 Markdown 中可能触发 ima 报错的本地图片路径，并确保纯 UTF-8 文本
 */
function sanitizeMarkdownText(str) {
  return String(str ?? '')
    .replace(/!\[[^\]]*\]\((?!https?:\/\/)[^)]+\)/gi, '')
    .replace(/\r\n/g, '\n')
    .trim();
}

function sortTableRecords(table) {
  const dateField = table.display?.dateField || '';
  const dir = table.display?.defaultSortOrder === 'asc' ? 1 : -1;
  const records = [...(table.records || [])];
  if (!dateField) return records;

  return records.sort((a, b) => {
    const ca = a.fields[dateField];
    const cb = b.fields[dateField];
    if (ca?.timestamp != null || cb?.timestamp != null) {
      return ((ca?.timestamp ?? -Infinity) - (cb?.timestamp ?? -Infinity)) * dir;
    }
    return (ca?.text || '').localeCompare(cb?.text || '', 'zh-CN') * dir;
  });
}

function buildBreakdownLines(table) {
  const filterFields = (table.display?.filterFields || []).slice(0, 2);
  const lines = [];
  for (const fname of filterFields) {
    const counts = new Map();
    for (const r of table.records || []) {
      const cell = r.fields[fname];
      const vals = cell?.tags?.length ? cell.tags : cell?.text ? [cell.text] : [];
      for (const v of vals) {
        counts.set(v, (counts.get(v) || 0) + 1);
      }
    }
    const entries = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10);
    if (entries.length > 0) {
      lines.push(`- 按「${fname}」统计：${entries.map(([k, c]) => `${k}（${c}）`).join('、')}`);
    }
  }
  return lines;
}

/**
 * 将单张飞书多维表格快照排版为适合 ima 知识库 AI 检索的结构化 Markdown 文档
 */
export function buildTableMarkdownDoc(table, snapshotMeta = {}) {
  const dateStr = formatBeijingDate(snapshotMeta.syncedAt);
  const dateTimeStr = formatBeijingDateTime(snapshotMeta.syncedAt);
  const title = `${table.tableName}（${dateStr} 更新）`;
  const titleField = table.display?.titleField || table.fields?.[0]?.name || '';
  const hiddenSet = new Set(table.display?.hiddenFields || []);
  const visibleFields = (table.fields || []).filter((f) => !hiddenSet.has(f.name));
  const sortedRecords = sortTableRecords(table);

  const lines = [
    `# ${title}`,
    '',
    '## 数据概览',
    `- 数据来源：飞书多维表格《网络信息检索》→「${table.tableName}」`,
    `- 同步时间：${dateTimeStr}（北京时间）`,
    `- 记录总数：${table.totalCount} 条（本次较上次新增 ${table.weeklyDiff?.added ?? 0} 条，更新 ${table.weeklyDiff?.updated ?? 0} 条）`,
    ...buildBreakdownLines(table),
    snapshotMeta.sourceUrl ? `- 飞书源表链接：[查看原多维表格](${snapshotMeta.sourceUrl})` : '',
    '',
    '---',
    '',
    '## 明细清单',
    ''
  ].filter((line) => line !== null);

  // 内容哈希基于业务明细（不含同步时间戳），避免无数据变动时重复入库
  const canonicalForHash = [];

  sortedRecords.forEach((rec, idx) => {
    const recTitle = sanitizeMarkdownText(rec.fields[titleField]?.text || `记录 ${idx + 1}`);
    const changeTag =
      rec.change === 'new' ? ' 【本周新增】' : rec.change === 'updated' ? ' 【本周更新】' : '';

    lines.push(`### ${idx + 1}. ${recTitle}${changeTag}`);
    lines.push('');

    const recHashParts = [rec.id, recTitle];
    for (const field of visibleFields) {
      if (field.name === titleField) continue;
      const cell = rec.fields[field.name];
      if (!cell) continue;

      let formatted = '';
      if (cell.links?.length) {
        formatted = cell.links
          .map((l) => {
            const label = sanitizeMarkdownText(l.label && !/^https?:\/\//i.test(l.label) ? l.label : '查看原文');
            return `[${label}](${l.href})`;
          })
          .join('；');
      } else if (cell.tags?.length) {
        formatted = sanitizeMarkdownText(cell.tags.join('、'));
      } else if (cell.text) {
        formatted = sanitizeMarkdownText(cell.text);
      }

      if (!formatted) continue;
      recHashParts.push(`${field.name}:${formatted}`);
      if (formatted.includes('\n')) {
        lines.push(`- **${field.name}**：`);
        for (const subLine of formatted.split('\n')) {
          if (subLine.trim()) lines.push(`  ${subLine.trim()}`);
        }
      } else {
        lines.push(`- **${field.name}**：${formatted}`);
      }
    }
    lines.push('');
    canonicalForHash.push(recHashParts.join('|'));
  });

  const content = lines.join('\n').trim() + '\n';
  const contentHash = crypto
    .createHash('sha256')
    .update(canonicalForHash.join('\n'))
    .digest('hex')
    .slice(0, 16);

  return {
    tableId: table.tableId,
    tableName: table.tableName,
    dateStr,
    title,
    content,
    contentHash,
    recordCount: sortedRecords.length
  };
}
