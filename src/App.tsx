import { useCallback, useEffect, useState } from 'react';
import type { DashboardData } from './types';
import TrendChart from './components/TrendChart';
import ProgressChart from './components/ProgressChart';
import { dayMonthLabel, formatDateOnly, formatNumber, timeLabel, unitLabel, weekdayLabel } from './format';

const RANGES = [30, 360] as const;
type Range = (typeof RANGES)[number];

export default function App() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [range, setRange] = useState<Range>(30);
  const [activeKey, setActiveKey] = useState('');
  const [dark, setDark] = useState(
    () => window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false,
  );

  const load = useCallback(async () => {
    setError(null);
    try {
      const json = await loadDashboard();
      if (!Array.isArray(json.days) || json.days.length === 0) {
        throw new Error('数据为空，请检查飞书表格内容');
      }
      setData(json);
      setActiveKey((key) =>
        key && json.metrics.some((m) => m.key === key) ? key : (json.metrics[0]?.key ?? ''),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载失败');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (event: MediaQueryListEvent) => setDark(event.matches);
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, []);

  if (error && !data) {
    return (
      <div className="app">
        <div className="state">
          <p className="state-title">数据加载失败</p>
          <p className="state-desc">{error}</p>
          <button className="state-btn" type="button" onClick={() => void load()}>
            重新加载
          </button>
        </div>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="app">
        <div className="state">
          <p className="state-desc">加载中…</p>
        </div>
      </div>
    );
  }

  const latest = data.days[data.days.length - 1];
  const activeMetric = data.metrics.find((m) => m.key === activeKey) ?? data.metrics[0];
  // 顶部日期跟随当前指标的最新数据，避免某指标今天没记录时误导
  const activeLatest = activeMetric
    ? [...data.days].reverse().find((day) => typeof day[activeMetric.key] === 'number')
    : undefined;
  const latestDate = activeLatest?.date ?? latest.date;
  const stale = latestDate !== formatDateOnly(new Date());
  const goalDecimals =
    activeMetric && typeof activeMetric.goal === 'number' && Number.isInteger(activeMetric.goal)
      ? 0
      : (activeMetric?.decimals ?? 0);
  const goalUnit = activeMetric ? unitLabel(activeMetric.unit) : '';

  return (
    <div className="app">
      <header className="header">
        <div className="eyebrow">每日指标</div>
        <h1>{dayMonthLabel(latestDate)}</h1>
        <div className="sub">
          {weekdayLabel(latestDate)} · {timeLabel(data.updatedAt)} 更新
          {stale ? ' · 今日暂无数据' : ''}
        </div>
      </header>

      <div className="chips chips-standalone" role="tablist" aria-label="选择指标">
        {data.metrics.map((metric) => (
          <button
            key={metric.key}
            type="button"
            role="tab"
            aria-selected={activeMetric?.key === metric.key}
            onClick={() => setActiveKey(metric.key)}
          >
            {metric.label}
          </button>
        ))}
      </div>

      <div className="panels">
        <section className="panel" aria-label="每日趋势">
          <div className="panel-head">
            <h2>每日趋势</h2>
            <div className="segmented" role="group" aria-label="时间范围">
              {RANGES.map((item) => (
                <button
                  key={item}
                  type="button"
                  aria-pressed={range === item}
                  onClick={() => setRange(item)}
                >
                  {item} 天
                </button>
              ))}
            </div>
          </div>

          {activeMetric ? (
            <TrendChart days={data.days} metric={activeMetric} range={range} dark={dark} />
          ) : null}
        </section>

        <section className="panel" aria-label="目标进度">
          <div className="panel-head">
            <h2>目标进度</h2>
            {activeMetric && typeof activeMetric.goal === 'number' ? (
              <span className="panel-meta">
                目标 {formatNumber(activeMetric.goal, goalDecimals)}
                {goalUnit ? ` ${goalUnit}` : ''}
              </span>
            ) : null}
          </div>

          {activeMetric ? (
            <ProgressChart days={data.days} metric={activeMetric} dark={dark} />
          ) : null}
        </section>
      </div>

      <footer className="footer">数据来源：{data.source ?? '飞书表格'} · 刷新页面获取最新数据</footer>
    </div>
  );
}

/** 优先走实时接口，纯静态部署（无 Functions）时回落到 data.json */
async function loadDashboard(): Promise<DashboardData> {
  const base = import.meta.env.BASE_URL;
  const res = await fetch(`${base}api/data`, { cache: 'no-store' });
  if (res.status === 404) {
    return readStatic(base);
  }
  if (!res.ok) {
    throw new Error(await errorMessage(res));
  }
  return (await res.json()) as DashboardData;
}

async function readStatic(base: string): Promise<DashboardData> {
  const res = await fetch(`${base}data.json`, { cache: 'no-store' });
  if (!res.ok) throw new Error(`请求失败（HTTP ${res.status}）`);
  return (await res.json()) as DashboardData;
}

async function errorMessage(res: Response): Promise<string> {
  try {
    const body = (await res.json()) as { error?: unknown };
    if (typeof body.error === 'string' && body.error) return body.error;
  } catch {
    /* 非 JSON 响应，用状态码兜底 */
  }
  return `数据接口返回 HTTP ${res.status}`;
}
