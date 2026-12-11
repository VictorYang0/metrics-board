export function formatNumber(value: number, decimals = 0): string {
  return value.toLocaleString('zh-CN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

export function formatAxis(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 1e8) return `${trimZero(value / 1e8)}亿`;
  if (abs >= 1e4) return `${trimZero(value / 1e4)}万`;
  return formatNumber(value);
}

function trimZero(value: number): string {
  const fixed = value.toFixed(1);
  return fixed.endsWith('.0') ? fixed.slice(0, -2) : fixed;
}

/** 表格里可能写「分钟数」「人数」，展示时去掉尾部的「数」更自然 */
export function unitLabel(unit?: string): string {
  if (!unit) return '';
  const text = unit.trim();
  return text.length > 1 && text.endsWith('数') ? text.slice(0, -1) : text;
}

export function deltaPercent(current: number, previous: number | undefined): number | null {
  if (typeof previous !== 'number' || !Number.isFinite(previous) || previous === 0) return null;
  return ((current - previous) / Math.abs(previous)) * 100;
}

export function weekdayLabel(date: string): string {
  const [y, m, d] = date.split('-').map(Number);
  const weekday = new Date(y, m - 1, d).getDay();
  return `周${'日一二三四五六'[weekday]}`;
}

export function dayMonthLabel(date: string): string {
  const [, m, d] = date.split('-').map(Number);
  return `${m}月${d}日`;
}

export function timeLabel(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '--:--';
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

export function parseDateOnly(value: string): Date | null {
  const [y, m, d] = value.split('-').map(Number);
  if (!y || !m || !d) return null;
  return new Date(y, m - 1, d);
}

export function formatDateOnly(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

/** 生成 start ~ end 的连续日期（含首尾），最多 400 天 */
export function dateRange(start: string, end: string): string[] {
  const startDate = parseDateOnly(start);
  const endDate = parseDateOnly(end);
  if (!startDate || !endDate || endDate < startDate) return [];

  const dates: string[] = [];
  const cursor = new Date(startDate);
  while (cursor <= endDate && dates.length < 400) {
    dates.push(formatDateOnly(cursor));
    cursor.setDate(cursor.getDate() + 1);
  }
  return dates;
}

export function dayDiff(from: string, to: string): number | null {
  const start = parseDateOnly(from);
  const end = parseDateOnly(to);
  if (!start || !end) return null;
  return Math.round((end.getTime() - start.getTime()) / 86400000);
}
