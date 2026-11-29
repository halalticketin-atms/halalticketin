'use client';

import { motion } from 'motion/react';
import { Calendar, MapPin } from 'lucide-react';
import Image from 'next/image';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import { useEffect, useRef, useState, type ComponentProps } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { CircularProgress, ticketTypeColors } from './CircularProgress';
import { useOptimizedAnimation } from '@/hooks/useOptimizedAnimation';
import { buildEventOrdersHref, buildPublicEventHref } from '@/lib/orders-attendees-ui';

function ChartPlaceholder() {
  return <div aria-hidden="true" className="mt-2 h-[160px] w-full sm:h-[200px]" />;
}

const SalesChart = dynamic(() => import('./SalesChart').then((module) => module.SalesChart), {
  ssr: false,
  loading: ChartPlaceholder,
});

function ViewportSalesChart(props: ComponentProps<typeof SalesChart>) {
  const container = useRef<HTMLDivElement>(null);
  const [shouldLoad, setShouldLoad] = useState(false);

  useEffect(() => {
    if (typeof window.IntersectionObserver !== 'function') {
      const frame = window.requestAnimationFrame(() => setShouldLoad(true));
      return () => window.cancelAnimationFrame(frame);
    }

    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) {
        setShouldLoad(true);
        observer.disconnect();
      }
    }, { rootMargin: '400px' });
    if (container.current) observer.observe(container.current);
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={container} data-testid="event-sales-chart" className="w-full max-w-full overflow-hidden">
      {shouldLoad ? <SalesChart {...props} /> : <ChartPlaceholder />}
    </div>
  );
}

interface WeeklySalesData {
  weekStart: string;
  ticketsSold: number;
  revenue: number;
}

interface TicketTypeBreakdown {
  id: string;
  name: string;
  sold: number;
  total: number;
  revenue: number;
  isArchived?: boolean;
}

interface EventPerformanceData {
  id: string;
  slug?: string | null;
  title: string;
  startDatetime: string | null;
  venue: string | null;
  city: string | null;
  bannerImageUrl: string | null;
  ticketsSold: number;
  donationCount?: number;
  totalTickets: number;
  revenue: number;
  ticketRevenue?: number;
  donationRevenue?: number;
  currency: string;
  status: 'published' | 'draft' | 'cancelled' | 'archived';
  displayStatus: 'published' | 'draft' | 'past';
  salesTrend: number[];
  trendPercentage: number;
  weeklySales: WeeklySalesData[];
  ticketTypeBreakdown: TicketTypeBreakdown[];
}

interface EventPerformanceCardsProps {
  events: EventPerformanceData[];
  organizerId: string | null;
}

const formatCurrency = (amount: number, currency: string) => {
  try {
    return new Intl.NumberFormat('en-GB', { style: 'currency', currency }).format(amount);
  } catch {
    return `£${amount.toFixed(2)}`;
  }
};

const formatDate = (dateString: string | null) => {
  if (!dateString) return 'Date TBD';
  try {
    const date = new Date(dateString);
    return date.toLocaleString('en-GB', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'UTC',
      timeZoneName: 'short',
    });
  } catch {
    return 'Date TBD';
  }
};

const buildRevenueSplitLabel = (
  ticketRevenue: number,
  donationRevenue: number,
  currency: string
) => {
  if (donationRevenue > 0) {
    return `Tickets ${formatCurrency(ticketRevenue, currency)} • Donations ${formatCurrency(donationRevenue, currency)}`;
  }
  // Without donations the split would just repeat the headline figure.
  return null;
};

const statusColors = {
  published: 'bg-emerald-500/90 text-white',
  draft: 'bg-slate-500/90 text-white',
  past: 'bg-amber-500/90 text-white',
};

