export type MetricMeta = {
  key: string;
  label: string;
  unit?: string;
  goal?: number;
  startDate?: string;
  endDate?: string;
  decimals?: number;
  /** cumulative：按天累加（默认）；level：水平值，进度按距目标的变化量计算（如体重） */
  kind?: 'cumulative' | 'level';
  /** 指标上升是否为好事，默认 true（用于环比配色） */
  higherIsBetter?: boolean;
};

export type DayPoint = {
  date: string;
  [metricKey: string]: number | string;
};

export type DashboardData = {
  updatedAt: string;
  source?: string;
  metrics: MetricMeta[];
  days: DayPoint[];
};
