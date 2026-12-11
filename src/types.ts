export type MetricMeta = {
  key: string;
  label: string;
  unit?: string;
  goal?: number;
  startDate?: string;
  endDate?: string;
  decimals?: number;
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
