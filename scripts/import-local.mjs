import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadDotEnv } from './lib/env.mjs';
import { buildTableSnapshot } from './lib/normalize.mjs';
import { encryptSnapshot } from './lib/crypto.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');

/**
 * RFC 4180 CSV 解析器（支持 UTF-8 BOM、双引号转义与单元格内换行）
 */
export function parseCsv(text) {
  const cleaned = text.replace(/^\uFEFF/, '');
  const rows = [];
  let row = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];
    const next = cleaned[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
      i++;
    } else if (ch === '\n' || ch === '\r') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((v) => v.trim() !== ''));
}

async function main() {
  await loadDotEnv(ROOT_DIR);
  const inputPath = process.argv[2];
  if (!inputPath) {
    console.error('用法：npm run import:csv -- <飞书导出的CSV文件路径>');
    process.exitCode = 1;
    return;
  }

  const rawText = await fs.readFile(path.resolve(inputPath), 'utf8');
  const rows = parseCsv(rawText);
  if (rows.length < 2) {
    throw new Error('CSV 文件至少需要包含 1 行表头和 1 行数据。');
  }

  const headers = rows[0].map((h, i) => h.trim() || `列${i + 1}`);
  const rawFields = headers.map((name, idx) => ({
    field_id: `csv_${idx}`,
    field_name: name,
    type: 1,
    is_primary: idx === 0
  }));

  const rawRecords = rows.slice(1).map((cols, idx) => {
    const fields = {};
    headers.forEach((h, colIdx) => {
      fields[h] = (cols[colIdx] ?? '').trim();
    });
    return { record_id: `csv_row_${idx + 1}`, fields };
  });

  const displayConfig = JSON.parse(
    await fs.readFile(path.join(ROOT_DIR, 'config', 'display.json'), 'utf8').catch(() => '{}')
  );
  const statePath = path.join(ROOT_DIR, 'data', 'sync-state.json');
  const prevState = JSON.parse(await fs.readFile(statePath, 'utf8').catch(() => '{"tables":{}}'));

  const tableId = 'tblqxysMtQyoVW4U';
  const tableName = path.basename(inputPath, path.extname(inputPath));
  const { table, hashes } = buildTableSnapshot({
    tableId,
    tableName,
    rawFields,
    rawRecords,
    previousHashes: prevState.tables?.[tableId] || {},
    override: displayConfig.tableOverrides?.[tableId] || {}
  });

  const syncedAt = new Date().toISOString();
  const accessCode = (process.env.SITE_ACCESS_CODE || '').trim();
  const snapshot = {
    version: 1,
    isDemo: false,
    syncedAt,
    siteTitle: process.env.SITE_TITLE || displayConfig.siteTitle || tableName,
    siteSubtitle: process.env.SITE_SUBTITLE || displayConfig.siteSubtitle || '本地 CSV 导入更新',
    updateCadenceText: displayConfig.updateCadenceText || '每周更新',
    sourceUrl: displayConfig.sourceUrl || '',
    pageSize: displayConfig.pageSize || 24,
    totalRecords: table.totalCount,
    weeklyDiff: table.weeklyDiff,
    tables: [table]
  };

  const webDataDir = path.join(ROOT_DIR, 'web', 'data');
  await fs.mkdir(webDataDir, { recursive: true });
  await fs.mkdir(path.dirname(statePath), { recursive: true });

  await fs.writeFile(
    path.join(webDataDir, 'snapshot.json'),
    JSON.stringify(accessCode ? encryptSnapshot(snapshot, accessCode) : snapshot, null, 2),
    'utf8'
  );
  await fs.writeFile(
    path.join(webDataDir, 'meta.json'),
    JSON.stringify(
      {
        version: 1,
        isDemo: false,
        encrypted: Boolean(accessCode),
        syncedAt,
        siteTitle: snapshot.siteTitle,
        siteSubtitle: snapshot.siteSubtitle,
        updateCadenceText: snapshot.updateCadenceText,
        totalRecords: table.totalCount,
        weeklyDiff: table.weeklyDiff,
        tableCount: 1
      },
      null,
      2
    ),
    'utf8'
  );
  await fs.writeFile(
    statePath,
    JSON.stringify({ syncedAt, tables: { [tableId]: hashes } }, null, 2),
    'utf8'
  );

  console.log(`CSV 导入成功：${table.totalCount} 条记录（新增 ${table.weeklyDiff.added} / 更新 ${table.weeklyDiff.updated}）。`);
}

const isCli = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isCli) {
  main().catch((err) => {
    console.error('CSV 导入失败：', err.message || err);
    process.exitCode = 1;
  });
}
