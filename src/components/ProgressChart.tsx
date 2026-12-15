import { useEffect, useMemo, useRef } from 'react';
import * as echarts from 'echarts/core';
import { LineChart } from 'echarts/charts';
import { GridComponent, LegendComponent, TooltipComponent } from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';
import type { DayPoint, MetricMeta } from '../types';
import { dateRange, dayDiff, formatDateOnly, formatNumber, unitLabel } from '../format';

echarts.use([LineChart, GridComponent, LegendComponent, TooltipComponent, CanvasRenderer]);

type Props = {
  days: DayPoint[];
  metric: MetricMeta;
  dark: boolean;
};

type Progress = {
  dates: string[];
  planned: number[];
  actual: (number | null)[];
  actualPercent: number;
  plannedPercent: number;
  actualPoints: number;
  currentValue: number;
  baseline?: number;
};

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function buildProgress(days: DayPoint[], metric: MetricMeta): Progress | null {
  const goal = metric.goal;
  if (!goal || goal <= 0) return null;

  const firstDate = days[0]?.date;
  const lastDate = days[days.length - 1]?.date;
  const start = metric.startDate ?? firstDate;
  const end = metric.endDate ?? lastDate;
  if (!start || !end) return null;

  const isLevel = metric.kind === 'level';
  const values = new Map<string, number>();
  let lastValueDate = '';
  let lastValue = 0;

  for (const day of days) {
    if (day.date < start) continue;
    const value = day[metric.key];
    if (typeof value === 'number') {
      values.set(day.date, value);
      lastValueDate = day.date;
      lastValue = value;
    }
  }
  if (!lastValueDate) return null;

  // 水平型指标以区间内第一个值为基准，进度 = 距目标的变化量占比
  const baseline = isLevel
    ? [...values.entries()].sort(([a], [b]) => a.localeCompare(b))[0]?.[1]
    : undefined;
  if (isLevel && typeof baseline !== 'number') return null;

  const toPercent = (value: number): number => {
    if (!isLevel || typeof baseline !== 'number') return round1((value / goal) * 100);
    const delta = goal - baseline;
    if (delta === 0) return 100;
    return round1(((value - baseline) / delta) * 100);
  };

  const axisEnd = lastValueDate > end ? lastValueDate : end;
  const dates = dateRange(start, axisEnd);
  if (dates.length === 0) return null;

  const span = Math.max(1, dayDiff(start, end) ?? 1);
  const planned: number[] = [];
  const actual: (number | null)[] = [];
  let total = 0;
  let current: number | undefined;

  for (const date of dates) {
    const diff = dayDiff(start, date) ?? 0;
    planned.push(round1(Math.min(Math.max(diff / span, 0), 1) * 100));

    const value = values.get(date);
    if (isLevel) {
      if (typeof value === 'number') current = value;
      actual.push(current !== undefined && date <= lastValueDate ? toPercent(current) : null);
    } else {
      if (typeof value === 'number') total += value;
      actual.push(date <= lastValueDate ? toPercent(total) : null);
    }
  }

  return {
    dates,
    planned,
    actual,
    actualPercent: isLevel ? toPercent(lastValue) : round1((total / goal) * 100),
    plannedPercent: round1((Math.min(Math.max(dayDiff(start, formatDateOnly(new Date())) ?? 0, 0), span) / span) * 100),
    actualPoints: actual.filter((value) => value !== null).length,
    currentValue: lastValue,
    baseline,
  };
}

/** 水平型指标的当前值/目标/差值描述 */
function levelStatus(metric: MetricMeta, current: number, baseline: number): string {
  const goal = metric.goal ?? current;
  const decimals = metric.decimals ?? 0;
  const unit = unitLabel(metric.unit);
  const suffix = unit ? ` ${unit}` : '';
  const reached = baseline >= goal ? current <= goal : current >= goal;
  const goalText = formatNumber(goal, Number.isInteger(goal) ? 0 : decimals);
  const remaining = formatNumber(Math.abs(current - goal), decimals);
  return `当前 ${formatNumber(current, decimals)}${suffix} · 目标 ${goalText}${suffix} · ${
    reached ? '已达标' : `还差 ${remaining}${suffix}`
  }`;
}

type TooltipItem = {
  axisValue?: string;
  marker?: string;
  seriesName?: string;
  value?: unknown;
};

