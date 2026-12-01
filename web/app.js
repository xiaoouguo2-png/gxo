const state = {
  snapshot: null,
  rawEncrypted: null,
  activeTableIndex: 0,
  search: '',
  weeklyOnly: false,
  filters: {},
  sortBy: '',
  sortDir: 'desc',
  viewMode: window.innerWidth < 768 ? 'cards' : 'cards',
  userPinnedView: false,
  page: 1,
  deferredPrompt: null
};

const $ = (id) => document.getElementById(id);

function escapeHtml(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function formatDateTime(iso) {
  if (!iso) return '未知';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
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

function tagColorClass(label) {
  let hash = 0;
  for (let i = 0; i < label.length; i++) {
    hash = (hash * 31 + label.charCodeAt(i)) >>> 0;
  }
  return `badge-c${hash % 6}`;
}

function base64ToBytes(base64) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function decryptBrowserSnapshot(payload, passcode) {
  const enc = new TextEncoder();
  const keyMaterial = await window.crypto.subtle.importKey(
    'raw',
    enc.encode(passcode),
    { name: 'PBKDF2' },
    false,
    ['deriveKey']
  );
  const aesKey = await window.crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: base64ToBytes(payload.salt),
      iterations: payload.iterations || 120000,
      hash: 'SHA-256'
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['decrypt']
  );
  const plaintext = await window.crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: base64ToBytes(payload.iv) },
    aesKey,
    base64ToBytes(payload.ciphertext)
  );
  return JSON.parse(new TextDecoder().decode(plaintext));
}

function getActiveTable() {
  return state.snapshot?.tables?.[state.activeTableIndex] || null;
}

function getFilteredRecords(table) {
  if (!table) return [];
  const q = state.search.trim().toLowerCase();

  const filtered = table.records.filter((rec) => {
    if (state.weeklyOnly && rec.change === 'unchanged') return false;

    for (const [fieldName, selectedVal] of Object.entries(state.filters)) {
      if (!selectedVal) continue;
      const cell = rec.fields[fieldName];
      if (!cell) return false;
      const values = cell.tags?.length ? cell.tags : cell.text ? [cell.text] : [];
      if (!values.includes(selectedVal)) return false;
    }

    if (q) {
      const matched = Object.values(rec.fields).some((cell) =>
        (cell?.text || '').toLowerCase().includes(q)
      );
      if (!matched) return false;
    }
    return true;
  });

  const sortField = state.sortBy || table.display.dateField || '';
  const dir = state.sortDir === 'asc' ? 1 : -1;

  if (sortField) {
    filtered.sort((a, b) => {
      const ca = a.fields[sortField];
      const cb = b.fields[sortField];
      if (ca?.timestamp != null || cb?.timestamp != null) {
        return ((ca?.timestamp ?? -Infinity) - (cb?.timestamp ?? -Infinity)) * dir;
      }
      if (ca?.number != null || cb?.number != null) {
        return ((ca?.number ?? -Infinity) - (cb?.number ?? -Infinity)) * dir;
      }
      return (ca?.text || '').localeCompare(cb?.text || '', 'zh-CN') * dir;
    });
  }

  return filtered;
}

function renderTableTabs() {
  const tabsEl = $('tableTabs');
  const tables = state.snapshot.tables || [];
  if (tables.length <= 1) {
    tabsEl.classList.add('hidden');
    return;
  }
  tabsEl.classList.remove('hidden');
  tabsEl.innerHTML = tables
    .map(
      (t, idx) => `
      <button
        type="button"
        class="tab-btn ${idx === state.activeTableIndex ? 'active' : ''}"
        data-table-idx="${idx}"
      >${escapeHtml(t.tableName)} (${t.totalCount})</button>`
    )
    .join('');

  tabsEl.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.activeTableIndex = Number(btn.dataset.tableIdx);
      state.filters = {};
      state.search = '';
      state.weeklyOnly = false;
      state.page = 1;
      $('searchInput').value = '';
      $('weeklyOnlyCheck').checked = false;
      initTableControls();
      renderDashboard();
    });
  });
}