export function EventPerformanceCards({ events, organizerId }: EventPerformanceCardsProps) {
  const anim = useOptimizedAnimation();
  if (events.length === 0) {
    return (
      <Card className="border-dashed border-2 border-border/50">
        <CardContent className="py-16 text-center">
          <div className="inline-flex h-16 w-16 items-center justify-center rounded-full bg-muted mb-4">
            <Calendar className="h-8 w-8 text-muted-foreground" />
          </div>
          <h3 className="font-display font-semibold text-lg mb-2">No active events</h3>
          <p className="text-sm text-muted-foreground mb-6 max-w-sm mx-auto">
            Get started by creating your first event.
          </p>
          <Button asChild>
            <Link href="/events/new">Create your first event</Link>
          </Button>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col items-start gap-3 sm:flex-row sm:items-center sm:justify-between">
        <h2 className="font-display text-xl font-semibold">Active Events Performance</h2>
        <Button variant="ghost" size="sm" asChild>
          <Link href={organizerId ? `/dashboard/o/${organizerId}/events` : '/events'}>
            View all events
          </Link>
        </Button>
      </div>

      <div className="grid gap-6">
        {events.map((event, index) => {
          const percentage = (event.ticketsSold / event.totalTickets) * 100 || 0;
          const location =
            event.city && event.venue
              ? `${event.venue}, ${event.city}`
              : event.venue || event.city || 'Location TBD';
          const donationCount = event.donationCount ?? 0;
          const ticketRevenue =
            event.ticketRevenue ?? Math.max(0, event.revenue - (event.donationRevenue ?? 0));
          const donationRevenue = event.donationRevenue ?? 0;

          return (
            <motion.div
              key={event.id}
              className="min-w-0"
              initial={anim.initial}
              animate={anim.animate}
              transition={{ ...anim.transition, delay: index * anim.staggerDelay * 2 }}
            >
              <Card
                data-testid="event-performance-card"
                className="group overflow-hidden border-border/50 hover:border-primary/20 hover:shadow-lg transition-all duration-300 w-full max-w-full min-w-0"
              >
                <div className="flex min-w-0 flex-col gap-0 md:flex-row md:items-start lg:items-stretch">
                  {/* Banner Image - fixed poster rail, always preserving 1080x1350 ratio */}
                  <div
                    data-testid="event-performance-poster"
                    className="relative w-full aspect-[1080/1350] md:w-[280px] md:shrink-0 md:self-start lg:h-[400px] lg:w-[320px] lg:aspect-auto lg:self-stretch overflow-hidden bg-gradient-to-br from-slate-100 to-slate-200 dark:from-slate-900 dark:to-slate-800"
                  >
                    {event.bannerImageUrl ? (
                      <Image
                        src={event.bannerImageUrl}
                        alt={event.title}
                        fill
                        className="object-cover"
                        sizes="(max-width: 768px) 100vw, 280px"
                      />
                    ) : (
                      <div className="absolute inset-0 flex items-center justify-center">
                        <Calendar className="h-16 w-16 text-muted-foreground/40" />
                      </div>
                    )}
                    {/* Status Badge */}
                    <div className="absolute top-3 left-3">
                      <span
                        className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${statusColors[event.displayStatus]}`}
                      >
                        {event.displayStatus}
                      </span>
                    </div>
                  </div>

                  {/* Content - contained within bounds */}
                  <CardContent
                    data-testid="event-performance-details"
                    className="min-w-0 flex-1 p-4 sm:p-6 space-y-4 overflow-hidden w-full max-w-full lg:grid lg:h-[400px] lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] lg:grid-rows-[auto_auto_auto_1fr_auto] lg:gap-x-5 lg:gap-y-3 lg:space-y-0 lg:p-5"
                  >
                    {/* Header */}
                    <div className="space-y-2 lg:col-span-2 lg:row-start-1">
                      <h3 className="font-display text-lg sm:text-xl font-semibold leading-tight line-clamp-2">
                        {event.title}
                      </h3>
                      <div className="flex flex-col sm:flex-row sm:flex-wrap gap-1 sm:gap-x-4 sm:gap-y-1 text-sm text-muted-foreground">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <Calendar className="h-4 w-4 flex-shrink-0" />
                          <span>{formatDate(event.startDatetime)}</span>
                        </div>
                        <div className="flex items-center gap-1.5 min-w-0">
                          <MapPin className="h-4 w-4 flex-shrink-0" />
                          <span className="truncate">{location}</span>
                        </div>
                      </div>
                    </div>

                    {/* Revenue Metric */}
                    <div className="lg:col-start-1 lg:row-start-2">
                      <div className="text-xs text-muted-foreground mb-1">Net Revenue</div>
                      <div className="font-mono text-xl sm:text-2xl font-bold text-primary">
                        {formatCurrency(event.revenue, event.currency)}
                      </div>
                      {buildRevenueSplitLabel(ticketRevenue, donationRevenue, event.currency) && (
                        <div className="text-xs text-muted-foreground mt-1">
                          {buildRevenueSplitLabel(ticketRevenue, donationRevenue, event.currency)}
                        </div>
                      )}
                    </div>

                    {/* Capacity Bar */}
                    <div className="w-full pt-2 lg:col-start-1 lg:row-start-3 lg:pt-0">
                      <div className="flex items-center justify-between text-sm mb-2 gap-2">
                        <span className="text-muted-foreground flex-shrink-0">Capacity</span>
                        <span className="font-mono text-xs sm:text-sm font-bold text-primary truncate">
                          {event.ticketsSold}/{event.totalTickets} ({Math.round(percentage)}%)
                          {donationCount > 0 && (
                            <span className="font-normal text-muted-foreground ml-1">
                              + {donationCount} donation{donationCount !== 1 ? 's' : ''}
                            </span>
                          )}
                        </span>
                      </div>
                      <div className="h-2 bg-muted rounded-full overflow-hidden w-full">
                        <motion.div
                          className="h-full bg-gradient-to-r from-primary to-primary/60"
                          initial={{ width: 0 }}
                          animate={{ width: `${Math.min(percentage, 100)}%` }}
                          transition={{
                            ...anim.springTransition,
                            delay: index * anim.staggerDelay,
                          }}
                        />
                      </div>
                    </div>

                    {/* Ticket Type Breakdown - Circular with Distinct Colors */}
                    {event.ticketTypeBreakdown && event.ticketTypeBreakdown.length > 0 && (
                      <div className="border-t pt-5 lg:col-start-1 lg:row-start-4 lg:pt-3">
                        <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-4">
                          Sales by Ticket Type
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                          {event.ticketTypeBreakdown.map((ticketType, ttIndex) => {
                            const ttPercentage =
                              ticketType.total > 0
                                ? (ticketType.sold / ticketType.total) * 100
                                : ticketType.sold > 0
                                  ? 100
                                  : 0;
                            const colorVariant =
                              ticketTypeColors[ttIndex % ticketTypeColors.length];
                            return (
                              <motion.div
                                key={ticketType.id}
                                initial={anim.initial}
                                animate={anim.animate}
                                transition={{
                                  ...anim.transition,
                                  delay: ttIndex * anim.staggerDelay,
                                }}
                              >
                                <CircularProgress
                                  percentage={ttPercentage}
                                  size="md"
                                  colorVariant={colorVariant}
                                  label={ticketType.isArchived ? `${ticketType.name} (Archived)` : ticketType.name}
                                  sublabel={`${ticketType.sold}${ticketType.total > 0 ? ` / ${ticketType.total}` : ' sold'}`}
                                />
                              </motion.div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* Weekly Sales Chart - contained */}
                    <div className="border-t pt-4 w-full overflow-hidden lg:col-start-2 lg:row-start-2 lg:row-span-3 lg:border-l lg:border-t-0 lg:pl-5 lg:pt-0">
                      <div className="text-xs font-medium text-muted-foreground mb-2">
                        12-Week Sales Trend
                      </div>
                      <ViewportSalesChart data={event.weeklySales} currency={event.currency} />
                    </div>

                    {/* Actions - even 2-col grid on mobile, inline wrap on larger screens */}
                    <div className="grid grid-cols-2 gap-2 pt-2 sm:flex sm:flex-wrap lg:col-span-2 lg:row-start-5 lg:pt-0">
                      {organizerId && (
                        <Button variant="outline" size="sm" className="w-full sm:w-auto" asChild>
                          <Link href={buildEventOrdersHref(organizerId, event.id)}>
                            Orders & Tickets
                          </Link>
                        </Button>
                      )}
                      <Button variant="outline" size="sm" className="w-full sm:w-auto" asChild>
                        <Link href={buildPublicEventHref(event.id, event.slug)}>View Event</Link>
                      </Button>
                      <Button variant="outline" size="sm" className="w-full sm:w-auto" asChild>
                        <Link href={`/events/${event.id}/edit`}>Edit Event</Link>
                      </Button>
                      {event.displayStatus === 'published' && (
                        <Button variant="outline" size="sm" className="w-full sm:w-auto" asChild>
                          <Link
                            href={`/dashboard/o/${organizerId}/email-attendees?eventId=${event.id}`}
                          >
                            Email Attendees
                          </Link>
                        </Button>
                      )}
                    </div>
                  </CardContent>
                </div>
              </Card>
            </motion.div>
          );
        })}
      </div>
    </div>
  );
}
