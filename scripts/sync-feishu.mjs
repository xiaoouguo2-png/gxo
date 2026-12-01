import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadDotEnv } from './lib/env.mjs';
import { FeishuWikiBitableClient } from './lib/feishu-client.mjs';
import { buildTableSnapshot } from './lib/normalize.mjs';
import { encryptSnapshot } from './lib/crypto.mjs';
import { createDemoRawTable } from './lib/demo-data.mjs';
import { syncSnapshotToIma } from './sync-ima.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const WEB_DATA_DIR = path.join(ROOT_DIR, 'web', 'data');
const STATE_PATH = path.join(ROOT_DIR, 'data', 'sync-state.json');
const DISPLAY_CONFIG_PATH = path.join(ROOT_DIR, 'config', 'display.json');

async function readJsonIfExists(filePath, fallback) {
  try {
    return JSON.parse(await fs.readFile(filePath, 'utf8'));
  } catch (err) {
    if (err.code === 'ENOENT') return fallback;
    throw err;
  }
}

export async function runSync({ demo = false } = {}) {
  await loadDotEnv(ROOT_DIR);

  const displayConfig = await readJsonIfExists(DISPLAY_CONFIG_PATH, {});
  const prevState = await readJsonIfExists(STATE_PATH, { tables: {} });

  const siteTitle = process.env.SITE_TITLE || displayConfig.siteTitle || '飞书多维表格数据看板';
  const siteSubtitle = process.env.SITE_SUBTITLE || displayConfig.siteSubtitle || '每周自动同步';
  const accessCode = (process.env.SITE_ACCESS_CODE || '').trim();
  const wikiNodeToken = (process.env.FEISHU_WIKI_NODE_TOKEN || 'WZpEwKQ81irUr4ktFZ8c5Ua7nQb').trim();
  const explicitAppToken = (process.env.FEISHU_APP_TOKEN || '').trim();
  const targetTableId = (process.env.FEISHU_TABLE_ID || '').trim();
  const targetViewId = (process.env.FEISHU_VIEW_ID || '').trim();

  let docTitle = siteTitle;
  const tables = [];
  const nextStateTables = {};
  let isDemo = demo;

  if (demo) {
    const demoTable = createDemoRawTable();
    const { table, hashes } = buildTableSnapshot({
      ...demoTable,
      previousHashes: { demo_rec_02: 'old_hash', demo_rec_03: 'same', demo_rec_04: 'same' },
      override: displayConfig.tableOverrides?.[demoTable.tableId] || {}
    });
    // 让演示数据展示“本周新增 / 更新”的直观效果
    if (table.records[0]) table.records[0].change = 'new';
    if (table.records[1]) table.records[1].change = 'updated';
    if (table.records[2]) table.records[2].change = 'unchanged';
    if (table.records[3]) table.records[3].change = 'unchanged';
    table.weeklyDiff = { added: 1, updated: 1, removed: 0 };
    tables.push(table);
    nextStateTables[table.tableId] = hashes;
  } else {
    const client = new FeishuWikiBitableClient({
      appId: process.env.FEISHU_APP_ID,
      appSecret: process.env.FEISHU_APP_SECRET,
      apiBase: process.env.FEISHU_API_BASE || undefined
    });

    let appToken = explicitAppToken;
    if (!appToken) {
      console.log(`[1/4] 正在解析飞书知识库节点 ${wikiNodeToken} ...`);
      const resolved = await client.resolveWikiNode(wikiNodeToken);
      appToken = resolved.appToken;
      if (resolved.title && !process.env.SITE_TITLE) {
        docTitle = resolved.title;
      }
      console.log(`      已获取多维表格 app_token: ${appToken}（文档名：${resolved.title || '未命名'}）`);
    }

    console.log(`[2/4] 正在读取数据表列表...`);
    const allTables = await client.listTables(appToken);
    const selectedTables = targetTableId
      ? allTables.filter((t) => t.table_id === targetTableId)
      : allTables;

    if (selectedTables.length === 0) {
      if (targetTableId) {
        selectedTables.push({ table_id: targetTableId, name: '主数据表' });
      } else {
        throw new Error('该多维表格下没有可同步的数据表。');
      }
    }

    console.log(`[3/4] 开始拉取 ${selectedTables.length} 张数据表的字段与记录...`);
    for (const metaTable of selectedTables) {
      const tableId = metaTable.table_id;
      const tableName = metaTable.name || tableId;
      const [rawFields, rawRecords] = await Promise.all([
        client.listFields(appToken, tableId, targetViewId),
        client.listRecords(appToken, tableId, targetViewId)
      ]);
      const built = buildTableSnapshot({
        tableId,
        tableName,
        rawFields,
        rawRecords,
        previousHashes: prevState.tables?.[tableId] || {},
        override: displayConfig.tableOverrides?.[tableId] || {}
      });
      tables.push(built.table);
      nextStateTables[tableId] = built.hashes;
      console.log(
        `      ✓ ${tableName} (${tableId}): ${built.table.totalCount} 条记录（本周新增 ${built.table.weeklyDiff.added} / 更新 ${built.table.weeklyDiff.updated}）`
      );
    }
  }

  const syncedAt = new Date().toISOString();
  const totalRecords = tables.reduce((sum, t) => sum + t.totalCount, 0);
  const weeklyDiff = tables.reduce(
    (acc, t) => ({
      added: acc.added + t.weeklyDiff.added,
      updated: acc.updated + t.weeklyDiff.updated,
      removed: acc.removed + t.weeklyDiff.removed
    }),
    { added: 0, updated: 0, removed: 0 }
  );

  const snapshot = {
    version: 1,
    isDemo,
    syncedAt,
    siteTitle: docTitle,
    siteSubtitle,
    updateCadenceText: displayConfig.updateCadenceText || '每周自动更新',
    sourceUrl: displayConfig.sourceUrl || '',
    pageSize: displayConfig.pageSize || 24,
    totalRecords,
    weeklyDiff,
    tables
  };

  await fs.mkdir(WEB_DATA_DIR, { recursive: true });
  await fs.mkdir(path.dirname(STATE_PATH), { recursive: true });

  const outputPayload = accessCode ? encryptSnapshot(snapshot, accessCode) : snapshot;
  await fs.writeFile(
    path.join(WEB_DATA_DIR, 'snapshot.json'),
    JSON.stringify(outputPayload, null, 2),
    'utf8'
  );

  const meta = {
    version: 1,
    isDemo,
    encrypted: Boolean(accessCode),
    syncedAt,
    siteTitle: docTitle,
    siteSubtitle,
    updateCadenceText: snapshot.updateCadenceText,
    totalRecords,
    weeklyDiff,
    tableCount: tables.length
  };
  await fs.writeFile(
    path.join(WEB_DATA_DIR, 'meta.json'),
    JSON.stringify(meta, null, 2),
    'utf8'
  );

  if (!isDemo) {
    await fs.writeFile(
      STATE_PATH,
      JSON.stringify({ syncedAt, tables: nextStateTables }, null, 2),
      'utf8'
    );
  }

  console.log(
    `[4/4] 同步完成！共 ${totalRecords} 条记录，已写入 web/data/snapshot.json${accessCode ? '（已启用 AES-256-GCM 口令加密）' : ''}。`
  );

  if (!isDemo && !process.argv.includes('--skip-ima')) {
    await syncSnapshotToIma(snapshot);
  }

  return { meta, snapshot };
}

const isCli = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isCli) {
  const demo = process.argv.includes('--demo');
  runSync({ demo }).catch((err) => {
    console.error('同步失败：', err.message || err);
    process.exitCode = 1;
  });
}
