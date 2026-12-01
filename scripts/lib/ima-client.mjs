const DEFAULT_IMA_BASE = 'https://ima.qq.com';

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class ImaOpenApiClient {
  constructor({ clientId, apiKey, apiBase = DEFAULT_IMA_BASE }) {
    if (!clientId || !apiKey) {
      throw new Error('缺少 IMA_CLIENT_ID 或 IMA_API_KEY。');
    }
    this.clientId = clientId;
    this.apiKey = apiKey;
    this.apiBase = apiBase.replace(/\/+$/, '');
  }

  async post(endpoint, payload, { retries = 3 } = {}) {
    let lastError = null;
    for (let attempt = 1; attempt <= retries; attempt++) {
      try {
        const res = await fetch(`${this.apiBase}${endpoint}`, {
          method: 'POST',
          headers: {
            'content-type': 'application/json; charset=utf-8',
            'ima-openapi-clientid': this.clientId,
            'ima-openapi-apikey': this.apiKey
          },
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(30000)
        });

        const text = await res.text();
        let body = {};
        try {
          body = JSON.parse(text);
        } catch {
          if (res.status >= 500 || res.status === 429) {
            throw new Error(`HTTP ${res.status}: ${text.slice(0, 200)}`);
          }
          const err = new Error(`ima 接口 ${endpoint} 返回非 JSON (${res.status}): ${text.slice(0, 200)}`);
          err.noRetry = true;
          throw err;
        }

        if (res.status === 429 || res.status >= 500) {
          throw new Error(`HTTP ${res.status}: ${body.msg || res.statusText}`);
        }
        if (!res.ok || (body.code !== undefined && body.code !== 0)) {
          const err = new Error(
            `ima 接口 ${endpoint} 失败 (${body.code ?? res.status}): ${body.msg || body.message || text.slice(0, 300)}`
          );
          err.noRetry = true;
          throw err;
        }
        return body.data ?? body;
      } catch (err) {
        lastError = err;
        if (err.noRetry || attempt === retries) break;
        await sleep(800 * attempt);
      }
    }
    throw lastError;
  }

  async listFolderItems({ knowledgeBaseId, folderId = '' }) {
    const items = [];
    let cursor = '';
    for (let page = 0; page < 20; page++) {
      const data = await this.post('/openapi/wiki/v1/get_knowledge_list', {
        knowledge_base_id: knowledgeBaseId,
        folder_id: folderId,
        cursor,
        limit: 20
      });
      if (Array.isArray(data.knowledge_list)) {
        items.push(...data.knowledge_list);
      }
      if (data.is_end || !data.next_cursor) break;
      cursor = data.next_cursor;
    }
    return items;
  }

  async importMarkdownNote({ title, content }) {
    const data = await this.post('/openapi/note/v1/import_doc', {
      content_format: 1,
      title,
      content
    });
    const docId = data.doc_id || data.note_id || data.content_id || data.id;
    if (!docId) {
      throw new Error(`import_doc 未返回 doc_id：${JSON.stringify(data)}`);
    }
    return { docId, raw: data };
  }

  async addNoteToKnowledgeBase({ knowledgeBaseId, folderId = '', title, docId }) {
    const payload = {
      media_type: 11,
      title,
      knowledge_base_id: knowledgeBaseId,
      note_info: {
        content_id: docId
      }
    };
    if (folderId) {
      payload.folder_id = folderId;
    }
    return this.post('/openapi/wiki/v1/add_knowledge', payload);
  }
}
