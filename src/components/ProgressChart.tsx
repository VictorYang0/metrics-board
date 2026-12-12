import { useEffect, useMemo, useRef } from 'react';
import * as echarts from 'echarts/core';
import { LineChart } from 'echarts/charts';
import { GridComponent, LegendComponent, TooltipComponent } from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';
import type { DayPoint, MetricMeta } from '../types';
import { dateRange, dayDiff, formatDateOnly, formatNumber } from '../format';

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

  let total = 0;
  let lastValueDate = '';
  const cumulative = new Map<string, number>();

  for (const day of days) {
    if (day.date < start) continue;
    const value = day[metric.key];
    if (typeof value === 'number') {
      total += value;
      lastValueDate = day.date;
    }
    cumulative.set(day.date, total);
  }
  if (!lastValueDate) return null;

  const axisEnd = lastValueDate > end ? lastValueDate : end;
  const dates = dateRange(start, axisEnd);
  if (dates.length === 0) return null;

  const span = Math.max(1, dayDiff(start, end) ?? 1);
  const planned: number[] = [];
  const actual: (number | null)[] = [];
  let latest = 0;
  let hasData = false;

  for (const date of dates) {
    const diff = dayDiff(start, date) ?? 0;
    planned.push(round1(Math.min(Math.max(diff / span, 0), 1) * 100));

    const value = cumulative.get(date);
    if (typeof value === 'number') {
      latest = value;
      hasData = true;
    }
    actual.push(hasData && date <= lastValueDate ? round1((latest / goal) * 100) : null);
  }

  return {
    dates,
    planned,
    actual,
    actualPercent: round1((total / goal) * 100),
    plannedPercent: round1((Math.min(Math.max(dayDiff(start, formatDateOnly(new Date())) ?? 0, 0), span) / span) * 100),
    actualPoints: actual.filter((value) => value !== null).length,
  };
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
    </>
  );
}
