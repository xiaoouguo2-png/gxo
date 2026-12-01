import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadDotEnv } from './lib/env.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const IMA_BASE = 'https://ima.qq.com';

async function imaPost(endpoint, payload, { clientId, apiKey }) {
  const res = await fetch(`${IMA_BASE}${endpoint}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'ima-openapi-clientid': clientId,
      'ima-openapi-apikey': apiKey
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(20000)
  });
  const text = await res.text();
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    throw new Error(`${endpoint} 返回非 JSON (${res.status}): ${text.slice(0, 300)}`);
  }
  if (!res.ok || (body.code !== undefined && body.code !== 0)) {
    throw new Error(`${endpoint} 失败 (${body.code ?? res.status}): ${body.msg || body.message || text.slice(0, 300)}`);
  }
  return body.data ?? body;
}

async function main() {
  await loadDotEnv(ROOT_DIR);
  const clientId = (process.env.IMA_CLIENT_ID || '').trim();
  const apiKey = (process.env.IMA_API_KEY || '').trim();
  if (!clientId || !apiKey) {
    throw new Error('请先在 .env 中填写 IMA_CLIENT_ID 和 IMA_API_KEY。');
  }

  const creds = { clientId, apiKey };
  const query = process.argv[2] ?? '中建澳门';

  console.log(`=== 1. search_knowledge_base (query="${query}") ===`);
  const searchRes = await imaPost('/openapi/wiki/v1/search_knowledge_base', { query, cursor: '', limit: 20 }, creds);
  console.log(JSON.stringify(searchRes, null, 2));

  console.log('\n=== 2. get_addable_knowledge_base_list ===');
  try {
    const addableRes = await imaPost('/openapi/wiki/v1/get_addable_knowledge_base_list', { cursor: '', limit: 20 }, creds);
    console.log(JSON.stringify(addableRes, null, 2));
  } catch (err) {
    console.log('get_addable_knowledge_base_list note:', err.message);
  }

  const list =
    searchRes.info_list ||
    searchRes.knowledge_base_list ||
    searchRes.list ||
    searchRes.items ||
    [];

  const targetKb = list.find((item) => JSON.stringify(item).includes('中建澳门')) || list[0];
  const kbId = targetKb?.id || targetKb?.knowledge_base_id || targetKb?.kb_id;
  if (kbId) {
    console.log(`\n=== 3. get_knowledge_list (kbId=${kbId}) ===`);
    const itemsRes = await imaPost(
      '/openapi/wiki/v1/get_knowledge_list',
      { knowledge_base_id: kbId, folder_id: '', cursor: '', limit: 20 },
      creds
    );
    console.log(JSON.stringify(itemsRes, null, 2));
  }
}

main().catch((err) => {
  console.error(err.message || err);
  process.exitCode = 1;
});