function renderKpis(table, filtered) {
  const diff = table.weeklyDiff || { added: 0, updated: 0, removed: 0 };
  const kpis = [
    { label: '记录总数', value: table.totalCount, sub: table.tableName, tone: '' },
    { label: '当前筛选结果', value: filtered.length, sub: `占总量 ${table.totalCount ? Math.round((filtered.length / table.totalCount) * 100) : 0}%`, tone: 'accent-blue' },
    { label: '本周新增', value: `+${diff.added}`, sub: '较上次快照新增条目', tone: 'accent-green' },
    { label: '本周更新', value: `${diff.updated}`, sub: diff.removed ? `另减少 ${diff.removed} 条` : '内容有修订的条目', tone: 'accent-amber' }
  ];

  // 若存在数值字段，自动追加第一个数值字段的均值/合计
  const numField = table.display.numberFields?.[0];
  if (numField) {
    const nums = filtered.map((r) => r.fields[numField]?.number).filter((n) => typeof n === 'number');
    if (nums.length > 0) {
      const sum = nums.reduce((a, b) => a + b, 0);
      const avg = sum / nums.length;
      kpis.push({
        label: `${numField}（均值）`,
        value: Number.isInteger(avg) ? avg : avg.toFixed(1),
        sub: `合计 ${Number.isInteger(sum) ? sum : sum.toFixed(1)}（${nums.length} 条）`,
        tone: ''
      });
    }
  }

  $('kpiGrid').innerHTML = kpis
    .map(
      (k) => `
      <div class="kpi-card">
        <div class="kpi-label">${escapeHtml(k.label)}</div>
        <div class="kpi-value ${k.tone}">${escapeHtml(k.value)}</div>
        <div class="kpi-sub">${escapeHtml(k.sub)}</div>
      </div>`
    )
    .join('');
}

function formatLinkLabel(link) {
  const label = (link?.label || '').trim();
  const href = (link?.href || '').trim();
  if (label && !/^https?:\/\//i.test(label)) return label;
  try {
    const host = new URL(href).hostname.replace(/^www\./, '');
    return `查看原文 (${host})`;
  } catch {
    return '查看原文';
  }
}

function renderChart(table) {
  const section = $('chartSection');
  const candidates = table.display.filterFields || [];
  if (candidates.length === 0 || table.records.length === 0) {
    section.classList.add('hidden');
    return;
  }

  let primaryFilter = '';
  let entries = [];
  for (const fname of candidates) {
    const counts = new Map();
    for (const r of table.records) {
      const cell = r.fields[fname];
      const vals = cell?.tags?.length ? cell.tags : cell?.text ? [cell.text] : ['未分类'];
      for (const v of vals) {
        counts.set(v, (counts.get(v) || 0) + 1);
      }
    }
    const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8);
    if (sorted.length >= 2) {
      primaryFilter = fname;
      entries = sorted;
      break;
    }
  }

  if (!primaryFilter || entries.length < 2) {
    section.classList.add('hidden');
    return;
  }

  const maxCount = entries[0][1] || 1;
  const activeVal = state.filters[primaryFilter] || '';
  section.classList.remove('hidden');
  $('chartTitle').textContent = `按「${primaryFilter}」分布`;

  $('chartBars').innerHTML = entries
    .map(([name, count]) => {
      const pct = Math.max(6, Math.round((count / maxCount) * 100));
      const isActive = activeVal === name;
      return `
        <button type="button" class="chart-item ${isActive ? 'active' : ''}" data-chart-val="${escapeHtml(name)}">
          <div class="chart-item-head">
            <span class="chart-item-name">${escapeHtml(name)}</span>
            <span class="chart-item-count">${count}</span>
          </div>
          <div class="chart-track"><div class="chart-fill" style="width:${pct}%"></div></div>
        </button>`;
    })
    .join('');

  $('chartBars').querySelectorAll('.chart-item').forEach((btn) => {
    btn.addEventListener('click', () => {
      const val = btn.dataset.chartVal;
      state.filters[primaryFilter] = state.filters[primaryFilter] === val ? '' : val;
      state.page = 1;
      syncFilterSelects();
      renderDashboard();
    });
  });
}

