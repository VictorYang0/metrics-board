/**
 * 飞书取数逻辑，静态同步脚本和线上 API 共用。
 * 只依赖 fetch，保证可运行在 Cloudflare Workers / Node 18+ 环境。
 */

const DEFAULT_CONFIG = {
  spreadsheetToken: '',
  wikiToken: '',
  sheetIds: [],
  dateColumn: '日期',
  valueColumn: '指标',
  goalNameColumn: '目标名称',
  goalValueColumn: '目标值',
  goalLabels: {
    start: '目标开始时间',
    end: '目标结束时间',
    target: '目标指标',
    unit: '指标单位',
  },
  units: {},
  unit: '',
  metricTypes: {},
};

const MAX_DAYS = 360;

export function resolveConfig(input = {}) {
  const sheetIds = Array.isArray(input.sheetIds)
    ? input.sheetIds.filter(Boolean)
    : typeof input.sheetIds === 'string'
      ? input.sheetIds.split(',').map((item) => item.trim()).filter(Boolean)
      : [];

  return {
    ...DEFAULT_CONFIG,
    ...input,
    sheetIds,
    goalLabels: { ...DEFAULT_CONFIG.goalLabels, ...(input.goalLabels ?? {}) },
    units: { ...(input.units ?? {}) },
    metricTypes: { ...(input.metricTypes ?? {}) },
  };
}

let tokenCache = null;

export async function fetchDashboard(configInput, env = {}) {
  const config = resolveConfig(configInput);
  const appId = env.FEISHU_APP_ID;
  const appSecret = env.FEISHU_APP_SECRET;
  if (!appId || !appSecret) {
    throw new Error('缺少 FEISHU_APP_ID / FEISHU_APP_SECRET，请先配置应用凭证');
  }
  if (!config.spreadsheetToken && !config.wikiToken) {
    throw new Error('缺少表格 token：请配置 spreadsheetToken 或 wikiToken');
  }

  const token = await getTenantToken(appId, appSecret);
  const spreadsheetToken =
    config.spreadsheetToken || (await resolveWikiSpreadsheet(config.wikiToken, token));
  const sheets = await listSheets(token, spreadsheetToken);
  const targets = config.sheetIds.length
    ? sheets.filter((sheet) => config.sheetIds.includes(sheet.sheet_id))
    : sheets;
  if (targets.length === 0) {
    throw new Error(`没有找到可读取的工作表，请检查 sheetIds 配置（现有：${sheets.map((s) => s.title).join('、')}）`);
  }

  const metrics = [];
  const dayMap = new Map();
  const rowsBySheet = await loadSheetRows(token, spreadsheetToken, targets);

  for (const sheet of targets) {
    const title = String(sheet.title ?? '').trim() || sheet.sheet_id;
    const rows = rowsBySheet.get(sheet.sheet_id);
    if (!rows) continue;

    const parsed = parseSheet(config, sheet, title, rows);
    if (!parsed) {
      console.warn(`跳过「${title}」：找不到「${config.dateColumn}」「${config.valueColumn}」列或没有有效数据`);
      continue;
    }

    metrics.push(parsed.metric);
    for (const [date, value] of parsed.values) {
      const point = dayMap.get(date) ?? { date };
      point[parsed.metric.key] = value;
      dayMap.set(date, point);
    }
  }

  const days = [...dayMap.values()].sort((a, b) => a.date.localeCompare(b.date)).slice(-MAX_DAYS);
  if (metrics.length === 0 || days.length === 0) {
    throw new Error(
      `没有解析出任何指标数据。请确认每个 tab 首行是「${config.dateColumn} / ${config.valueColumn} / ${config.goalNameColumn} / ${config.goalValueColumn}」`,
    );
  }

  return {
    updatedAt: new Date().toISOString(),
    source: '飞书表格',
    metrics,
    days,
  };
}

