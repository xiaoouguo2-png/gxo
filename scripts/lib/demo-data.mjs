/**
 * 首次预览演示数据（配置飞书 App ID / Secret 并同步后将被真实表格数据全量替换）
 */
export function createDemoRawTable() {
  const rawFields = [
    { field_id: 'fld1', field_name: '标题', type: 1, is_primary: true },
    {
      field_id: 'fld2',
      field_name: '类别',
      type: 3,
      property: {
        options: [
          { id: 'opt1', name: '质量奖项', color: 1 },
          { id: 'opt2', name: '科技成果', color: 2 },
          { id: 'opt3', name: '行业标准', color: 3 },
          { id: 'opt4', name: 'AI 与数字化', color: 4 }
        ]
      }
    },
    {
      field_id: 'fld3',
      field_name: '核验状态',
      type: 3,
      property: {
        options: [
          { id: 'st1', name: '已确认', color: 2 },
          { id: 'st2', name: '待核验', color: 5 }
        ]
      }
    },
    { field_id: 'fld4', field_name: '发布单位', type: 1 },
    { field_id: 'fld5', field_name: '发布日期', type: 5, property: { date_formatter: 'yyyy-MM-dd' } },
    {
      field_id: 'fld6',
      field_name: '标签',
      type: 4,
      property: {
        options: [
          { id: 'tg1', name: '国家级', color: 0 },
          { id: 'tg2', name: '省级', color: 1 },
          { id: 'tg3', name: '智能建造', color: 3 },
          { id: 'tg4', name: '绿色施工', color: 2 }
        ]
      }
    },
    { field_id: 'fld7', field_name: '综合评分', type: 2 },
    { field_id: 'fld8', field_name: '摘要', type: 1 },
    { field_id: 'fld9', field_name: '原始网页', type: 15 }
  ];

  const rawRecords = [
    {
      record_id: 'demo_rec_01',
      fields: {
        '标题': '【示例数据】2026 年度中国建设工程鲁班奖（国家优质工程）公示名单跟踪',
        '类别': '质量奖项',
        '核验状态': '已确认',
        '发布单位': '中国建筑业协会',
        '发布日期': Date.parse('2026-11-26T00:00:00+08:00'),
        '标签': ['国家级', '绿色施工'],
        '综合评分': 95,
        '摘要': '本条为内置演示记录。配置飞书自建应用密钥并执行 npm run sync（或在 GitHub Actions 运行每周同步）后，将自动替换为 tblqxysMtQyoVW4U 的实时数据。',
        '原始网页': { text: '查看飞书多维表格源链接', link: 'https://cohlzhtweb.feishu.cn/wiki/WZpEwKQ81irUr4ktFZ8c5Ua7nQb?table=tblqxysMtQyoVW4U&from=navigation' }
      }
    },
    {
      record_id: 'demo_rec_02',
      fields: {
        '标题': '【示例数据】广东省建设工程优质结构奖与智能建造试点项目评审通知',
        '类别': '科技成果',
        '核验状态': '已确认',
        '发布单位': '广东省建筑业协会',
        '发布日期': Date.parse('2026-11-23T00:00:00+08:00'),
        '标签': ['省级', '智能建造'],
        '综合评分': 89,
        '摘要': '展示多维表格单选、多选标签、数字评分、日期排序、超链接与全文检索的自适应渲染效果。',
        '原始网页': { text: '协会公告入口', link: 'https://www.gdcia.org/' }
      }
    },
    {
      record_id: 'demo_rec_03',
      fields: {
        '标题': '【示例数据】建筑施工企业质量安全数字化验收标准（2026 修订版）发布',
        '类别': '行业标准',
        '核验状态': '待核验',
        '发布单位': '住房和城乡建设部标准定额司',
        '发布日期': Date.parse('2026-11-18T00:00:00+08:00'),
        '标签': ['国家级', '智能建造'],
        '综合评分': 91,
        '摘要': '支持在手机端一键筛选“待核验”或“已确认”条目，点击卡片可展开查看全部字段详情。',
        '原始网页': { text: '官方公告参考', link: 'https://www.mohurd.gov.cn/' }
      }
    },
    {
      record_id: 'demo_rec_04',
      fields: {
        '标题': '【示例数据】大模型辅助施工图纸审查与质量通病预警平台应用案例',
        '类别': 'AI 与数字化',
        '核验状态': '已确认',
        '发布单位': '中国土木工程学会',
        '发布日期': Date.parse('2026-11-15T00:00:00+08:00'),
        '标签': ['智能建造', '绿色施工'],
        '综合评分': 93,
        '摘要': '支持每周定时同步时自动对比上周快照，高亮标记“本周新增”与“本周更新”的数据条目。',
        '原始网页': { text: '查看源表', link: 'https://cohlzhtweb.feishu.cn/wiki/WZpEwKQ81irUr4ktFZ8c5Ua7nQb?table=tblqxysMtQyoVW4U&from=navigation' }
      }
    }
  ];

  return {
    tableId: 'tblqxysMtQyoVW4U',
    tableName: '多维表格（示例数据）',
    rawFields,
    rawRecords
  };
}
