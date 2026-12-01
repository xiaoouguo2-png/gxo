import crypto from 'node:crypto';

const FIELD_KIND_BY_TYPE = {
  1: 'text',
  2: 'number',
  3: 'single_select',
  4: 'multi_select',
  5: 'date',
  7: 'checkbox',
  11: 'user',
  13: 'phone',
  15: 'url',
  17: 'attachment',
  18: 'link',
  19: 'lookup',
  20: 'formula',
  21: 'link',
  22: 'location',
  23: 'group',
  1001: 'date',
  1002: 'date',
  1003: 'user',
  1004: 'user',
  1005: 'text'
};

function sanitizeUrl(url) {
  if (typeof url !== 'string') return '';
  const trimmed = url.trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.href;
    }
  } catch {
    return '';
  }
  return '';
}

function formatBeijingDate(ts, includeTime = false) {
  const num = Number(ts);
  if (!Number.isFinite(num)) return '';
  const ms = num < 1e12 ? num * 1000 : num;
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) return '';
  const parts = new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    ...(includeTime ? { hour: '2-digit', minute: '2-digit', hour12: false } : {})
  }).formatToParts(date);
  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  const base = `${map.year}-${map.month}-${map.day}`;
  return includeTime ? `${base} ${map.hour}:${map.minute}` : base;
}

function extractTextFromRichSegments(segments) {
  if (!Array.isArray(segments)) return '';
  return segments
    .map((item) => {
      if (typeof item === 'string') return item;
      if (item && typeof item === 'object') {
        if (typeof item.text === 'string') return item.text;
        if (typeof item.name === 'string') return item.name;
        if (Array.isArray(item.text_arr)) return item.text_arr.join('、');
        if (typeof item.full_address === 'string') return item.full_address;
        if (typeof item.link === 'string') return item.link;
      }
      return '';
    })
    .filter(Boolean)
    .join('');
}