async function getTenantToken(appId, appSecret) {
  const now = Date.now();
  if (tokenCache && tokenCache.appId === appId && tokenCache.expiresAt > now + 60_000) {
    return tokenCache.token;
  }

  const res = await fetch('https://open.feishu.cn/open-apis/auth/v3/tenant_access_token/internal', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify({ app_id: appId, app_secret: appSecret }),
  });
  const json = await res.json();
  if (json.code !== 0) {
    throw new Error(`获取 tenant_access_token 失败：${json.code} ${json.msg ?? ''}`);
  }

  tokenCache = {
    appId,
    token: json.tenant_access_token,
    expiresAt: now + (json.expire ?? 7200) * 1000,
  };
  return tokenCache.token;
}

/** 知识库链接 /wiki/{token} 需要先解析成电子表格的 spreadsheet token */
async function resolveWikiSpreadsheet(wikiToken, token) {
  const url =
    'https://open.feishu.cn/open-apis/wiki/v2/spaces/get_node' +
    `?token=${encodeURIComponent(wikiToken)}&obj_type=wiki`;
  const json = await feishuGet(url, token);
  const node = json.data?.node;
  if (!node?.obj_token) {
    throw new Error('无法解析知识库节点，请确认应用有 wiki:wiki:readonly 权限且已加入该知识库');
  }
  if (node.obj_type && node.obj_type !== 'sheet') {
    throw new Error(`该知识库节点类型是 ${node.obj_type}，目前只支持电子表格（sheet）`);
  }
  return node.obj_token;
}

async function listSheets(token, spreadsheetToken) {
  const url = `https://open.feishu.cn/open-apis/sheets/v3/spreadsheets/${spreadsheetToken}/sheets/query`;
  const json = await feishuGet(url, token);
  const sheets = json.data?.sheets;
  if (!Array.isArray(sheets) || sheets.length === 0) {
    throw new Error('未能读取工作表列表，请确认应用已被加入该表格（协作者 / 知识库成员）');
  }
  return [...sheets].sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
}

/** 一次性批量读取所有目标表，减少跨境请求次数；失败时退回逐表读取 */
async function loadSheetRows(token, spreadsheetToken, sheets) {
  try {
    return await readSheetsBatch(token, spreadsheetToken, sheets);
  } catch (error) {
    console.warn(`批量读取失败，改为逐表读取：${error instanceof Error ? error.message : error}`);
  }

  const rowsBySheet = new Map();
  const results = await Promise.allSettled(
    sheets.map((sheet) => readSheetValues(token, spreadsheetToken, sheet.sheet_id)),
  );
  results.forEach((result, index) => {
    const sheet = sheets[index];
    const title = String(sheet.title ?? '').trim() || sheet.sheet_id;
    if (result.status === 'fulfilled') {
      rowsBySheet.set(sheet.sheet_id, result.value);
    } else {
      console.warn(`跳过「${title}」：${result.reason instanceof Error ? result.reason.message : result.reason}`);
    }
  });
  return rowsBySheet;
}

async function readSheetsBatch(token, spreadsheetToken, sheets) {
  const ranges = sheets.map((sheet) => `${sheet.sheet_id}!A1:Z500`);
  const url =
    `https://open.feishu.cn/open-apis/sheets/v2/spreadsheets/${spreadsheetToken}/values_batch_get` +
    `?ranges=${encodeURIComponent(ranges.join(','))}&valueRenderOption=ToString`;
  const json = await feishuGet(url, token);
  const valueRanges = json.data?.valueRanges;
  if (!Array.isArray(valueRanges) || valueRanges.length !== ranges.length) {
    throw new Error('批量读取返回的工作表数量不一致');
  }

  const rowsBySheet = new Map();
  valueRanges.forEach((valueRange, index) => {
    const sheet = sheets[index];
    const title = String(sheet.title ?? '').trim() || sheet.sheet_id;
    const rows = valueRange?.values;
    if (!Array.isArray(rows) || rows.length < 2) {
      console.warn(`跳过「${title}」：表格内容为空`);
      return;
    }
    rowsBySheet.set(sheet.sheet_id, rows);
  });
  return rowsBySheet;
}

async function readSheetValues(token, spreadsheetToken, sheetId) {
  const range = `${sheetId}!A1:Z500`;
  const url =
    `https://open.feishu.cn/open-apis/sheets/v2/spreadsheets/${spreadsheetToken}/values/${range}` +
    '?valueRenderOption=ToString';
  const json = await feishuGet(url, token);
  const rows = json.data?.valueRange?.values;
  if (!Array.isArray(rows) || rows.length < 2) {
    throw new Error('表格内容为空');
  }
  return rows;
}

