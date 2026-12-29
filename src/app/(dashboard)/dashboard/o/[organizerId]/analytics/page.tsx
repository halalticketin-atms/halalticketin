'use client';

import { useVisibleReportRefresh } from '@/hooks/useVisibleReportRefresh';
import { buildRevenueSplitLabel, formatCurrency } from '@/lib/format-currency';
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Calendar,
  Ticket,
  DollarSign,
  ArrowLeft,
  TrendingUp,
  TrendingDown,
  Check,
} from 'lucide-react';
import Link from 'next/link';
import Image from 'next/image';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import api from '@/lib/api';
import { useOrganizerFromParams } from '@/hooks/useOrganizerFromParams';
import { buildDashboardPath } from '@/lib/organizer-path';

interface AnalyticsEvent {
  id: string;
  name: string;
  bannerImageUrl: string | null;
  revenue: number;
  ticketRevenue: number;
  donationRevenue: number;
  ticketsSold: number;
  donationCount: number;
  lastOrderAt: string | null;
}

interface MonthlyPoint {
  label: string;
  value: number;
}

interface AnalyticsResponse {
  filters: {
    events: Array<{
      id: string;
      name: string;
      bannerImageUrl: string | null;
    }>;
  };
  stats: {
    totalRevenue: number;
    netRevenue: number;
    ticketRevenue: number;
    ticketsSold: number;
    donationCount: number;
    donationRevenue: number;
    paidOrders: number;
    totalEvents: number;
    currency: string;
  };
  charts: {
    revenueMonthly: MonthlyPoint[];
    ticketsMonthly: MonthlyPoint[];
    revenueYearly: MonthlyPoint[];
    ticketsYearly: MonthlyPoint[];
  };
  eventPerformance: AnalyticsEvent[];
}

// Format large numbers for Y-axis
const formatAxisValue = (value: number, isRevenue: boolean, currency: string) => {
  if (value >= 1000) return `${(value / 1000).toFixed(1)}k`;
  return isRevenue ? formatCurrency(value, currency).replace(/\.00$/, '') : value.toString();
};

const metricColors = {
  blue: 'bg-gradient-to-br from-blue-50 to-cyan-50 dark:from-blue-950/30 dark:to-cyan-950/30 border-blue-100 dark:border-blue-900',
  indigo: 'bg-gradient-to-br from-indigo-50 to-purple-50 dark:from-indigo-950/30 dark:to-purple-950/30 border-indigo-100 dark:border-indigo-900',
  green: 'bg-gradient-to-br from-green-50 to-emerald-50 dark:from-green-950/30 dark:to-emerald-950/30 border-green-100 dark:border-green-900',
};

type Metric = 'revenue' | 'tickets';

function MetricToggle({ value, onChange, compact = false }: {
  value: Metric;
  onChange: (metric: Metric) => void;
  compact?: boolean;
}) {
  return (
    <div className="grid w-full grid-cols-2 gap-1 rounded-lg bg-muted p-1 sm:flex sm:w-auto">
      {(['revenue', 'tickets'] as const).map(metric => {
        const Icon = metric === 'revenue' ? DollarSign : Ticket;
        return (
          <Button
            key={metric}
            variant={value === metric ? 'default' : 'ghost'}
            size="sm"
            onClick={() => onChange(metric)}
            className={compact ? 'h-8 w-full text-xs sm:h-7 sm:w-auto' : 'h-10 w-full px-3 text-xs lg:h-7 sm:w-auto sm:text-sm'}
          >
            <Icon className={compact ? 'h-3 w-3 mr-1' : 'h-3.5 w-3.5 mr-1.5'} />
            {metric === 'revenue' ? 'Revenue' : 'Tickets'}
          </Button>
        );
      })}
    </div>
  );
}

function MetricCard({ title, delay, className, children }: {
  title: string;
  delay: number;
  className: string;
  children: ReactNode;
}) {
  return (
    <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay }}>
      <Card className={className}>
        <CardContent className="p-4 sm:p-6">
          <p className="text-sm font-medium text-muted-foreground mb-2 truncate">{title}</p>
          {children}
        </CardContent>
      </Card>
    </motion.div>
  );
}

