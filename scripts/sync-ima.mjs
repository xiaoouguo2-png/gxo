import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadDotEnv } from './lib/env.mjs';
import { ImaOpenApiClient } from './lib/ima-client.mjs';
import { buildTableMarkdownDoc } from './lib/ima-markdown.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const IMA_STATE_PATH = path.join(ROOT_DIR, 'data', 'ima-sync-state.json');

async function readJsonIfExists(filePath, fallback) {
  try {
    return JSON.parse(await fs.readFile(filePath, 'utf8'));
  } catch (err) {
    if (err.code === 'ENOENT') return fallback;
    throw err;
  }
}

export async function syncSnapshotToIma(snapshot, { force = false, dryRun = false } = {}) {
  const clientId = (process.env.IMA_CLIENT_ID || '').trim();
  const apiKey = (process.env.IMA_API_KEY || '').trim();
  const knowledgeBaseId = (process.env.IMA_KB_ID || '').trim();
  const folderId = (process.env.IMA_FOLDER_ID || '').trim();

  if (!clientId || !apiKey || !knowledgeBaseId) {
    console.log('[ima] 未配置完整 IMA_CLIENT_ID / IMA_API_KEY / IMA_KB_ID，跳过 ima 知识库同步。');
    return { skipped: true, results: [] };
  }

  if (snapshot.isDemo) {
    console.log('[ima] 当前为示例数据，跳过同步到正式 ima 知识库。');
    return { skipped: true, results: [] };
  }

  const prevState = await readJsonIfExists(IMA_STATE_PATH, { tables: {} });
  const client = new ImaOpenApiClient({ clientId, apiKey });

  let existingTitles = new Set();
  if (!dryRun) {
    const existingItems = await client.listFolderItems({ knowledgeBaseId, folderId });
    existingTitles = new Set(existingItems.map((item) => (item.title || '').trim()));
  }

  const nextState = {
    syncedAt: new Date().toISOString(),
    knowledgeBaseId,
    folderId,
    tables: { ...(prevState.tables || {}) }
  };

  const results = [];
  console.log(`[ima] 开始同步 ${snapshot.tables.length} 篇结构化文档至 ima 知识库 (${knowledgeBaseId}${folderId ? ` / ${folderId}` : ''})...`);

  for (const table of snapshot.tables) {
    const doc = buildTableMarkdownDoc(table, snapshot);
    const prevTableState = prevState.tables?.[table.tableId];

    if (!force && prevTableState?.contentHash === doc.contentHash) {
      console.log(`      - 跳过「${table.tableName}」：内容与上次入库一致（hash=${doc.contentHash}）`);
      results.push({ tableId: table.tableId, title: doc.title, action: 'unchanged' });
      continue;
    }

    let uploadTitle = doc.title;
    if (!force && existingTitles.has(uploadTitle)) {
      // 同日内容哈希发生变化时，附加修订时刻避免与当天旧版撞名
      const hhmm = new Intl.DateTimeFormat('zh-CN', {
        timeZone: 'Asia/Shanghai',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false
      }).format(new Date()).replace(':', '');
      uploadTitle = `${table.tableName}（${doc.dateStr}-${hhmm} 更新）`;
    }

    if (dryRun) {
      console.log(`      [dry-run] 将创建并入库：${uploadTitle}（${doc.recordCount} 条，${Buffer.byteLength(doc.content, 'utf8')} 字节）`);
      results.push({ tableId: table.tableId, title: uploadTitle, action: 'dry_run' });
      continue;
    }

    const { docId } = await client.importMarkdownNote({
      title: uploadTitle,
      content: doc.content
    });
    const added = await client.addNoteToKnowledgeBase({
      knowledgeBaseId,
      folderId,
      title: uploadTitle,
      docId
    });

    nextState.tables[table.tableId] = {
      contentHash: doc.contentHash,
      title: uploadTitle,
      docId,
      mediaId: added?.media_id || '',
      syncedAt: nextState.syncedAt
    };

    console.log(`      ✓ 已入库「${uploadTitle}」（${doc.recordCount} 条记录，docId=${docId}）`);
    results.push({ tableId: table.tableId, title: uploadTitle, docId, action: 'uploaded' });
  }

  if (!dryRun) {
    await fs.mkdir(path.dirname(IMA_STATE_PATH), { recursive: true });
    await fs.writeFile(IMA_STATE_PATH, JSON.stringify(nextState, null, 2), 'utf8');
  }

  return { skipped: false, results };
}

const isCli = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isCli) {
  (async () => {
    await loadDotEnv(ROOT_DIR);
    const force = process.argv.includes('--force');
    const dryRun = process.argv.includes('--dry-run');
    const snapshotPath = path.join(ROOT_DIR, 'web', 'data', 'snapshot.json');
    const snapshot = JSON.parse(await fs.readFile(snapshotPath, 'utf8'));
    if (snapshot.encrypted) {
      throw new Error('本地 web/data/snapshot.json 已加密，请直接运行 npm run sync（自动同步飞书并联动入库 ima）。');
    }
    await syncSnapshotToIma(snapshot, { force, dryRun });
  })().catch((err) => {
    console.error('ima 同步失败：', err.message || err);
    process.exitCode = 1;
  });
}
