import { useEffect, useRef } from 'react';
import * as echarts from 'echarts/core';
import { LineChart } from 'echarts/charts';
import { GridComponent, TooltipComponent } from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';
import type { DayPoint, MetricMeta } from '../types';
import { formatAxis, formatNumber, unitLabel } from '../format';

echarts.use([LineChart, GridComponent, TooltipComponent, CanvasRenderer]);

type Props = {
  days: DayPoint[];
  metric: MetricMeta;
  range: 30 | 360;
  dark: boolean;
};

export default function TrendChart({ days, metric, range, dark }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<ReturnType<typeof echarts.init> | null>(null);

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

    const css = getComputedStyle(document.documentElement);
    const accent = css.getPropertyValue('--accent').trim() || '#1677ff';
    const muted = css.getPropertyValue('--muted').trim() || '#6b7280';
    const gridColor = css.getPropertyValue('--line').trim() || 'rgba(15,23,42,.08)';

    const points = days.slice(-range);
    const data = points.map((day) => {
      const value = day[metric.key];
      return typeof value === 'number' ? value : null;
    });
    const decimals = metric.decimals ?? 0;
    const unit = unitLabel(metric.unit);

    chart.setOption(
      {
        animationDuration: 320,
        grid: { left: 4, right: 12, top: 18, bottom: 2, containLabel: true },
        tooltip: {
          trigger: 'axis',
          backgroundColor: dark ? '#1f2329' : '#ffffff',
          borderColor: gridColor,
          borderWidth: 1,
          padding: [8, 10],
          textStyle: { color: dark ? '#e8eaed' : '#0f172a', fontSize: 12 },
          axisPointer: { type: 'line', lineStyle: { color: gridColor } },
          valueFormatter: (value: unknown) =>
            typeof value === 'number' ? `${formatNumber(value, decimals)}${unit}` : '--',
        },
        xAxis: {
          type: 'category',
          boundaryGap: false,
          data: points.map((day) => day.date.slice(5).replace('-', '/')),
          axisLine: { lineStyle: { color: gridColor } },
          axisTick: { show: false },
          axisLabel: {
            color: muted,
            fontSize: 10,
            interval: Math.max(0, Math.ceil(points.length / 6) - 1),
          },
        },
        yAxis: {
          type: 'value',
          // 水平型指标（如体重）不应该从 0 开始，否则看不出波动
          scale: metric.kind === 'level',
          name: unit,
          nameTextStyle: { color: muted, fontSize: 10, align: 'left' },
          nameGap: 14,
          splitNumber: 3,
          axisLabel: {
            color: muted,
            fontSize: 10,
            formatter: (value: number) =>
              metric.kind === 'level' && decimals > 0 ? formatNumber(value, 1) : formatAxis(value),
          },
          splitLine: { lineStyle: { color: gridColor, type: 'dashed' } },
        },
        series: [
          {
            type: 'line',
            data,
            smooth: 0.3,
            showSymbol: false,
            symbol: 'circle',
            symbolSize: 6,
            lineStyle: { width: 2, color: accent },
            itemStyle: { color: accent },
            connectNulls: true,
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
          },
        ],
      },
      { notMerge: true },
    );
  }, [days, metric, range, dark]);

  return <div className="chart" ref={containerRef} />;
}
