'use client';

import { Suspense, useEffect, useMemo, useState, useCallback, type ComponentType } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Image from 'next/image';
import dynamic from 'next/dynamic';
import { motion } from 'motion/react';
import {
  ArrowRight,
  Copy,
  NotebookPen,
  Wand2,
} from 'lucide-react';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { OrgBadge } from '@/components/dashboard/OrganizerSwitcher';
import { savePendingDraft } from '@/utils/pending-draft-storage';
import type { DraftEventInitial } from '@/hooks/useEventDraft';
import { useOrganizers } from '@/context/organizer-context';
import { useAuth } from '@/context/auth-context';
import { fetchEventDetails, listOrganizerEvents, type EventRecord } from '@/lib/events-api';
import { buildDraftFromEventRecord } from '@/lib/ticket-mappers';
import { getUserFriendlyMessage } from '@/lib/notifications';
import { cn } from '@/lib/utils';
import { createEventDateFormatter } from '@/lib/timezone';

// Lazy load the dialog to reduce initial bundle size
const CreateOrganizerDialog = dynamic(
  () => import('@/components/auth/CreateOrganizerDialog').then(m => ({ default: m.CreateOrganizerDialog })),
  { ssr: false }
);

interface ActionTileProps {
  title: string;
  description: string;
  icon: ComponentType<{ className?: string }>;
  iconClassName?: string;
  /** Render the icon as a free-floating illustration instead of inside the frosted chip. */
  iconBare?: boolean;
  badge?: string;
  actionLabel: string;
  gradient: string;
  onClick: () => void;
}

function CreateAiAssistantIcon({ className }: { className?: string }) {
  return (
    <Image
      src="/assets/icons/create-ai-assistant-icon.png"
      alt=""
      width={128}
      height={128}
      className={cn('object-contain', className)}
      aria-hidden="true"
    />
  );
}

function ActionTile({ title, description, icon: Icon, iconClassName, iconBare, badge, actionLabel, gradient, onClick }: ActionTileProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`group relative flex h-full w-full min-h-[280px] flex-col justify-between overflow-hidden rounded-[1.5rem] p-6 text-left text-white shadow-lg transition-all hover:scale-[1.02] hover:shadow-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-cyan)] focus-visible:ring-offset-2 ${gradient}`}
    >
      {title === 'Create with AI' ? (
        <>
          <span className="pointer-events-none absolute inset-0 -translate-x-12 bg-[linear-gradient(115deg,transparent_0%,rgba(255,255,255,0.18)_45%,transparent_60%)] opacity-0 transition duration-700 group-hover:translate-x-12 group-hover:opacity-100" />
          <span className="pointer-events-none absolute inset-0 bg-[repeating-linear-gradient(0deg,rgba(255,255,255,0.06)_0px,rgba(255,255,255,0.06)_1px,transparent_1px,transparent_12px)] opacity-[0.18]" />
        </>
      ) : null}

      <div className="relative z-10 flex items-start justify-between">
        {iconBare ? (
          <div className="flex h-12 w-20 items-center justify-center overflow-visible">
            <Icon className={cn('h-20 w-20', iconClassName)} />
          </div>
        ) : (
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-white/20 backdrop-blur-md">
            <Icon className={cn('h-6 w-6 text-white', iconClassName)} />
          </div>
        )}
        {badge ? (
          <span className="rounded-full bg-white/20 px-3 py-1 text-xs font-medium backdrop-blur-md">
            {badge}
          </span>
        ) : null}
      </div>

      <div className="relative z-10 mt-6 space-y-1.5">
        <h3 className="font-display text-xl font-bold tracking-tight">{title}</h3>
        <p className="text-white/90 leading-relaxed text-sm pr-4 opacity-90 font-medium">
          {description}
        </p>
      </div>

      <div className="relative z-10 mt-6 flex items-center gap-2 font-semibold text-white group-hover:gap-3 transition-all">
        {actionLabel}
        <ArrowRight className="h-4 w-4" />
      </div>
    </button>
  );
}