async function feishuGet(url, token) {
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  const json = await res.json();
  if (json.code !== 0) {
    throw new Error(`飞书接口返回错误：${json.code} ${json.msg ?? ''}`);
  }
  return json;
}

function parseSheet(config, sheet, title, rows) {
  const header = rows[0].map((cell) => String(cell ?? '').trim());
  const dateIndex = header.indexOf(String(config.dateColumn).trim());
  const valueIndex = header.indexOf(String(config.valueColumn).trim());
  const nameIndex = header.indexOf(String(config.goalNameColumn).trim());
  const goalIndex = header.indexOf(String(config.goalValueColumn).trim());
  if (dateIndex < 0 || valueIndex < 0) return null;

  const labels = config.goalLabels;
  let startDate;
  let endDate;
  let goal;
  let unit;

  if (nameIndex >= 0 && goalIndex >= 0) {
    for (const row of rows.slice(1)) {
      const name = String(row[nameIndex] ?? '').trim();
      if (!name) continue;
      if (matchesGoalLabel(name, labels.start, '开始时间')) {
        startDate = normalizeDate(row[goalIndex]) ?? startDate;
      } else if (matchesGoalLabel(name, labels.end, '结束时间')) {
        endDate = normalizeDate(row[goalIndex]) ?? endDate;
      } else if (matchesGoalLabel(name, labels.target, '目标指标')) {
        goal = parseNumber(row[goalIndex]) ?? goal;
      } else if (matchesGoalLabel(name, labels.unit, '单位')) {
        const text = String(row[goalIndex] ?? '').trim();
        if (text) unit = text;
      }
    }
  }

  const values = new Map();
  for (const row of rows.slice(1)) {
    const date = normalizeDate(row[dateIndex]);
    const value = parseNumber(row[valueIndex]);
    if (!date || value === undefined) continue;
    values.set(date, value);
  }
  if (values.size === 0) return null;

  const unitText = unit || config.units[title] || config.unit || '';
  const metric = {
    key: sheet.sheet_id,
    label: title,
    ...(unitText ? { unit: unitText } : {}),
    ...(typeof goal === 'number' ? { goal } : {}),
    ...(startDate ? { startDate } : {}),
    ...(endDate ? { endDate } : {}),
    decimals: detectDecimals(values),
    // cumulative: 指标按天累加；level: 指标是水平值（如体重），进度按距目标的变化量计算
    kind: config.metricTypes[title] === 'level' ? 'level' : 'cumulative',
  };

  return { metric, values: [...values.entries()] };
}

function matchesGoalLabel(name, exact, keyword) {
  return name === exact || name.includes(keyword);
}

function detectDecimals(values) {
  let decimals = 0;
  for (const [, value] of values) {
    const text = String(value);
    const dot = text.indexOf('.');
    if (dot >= 0) decimals = Math.max(decimals, Math.min(text.length - dot - 1, 2));
  }
  return decimals;
}

function normalizeDate(cell) {
  if (cell === null || cell === undefined) return null;
  if (typeof cell === 'number' && Number.isFinite(cell)) {
    return serialToDate(cell);
  }
  const text = String(cell).trim();
  if (/^\d{5}(?:\.\d+)?$/.test(text)) return serialToDate(Number(text));
  const match = text.match(/^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})/);
  if (!match) return null;
  const [, year, month, day] = match;
  return `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
}

/** 飞书表格日期单元格会返回 Excel 序列号（1900 日期系统），需转成 yyyy-mm-dd */
function serialToDate(serial) {
  const days = Math.floor(serial);
  if (days < 1 || days > 2958465) return null;
  const date = new Date(Date.UTC(1899, 11, 30) + days * 86400000);
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function parseNumber(cell) {
  if (cell === null || cell === undefined) return undefined;
  if (typeof cell === 'number') return Number.isFinite(cell) ? cell : undefined;
  const text = String(cell).replace(/[\s,，¥￥$元%]/g, '');
  if (text === '') return undefined;
  const value = Number(text);
  return Number.isFinite(value) ? value : undefined;
}