export default function AnalyticsPage() {
  const organizerId = useOrganizerFromParams();
  const [selectedEvent, setSelectedEvent] = useState('all');
  const [analytics, setAnalytics] = useState<AnalyticsResponse | null>(null);
  const [mounted, setMounted] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [chartView, setChartView] = useState<Metric>('revenue');
  const [eventSortBy, setEventSortBy] = useState<Metric>('revenue');
  const [hoveredPoint, setHoveredPoint] = useState<number | null>(null);
  const chartContainerRef = useRef<HTMLDivElement | null>(null);
  const analyticsRequestIdRef = useRef(0);
  const [chartSize, setChartSize] = useState({ width: 560, height: 200 });

  const fetchAnalytics = useCallback(
    async (eventId?: string, showLoading = true) => {
      const requestId = ++analyticsRequestIdRef.current;
      if (!organizerId) {
        return;
      }
      if (showLoading) setIsLoading(true);
      try {
        const params: Record<string, string> = { organizerId };
        if (eventId) {
          params.eventId = eventId;
        }

        const response = await api.get<AnalyticsResponse>('/api/v1/analytics/overview', {
          params,
        });
        if (requestId !== analyticsRequestIdRef.current) return;
        setAnalytics(response);
      } catch {
        if (requestId === analyticsRequestIdRef.current && eventId) {
          setSelectedEvent('all');
        }
      } finally {
        if (requestId === analyticsRequestIdRef.current) {
          setIsLoading(false);
        }
      }
    },
    [organizerId]
  );

  useEffect(() => {
    if (!organizerId) {
      setAnalytics(null);
      setIsLoading(false);
      return;
    }
    void fetchAnalytics(selectedEvent === 'all' ? undefined : selectedEvent);
  }, [fetchAnalytics, organizerId, selectedEvent]);

  const refreshAnalytics = useCallback(
    () => void fetchAnalytics(selectedEvent === 'all' ? undefined : selectedEvent, false),
    [fetchAnalytics, selectedEvent],
  );
  useVisibleReportRefresh(refreshAnalytics);

  useEffect(() => {
    if (!analytics || selectedEvent === 'all') return;
    const stillExists = analytics.filters.events.some((event) => event.id === selectedEvent);
    if (!stillExists) {
      setSelectedEvent('all');
    }
  }, [analytics, selectedEvent]);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    const element = chartContainerRef.current;
    if (!element) return;

    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const { width, height } = entry.contentRect;
      if (width <= 0 || height <= 0) return;
      setChartSize((prev) => {
        const nextWidth = Math.round(width);
        const nextHeight = Math.round(height);
        if (prev.width === nextWidth && prev.height === nextHeight) {
          return prev;
        }
        return { width: nextWidth, height: nextHeight };
      });
    });

    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const eventOptions = analytics?.filters.events ?? [];
  const selectedEventMeta =
    selectedEvent === 'all' ? null : eventOptions.find((event) => event.id === selectedEvent);

  // KPI stats with original card styling
  const stats = useMemo(() => {
    if (!analytics) {
      return [];
    }

    return [
      {
        title: 'Net Revenue',
        value: formatCurrency(analytics.stats.netRevenue, analytics.stats.currency),
        subtitle: buildRevenueSplitLabel(
          analytics.stats.ticketRevenue ??
            Math.max(0, analytics.stats.netRevenue - analytics.stats.donationRevenue),
          analytics.stats.donationRevenue,
          analytics.stats.currency
        ),
        icon: DollarSign,
        cardClass: metricColors.blue,
        iconClass: 'bg-gradient-to-br from-blue-500 to-cyan-500 text-white shadow-lg',
      },
      {
        title: 'Tickets Sold',
        value: analytics.stats.ticketsSold.toLocaleString(),
        icon: Ticket,
        cardClass: metricColors.indigo,
        iconClass: 'bg-gradient-to-br from-indigo-500 to-purple-500 text-white shadow-lg',
      },
      {
        title: 'Paid Orders',
        value: analytics.stats.paidOrders.toLocaleString(),
        icon: Check,
        cardClass: metricColors.green,
        iconClass: 'bg-gradient-to-br from-green-500 to-emerald-500 text-white shadow-lg',
      },
      {
        title: 'Total Events',
        value: analytics.stats.totalEvents.toString(),
        icon: Calendar,
        cardClass: metricColors.indigo,
        iconClass: 'bg-gradient-to-br from-indigo-500 to-purple-500 text-white shadow-lg',
      },
    ];
  }, [analytics]);

  // Calculate derived metrics
  const derivedMetrics = useMemo(() => {
    if (!analytics) {
      return { avgTicketPrice: 0, peakMonth: null, growth: null, avgOrderValue: 0 };
    }

    const avgTicketPrice =
      analytics.stats.ticketsSold > 0
        ? (analytics.stats.ticketRevenue ??
            Math.max(0, analytics.stats.netRevenue - analytics.stats.donationRevenue)) /
          analytics.stats.ticketsSold
        : 0;

    const avgOrderValue =
      analytics.stats.paidOrders > 0 ? analytics.stats.netRevenue / analytics.stats.paidOrders : 0;

    const peakMonth = analytics.charts.revenueMonthly.reduce(
      (max, point) => (point.value > max.value ? point : max),
      analytics.charts.revenueMonthly[0]
    );

    const months = analytics.charts.revenueMonthly;
    const growth =
      months.length >= 2
        ? {
            percentage:
              months[months.length - 2].value > 0
                ? ((months[months.length - 1].value - months[months.length - 2].value) /
                    months[months.length - 2].value) *
                  100
                : 0,
            isPositive: months[months.length - 1].value >= months[months.length - 2].value,
          }
        : null;

    return { avgTicketPrice, peakMonth, growth, avgOrderValue };
  }, [analytics]);

  const currentSeries = useMemo(() => {
    if (!analytics) return [];
    const { revenueMonthly, ticketsMonthly } = analytics.charts;
    return (chartView === 'revenue' ? revenueMonthly : ticketsMonthly).slice(-6);
  }, [analytics, chartView]);

  // Calculate max value with a minimum floor to avoid division issues
  const maxValue = useMemo(() => {
    const max = Math.max(1, ...currentSeries.map((point) => point.value));
    // Round up to a nice number for the scale
    const magnitude = Math.pow(10, Math.floor(Math.log10(max)));
    return Math.ceil(max / magnitude) * magnitude || 100;
  }, [currentSeries]);

  const yAxisValues = useMemo(
    () => Array.from({ length: 6 }, (_, index) => Math.round((maxValue / 5) * (5 - index))),
    [maxValue],
  );

  const sortField = eventSortBy === 'revenue' ? 'revenue' : 'ticketsSold';
  const topEvents = useMemo(() => {
    if (!analytics) return [];
    return [...analytics.eventPerformance].sort((a, b) => b[sortField] - a[sortField]).slice(0, 5);
  }, [analytics, sortField]);

  const maxEventValue = topEvents[0]?.[sortField] ?? 1;
  // Chart color - single consistent color
  const chartColor = chartView === 'revenue' ? '#10b981' : '#3b82f6';

  // Chart dimensions - responsive to container size
  const chartWidth = chartSize.width;
  const chartHeight = chartSize.height;
  const isCompactChart = chartWidth < 420;
  const chartPadding = isCompactChart
    ? { top: 16, right: 16, bottom: 28, left: 40 }
    : { top: 20, right: 20, bottom: 30, left: 50 };
  const plotWidth = chartWidth - chartPadding.left - chartPadding.right;
  const plotHeight = chartHeight - chartPadding.top - chartPadding.bottom;

  // Calculate chart points
  const chartPoints = useMemo(() => {
    return currentSeries.map((point, i) => ({
      x: currentSeries.length === 1 ? plotWidth / 2 : (i / (currentSeries.length - 1)) * plotWidth,
      y: plotHeight - (point.value / maxValue) * plotHeight,
      label: point.label,
      value: point.value,
    }));
  }, [currentSeries, maxValue, plotWidth, plotHeight]);

  const curvePath = useMemo(() => chartPoints.map((point, index) =>
    `${index === 0 ? 'M' : 'L'} ${point.x} ${point.y}`
  ).join(' '), [chartPoints]);
  const fillPath = chartPoints.length
    ? `${curvePath} L ${chartPoints[chartPoints.length - 1].x} ${plotHeight} L ${chartPoints[0].x} ${plotHeight} Z`
    : '';
  const hovered = hoveredPoint === null ? null : chartPoints[hoveredPoint];
  return (
    <div className="min-h-screen overflow-x-hidden bg-muted/30">
      <div className="container max-w-7xl overflow-x-hidden py-8">
        {/* Header */}
        <motion.div
          initial={{ opacity: 0, y: -20 }}
          animate={{ opacity: 1, y: 0 }}
          className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-8"
        >
          <div>
            <Button variant="ghost" size="sm" className="mb-2" asChild>
              <Link href={organizerId ? buildDashboardPath(organizerId) : '/dashboard'}>
                <ArrowLeft className="h-4 w-4 mr-2" />
                Dashboard
              </Link>
            </Button>
            <h1 className="font-display text-2xl sm:text-3xl font-bold">Analytics</h1>
            <p className="text-muted-foreground">Track performance and insights</p>
            {selectedEventMeta && (
              <p className="text-xs text-muted-foreground mt-1 line-clamp-1">
                Viewing data for {selectedEventMeta.name}
              </p>
            )}
          </div>

          {/* Event Selector */}
          <div className="flex min-w-0 items-center gap-3">
            {mounted ? (
              <Select value={selectedEvent} onValueChange={setSelectedEvent}>
                <SelectTrigger className="h-12 w-full min-w-0 bg-background sm:w-[280px]">
                  <SelectValue placeholder="Select event" />
                </SelectTrigger>
                <SelectContent className="w-[var(--radix-select-trigger-width)] max-w-[calc(100vw-2rem)]">
                  <SelectItem value="all">All events</SelectItem>
                  {eventOptions.map((event) => (
                    <SelectItem key={event.id} value={event.id} className="max-w-full">
                      <div className="flex min-w-0 items-center gap-3">
                        {event.bannerImageUrl && (
                          <div className="relative h-6 w-6 rounded overflow-hidden flex-shrink-0">
                            <Image
                              src={event.bannerImageUrl}
                              alt=""
                              fill
                              sizes="24px"
                              className="object-cover"
                            />
                          </div>
                        )}
                        <span className="min-w-0 truncate">{event.name}</span>
                      </div>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : (
              <div className="w-full sm:w-[280px] h-12 bg-background rounded-md border border-input" />
            )}
          </div>
        </motion.div>

        {/* KPI Cards */}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 mb-8">
          {stats.length === 0 && isLoading && (
            <div className="col-span-full flex h-32 items-center justify-center" role="status" aria-label="Loading analytics">
              <div className="h-12 w-12 rounded-full border-4 border-primary/30 border-t-primary animate-spin" aria-hidden="true" />
            </div>
          )}
          {stats.map((stat, i) => (
            <motion.div
              key={stat.title}
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: i * 0.1 }}
            >
              <Card className={stat.cardClass}>
                <CardContent className="p-4 sm:p-6">
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-muted-foreground mb-1 truncate">
                        {stat.title}
                      </p>
                      <p className="text-2xl sm:text-3xl font-bold break-words">{stat.value}</p>
                      {'subtitle' in stat && stat.subtitle && (
                        <p className="text-xs text-muted-foreground mt-1">{stat.subtitle}</p>
                      )}
                    </div>
                    <div
                      className={`flex h-12 w-12 flex-shrink-0 items-center justify-center rounded-xl ${stat.iconClass}`}
                    >
                      <stat.icon className="h-6 w-6" />
                    </div>
                  </div>
                </CardContent>
              </Card>
            </motion.div>
          ))}
        </div>

        {/* Main Content Grid */}
        <div className="grid gap-6 lg:grid-cols-3 mb-6">
          {/* Left Column - Charts */}
          <div className="lg:col-span-2 space-y-6">
            {/* Revenue/Tickets Chart */}
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.2 }}
            >
              <Card className="border-border/50 gap-4 overflow-hidden sm:gap-6">
                <CardHeader className="px-4 pb-3 sm:px-6 sm:pb-4">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <CardTitle className="min-w-0 text-lg font-semibold leading-tight">
                      {chartView === 'revenue' ? 'Net Revenue' : 'Tickets Sold'} — Last 6 Months
                    </CardTitle>
                    <MetricToggle value={chartView} onChange={setChartView} />
                  </div>
                </CardHeader>
                <CardContent className="px-4 sm:px-6">
                  {/* Fixed height chart container */}
                  <div
                    ref={chartContainerRef}
                    className="relative h-[240px] sm:h-[280px] min-w-0 overflow-hidden"
                  >
                    <svg
                      className="w-full h-full"
                      viewBox={`0 0 ${chartWidth} ${chartHeight}`}
                      preserveAspectRatio="none"
                    >
                      {/* Chart area with padding */}
                      <g transform={`translate(${chartPadding.left}, ${chartPadding.top})`}>
                        {/* Horizontal grid lines */}
                        {yAxisValues.map((_, i) => (
                          <line
                            key={i}
                            x1="0"
                            y1={(i / (yAxisValues.length - 1)) * plotHeight}
                            x2={plotWidth}
                            y2={(i / (yAxisValues.length - 1)) * plotHeight}
                            stroke="currentColor"
                            strokeOpacity="0.08"
                            className="text-muted-foreground"
                          />
                        ))}

                        {/* Y-axis labels */}
                        {yAxisValues.map((value, i) => (
                          <text
                            key={i}
                            x="-10"
                            y={(i / (yAxisValues.length - 1)) * plotHeight + 4}
                            textAnchor="end"
                            className={
                              isCompactChart
                                ? 'fill-muted-foreground text-[9px]'
                                : 'fill-muted-foreground text-[10px]'
                            }
                          >
                            {formatAxisValue(
                              value,
                              chartView === 'revenue',
                              analytics?.stats.currency ?? 'GBP'
                            )}
                          </text>
                        ))}

                        {/* Gradient definition */}
                        <defs>
                          <linearGradient id="chartFill" x1="0%" y1="0%" x2="0%" y2="100%">
                            <stop offset="0%" stopColor={chartColor} stopOpacity="0.2" />
                            <stop offset="100%" stopColor={chartColor} stopOpacity="0.02" />
                          </linearGradient>
                        </defs>

                        {chartPoints.length > 0 && (
                          <AnimatePresence mode="wait">
                            <motion.g
                              key={chartView}
                              initial={{ opacity: 0 }}
                              animate={{ opacity: 1 }}
                              exit={{ opacity: 0 }}
                              transition={{ duration: 0.2 }}
                            >
                              {/* Area fill with smooth curve */}
                              <path d={fillPath} fill="url(#chartFill)" />

                              {/* Smooth curve line */}
                              <motion.path
                                d={curvePath}
                                fill="none"
                                stroke={chartColor}
                                strokeWidth="2.5"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                initial={{ pathLength: 0 }}
                                animate={{ pathLength: 1 }}
                                transition={{ duration: 0.8, ease: 'easeOut' }}
                              />

                              {/* Data points */}
                              {chartPoints.map((point, i) => {
                                const isHovered = hoveredPoint === i;
                                return (
                                  <g key={i}>
                                    {/* Hit area */}
                                    <circle
                                      cx={point.x}
                                      cy={point.y}
                                      r={isCompactChart ? 18 : 16}
                                      fill="transparent"
                                      className="cursor-pointer"
                                      onMouseEnter={() => setHoveredPoint(i)}
                                      onMouseLeave={() => setHoveredPoint(null)}
                                    />
                                    {/* Visible point */}
                                    <motion.circle
                                      cx={point.x}
                                      cy={point.y}
                                      r={isCompactChart ? (isHovered ? 5 : 3.5) : isHovered ? 6 : 4}
                                      fill={chartColor}
                                      stroke="white"
                                      strokeWidth="2"
                                      initial={{ scale: 0 }}
                                      animate={{ scale: 1 }}
                                      transition={{ delay: 0.3 + i * 0.05 }}
                                    />
                                  </g>
                                );
                              })}

                              {/* X-axis labels */}
                              {chartPoints.map((point, i) => (
                                <text
                                  key={i}
                                  x={point.x}
                                  y={plotHeight + (isCompactChart ? 16 : 20)}
                                  textAnchor="middle"
                                  className={
                                    isCompactChart
                                      ? 'fill-muted-foreground text-[10px]'
                                      : 'fill-muted-foreground text-[11px]'
                                  }
                                >
                                  {point.label}
                                </text>
                              ))}
                            </motion.g>
                          </AnimatePresence>
                        )}
                      </g>
                    </svg>

                    {/* Tooltip */}
                    <AnimatePresence>
                      {hovered && (
                        <motion.div
                          initial={{ opacity: 0, y: -5 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0 }}
                          className="absolute top-4 left-1/2 -translate-x-1/2 bg-popover text-popover-foreground px-3 py-2 rounded-lg shadow-lg border text-center z-10"
                        >
                          <div className="text-xs text-muted-foreground">
                            {hovered.label}
                          </div>
                          <div className="text-sm font-semibold">
                            {chartView === 'revenue'
                              ? formatCurrency(
                                  hovered.value,
                                  analytics?.stats.currency ?? 'GBP'
                                )
                              : hovered.value.toLocaleString()}
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                </CardContent>
              </Card>
            </motion.div>

            {/* Top Events Performance */}
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.4 }}
            >
              <Card className="border-border/50">
                <CardHeader className="px-4 sm:px-6">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <CardTitle className="min-w-0 text-lg font-semibold leading-tight">
                      Top Performing Events
                    </CardTitle>
                    <MetricToggle value={eventSortBy} onChange={setEventSortBy} compact />
                  </div>
                </CardHeader>
                <CardContent className="overflow-hidden px-4 sm:px-6">
                  {topEvents.length === 0 ? (
                    <p className="text-sm text-muted-foreground py-8 text-center">
                      No event data available
                    </p>
                  ) : (
                    <div className="space-y-5">
                      {topEvents.map((event, i) => {
                        const currentValue = event[sortField];
                        const percentage = maxEventValue === 0 ? 0 : (currentValue / maxEventValue) * 100;
                        const ticketRevenue =
                          event.ticketRevenue ??
                          Math.max(0, event.revenue - (event.donationRevenue ?? 0));
                        const donationRevenue = event.donationRevenue ?? 0;
                        return (
                          <motion.div
                            key={event.id}
                            initial={{ opacity: 0, x: -20 }}
                            animate={{ opacity: 1, x: 0 }}
                            transition={{ delay: 0.4 + i * 0.08 }}
                            className="space-y-2.5"
                          >
                            <div className="grid min-w-0 grid-cols-[20px_48px_minmax(0,1fr)] items-center gap-2.5 sm:flex sm:gap-3">
                              {/* Rank number */}
                              <span className="text-sm font-medium text-muted-foreground w-5 text-center">
                                {i + 1}
                              </span>

                              {/* Event image */}
                              {event.bannerImageUrl ? (
                                <div className="relative h-10 w-12 sm:w-14 rounded-md overflow-hidden flex-shrink-0 bg-muted">
                                  <Image
                                    src={event.bannerImageUrl}
                                    alt=""
                                    fill
                                    sizes="56px"
                                    className="object-cover"
                                  />
                                </div>
                              ) : (
                                <div className="h-10 w-12 sm:w-14 rounded-md bg-muted flex items-center justify-center flex-shrink-0">
                                  <Calendar className="h-4 w-4 text-muted-foreground" />
                                </div>
                              )}

                              {/* Event name */}
                              <p className="min-w-0 pr-1 text-xs font-medium leading-tight break-words line-clamp-2 sm:text-sm sm:pr-0 sm:leading-normal sm:truncate">
                                {event.name}
                              </p>
                            </div>

                            {/* Progress bar */}
                            <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-2 pl-7 sm:flex sm:gap-3 sm:pl-8">
                              <div className="flex-1 h-2 bg-muted rounded-full overflow-hidden">
                                <motion.div
                                  className="h-full rounded-full"
                                  style={{
                                    backgroundColor:
                                      eventSortBy === 'revenue' ? '#10b981' : '#3b82f6',
                                  }}
                                  initial={{ width: 0 }}
                                  animate={{ width: `${percentage}%` }}
                                  transition={{ duration: 0.6, delay: 0.5 + i * 0.08 }}
                                />
                              </div>

                              {/* Value */}
                              <span className="min-w-[56px] text-right text-[11px] font-medium sm:min-w-[80px] sm:text-sm">
                                {eventSortBy === 'revenue'
                                  ? formatCurrency(
                                      event.revenue,
                                      analytics?.stats.currency ?? 'GBP'
                                    )
                                  : event.ticketsSold.toLocaleString()}
                              </span>
                            </div>
                            {eventSortBy === 'revenue' &&
                              buildRevenueSplitLabel(
                                ticketRevenue,
                                donationRevenue,
                                analytics?.stats.currency ?? 'GBP'
                              ) && (
                                <p className="pl-7 text-[11px] text-muted-foreground sm:pl-8 sm:text-xs">
                                  {buildRevenueSplitLabel(
                                    ticketRevenue,
                                    donationRevenue,
                                    analytics?.stats.currency ?? 'GBP'
                                  )}
                                </p>
                              )}
                          </motion.div>
                        );
                      })}
                    </div>
                  )}
                </CardContent>
              </Card>
            </motion.div>
          </div>

          {/* Right Column - Derived Metrics */}
          <div className="space-y-6">
            <MetricCard title="Average Ticket Price" delay={0.3} className={metricColors.green}>
              <p className="text-2xl sm:text-3xl font-bold break-words">
                {analytics
                  ? formatCurrency(derivedMetrics.avgTicketPrice, analytics.stats.currency)
                  : '—'}
              </p>
              <p className="text-xs text-muted-foreground mt-2">Live calculation</p>
              <p className="text-xs text-muted-foreground mt-1">Based on ticket revenue only</p>
            </MetricCard>
            <MetricCard title="Average Order Value" delay={0.35} className={metricColors.blue}>
              <p className="text-2xl sm:text-3xl font-bold break-words">
                {analytics
                  ? formatCurrency(derivedMetrics.avgOrderValue, analytics.stats.currency)
                  : '—'}
              </p>
              <p className="text-xs text-muted-foreground mt-2">Per paid order</p>
            </MetricCard>
            <MetricCard title="Peak Sales Month" delay={0.4} className={metricColors.indigo}>
              {derivedMetrics.peakMonth ? (
                <>
                  <p className="text-2xl sm:text-3xl font-bold">
                    {derivedMetrics.peakMonth.label}
                  </p>
                  <p className="text-sm text-muted-foreground mt-2 break-words">
                    {formatCurrency(
                      derivedMetrics.peakMonth.value,
                      analytics?.stats.currency ?? 'GBP'
                    )}
                  </p>
                </>
              ) : (
                <p className="text-3xl font-bold text-muted-foreground">—</p>
              )}
            </MetricCard>
            <MetricCard title="Net Revenue Growth" delay={0.5} className="border-border/50">
              {derivedMetrics.growth ? (
                <>
                  <div className="flex items-center gap-2">
                    <p
                      className={`text-2xl sm:text-3xl font-bold ${derivedMetrics.growth.isPositive ? 'text-emerald-500' : 'text-red-500'}`}
                    >
                      {derivedMetrics.growth.isPositive ? '+' : ''}
                      {derivedMetrics.growth.percentage.toFixed(1)}%
                    </p>
                    {derivedMetrics.growth.isPositive ? (
                      <TrendingUp className="h-6 w-6 text-emerald-500" />
                    ) : (
                      <TrendingDown className="h-6 w-6 text-red-500" />
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground mt-2">Month over month</p>
                </>
              ) : (
                <p className="text-3xl font-bold text-muted-foreground">—</p>
              )}
            </MetricCard>
          </div>
        </div>
      </div>
    </div>
  );
}