const resetCloneDraft = (draft: DraftEventInitial): DraftEventInitial => {
  const baseTime = Date.now();
  const makeTempId = (index: number) => `temp-${baseTime}-${index}-${Math.random().toString(36).slice(2, 8)}`;

  return {
    ...draft,
    eventId: undefined,
    eventStatus: undefined,
    formData: draft.formData
      ? {
        ...draft.formData,
        accessCodeEnabled: false,
        accessCode: '',
      }
      : draft.formData,
    tickets: draft.tickets?.map((ticket, index) => ({
      ...ticket,
      id: makeTempId(index),
    })),
    promoCodes: draft.promoCodes?.map((promo, index) => ({
      ...promo,
      id: makeTempId(index + 1000),
    })),
  };
};

const eventDate = createEventDateFormatter({ dateStyle: 'long', timeStyle: 'short' });
const draftDate = new Intl.DateTimeFormat('en-GB', { dateStyle: 'long', timeStyle: 'short' });

function formatDraftDate(value: string | null | undefined, formatter: Intl.DateTimeFormat) {
  const date = value ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime()) ? formatter.format(date) : 'Date TBD';
}

function EventPicker({ source, organizerId, open, onOpenChange }: {
  source: 'clone' | 'draft';
  organizerId: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const cloning = source === 'clone';
  const [events, setEvents] = useState<EventRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !organizerId) {
      if (!open) setError(null);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);
    listOrganizerEvents(organizerId, cloning ? undefined : { status: 'draft' })
      .then(({ events }) => {
        if (!cancelled) setEvents(cloning ? events.filter(event => event.status !== 'draft') : events);
      })
      .catch(error => {
        const fallback = cloning ? 'Unable to load events right now.' : 'Unable to load drafts right now.';
        if (!cancelled) setError(getUserFriendlyMessage(error) || fallback);
      })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [open, organizerId, cloning]);

  const selectEvent = async (event: EventRecord) => {
    if (!event.id) return;
    setSelectedId(event.id);
    try {
      const response = await fetchEventDetails(event.id);
      let draft = buildDraftFromEventRecord(response.event, response.tickets);
      if (cloning) {
        draft = resetCloneDraft(draft);
        if (draft.formData) {
          draft.formData.title = `Copy of ${draft.formData.title || event.title || 'Untitled Event'}`;
        }
      }
      savePendingDraft({
        source,
        draft,
        meta: {
          label: `${cloning ? 'Cloned' : 'Draft'} · ${event.title ?? 'Untitled event'}`,
          description: event.startDatetime
            ? formatDraftDate(event.startDatetime, eventDate(event.timezone))
            : cloning ? undefined : 'Saved draft',
          key: event.id,
        },
      });
      router.push(`/events/create?source=${source}`);
      onOpenChange(false);
    } catch (error) {
      const fallback = cloning ? 'Unable to clone this event.' : 'Unable to load this draft.';
      setError(getUserFriendlyMessage(error) || fallback);
    } finally {
      setSelectedId(null);
    }
  };

  const noun = cloning ? 'events' : 'drafts';
  const action = cloning ? 'Use this event' : 'Continue draft';
  const busy = cloning ? 'Creating copy…' : 'Loading…';
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full sm:max-w-md">
        <SheetHeader>
          <SheetTitle>{cloning ? 'Use a previous event' : 'Continue a draft'}</SheetTitle>
          <SheetDescription>
            {cloning ? 'Copy all of the structure from one of your events.' : 'Resume a saved draft right inside the wizard.'}
          </SheetDescription>
        </SheetHeader>
        <div className="flex-1 overflow-y-auto space-y-3 p-2">
          {!organizerId ? (
            <p className="text-sm text-muted-foreground text-center">Select or create an organiser to view {noun}.</p>
          ) : loading ? (
            <p className="text-sm text-muted-foreground text-center">Loading {noun}…</p>
          ) : events.length === 0 ? (
            <p className="text-sm text-muted-foreground text-center">
              {cloning ? 'No events available yet.' : 'No drafts saved yet.'}
            </p>
          ) : (
            events.map(event => (
              <Card key={event.id} className="border-border/60">
                <CardContent className="flex flex-col gap-3 p-4">
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-semibold">{event.title ?? 'Untitled event'}</p>
                      <Badge variant="secondary" className="text-xs capitalize">{event.status}</Badge>
                    </div>
                    <p className="text-sm text-muted-foreground mt-1 line-clamp-2">
                      {event.description?.trim() || (cloning ? 'No description.' : 'No description yet.')}
                    </p>
                    <p className="text-xs text-muted-foreground mt-1">
                      {cloning ? formatDraftDate(event.startDatetime, eventDate(event.timezone)) : formatDraftDate(event.updatedAt, draftDate)}
                    </p>
                  </div>
                  <Button variant="outline" disabled={selectedId === event.id} onClick={() => selectEvent(event)}>
                    {selectedId === event.id ? busy : action}
                  </Button>
                </CardContent>
              </Card>
            ))
          )}
          {error && <p className="text-sm text-destructive text-center">{error}</p>}
        </div>
      </SheetContent>
    </Sheet>
  );
}

function NewEventChooserPageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { activeOrganizerId, setActiveOrganizerId, organizers, activeOrganizers, isLoading: organizersLoading } = useOrganizers();
  const { user, isOrganizer, isLoading: authLoading } = useAuth();

  // Get current organizer from context
  const currentOrganizer = organizers.find(o => o.id === activeOrganizerId);
  const [cloneOpen, setCloneOpen] = useState(false);
  const [draftOpen, setDraftOpen] = useState(false);

  // Auth gating dialog
  const [createOrgOpen, setCreateOrgOpen] = useState(false);
  const [pendingAction, setPendingAction] = useState<(() => void) | null>(null);

  const handleCreateOrgOpenChange = useCallback((open: boolean) => {
    setCreateOrgOpen(open);
    if (!open && !activeOrganizerId && !organizersLoading) {
      setPendingAction(null);
    }
  }, [activeOrganizerId, organizersLoading]);

  // Execute pending action when organizer context is ready
  useEffect(() => {
    if (pendingAction && activeOrganizerId && !organizersLoading && !createOrgOpen) {
      pendingAction();
      setPendingAction(null);
    }
  }, [pendingAction, activeOrganizerId, organizersLoading, createOrgOpen]);

  useEffect(() => {
    const openSheet = searchParams.get('open');
    if (openSheet === 'clone') {
      setCloneOpen(true);
    }
    if (openSheet === 'draft') {
      setDraftOpen(true);
    }
  }, [searchParams]);

  // Gated click handler that checks auth/organizer status
  const gatedAction = useCallback((action: () => void, options?: { loginRedirect?: string }) => {
    // Still loading? Wait for it
    if (authLoading || organizersLoading) return;

    // Not signed in → redirect to login page (they can sign up from there)
    if (!user) {
      const nextPath = options?.loginRedirect ?? '/events/new';
      router.push(`/login?next=${encodeURIComponent(nextPath)}`);
      return;
    }

    // Signed in but not an organizer → prompt to create organizer profile
    if (!isOrganizer || !activeOrganizerId) {
      setPendingAction(() => action);
      setCreateOrgOpen(true);
      return;
    }

    // User is an organizer with active profile → proceed
    action();
  }, [user, isOrganizer, activeOrganizerId, authLoading, organizersLoading, router]);

  const tiles: ActionTileProps[] = useMemo(
    () => [
      {
        title: 'Create with AI',
        description: 'Chat with our assistant, paste details or upload a poster for instant drafts.',
        icon: CreateAiAssistantIcon,
        iconClassName: 'drop-shadow-[0_6px_12px_rgba(0,0,0,0.18)]',
        iconBare: true,
        badge: 'Beta',
        actionLabel: 'Start with AI',
        gradient: 'bg-[radial-gradient(circle_at_18%_18%,rgba(12,205,163,0.36),transparent_30%),linear-gradient(135deg,#063f3b_0%,var(--brand-teal)_48%,var(--brand-cyan)_100%)]',
        onClick: () => gatedAction(() => router.push('/events/new/ai')),
      },
      {
        title: 'Start from scratch',
        description: 'Go straight into the creation wizard and fill everything manually.',
        icon: NotebookPen,
        actionLabel: 'Start from scratch',
        gradient: 'bg-gradient-to-br from-[#14b8a6] to-[#0f766e]', // Teal
        onClick: () => gatedAction(() => router.push('/events/create')),
      },
      {
        title: 'Use previous event',
        description: 'Copy timings, tickets and copy from an existing event.',
        icon: Copy,
        actionLabel: 'Choose event',
        gradient: 'bg-gradient-to-br from-[#6EE7B7] to-[#34D399]', // Light Green/Mint
        onClick: () => gatedAction(() => setCloneOpen(true), { loginRedirect: '/events/new?open=clone' }),
      },
      {
        title: 'Continue drafting',
        description: 'Pick up where you left off with a saved draft.',
        icon: Wand2,
        actionLabel: 'Choose draft',
        gradient: 'bg-gradient-to-br from-[#2DD4BF] to-[#0D9488]', // Teal mix
        onClick: () => gatedAction(() => setDraftOpen(true), { loginRedirect: '/events/new?open=draft' }),
      },
    ],
    [router, gatedAction],
  );

  return (
    <>
      <div className="min-h-screen bg-background flex flex-col items-center justify-center p-6 md:p-10">
        <div className="w-full max-w-5xl space-y-12">

          <div className="text-center space-y-4">
            <h1 className="font-display text-4xl md:text-6xl font-extrabold tracking-tight text-foreground">
              How would you like to <span className="text-[#14b8a6]">create</span>?
            </h1>
            <p className="text-muted-foreground text-lg md:text-xl max-w-2xl mx-auto flex items-center justify-center gap-2">
              AI assistance, blank canvas, or pick up where you left off
            </p>

            {/* Org Badge - shows which org will own the event */}
            {activeOrganizerId && currentOrganizer && (
              <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
                <span className="shrink-0 text-sm text-muted-foreground">Creating for:</span>
                {activeOrganizers.length > 1 ? (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <button className="focus:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-full">
                        <OrgBadge
                          name={currentOrganizer.name}
                          avatarUrl={currentOrganizer.avatarUrl}
                          showChevron
                          size="md"
                          className="hover:shadow-md cursor-pointer"
                        />
                      </button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="center" className="w-[240px]">
                      {activeOrganizers.map((org) => (
                        <DropdownMenuItem
                          key={org.id}
                          onClick={() => setActiveOrganizerId(org.id)}
                          className="cursor-pointer"
                        >
                          <OrgBadge name={org.name} avatarUrl={org.avatarUrl} size="sm" />
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuContent>
                  </DropdownMenu>
                ) : (
                  <OrgBadge
                    name={currentOrganizer.name}
                    avatarUrl={currentOrganizer.avatarUrl}
                    size="md"
                  />
                )}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 auto-rows-fr gap-6 md:gap-8">
            {tiles.map((tile, index) => (
              <motion.div
                key={tile.title}
                className="h-full w-full"
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.4, delay: index * 0.1 }}
              >
                <ActionTile {...tile} />
              </motion.div>
            ))}
          </div>
        </div>
      </div>

      <EventPicker source="clone" organizerId={activeOrganizerId} open={cloneOpen} onOpenChange={setCloneOpen} />
      <EventPicker source="draft" organizerId={activeOrganizerId} open={draftOpen} onOpenChange={setDraftOpen} />

      {/* Auth gating dialog */}

      <CreateOrganizerDialog
        open={createOrgOpen}
        onOpenChange={handleCreateOrgOpenChange}
        onSuccess={() => {
          // Organizer context will refresh, which triggers the pending action via useEffect
        }}
      />
    </>
  );
}

export default function NewEventChooserPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-background flex items-center justify-center"><p className="text-muted-foreground">Loading...</p></div>}>
      <NewEventChooserPageContent />
    </Suspense>
  );
}