function initTableControls() {
  const table = getActiveTable();
  if (!table) return;

  // 排序选项
  const sortSelect = $('sortSelect');
  const sortOptions = [];
  if (table.display.dateField) {
    sortOptions.push({ val: `${table.display.dateField}:desc`, label: `按 ${table.display.dateField}（最新优先）` });
    sortOptions.push({ val: `${table.display.dateField}:asc`, label: `按 ${table.display.dateField}（最早优先）` });
  }
  for (const nf of table.display.numberFields || []) {
    sortOptions.push({ val: `${nf}:desc`, label: `按 ${nf}（从高到低）` });
    sortOptions.push({ val: `${nf}:asc`, label: `按 ${nf}（从低到高）` });
  }
  if (table.display.titleField) {
    sortOptions.push({ val: `${table.display.titleField}:asc`, label: `按 ${table.display.titleField}（A→Z）` });
  }
  sortOptions.push({ val: ':desc', label: '保持飞书表格原始顺序' });

  state.sortBy = table.display.dateField || '';
  state.sortDir = table.display.defaultSortOrder || 'desc';

  sortSelect.innerHTML = sortOptions
    .map((o) => `<option value="${escapeHtml(o.val)}">${escapeHtml(o.label)}</option>`)
    .join('');

  // 动态筛选下拉框
  const filterRow = $('filterRow');
  filterRow.innerHTML = '';
  for (const fieldName of table.display.filterFields || []) {
    const distinct = new Set();
    for (const r of table.records) {
      const cell = r.fields[fieldName];
      const vals = cell?.tags?.length ? cell.tags : cell?.text ? [cell.text] : [];
      vals.forEach((v) => distinct.add(v));
    }
    if (distinct.size < 2) continue;

    const select = document.createElement('select');
    select.className = 'select-control';
    select.dataset.filterField = fieldName;
    select.setAttribute('aria-label', `按${fieldName}筛选`);
    select.innerHTML =
      `<option value="">全部${escapeHtml(fieldName)}</option>` +
      [...distinct]
        .sort((a, b) => a.localeCompare(b, 'zh-CN'))
        .map((v) => `<option value="${escapeHtml(v)}">${escapeHtml(v)}</option>`)
        .join('');
    select.addEventListener('change', () => {
      state.filters[fieldName] = select.value;
      state.page = 1;
      renderDashboard();
    });
    filterRow.appendChild(select);
  }
}

function syncFilterSelects() {
  document.querySelectorAll('[data-filter-field]').forEach((select) => {
    const fieldName = select.dataset.filterField;
    select.value = state.filters[fieldName] || '';
  });
}

function renderChangeBadge(change) {
  if (change === 'new') return '<span class="badge badge-new">本周新增</span>';
  if (change === 'updated') return '<span class="badge badge-updated">本周更新</span>';
  return '';
}

function renderCellBadges(cell) {
  if (!cell?.tags?.length) return '';
  return cell.tags
    .map((t) => `<span class="badge ${tagColorClass(t)}">${escapeHtml(t)}</span>`)
    .join('');
}

function renderCards(table, pageRecords) {
  const container = $('cardsView');
  const titleField = table.display.titleField;
  const dateField = table.display.dateField;
  const cardFields = table.display.cardFields || [];
  const fieldMetaMap = new Map(table.fields.map((f) => [f.name, f]));

  container.innerHTML = pageRecords
    .map((rec) => {
      const title = rec.fields[titleField]?.text || `记录 ${rec.id}`;
      const badgesHtml = [renderChangeBadge(rec.change)];
      const metaRows = [];

      for (const fname of cardFields) {
        if (fname === titleField || fname === dateField) continue;
        const cell = rec.fields[fname];
        if (!cell || (!cell.text && !cell.tags?.length && !cell.links?.length)) continue;
        const meta = fieldMetaMap.get(fname);
        if ((meta?.kind === 'single_select' || meta?.kind === 'multi_select') && badgesHtml.length < 5) {
          badgesHtml.push(renderCellBadges(cell));
        } else {
          const valHtml = cell.links?.length
            ? `<a class="detail-link" href="${escapeHtml(cell.links[0].href)}" target="_blank" rel="noopener noreferrer" onclick="event.stopPropagation()">${escapeHtml(formatLinkLabel(cell.links[0]))} ↗</a>`
            : escapeHtml(cell.text);
          metaRows.push(
            `<div class="meta-item"><span class="meta-label">${escapeHtml(fname)}</span><span class="meta-val">${valHtml}</span></div>`
          );
        }
      }

      const dateVal = dateField ? rec.fields[dateField]?.text || '' : '';
      return `
        <article class="record-card" data-record-id="${escapeHtml(rec.id)}" tabindex="0">
          ${badgesHtml.filter(Boolean).length ? `<div class="badge-row">${badgesHtml.filter(Boolean).join('')}</div>` : ''}
          <h3 class="card-title">${escapeHtml(title)}</h3>
          <div class="card-meta">${metaRows.slice(0, 4).join('')}</div>
          <div class="card-footer">
            <span>${dateVal ? `${escapeHtml(dateField)}：${escapeHtml(dateVal)}` : '点击查看全部字段'}</span>
            <span>详情 →</span>
          </div>
        </article>`;
    })
    .join('');

  container.querySelectorAll('.record-card').forEach((card) => {
    const open = () => openDrawer(table, card.dataset.recordId);
    card.addEventListener('click', open);
    card.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        open();
      }
    });
  });
}