function extractLinksFromValue(raw) {
  const links = [];
  if (!raw) return links;

  const pushLink = (href, label) => {
    const safe = sanitizeUrl(href);
    if (!safe) return;
    if (!links.some((item) => item.href === safe)) {
      links.push({ href: safe, label: (label || safe).trim() });
    }
  };

  if (typeof raw === 'string') {
    const matches = raw.match(/https?:\/\/[^\s"'<>]+/g) || [];
    for (const m of matches) pushLink(m, m);
  } else if (Array.isArray(raw)) {
    for (const item of raw) {
      if (typeof item === 'string') {
        pushLink(item, item);
      } else if (item && typeof item === 'object') {
        if (item.link) pushLink(item.link, item.text || item.link);
        else if (item.url) pushLink(item.url, item.name || item.text || item.url);
      }
    }
  } else if (typeof raw === 'object') {
    if (raw.link) pushLink(raw.link, raw.text || raw.link);
    else if (raw.url) pushLink(raw.url, raw.name || raw.text || raw.url);
  }
  return links;
}

export function normalizeFieldMeta(rawField) {
  const kind = FIELD_KIND_BY_TYPE[rawField.type] || 'text';
  const options = Array.isArray(rawField.property?.options)
    ? rawField.property.options.map((opt) => ({
        id: opt.id || opt.name,
        name: opt.name,
        color: opt.color ?? 0
      }))
    : [];

  return {
    id: rawField.field_id || rawField.field_name,
    name: rawField.field_name,
    type: rawField.type ?? 1,
    kind,
    isPrimary: Boolean(rawField.is_primary),
    dateFormatter: rawField.property?.date_formatter || '',
    options
  };
}

/**
 * 将飞书多维表格任意字段类型标准化为统一的前端展示结构
 */
export function normalizeFieldValue(raw, fieldMeta) {
  const kind = fieldMeta?.kind || 'text';
  if (raw === null || raw === undefined || raw === '') {
    return { kind, text: '', tags: [], links: [], attachments: [], number: null, timestamp: null, boolean: null };
  }

  // 公式/引用字段常返回 { type, value: [...] }
  if (typeof raw === 'object' && !Array.isArray(raw) && Array.isArray(raw.value) && 'type' in raw) {
    const unwrapped = raw.value.length === 1 ? raw.value[0] : raw.value;
    return normalizeFieldValue(unwrapped, {
      ...fieldMeta,
      kind: FIELD_KIND_BY_TYPE[raw.type] || kind
    });
  }

  if (kind === 'date') {
    const includeTime = /HH|mm|H:m/.test(fieldMeta?.dateFormatter || '') || fieldMeta?.type === 1001 || fieldMeta?.type === 1002;
    if (typeof raw === 'number' || /^\d{10,13}$/.test(String(raw))) {
      const num = Number(raw);
      const ms = num < 1e12 ? num * 1000 : num;
      return {
        kind: 'date',
        text: formatBeijingDate(ms, includeTime),
        tags: [],
        links: [],
        attachments: [],
        number: null,
        timestamp: ms,
        boolean: null
      };
    }
    const text = String(raw).trim();
    const parsed = Date.parse(text);
    return {
      kind: 'date',
      text,
      tags: [],
      links: [],
      attachments: [],
      number: null,
      timestamp: Number.isNaN(parsed) ? null : parsed,
      boolean: null
    };
  }

  if (kind === 'number') {
    const num = Number(raw);
    return {
      kind: 'number',
      text: Number.isFinite(num) ? String(num) : String(raw),
      tags: [],
      links: [],
      attachments: [],
      number: Number.isFinite(num) ? num : null,
      timestamp: null,
      boolean: null
    };
  }

  if (kind === 'checkbox') {
    const boolVal = Boolean(raw);
    return {
      kind: 'checkbox',
      text: boolVal ? '是' : '否',
      tags: [boolVal ? '是' : '否'],
      links: [],
      attachments: [],
      number: null,
      timestamp: null,
      boolean: boolVal
    };
  }

  if (kind === 'single_select') {
    const val = typeof raw === 'string' ? raw.trim() : extractTextFromRichSegments([raw]).trim();
    return {
      kind: 'single_select',
      text: val,
      tags: val ? [val] : [],
      links: [],
      attachments: [],
      number: null,
      timestamp: null,
      boolean: null
    };
  }

  if (kind === 'multi_select') {
    const list = Array.isArray(raw)
      ? raw.map((v) => (typeof v === 'string' ? v.trim() : extractTextFromRichSegments([v]).trim())).filter(Boolean)
      : String(raw).split(/[,，、;；]/).map((s) => s.trim()).filter(Boolean);
    return {
      kind: 'multi_select',
      text: list.join('、'),
      tags: list,
      links: [],
      attachments: [],
      number: null,
      timestamp: null,
      boolean: null
    };
  }

  if (kind === 'user' || kind === 'group') {
    const arr = Array.isArray(raw) ? raw : [raw];
    const names = arr
      .map((u) => (typeof u === 'string' ? u : u?.name || u?.en_name || u?.email || ''))
      .filter(Boolean);
    return {
      kind,
      text: names.join('、'),
      tags: names,
      links: [],
      attachments: [],
      number: null,
      timestamp: null,
      boolean: null
    };
  }

  if (kind === 'url') {
    const links = extractLinksFromValue(raw);
    const text = typeof raw === 'string' ? raw.trim() : raw?.text || raw?.link || links[0]?.label || '';
    return {
      kind: 'url',
      text,
      tags: [],
      links,
      attachments: [],
      number: null,
      timestamp: null,
      boolean: null
    };
  }

  if (kind === 'attachment') {
    const arr = Array.isArray(raw) ? raw : [raw];
    const attachments = arr
      .filter((a) => a && typeof a === 'object')
      .map((a) => ({
        name: a.name || '未命名附件',
        size: Number(a.size) || 0,
        type: a.type || '',
        url: sanitizeUrl(a.url || '')
      }));
    return {
      kind: 'attachment',
      text: attachments.map((a) => a.name).join('、'),
      tags: [],
      links: attachments.filter((a) => a.url).map((a) => ({ href: a.url, label: a.name })),
      attachments,
      number: null,
      timestamp: null,
      boolean: null
    };
  }

  if (kind === 'location') {
    const text = typeof raw === 'string'
      ? raw
      : raw.full_address || raw.address || [raw.pname, raw.cityname, raw.adname, raw.name].filter(Boolean).join('');
    return {
      kind: 'location',
      text: text || '',
      tags: [],
      links: [],
      attachments: [],
      number: null,
      timestamp: null,
      boolean: null
    };
  }

  if (kind === 'link') {
    const arr = Array.isArray(raw) ? raw : [raw];
    const labels = arr
      .flatMap((item) => {
        if (typeof item === 'string') return [item];
        if (Array.isArray(item?.text_arr)) return item.text_arr;
        if (typeof item?.text === 'string') return [item.text];
        return [];
      })
      .filter(Boolean);
    return {
      kind: 'link',
      text: labels.join('、'),
      tags: labels,
      links: [],
      attachments: [],
      number: null,
      timestamp: null,
      boolean: null
    };
  }

  // 默认文本（兼容字符串、富文本片段数组、隐含 URL、日期字符串）
  let text = '';
  if (typeof raw === 'string') {
    text = raw.trim();
  } else if (Array.isArray(raw)) {
    text = extractTextFromRichSegments(raw).trim();
  } else if (typeof raw === 'object') {
    text = (raw.text || raw.name || raw.link || JSON.stringify(raw)).toString().trim();
  } else {
    text = String(raw).trim();
  }

  const links = extractLinksFromValue(raw);
  const parsedDate = /^\d{4}[-/.]\d{1,2}[-/.]\d{1,2}/.test(text)
    ? Date.parse(text.replace(/[/.]/g, '-'))
    : NaN;

  return {
    kind: links.length > 0 && /^https?:\/\//.test(text) ? 'url' : 'text',
    text,
    tags: [],
    links,
    attachments: [],
    number: null,
    timestamp: Number.isNaN(parsedDate) ? null : parsedDate,
    boolean: null
  };
}

export function hashRecordFields(fieldsMap) {
  const canonical = Object.keys(fieldsMap)
    .sort()
    .map((key) => [key, fieldsMap[key]?.text ?? '']);
  return crypto.createHash('sha256').update(JSON.stringify(canonical)).digest('hex').slice(0, 16);
}

/**
 * 智能推断表格展示角色（标题列、日期列、筛选列、卡片摘要列），并合并用户配置
 */
export function inferDisplaySchema(fields, records, override = {}) {
  const hiddenSet = new Set(override.hiddenFields || []);
  const visibleFields = fields.filter((f) => !hiddenSet.has(f.name));
  const fieldNames = visibleFields.map((f) => f.name);

  // 1. 主标题列
  const titleField =
    (override.titleField && fieldNames.includes(override.titleField) && override.titleField) ||
    visibleFields.find((f) => f.isPrimary)?.name ||
    visibleFields.find((f) => /标题|名称|项目|成果|主题|title|name/i.test(f.name))?.name ||
    visibleFields.find((f) => f.kind === 'text')?.name ||
    fieldNames[0] ||
    '';

  // 2. 日期/排序列
  const dateField =
    (override.dateField && fieldNames.includes(override.dateField) && override.dateField) ||
    visibleFields.find((f) => f.kind === 'date' && /发布|公示|更新|日期|时间|date/i.test(f.name))?.name ||
    visibleFields.find((f) => f.kind === 'date')?.name ||
    visibleFields.find((f) => /发布日期|公示时间|更新时间|日期|时间/i.test(f.name))?.name ||
    '';

  // 3. 筛选列（优先单选/多选/低基数短文本）
  let filterFields = (override.pinnedFilters || []).filter((name) => fieldNames.includes(name));
  if (filterFields.length === 0) {
    const scored = [];
    for (const f of visibleFields) {
      if (f.name === titleField || f.kind === 'url' || f.kind === 'attachment') continue;
      const distinct = new Set();
      let maxLen = 0;
      for (const r of records) {
        const cell = r.fields[f.name];
        if (!cell) continue;
        const vals = cell.tags?.length ? cell.tags : cell.text ? [cell.text] : [];
        for (const v of vals) {
          distinct.add(v);
          if (v.length > maxLen) maxLen = v.length;
        }
      }
      if (distinct.size >= 2 && distinct.size <= 30 && maxLen <= 32) {
        const weight = f.kind === 'single_select' ? 3 : f.kind === 'multi_select' ? 2 : 1;
        scored.push({ name: f.name, weight, count: distinct.size });
      }
    }
    scored.sort((a, b) => b.weight - a.weight || a.count - b.count);
    filterFields = scored.slice(0, 4).map((s) => s.name);
  }

  // 4. 卡片摘要列（除去标题和长文本，保留 4-6 个最有信息量的列）
  let cardFields = (override.cardFields || []).filter((name) => fieldNames.includes(name));
  if (cardFields.length === 0) {
    cardFields = visibleFields
      .filter((f) => f.name !== titleField)
      .slice(0, 6)
      .map((f) => f.name);
  }

  // 4.5 表格优先展示列
  let tableFields = (override.tableFields || []).filter((name) => fieldNames.includes(name));
  if (tableFields.length === 0) {
    tableFields = fieldNames.slice(0, 8);
  }

  // 5. 数值统计列
  const numberFields = visibleFields.filter((f) => f.kind === 'number').map((f) => f.name);

  return {
    titleField,
    dateField,
    defaultSortOrder: override.defaultSortOrder || 'desc',
    filterFields,
    cardFields,
    tableFields,
    hiddenFields: [...hiddenSet],
    numberFields,
    visibleFieldNames: fieldNames
  };
}

/**
 * 构建标准化表格快照，并与上次同步状态比对得出本周新增/更新标记
 */
export function buildTableSnapshot({
  tableId,
  tableName,
  rawFields,
  rawRecords,
  previousHashes = {},
  override = {}
}) {
  const fields = rawFields.map(normalizeFieldMeta);
  const fieldByName = new Map(fields.map((f) => [f.name, f]));

  const nextHashes = {};
  let added = 0;
  let updated = 0;

  const records = rawRecords.map((rawRec, index) => {
    const id = rawRec.record_id || `rec_${index + 1}`;
    const rawMap = rawRec.fields || {};
    const normalizedFields = {};

    for (const field of fields) {
      normalizedFields[field.name] = normalizeFieldValue(rawMap[field.name], field);
    }
    // 兼容 records 中出现但 fields 元数据中未列出的字段
    for (const [key, val] of Object.entries(rawMap)) {
      if (!fieldByName.has(key)) {
        const inferred = { id: key, name: key, type: 1, kind: 'text', isPrimary: false, options: [] };
        fields.push(inferred);
        fieldByName.set(key, inferred);
        normalizedFields[key] = normalizeFieldValue(val, inferred);
      }
    }

    const hash = hashRecordFields(normalizedFields);
    nextHashes[id] = hash;

    let change = 'unchanged';
    if (Object.keys(previousHashes).length > 0) {
      if (!previousHashes[id]) {
        change = 'new';
        added++;
      } else if (previousHashes[id] !== hash) {
        change = 'updated';
        updated++;
      }
    }

    return {
      id,
      change,
      createdTime: rawRec.created_time || null,
      lastModifiedTime: rawRec.last_modified_time || null,
      fields: normalizedFields
    };
  });

  const removed =
    Object.keys(previousHashes).length > 0
      ? Object.keys(previousHashes).filter((oldId) => !nextHashes[oldId]).length
      : 0;

  const display = inferDisplaySchema(fields, records, override);

  return {
    table: {
      tableId,
      tableName,
      totalCount: records.length,
      weeklyDiff: { added, updated, removed },
      fields,
      display,
      records
    },
    hashes: nextHashes
  };
}
