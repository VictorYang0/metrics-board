import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fetchDashboard, resolveConfig } from '../shared/feishu.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const CONFIG_PATH = path.join(ROOT, 'config', 'metrics.json');
const OUTPUT_PATH = path.join(ROOT, 'public', 'data.json');
const MOCK = process.argv.includes('--mock');

async function main() {
  const payload = MOCK ? buildMock() : await fetchDashboard(await loadConfig(), process.env);

  await mkdir(path.dirname(OUTPUT_PATH), { recursive: true });
  await writeFile(OUTPUT_PATH, `${JSON.stringify(payload, null, 2)}\n`);

  console.log(
    `已写入 ${path.relative(ROOT, OUTPUT_PATH)}：${payload.days.length} 天数据，${payload.metrics.length} 个指标`,
  );
}

async function loadConfig() {
  const fileConfig = JSON.parse(await readFile(CONFIG_PATH, 'utf8'));
  return resolveConfig({
    ...fileConfig,
    spreadsheetToken: process.env.FEISHU_SPREADSHEET_TOKEN || fileConfig.spreadsheetToken,
    wikiToken: process.env.FEISHU_WIKI_TOKEN || fileConfig.wikiToken,
    sheetIds: process.env.FEISHU_SHEET_IDS || fileConfig.sheetIds,
  });
}

/* ---------------- 示例数据（仅本地预览用） ---------------- */

function buildMock() {
  const random = mulberry32(20261211);
  const today = new Date();
  const startDate = shiftDate(today, -44);
  const endDate = shiftDate(today, 12);

  const defs = [
    { key: 'duration', label: '学习时长', unit: '分钟数', goal: 2000, daily: 40, decimals: 0 },
    { key: 'checkins', label: '打卡人数', unit: '人数', goal: 400, daily: 7.4, decimals: 0 },
    { key: 'questions', label: '完成题数', unit: '题数', goal: 800, daily: 15.2, decimals: 0 },
  ];

  const days = [];
  for (let index = 0; index < 45; index += 1) {
    const date = shiftDate(today, index - 44);
    const weekend = date.getDay() === 0 || date.getDay() === 6;
    const point = { date: formatDate(date) };
    defs.forEach((def, defIndex) => {
      const trend = 0.86 + index * 0.0055;
      const wave = 1 + Math.sin((index + defIndex * 7) / 3.2) * 0.06;
      const noise = 1 + (random() - 0.5) * 0.14;
      const value = def.daily * trend * wave * noise * (weekend ? 1.06 : 1);
      point[def.key] = Number(value.toFixed(def.decimals));
    });
    days.push(point);
  }

  return {
    updatedAt: new Date().toISOString(),
    source: '示例数据',
    metrics: defs.map((def) => ({
      key: def.key,
      label: def.label,
      unit: def.unit,
      goal: def.goal,
      startDate: formatDate(startDate),
      endDate: formatDate(endDate),
      decimals: def.decimals,
    })),
    days,
  };
}

function shiftDate(base, days) {
  return new Date(base.getFullYear(), base.getMonth(), base.getDate() + days);
}

function mulberry32(seed) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function formatDate(date) {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

main().catch((error) => {
  console.error(`同步失败：${error instanceof Error ? error.message : error}`);
  process.exitCode = 1;
});