function renderTable(table, pageRecords) {
  const columns = (
    table.display.tableFields?.length
      ? table.display.tableFields
      : table.display.visibleFieldNames || table.fields.map((f) => f.name)
  ).slice(0, 8);
  const fieldMetaMap = new Map(table.fields.map((f) => [f.name, f]));
  $('tableHead').innerHTML = `
    <tr>
      ${columns.map((c) => `<th>${escapeHtml(c)}</th>`).join('')}
    </tr>`;

  $('tableBody').innerHTML = pageRecords
    .map((rec) => {
      const cells = columns.map((col, idx) => {
        const cell = rec.fields[col];
        const meta = fieldMetaMap.get(col);
        let inner = '';
        if (idx === 0) {
          inner = `${renderChangeBadge(rec.change)} <strong>${escapeHtml(cell?.text || '—')}</strong>`;
        } else if (cell?.tags?.length) {
          inner = `<div class="badge-row">${renderCellBadges(cell)}</div>`;
        } else if (cell?.links?.length) {
          inner = `<a class="detail-link" href="${escapeHtml(cell.links[0].href)}" target="_blank" rel="noopener noreferrer" onclick="event.stopPropagation()">${escapeHtml(formatLinkLabel(cell.links[0]))} ↗</a>`;
        } else if (meta?.kind === 'date' || meta?.kind === 'number') {
          inner = `<div class="cell-nowrap">${escapeHtml(cell?.text || '—')}</div>`;
        } else {
          inner = `<div class="cell-clip">${escapeHtml(cell?.text || '—')}</div>`;
        }
        return `<td>${inner}</td>`;
      });
      return `<tr data-record-id="${escapeHtml(rec.id)}">${cells.join('')}</tr>`;
    })
    .join('');

  $('tableBody').querySelectorAll('tr').forEach((row) => {
    row.addEventListener('click', () => openDrawer(table, row.dataset.recordId));
  });
}

