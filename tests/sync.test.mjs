import test from 'node:test';
import assert from 'node:assert/strict';
import { buildTableSnapshot, normalizeFieldValue, normalizeFieldMeta } from '../scripts/lib/normalize.mjs';
import { encryptSnapshot, decryptSnapshot } from '../scripts/lib/crypto.mjs';
import { parseCsv } from '../scripts/import-local.mjs';
import { buildTableMarkdownDoc } from '../scripts/lib/ima-markdown.mjs';

test('normalizeFieldValue handles all Feishu Bitable field types safely', () => {
  const richText = normalizeFieldValue(
    [{ text: '中海建筑', type: 'text' }, { text: '鲁班奖', type: 'text' }],
    normalizeFieldMeta({ field_name: '标题', type: 1 })
  );
  assert.equal(richText.text, '中海建筑鲁班奖');

  const dateVal = normalizeFieldValue(
    Date.parse('2026-11-30T00:00:00+08:00'),
    normalizeFieldMeta({ field_name: '发布日期', type: 5, property: { date_formatter: 'yyyy-MM-dd' } })
  );
  assert.equal(dateVal.text, '2026-11-30');
  assert.equal(typeof dateVal.timestamp, 'number');

  const multiSelect = normalizeFieldValue(
    ['国家级', '智能建造'],
    normalizeFieldMeta({ field_name: '标签', type: 4 })
  );
  assert.deepEqual(multiSelect.tags, ['国家级', '智能建造']);
  assert.equal(multiSelect.text, '国家级、智能建造');

  const urlObj = normalizeFieldValue(
    { text: '查看原文', link: 'https://example.com/a?x=1' },
    normalizeFieldMeta({ field_name: '链接', type: 15 })
  );
  assert.equal(urlObj.links.length, 1);
  assert.equal(urlObj.links[0].href, 'https://example.com/a?x=1');

  // 禁止 javascript: 等不安全协议链接
  const unsafeUrl = normalizeFieldValue(
    { text: '恶意链接', link: 'javascript:alert(1)' },
    normalizeFieldMeta({ field_name: '链接', type: 15 })
  );
  assert.equal(unsafeUrl.links.length, 0);

  // 公式字段解包
  const formulaVal = normalizeFieldValue(
    { type: 2, value: [98.5] },
    normalizeFieldMeta({ field_name: '得分', type: 20 })
  );
  assert.equal(formulaVal.number, 98.5);
  assert.equal(formulaVal.text, '98.5');

  // 人员字段
  const userVal = normalizeFieldValue(
    [{ id: 'ou_1', name: '张三' }, { id: 'ou_2', name: '李四' }],
    normalizeFieldMeta({ field_name: '负责人', type: 11 })
  );
  assert.equal(userVal.text, '张三、李四');
});

test('buildTableSnapshot tracks weekly added, updated, and removed records', () => {
  const rawFields = [
    { field_id: 'f1', field_name: '标题', type: 1, is_primary: true },
    { field_id: 'f2', field_name: '分类', type: 3 }
  ];

  const week1 = buildTableSnapshot({
    tableId: 'tbl_1',
    tableName: '台账',
    rawFields,
    rawRecords: [
      { record_id: 'r1', fields: { '标题': '项目A', '分类': '质量' } },
      { record_id: 'r2', fields: { '标题': '项目B', '分类': '科技' } }
    ]
  });
  assert.equal(week1.table.weeklyDiff.added, 0);
  assert.equal(week1.table.totalCount, 2);

  const week2 = buildTableSnapshot({
    tableId: 'tbl_1',
    tableName: '台账',
    rawFields,
    rawRecords: [
      { record_id: 'r1', fields: { '标题': '项目A（修订）', '分类': '质量' } },
      { record_id: 'r3', fields: { '标题': '项目C', '分类': '质量' } }
    ],
    previousHashes: week1.hashes
  });

  assert.deepEqual(week2.table.weeklyDiff, { added: 1, updated: 1, removed: 1 });
  const byId = Object.fromEntries(week2.table.records.map((r) => [r.id, r.change]));
  assert.equal(byId.r1, 'updated');
  assert.equal(byId.r3, 'new');
});

test('AES-256-GCM snapshot encryption is compatible with both Node and Web Crypto API', async () => {
  const sample = { siteTitle: '测试看板', totalRecords: 2, items: ['中海建筑', '飞书'] };
  const passcode = 'TeamSecret#2026';
  const encrypted = encryptSnapshot(sample, passcode);

  assert.equal(encrypted.encrypted, true);
  assert.deepEqual(decryptSnapshot(encrypted, passcode), sample);
  assert.throws(() => decryptSnapshot(encrypted, 'wrong-passcode'));

  // 使用 Web Crypto API（与浏览器 web/app.js 完全一致的算法）解密验证
  const keyMaterial = await globalThis.crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(passcode),
    { name: 'PBKDF2' },
    false,
    ['deriveKey']
  );
  const aesKey = await globalThis.crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: Buffer.from(encrypted.salt, 'base64'),
      iterations: encrypted.iterations,
      hash: 'SHA-256'
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['decrypt']
  );
  const plainBuf = await globalThis.crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: Buffer.from(encrypted.iv, 'base64') },
    aesKey,
    Buffer.from(encrypted.ciphertext, 'base64')
  );
  assert.deepEqual(JSON.parse(new TextDecoder().decode(plainBuf)), sample);
});

test('parseCsv handles UTF-8 BOM, quoted commas, escaped quotes, and multiline cells', () => {
  const csv = '\uFEFF标题,备注,状态\r\n"项目""甲"",一期","第一行\n第二行",已确认\r\n项目乙,普通,待核验\r\n';
  const rows = parseCsv(csv);
  assert.equal(rows.length, 3);
  assert.deepEqual(rows[0], ['标题', '备注', '状态']);
  assert.deepEqual(rows[1], ['项目"甲",一期', '第一行\n第二行', '已确认']);
  assert.deepEqual(rows[2], ['项目乙', '普通', '待核验']);
});

test('buildTableMarkdownDoc formats clean RAG-ready Markdown and strips local image paths', () => {
  const { table } = buildTableSnapshot({
    tableId: 'tbl_demo',
    tableName: '质量舆情事件',
    rawFields: [
      { field_id: 'f1', field_name: '事件名称', type: 1, is_primary: true },
      { field_id: 'f2', field_name: '城市', type: 3 },
      { field_id: 'f3', field_name: '简要经过', type: 1 },
      { field_id: 'f4', field_name: '新闻链接', type: 15 }
    ],
    rawRecords: [
      {
        record_id: 'r1',
        fields: {
          '事件名称': '某项目外墙空鼓整改通报',
          '城市': '澳门',
          '简要经过': '现场已停工整改 ![本地图](file:///C:/a.png)',
          '新闻链接': { text: '政府通报', link: 'https://example.com/news/1' }
        }
      }
    ]
  });
  table.records[0].change = 'new';

  const doc = buildTableMarkdownDoc(table, { syncedAt: '2026-12-01T08:00:00+08:00' });
  assert.equal(doc.title, '质量舆情事件（2026-12-01 更新）');
  assert.match(doc.content, /### 1\. 某项目外墙空鼓整改通报 【本周新增】/);
  assert.match(doc.content, /\[政府通报\]\(https:\/\/example\.com\/news\/1\)/);
  assert.doesNotMatch(doc.content, /file:\/\/\//);
  assert.equal(doc.contentHash.length, 16);
});