export default function ProgressChart({ days, metric, dark }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<ReturnType<typeof echarts.init> | null>(null);
  const progress = useMemo(() => buildProgress(days, metric), [days, metric]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const chart = echarts.init(el);
    chartRef.current = chart;
    const observer = new ResizeObserver(() => chart.resize());
    observer.observe(el);
    return () => {
      observer.disconnect();
      chart.dispose();
      chartRef.current = null;
    };
  }, []);

  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;

    if (!progress) {
      chart.clear();
      return;
    }

    const css = getComputedStyle(document.documentElement);
    const accent = css.getPropertyValue('--accent').trim() || '#1677ff';
    const muted = css.getPropertyValue('--muted').trim() || '#6b7280';
    const gridColor = css.getPropertyValue('--line').trim() || 'rgba(15,23,42,.08)';

    chart.setOption(
      {
        animationDuration: 320,
        grid: { left: 4, right: 12, top: 34, bottom: 2, containLabel: true },
        legend: {
          top: 0,
          right: 0,
          itemWidth: 14,
          itemHeight: 6,
          itemGap: 12,
          textStyle: { color: muted, fontSize: 11 },
        },
        tooltip: {
          trigger: 'axis',
          backgroundColor: dark ? '#1f2329' : '#ffffff',
          borderColor: gridColor,
          borderWidth: 1,
          padding: [8, 10],
          textStyle: { color: dark ? '#e8eaed' : '#0f172a', fontSize: 12 },
          axisPointer: { type: 'line', lineStyle: { color: gridColor } },
          formatter: (params: unknown) => {
            const items = (Array.isArray(params) ? params : [params]) as TooltipItem[];
            const head = items[0]?.axisValue ?? '';
            const lines = items
              .filter((item) => typeof item.value === 'number')
              .map(
                (item) =>
                  `${item.marker ?? ''}${item.seriesName ?? ''} <b style="float:right;margin-left:16px">${formatNumber(
                    item.value as number,
                    1,
                  )}%</b>`,
              );
            return [
              `<div style="font-size:11px;opacity:.65;margin-bottom:4px">${head}</div>`,
              ...lines,
            ].join('<br/>');
          },
        },
        xAxis: {
          type: 'category',
          boundaryGap: false,
          data: progress.dates.map((date) => date.slice(5).replace('-', '/')),
          axisLine: { lineStyle: { color: gridColor } },
          axisTick: { show: false },
          axisLabel: {
            color: muted,
            fontSize: 10,
            interval: Math.max(0, Math.ceil(progress.dates.length / 6) - 1),
          },
        },
        yAxis: {
          type: 'value',
          min: 0,
          max: (value: { max: number }) => Math.max(100, Math.ceil(value.max / 10) * 10),
          splitNumber: 3,
          axisLabel: { color: muted, fontSize: 10, formatter: '{value}%' },
          splitLine: { lineStyle: { color: gridColor, type: 'dashed' } },
        },
        series: [
          {
            name: '计划进度',
            type: 'line',
            data: progress.planned,
            showSymbol: false,
            lineStyle: { width: 1.5, type: 'dashed', color: muted },
            itemStyle: { color: muted },
            z: 1,
          },
          {
            name: '实际进度',
            type: 'line',
            data: progress.actual,
            smooth: 0.25,
            // 数据点很少时（如刚开始记录）显示圆点，否则单点无法画线
            showSymbol: progress.actualPoints <= 3,
            symbolSize: 6,
            connectNulls: false,
            lineStyle: { width: 2, color: accent },
            itemStyle: { color: accent },
            areaStyle: {
              color: {
                type: 'linear',
                x: 0,
                y: 0,
                x2: 0,
                y2: 1,
                colorStops: [
                  { offset: 0, color: `${accent}47` },
                  { offset: 1, color: `${accent}00` },
                ],
              },
            },
            z: 2,
          },
        ],
      },
      { notMerge: true },
    );
  }, [progress, dark]);

  return (
    <>
      <div className="chart-wrap">
        <div className="chart" ref={containerRef} />
        {!progress ? (
          <p className="chart-empty">
            {metric.goal ? '该指标还没有数据' : '该指标缺少目标值，无法计算进度'}
          </p>
        ) : null}
      </div>
      {progress ? (
        <div className="progress-summary">
          <div className="progress-stat">
            <span>今日实际完成度</span>
            <strong className="is-actual">{formatNumber(progress.actualPercent, 1)}%</strong>
          </div>
          <div className="progress-stat">
            <span>今日预期完成度</span>
            <strong>{formatNumber(progress.plannedPercent, 1)}%</strong>
          </div>
        </div>
      ) : null}
      {progress && metric.kind === 'level' && typeof progress.baseline === 'number' ? (
        <p className="progress-extra">{levelStatus(metric, progress.currentValue, progress.baseline)}</p>
      ) : null}
    </>
  );
}