function renderPagination(totalFiltered, pageSize) {
  const nav = $('pagination');
  const totalPages = Math.max(1, Math.ceil(totalFiltered / pageSize));
  if (totalPages <= 1) {
    nav.classList.add('hidden');
    return;
  }
  nav.classList.remove('hidden');
  nav.innerHTML = `
    <button class="btn btn-secondary" type="button" id="prevPageBtn" ${state.page <= 1 ? 'disabled' : ''}>上一页</button>
    <span class="small muted">第 ${state.page} / ${totalPages} 页</span>
    <button class="btn btn-secondary" type="button" id="nextPageBtn" ${state.page >= totalPages ? 'disabled' : ''}>下一页</button>
  `;
  $('prevPageBtn')?.addEventListener('click', () => {
    if (state.page > 1) {
      state.page--;
      renderDashboard();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  });
  $('nextPageBtn')?.addEventListener('click', () => {
    if (state.page < totalPages) {
      state.page++;
      renderDashboard();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  });
}

function openDrawer(table, recordId) {
  const rec = table.records.find((r) => r.id === recordId);
  if (!rec) return;

  const titleField = table.display.titleField;
  $('drawerTitle').textContent = rec.fields[titleField]?.text || `记录 ${rec.id}`;
  $('drawerBadges').innerHTML = renderChangeBadge(rec.change);

  const visibleFields = table.fields.filter(
    (f) => !(table.display.hiddenFields || []).includes(f.name)
  );

  $('drawerBody').innerHTML = visibleFields
    .map((f) => {
      const cell = rec.fields[f.name];
      let content = '<span class="muted">—</span>';
      if (cell?.links?.length) {
        content = cell.links
          .map(
            (l) =>
              `<a class="detail-link" href="${escapeHtml(l.href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(formatLinkLabel(l))} ↗</a>`
          )
          .join('<br/>');
      } else if (cell?.tags?.length) {
        content = `<div class="badge-row">${renderCellBadges(cell)}</div>`;
      } else if (cell?.text) {
        content = escapeHtml(cell.text);
      }
      return `
        <div class="detail-field">
          <div class="detail-label">${escapeHtml(f.name)}</div>
          <div class="detail-value">${content}</div>
        </div>`;
    })
    .join('');

  $('drawerBackdrop').classList.remove('hidden');
  $('detailDrawer').classList.remove('hidden');
  document.body.style.overflow = 'hidden';
}

function closeDrawer() {
  $('drawerBackdrop').classList.add('hidden');
  $('detailDrawer').classList.add('hidden');
  document.body.style.overflow = '';
}

function exportFilteredCsv() {
  const table = getActiveTable();
  if (!table) return;
  const rows = getFilteredRecords(table);
  const cols = table.display.visibleFieldNames || table.fields.map((f) => f.name);
  const escapeCsv = (val) => {
    const str = String(val ?? '');
    return /[",\r\n]/.test(str) ? `"${str.replaceAll('"', '""')}"` : str;
  };
  const lines = [
    cols.map(escapeCsv).join(','),
    ...rows.map((rec) => cols.map((c) => escapeCsv(rec.fields[c]?.text || '')).join(','))
  ];
  const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${table.tableName || 'bitable'}-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

function renderDashboard() {
  const table = getActiveTable();
  if (!table) return;

  const filtered = getFilteredRecords(table);
  const pageSize = state.snapshot.pageSize || 24;
  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  if (state.page > totalPages) state.page = totalPages;

  const start = (state.page - 1) * pageSize;
  const pageRecords = filtered.slice(start, start + pageSize);

  renderTableTabs();
  renderKpis(table, filtered);
  renderChart(table);

  const hasActiveFilters =
    Boolean(state.search.trim()) ||
    state.weeklyOnly ||
    Object.values(state.filters).some(Boolean);
  $('resetFiltersBtn').classList.toggle('hidden', !hasActiveFilters);
  $('resultSummary').textContent = `共匹配 ${filtered.length} 条记录（总计 ${table.totalCount} 条）`;

  const isEmpty = pageRecords.length === 0;
  $('emptyState').classList.toggle('hidden', !isEmpty);
  $('cardsView').classList.toggle('hidden', isEmpty || state.viewMode !== 'cards');
  $('tableView').classList.toggle('hidden', isEmpty || state.viewMode !== 'table');
  $('viewCardsBtn').classList.toggle('active', state.viewMode === 'cards');
  $('viewTableBtn').classList.toggle('active', state.viewMode === 'table');

  if (!isEmpty) {
    if (state.viewMode === 'cards') {
      renderCards(table, pageRecords);
    } else {
      renderTable(table, pageRecords);
    }
  }
  renderPagination(filtered.length, pageSize);
}

function mountSnapshot(snapshot) {
  state.snapshot = snapshot;
  state.activeTableIndex = 0;

  document.title = snapshot.siteTitle || '飞书多维表格数据看板';
  $('siteTitle').textContent = snapshot.siteTitle || '飞书多维表格数据看板';
  $('siteSubtitle').textContent = snapshot.siteSubtitle || '每周自动同步';
  $('syncBadge').textContent = `更新于 ${formatDateTime(snapshot.syncedAt)}`;
  $('footerCadence').textContent = `${snapshot.updateCadenceText || '每周自动同步'} · 最近同步 ${formatDateTime(snapshot.syncedAt)}`;

  $('demoBanner').classList.toggle('hidden', !snapshot.isDemo);
  $('exportBtn').classList.remove('hidden');

  if (snapshot.sourceUrl) {
    const link = $('sourceLinkBtn');
    link.href = snapshot.sourceUrl;
    link.classList.remove('hidden');
  }

  $('unlockView').classList.add('hidden');
  $('errorView').classList.add('hidden');
  $('dashboardView').classList.remove('hidden');

  initTableControls();
  renderDashboard();
}

async function boot() {
  try {
    const res = await fetch(`./data/snapshot.json?t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) throw new Error(`无法读取数据快照 (HTTP ${res.status})`);
    const payload = await res.json();

    if (payload.encrypted) {
      state.rawEncrypted = payload;
      const meta = await fetch(`./data/meta.json?t=${Date.now()}`, { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null);
      if (meta) {
        $('siteTitle').textContent = meta.siteTitle || '飞书多维表格数据看板';
        $('siteSubtitle').textContent = meta.siteSubtitle || '受访问口令保护';
        $('syncBadge').textContent = `更新于 ${formatDateTime(meta.syncedAt)}`;
      }
      const cachedCode = sessionStorage.getItem('feishu_portal_passcode');
      if (cachedCode) {
        try {
          const decrypted = await decryptBrowserSnapshot(payload, cachedCode);
          mountSnapshot(decrypted);
          return;
        } catch {
          sessionStorage.removeItem('feishu_portal_passcode');
        }
      }
      $('unlockView').classList.remove('hidden');
      $('passcodeInput').focus();
      return;
    }

    mountSnapshot(payload);
  } catch (err) {
    $('errorMessage').textContent = err.message || '未知错误';
    $('errorView').classList.remove('hidden');
  }
}

// 事件绑定
$('searchInput').addEventListener('input', (e) => {
  state.search = e.target.value;
  state.page = 1;
  renderDashboard();
});

$('weeklyOnlyCheck').addEventListener('change', (e) => {
  state.weeklyOnly = e.target.checked;
  state.page = 1;
  renderDashboard();
});

$('sortSelect').addEventListener('change', (e) => {
  const [field, dir] = e.target.value.split(':');
  state.sortBy = field || '';
  state.sortDir = dir || 'desc';
  state.page = 1;
  renderDashboard();
});

$('viewCardsBtn').addEventListener('click', () => {
  state.viewMode = 'cards';
  state.userPinnedView = true;
  renderDashboard();
});

$('viewTableBtn').addEventListener('click', () => {
  state.viewMode = 'table';
  state.userPinnedView = true;
  renderDashboard();
});

$('resetFiltersBtn').addEventListener('click', () => {
  state.search = '';
  state.weeklyOnly = false;
  state.filters = {};
  state.page = 1;
  $('searchInput').value = '';
  $('weeklyOnlyCheck').checked = false;
  syncFilterSelects();
  renderDashboard();
});

$('exportBtn').addEventListener('click', exportFilteredCsv);
$('closeDrawerBtn').addEventListener('click', closeDrawer);
$('drawerBackdrop').addEventListener('click', closeDrawer);
$('retryBtn').addEventListener('click', () => window.location.reload());

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeDrawer();
});

$('unlockForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const code = $('passcodeInput').value.trim();
  if (!code || !state.rawEncrypted) return;
  $('unlockError').classList.add('hidden');
  try {
    const decrypted = await decryptBrowserSnapshot(state.rawEncrypted, code);
    sessionStorage.setItem('feishu_portal_passcode', code);
    mountSnapshot(decrypted);
  } catch {
    $('unlockError').textContent = '口令不正确，请重新输入。';
    $('unlockError').classList.remove('hidden');
  }
});

// PWA 注册与“添加到桌面”按钮
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  state.deferredPrompt = e;
  $('installBtn').classList.remove('hidden');
});

$('installBtn').addEventListener('click', async () => {
  if (!state.deferredPrompt) return;
  state.deferredPrompt.prompt();
  await state.deferredPrompt.userChoice;
  state.deferredPrompt = null;
  $('installBtn').classList.add('hidden');
});

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}

boot();
