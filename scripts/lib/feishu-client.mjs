const DEFAULT_API_BASE = 'https://open.feishu.cn/open-apis';

const FEISHU_ERROR_HINTS = {
  99991672: '应用缺少接口权限，请在飞书开放平台为自建应用开通 wiki:wiki:readonly 和 bitable:app:readonly 权限并发布版本。',
  99991663: 'Tenant Access Token 失效或 App ID / App Secret 错误。',
  131006: '无权访问该知识库节点，请确认已将自建应用添加为该知识库空间的成员或文档协作者。',
  1254040: '找不到对应的多维表格或数据表，请检查 FEISHU_APP_TOKEN / FEISHU_TABLE_ID 是否正确。',
  1254302: '无权读取该多维表格，请在多维表格右上角“更多 → 添加文档应用”中授予该自建应用“可阅读”权限。'
};

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class FeishuWikiBitableClient {
  constructor({ appId, appSecret, apiBase = DEFAULT_API_BASE }) {
    if (!appId || !appSecret) {
      throw new Error('缺少 FEISHU_APP_ID 或 FEISHU_APP_SECRET，请先在 .env 或 GitHub Secrets 中配置。');
    }
    this.appId = appId;
    this.appSecret = appSecret;
    this.apiBase = apiBase.replace(/\/+$/, '');
    this.tenantToken = null;
  }

  async authorize() {
    const res = await fetch(`${this.apiBase}/auth/v3/tenant_access_token/internal`, {
      method: 'POST',
      headers: { 'content-type': 'application/json; charset=utf-8' },
      body: JSON.stringify({
        app_id: this.appId,
        app_secret: this.appSecret
      }),
      signal: AbortSignal.timeout(20000)
    });
    const body = await res.json();
    if (!res.ok || body.code !== 0) {
      const hint = FEISHU_ERROR_HINTS[body.code] || '';
      throw new Error(`飞书鉴权失败 (${body.code ?? res.status}): ${body.msg ?? res.statusText} ${hint}`.trim());
    }
    this.tenantToken = body.tenant_access_token;
    return this.tenantToken;
  }

  async request(endpoint, { method = 'GET', query = null, body = null, retries = 3 } = {}) {
    if (!this.tenantToken) {
      await this.authorize();
    }

    const url = new URL(`${this.apiBase}${endpoint}`);
    if (query) {
      for (const [key, value] of Object.entries(query)) {
        if (value !== undefined && value !== null && value !== '') {
          url.searchParams.set(key, String(value));
        }
      }
    }

    let lastError = null;
    for (let attempt = 1; attempt <= retries; attempt++) {
      try {
        const res = await fetch(url, {
          method,
          headers: {
            'content-type': 'application/json; charset=utf-8',
            authorization: `Bearer ${this.tenantToken}`
          },
          body: body ? JSON.stringify(body) : undefined,
          signal: AbortSignal.timeout(30000)
        });

        const payload = await res.json().catch(() => ({}));
        if (res.status === 429 || res.status >= 500) {
          throw new Error(`HTTP ${res.status}: ${payload.msg || res.statusText}`);
        }
        if (payload.code === 99991663 && attempt < retries) {
          this.tenantToken = null;
          await this.authorize();
          continue;
        }
        if (!res.ok || payload.code !== 0) {
          const hint = FEISHU_ERROR_HINTS[payload.code] || '';
          const err = new Error(
            `飞书接口 ${endpoint} 失败 (${payload.code ?? res.status}): ${payload.msg ?? res.statusText}${hint ? `\n提示：${hint}` : ''}`
          );
          err.noRetry = true;
          throw err;
        }
        return payload.data ?? {};
      } catch (err) {
        lastError = err;
        if (err.noRetry || attempt === retries) break;
        await sleep(800 * attempt);
      }
    }

    throw lastError;
  }

  /**
   * 将飞书知识库链接中的 node_token 解析为真实多维表格 app_token
   */
  async resolveWikiNode(nodeToken) {
    const data = await this.request('/wiki/v2/spaces/get_node', {
      query: { token: nodeToken }
    });
    const node = data.node;
    if (!node) {
      throw new Error(`未找到知识库节点 ${nodeToken}，请检查链接和权限。`);
    }
    if (node.obj_type !== 'bitable') {
      throw new Error(`知识库节点 ${nodeToken} 的类型为 ${node.obj_type}，不是多维表格（bitable）。`);
    }
    return {
      appToken: node.obj_token,
      title: node.title || '',
      spaceId: node.space_id || '',
      nodeToken: node.node_token || nodeToken
    };
  }

  async listTables(appToken) {
    const items = [];
    let pageToken = '';
    do {
      const data = await this.request(`/bitable/v1/apps/${encodeURIComponent(appToken)}/tables`, {
        query: { page_size: 100, page_token: pageToken }
      });
      if (Array.isArray(data.items)) items.push(...data.items);
      pageToken = data.has_more ? data.page_token : '';
    } while (pageToken);
    return items;
  }

  async listFields(appToken, tableId, viewId = '') {
    const items = [];
    let pageToken = '';
    do {
      const data = await this.request(
        `/bitable/v1/apps/${encodeURIComponent(appToken)}/tables/${encodeURIComponent(tableId)}/fields`,
        {
          query: { page_size: 100, view_id: viewId, page_token: pageToken }
        }
      );
      if (Array.isArray(data.items)) items.push(...data.items);
      pageToken = data.has_more ? data.page_token : '';
    } while (pageToken);
    return items;
  }

  async listRecords(appToken, tableId, viewId = '') {
    const items = [];
    let pageToken = '';
    do {
      const data = await this.request(
        `/bitable/v1/apps/${encodeURIComponent(appToken)}/tables/${encodeURIComponent(tableId)}/records`,
        {
          query: {
            page_size: 500,
            view_id: viewId,
            display_formula_ref: 'true',
            automatic_fields: 'true',
            page_token: pageToken
          }
        }
      );
      if (Array.isArray(data.items)) items.push(...data.items);
      pageToken = data.has_more ? data.page_token : '';
    } while (pageToken);
    return items;
  }
}
