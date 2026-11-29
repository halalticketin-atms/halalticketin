'use client';

import { useEffect, useRef, useState, type FormEvent, type ReactNode, type RefObject } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { AlertCircle, Check, CheckCircle2, ChevronLeft, ChevronRight, Clock, Film, ImageIcon, Info, Loader2, Mail, Megaphone, MessageCircle, Plus, QrCode, Send, Smartphone, Store } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Textarea } from '@/components/ui/textarea';
import { getUserFriendlyMessage } from '@/lib/notifications';
import { formatCalendarDate } from '@/lib/display-date';
import { fromSmallestUnit, SUPPORTED_CURRENCIES } from '@/lib/fees';
import {
    createSponsorshipRequest,
    fetchSponsorshipRequests,
    SPONSORSHIP_PLACEMENTS,
    type SponsorshipSource,
    type SponsorshipPlacement,
    type SponsorshipRequestRecord,
} from '@/lib/sponsorship-api';
import { sponsorshipContactError, sponsorshipCurrency, sponsorshipEventError, sponsorshipFormError, toSponsorshipDetails, type SponsorshipFormState } from '@/lib/sponsorship-form';
import { cn } from '@/lib/utils';

const PLACEMENT_ICONS: Record<SponsorshipPlacement, typeof Megaphone> = {
    stage: Megaphone,
    qr: QrCode,
    story: Smartphone,
    reel: Film,
    whatsapp: MessageCircle,
    poster: ImageIcon,
    email: Mail,
    stall: Store,
};

const goldButton =
    'bg-gradient-to-b from-[#F1E4B3] to-[#D9C27A] text-[#3D2C0E] ring-1 ring-inset ring-[#CDB05E]/50 shadow-[inset_0_1px_0_rgba(255,255,255,0.6)] hover:brightness-[0.97]';

const formGrid = 'grid gap-x-4 gap-y-5 sm:grid-cols-2';
const formLabel = 'block text-sm font-medium leading-5 text-foreground';
const requiredMark = <span aria-hidden="true" className="font-semibold text-cyan-700 dark:text-cyan-300"> *</span>;

const formatWhen = (iso: string) =>
    new Date(iso).toLocaleString('en-IE', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });


interface SponsorshipPanelProps {
    /** Where requests are sent and listed; null while the organiser is not known yet. */
    source: SponsorshipSource | null;
    prefill: SponsorshipFormState;
    /** Shows each request's event name in the list (the dashboard lists requests from every event). */
    showEventNames?: boolean;
    /** Link to the organiser's full request list, shown where this list covers only one event. */
    allRequestsHref?: string;
    /** Requests already sent from this page, kept by the parent so they survive the step unmounting. */
    sentHere?: SponsorshipRequestRecord[];
    onSent?: (request: SponsorshipRequestRecord) => void;
}

/** Combines two lists of requests by id, newest first. */
export const mergeRequests = (a: SponsorshipRequestRecord[] | null, b: SponsorshipRequestRecord[]) => {
    const byId = new Map<string, SponsorshipRequestRecord>();
    for (const r of [...(a ?? []), ...b]) byId.set(r.id, r);
    return [...byId.values()].sort((x, y) => y.createdAt.localeCompare(x.createdAt));
};

const sourceKey = (source: SponsorshipSource) =>
    source.kind === 'event' ? `event:${source.eventId}` : `organiser:${source.organizerId}:${source.listAll ? 'all' : 'new'}`;

type Modal = { kind: 'form' } | { kind: 'done'; email: string } | { kind: 'details'; request: SponsorshipRequestRecord } | null;

/** The Sponsorship step in the event wizard. */
export function SponsorshipStep(props: SponsorshipPanelProps) {
    return (
        <section id="section-sponsorship" className="scroll-mt-[calc(var(--event-wizard-sticky-offset)+1.5rem)] space-y-5">
            <h2 className="font-display text-xl font-bold lg:text-2xl">Sponsorship</h2>
            <SponsorshipPanel {...props} />
        </section>
    );
}

/** Offer, request form and tracker. Used by the event wizard and the organiser dashboard. */
export function SponsorshipPanel({ source, prefill, showEventNames = false, allRequestsHref, sentHere, onSent }: SponsorshipPanelProps) {
    const key = source ? sourceKey(source) : null;
    // Keyed by source so a stale response never shows another event's or organiser's requests.
    const [loaded, setLoaded] = useState<{ key: string; requests: SponsorshipRequestRecord[] | null; organiserDefaultCurrency?: string } | null>(null);
    const [modal, setModal] = useState<Modal>(null);
    const [submitting, setSubmitting] = useState(false);
    // The control that opened the dialog, so focus can return to it when the dialog closes.
    const openerRef = useRef<HTMLElement | null>(null);
    const formTitleRef = useRef<HTMLHeadingElement>(null);
    const openModal = (next: NonNullable<Modal>, opener: HTMLElement) => {
        openerRef.current = opener;
        setModal(next);
    };

    // A new, unsaved event has nothing to load: it only shows requests sent from this page.
    const loads = source !== null && (source.kind === 'event' || source.listAll);

    useEffect(() => {
        if (!source || !key || !loads) return;
        let cancelled = false;
        fetchSponsorshipRequests(source)
            .then((res) => {
                // Merge so a slow initial load cannot hide a request sent while it was in flight.
                if (!cancelled) setLoaded((prev) => ({
                    key,
                    requests: mergeRequests(prev?.key === key ? prev.requests : null, res.requests),
                    organiserDefaultCurrency: res.organiserDefaultCurrency,
                }));
            })
            .catch(() => {
                // Keep requests already shown (e.g. one just sent); only show the error when there is nothing to show.
                if (!cancelled) setLoaded((prev) => (prev?.key === key && prev.requests?.length ? prev : { key, requests: null }));
            });
        return () => {
            cancelled = true;
        };
        // `key` captures everything about `source` that matters.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [key, loads]);

    const current = key && loaded?.key === key ? loaded : null;
    const loadState = !key ? 'idle' : !current ? (loads ? 'loading' : 'idle') : current.requests ? 'idle' : 'error';
    const requests = mergeRequests(current?.requests ?? null, sentHere ?? []);
    const currency = prefill.currency || sponsorshipCurrency(current?.organiserDefaultCurrency);
    const canStart = Boolean(source) && (currency !== '' || loadState !== 'loading');

    return (
        <div className="space-y-5">
            <OfferPanel disabled={!canStart} onStart={(opener) => openModal({ kind: 'form' }, opener)} />

            <div className="rounded-xl border border-border/60 bg-card/50">
                <div className="flex items-center justify-between gap-3 border-b border-border/40 px-4 py-3">
                    <div className="min-w-0">
                        <h3 className="text-sm font-medium">Your requests</h3>
                        {allRequestsHref && (
                            // A new tab, so an unsaved event in the wizard is not lost.
                            <Link href={allRequestsHref} target="_blank" rel="noopener" className="text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline">
                                See all your requests
                            </Link>
                        )}
                    </div>
                    {requests.length > 0 && (
                        <Button variant="outline" size="sm" disabled={!canStart} onClick={(e) => openModal({ kind: 'form' }, e.currentTarget)}>
                            <Plus className="h-3.5 w-3.5" />
                            New request
                        </Button>
                    )}
                </div>
                {loadState === 'loading' ? (
                    <p className="flex items-center gap-2 px-4 py-6 text-sm text-muted-foreground">
                        <Loader2 className="h-4 w-4 animate-spin" /> Loading your requests…
                    </p>
                ) : loadState === 'error' ? (
                    <p className="px-4 py-6 text-sm text-destructive">We couldn&apos;t load your requests. Refresh the page to try again.</p>
                ) : requests.length === 0 ? (
                    <p className="px-4 py-6 text-sm text-muted-foreground">No requests yet.</p>
                ) : (
                    <ul className="divide-y divide-border/40" aria-label="Your requests">
                        {requests.map((r) => (
                            <li key={r.id} className="flex items-center gap-3 px-4 py-3">
                                <Clock className="h-5 w-5 shrink-0 text-[#8B6A2E]" />
                                <div className="min-w-0 flex-1">
                                    <p className="truncate text-sm font-medium">
                                        {showEventNames && r.details.eventTitle ? r.details.eventTitle : 'Sent to MyDeen'}
                                    </p>
                                    <p className="text-xs text-muted-foreground">
                                        {showEventNames && r.details.eventTitle ? `Sent to MyDeen on ${formatWhen(r.createdAt)}` : formatWhen(r.createdAt)}
                                    </p>
                                </div>
                                <Button variant="ghost" size="icon" aria-label="View request details" onClick={(e) => openModal({ kind: 'details', request: r }, e.currentTarget)}>
                                    <Info className="h-4 w-4" />
                                </Button>
                            </li>
                        ))}
                    </ul>
                )}
            </div>

            {/* While a request is sending, the dialog cannot be closed, so it cannot be reopened and sent twice. */}
            <Dialog open={modal !== null} onOpenChange={(open) => !open && !submitting && setModal(null)}>
                {/* Layered above the wizard's sticky header (z-60) so the close button is never covered. */}
                <DialogContent
                    overlayClassName="z-[70]"
                    className={cn(
                        'z-[70] sm:max-w-xl',
                        modal?.kind === 'form' && 'flex max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] flex-col gap-0 overflow-clip p-0 sm:max-h-[calc(100dvh-3rem)] sm:w-[calc(100vw-3rem)] sm:max-w-2xl sm:p-0 [&>[data-slot=dialog-close]]:top-2.5 [&>[data-slot=dialog-close]]:right-2 [&>[data-slot=dialog-close]]:size-11 [&>[data-slot=dialog-close]]:grid [&>[data-slot=dialog-close]]:place-items-center [&>[data-slot=dialog-close]]:bg-transparent',
                    )}
                    {...(modal?.kind === 'form' ? { 'aria-describedby': undefined } : {})}
                    onOpenAutoFocus={(e) => {
                        if (formTitleRef.current) {
                            e.preventDefault();
                            formTitleRef.current.focus();
                        }
                    }}
                    onCloseAutoFocus={(e) => {
                        if (openerRef.current?.isConnected) {
                            e.preventDefault();
                            openerRef.current.focus();
                        }
                    }}
                >
                    {modal?.kind === 'form' && source && key && (
                        <RequestForm
                            titleRef={formTitleRef}
                            initial={{ ...prefill, currency }}
                            submitting={submitting}
                            onCancel={() => setModal(null)}
                            onSubmit={async (details) => {
                                setSubmitting(true);
                                try {
                                    const { request } = await createSponsorshipRequest(source, details);
                                    setLoaded((prev) => ({
                                        key,
                                        requests: mergeRequests(prev?.key === key ? prev.requests : null, [request]),
                                        organiserDefaultCurrency: prev?.key === key ? prev.organiserDefaultCurrency : undefined,
                                    }));
                                    onSent?.(request);
                                    setModal({ kind: 'done', email: details.email });
                                } finally {
                                    setSubmitting(false);
                                }
                            }}
                        />
                    )}
                    {modal?.kind === 'done' && (
                        <div className="py-4 text-center">
                            <CheckCircle2 className="mx-auto h-12 w-12 text-[#8B6A2E]" />
                            <DialogTitle className="mt-4 font-display text-xl">Request sent</DialogTitle>
                            <DialogDescription className="mx-auto mt-2 max-w-sm">
                                MyDeen will contact you at {modal.email} if it&apos;s a fit. Nothing is confirmed until you both agree.
                            </DialogDescription>
                            <Button className={cn('mt-6 h-11 px-8', goldButton)} onClick={() => setModal(null)}>Done</Button>
                        </div>
                    )}
                    {modal?.kind === 'details' && <RequestDetails request={modal.request} />}
                </DialogContent>
            </Dialog>
        </div>
    );
}

function InfoButton({ label, children, accent = false }: { label: string; children: ReactNode; accent?: boolean }) {
    return (
        <Popover>
            <PopoverTrigger asChild>
                <Button
                    variant="ghost"
                    size="icon"
                    className={cn(
                        'size-7 shrink-0 text-muted-foreground',
                        accent && 'size-9 rounded-full text-[#725620] hover:bg-[#F2E7C8] hover:text-[#523C15] data-[state=open]:bg-[#F2E7C8] data-[state=open]:text-[#523C15]',
                    )}
                    aria-label={label}
                >
                    <Info className="h-4 w-4" aria-hidden />
                </Button>
            </PopoverTrigger>
            <PopoverContent
                aria-label={label}
                sideOffset={accent ? 8 : 4}
                collisionPadding={12}
                className={cn(
                    'z-[80] w-72 max-w-(--radix-popover-content-available-width) space-y-2 text-sm',
                    accent && 'w-80 space-y-3 rounded-xl border-[#E6DCC4] p-4 leading-relaxed shadow-lg dark:border-[#594822]',
                )}
            >
                {children}
            </PopoverContent>
        </Popover>
    );
}

function OfferPanel({ onStart, disabled }: { onStart: (opener: HTMLElement) => void; disabled: boolean }) {
    return (
        <div className="rounded-xl border border-[#E6DCC4] bg-[#F9F8F2] p-4 sm:p-6">
            <div className="flex items-start gap-4">
                <Image src="/partners/mydeen-logo.png" alt="" width={44} height={48} className="shrink-0" />
                <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1">
                        <h3 className="font-display text-lg font-bold leading-tight text-[#231A12]">Get sponsored by MyDeen</h3>
                        <InfoButton label="How sponsorship works" accent>
                            <p className="font-display text-base font-semibold leading-snug">How sponsorship works</p>
                            <p>MyDeen is an app for learning Islam through short daily lessons.</p>
                            <p>If your event is a good fit, MyDeen will get in touch. Sponsorship is subject to approval, and you agree any fee directly with MyDeen.</p>
                            <p className="rounded-lg bg-[#F9F3E3] px-3 py-2 font-medium text-[#614719] dark:bg-[#302610] dark:text-[#F1DFAC]">
                                Have an event coming up? Request sponsorship.
                            </p>
                        </InfoButton>
                    </div>
                    <p className="mt-1 text-sm text-muted-foreground">Get paid to promote MyDeen at your event.</p>
                </div>
            </div>
            <ul className="mt-4 flex flex-wrap gap-2" aria-label="Sponsorship ideas">
                {SPONSORSHIP_PLACEMENTS.map((p) => {
                    const Icon = PLACEMENT_ICONS[p.id];
                    return (
                        <li key={p.id} title={p.detail} className="flex items-center gap-1.5 rounded-md border border-border/60 bg-card px-2.5 py-1 text-xs">
                            <Icon className="h-3.5 w-3.5 text-[#A8842E]" />
                            {p.label}
                        </li>
                    );
                })}
            </ul>
            <Button className={cn('mt-5 h-11 w-full px-6 text-[15px] sm:w-auto', goldButton)} onClick={(e) => onStart(e.currentTarget)} disabled={disabled}>
                <Send className="h-4 w-4" />
                Request sponsorship
            </Button>
        </div>
    );
}

type TextField = Exclude<keyof SponsorshipFormState, 'placements'>;

const FORM_STEPS = [
    { title: 'About you', short: 'You', guidance: 'MyDeen uses these to get back to you.' },
    { title: 'Your event', short: 'Event', guidance: 'Share when and where your event will take place.' },
    { title: 'What you could offer', short: 'Offer', guidance: 'Pick anything that suits your event. You can choose more than one.' },
] as const;

function RequestForm({
    titleRef,
    initial,
    submitting,
    onSubmit,
    onCancel,
}: {
    titleRef: RefObject<HTMLHeadingElement | null>;
    initial: SponsorshipFormState;
    submitting: boolean;
    onSubmit: (details: NonNullable<ReturnType<typeof toSponsorshipDetails>>) => Promise<void>;
    onCancel: () => void;
}) {
    const [form, setForm] = useState(initial);
    const [consent, setConsent] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const set = (key: TextField) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [key]: e.target.value }));
    const togglePlacement = (id: SponsorshipPlacement) =>
        setForm((f) => ({ ...f, placements: f.placements.includes(id) ? f.placements.filter((p) => p !== id) : [...f.placements, id] }));

    const [step, setStep] = useState(0);
    const lastStep = FORM_STEPS.length - 1;
    const stepHeadingRef = useRef<HTMLHeadingElement>(null);
    const goTo = (next: number) => {
        setError(null);
        setStep(next);
        // Move focus to the new step's heading so keyboard and screen reader users follow along.
        requestAnimationFrame(() => stepHeadingRef.current?.focus());
    };

    const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
        e.preventDefault();
        if (submitting) return;
        const problem = step === 0 ? sponsorshipContactError(form) : step === 1 ? sponsorshipEventError(form) : null;
        if (problem) {
            setError(problem);
            return;
        }
        // Enter on an earlier step moves forward instead of sending.
        if (step < lastStep) {
            goTo(step + 1);
            return;
        }
        if (!consent) return;
        const details = toSponsorshipDetails(form);
        if (!details) {
            setError(sponsorshipFormError(form));
            return;
        }
        setError(null);
        try {
            await onSubmit(details);
        } catch (err) {
            setError(getUserFriendlyMessage(err));
        }
    };

    const field = (key: TextField, label: string, opts: { type?: string; placeholder?: string; required?: boolean; max?: number } = {}) => (
        <div className="min-w-0 space-y-1.5">
            <Label className={formLabel} htmlFor={`sponsor-${key}`}>
                {label}
                {opts.required && requiredMark}
            </Label>
            <Input
                id={`sponsor-${key}`}
                type={opts.type ?? 'text'}
                value={form[key]}
                onChange={set(key)}
                placeholder={opts.placeholder}
                required={opts.required}
                maxLength={opts.max}
                min={opts.type === 'number' ? 1 : undefined}
                max={opts.type === 'number' ? 1_000_000 : undefined}
                className="h-11 w-full min-w-0 bg-background placeholder:text-muted-foreground [&::-webkit-date-and-time-value]:text-left"
            />
            {opts.type === 'date' && form[key] && (
                <p className="text-xs text-muted-foreground">{formatCalendarDate(form[key])}</p>
            )}
        </div>
    );

    const current = FORM_STEPS[step];

    return (
        <form onSubmit={handleSubmit} noValidate className="flex min-h-0 flex-col">
            <header className="shrink-0 border-b border-border px-4 pt-5 pb-4 pr-14 sm:px-6 sm:pr-16">
                <DialogTitle ref={titleRef} tabIndex={-1} className="font-display text-xl leading-tight font-bold focus:outline-none sm:text-2xl">
                    Request sponsorship
                </DialogTitle>
                <ol className="mt-4 grid grid-cols-3 gap-2" aria-label="Progress">
                    {FORM_STEPS.map((s, i) => {
                        const state = i < step ? 'done' : i === step ? 'current' : 'upcoming';
                        return (
                            <li key={s.title} aria-current={state === 'current' ? 'step' : undefined} className="min-w-0 space-y-1.5">
                                <span
                                    className={cn(
                                        'block h-1 rounded-full transition-colors',
                                        state === 'upcoming' ? 'bg-border' : 'bg-[#C9A23A]',
                                    )}
                                />
                                <span
                                    className={cn(
                                        'flex items-center gap-1 truncate text-xs',
                                        state === 'current' ? 'font-semibold text-foreground' : state === 'done' ? 'font-medium text-[#7A5C1A]' : 'text-muted-foreground',
                                    )}
                                >
                                    {state === 'done' && <Check className="h-3 w-3 shrink-0" aria-hidden />}
                                    <span className="sr-only">{state === 'done' ? 'Completed: ' : state === 'current' ? 'Current: ' : ''}</span>
                                    <span className="truncate sm:hidden">{s.short}</span>
                                    <span className="hidden truncate sm:inline">{s.title}</span>
                                </span>
                            </li>
                        );
                    })}
                </ol>
            </header>

            <div className="min-h-0 overflow-y-auto overscroll-contain px-4 py-5 sm:px-6 sm:py-6">
                <div className="mb-5">
                    <h3 ref={stepHeadingRef} tabIndex={-1} className="font-display text-lg font-semibold text-foreground focus:outline-none">
                        {current.title}
                    </h3>
                    <p className="mt-1 text-sm text-muted-foreground">{current.guidance}</p>
                </div>

                {step === 0 && (
                    <div className={formGrid}>
                        {field('name', 'Name', { max: 120, required: true })}
                        {field('email', 'Email', { type: 'email', max: 254, required: true })}
                        {field('organisation', 'Organisation', { max: 160, required: true })}
                        {field('role', 'Role', { placeholder: 'e.g. Events lead', max: 120 })}
                        {field('whatsapp', 'WhatsApp number', { type: 'tel', max: 40 })}
                        {field('communitySize', 'Audience size', { placeholder: 'e.g. 4k on Instagram', max: 200, required: true })}
                    </div>
                )}

                {step === 1 && (
                    <div className={formGrid}>
                        <div className="sm:col-span-2">{field('eventTitle', 'Event name', { max: 200 })}</div>
                        {field('eventDate', 'Date', { type: 'date', required: true })}
                        {field('expectedAttendance', 'Expected attendance', { type: 'number', required: true })}
                        {field('city', 'City', { max: 120, required: true })}
                        {field('country', 'Country', { max: 120, required: true })}
                        <div className="space-y-1.5 sm:col-span-2">
                            <Label className={formLabel} htmlFor="sponsor-eventDetails">Event details</Label>
                            <Textarea
                                id="sponsor-eventDetails"
                                value={form.eventDetails}
                                onChange={set('eventDetails')}
                                className="bg-background"
                                maxLength={1000}
                                rows={3}
                            />
                        </div>
                    </div>
                )}

                {step === 2 && (
                    <div className="space-y-6">
                        <div className="grid grid-cols-[minmax(0,1fr)_7rem] gap-3 sm:max-w-sm">
                            <div className="space-y-1.5">
                                <Label className={formLabel} htmlFor="sponsor-amountRequested">
                                    Amount requested{requiredMark}
                                </Label>
                                <Input
                                    id="sponsor-amountRequested"
                                    inputMode="decimal"
                                    value={form.amountRequested}
                                    onChange={set('amountRequested')}
                                    required
                                    className="h-11 bg-background"
                                />
                            </div>
                            <div className="space-y-1.5">
                                <Label className={formLabel} htmlFor="sponsor-currency">
                                    Currency{requiredMark}
                                </Label>
                                <select
                                    id="sponsor-currency"
                                    value={form.currency}
                                    onChange={set('currency')}
                                    required
                                    className="h-11 w-full rounded-md border border-input bg-background px-3 text-base shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 md:text-sm"
                                >
                                    <option value="" disabled>Select</option>
                                    {Object.keys(SUPPORTED_CURRENCIES).map((code) => (
                                        <option key={code} value={code}>{code}</option>
                                    ))}
                                </select>
                            </div>
                        </div>
                        <fieldset className="min-w-0">
                            <legend className="sr-only">Sponsorship placements</legend>
                            <div className="flex flex-wrap gap-2">
                                {SPONSORSHIP_PLACEMENTS.map((p) => {
                                    const on = form.placements.includes(p.id);
                                    return (
                                        <button
                                            key={p.id}
                                            type="button"
                                            aria-pressed={on}
                                            onClick={() => togglePlacement(p.id)}
                                            className={cn(
                                                'inline-flex min-h-10 items-center gap-1.5 rounded-full border px-3.5 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
                                                on
                                                    ? 'border-[#CBB06A] bg-[#FAF4E1] font-medium text-[#3D2C0E]'
                                                    : 'border-border bg-background text-foreground/80 hover:border-foreground/30 hover:text-foreground',
                                            )}
                                        >
                                            {on && <Check className="h-3.5 w-3.5" aria-hidden />}
                                            {p.label}
                                        </button>
                                    );
                                })}
                            </div>
                        </fieldset>
                        <div className="space-y-1.5">
                            <Label className={formLabel} htmlFor="sponsor-notes">
                                Other ideas
                            </Label>
                            <Textarea
                                id="sponsor-notes"
                                value={form.notes}
                                onChange={set('notes')}
                                placeholder="e.g. a short talk or a mention in the event programme"
                                className="bg-background placeholder:text-muted-foreground"
                                maxLength={1000}
                                rows={2}
                            />
                        </div>
                        <div className="space-y-1.5">
                            <Label className={formLabel} htmlFor="sponsor-furtherDetails">
                                Anything else MyDeen should know
                            </Label>
                            <Textarea
                                id="sponsor-furtherDetails"
                                value={form.furtherDetails}
                                onChange={set('furtherDetails')}
                                className="bg-background"
                                maxLength={1000}
                                rows={3}
                            />
                        </div>
                        <div className="flex items-center gap-1 rounded-lg border border-[#E5D6A6] bg-[#FBF7EA] px-3 dark:border-[#5E4510] dark:bg-[#2A2210]">
                            <Label htmlFor="sponsor-consent" className="min-h-11 gap-2.5 text-sm leading-5 font-medium">
                                <Checkbox id="sponsor-consent" checked={consent} required onCheckedChange={(v) => setConsent(v === true)} />
                                <span>Share these details with MyDeen{requiredMark}</span>
                            </Label>
                            <InfoButton label="About sharing your details">
                                <p>MyDeen uses these details only to contact you about sponsorship.</p>
                                <p>Halal Ticketin keeps a copy to track the referral.</p>
                            </InfoButton>
                        </div>
                    </div>
                )}
            </div>

            <div className="shrink-0 space-y-3 border-t border-border bg-muted/40 px-4 py-3 sm:px-6">
                {error && (
                    <p role="alert" className="flex items-start gap-2 text-sm text-destructive">
                        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                        {error}
                    </p>
                )}
                <div className="flex items-center justify-between gap-2">
                    {step === 0 ? (
                        <Button type="button" variant="ghost" className="h-11" onClick={onCancel} disabled={submitting}>Cancel</Button>
                    ) : (
                        <Button type="button" variant="ghost" className="h-11" onClick={() => goTo(step - 1)} disabled={submitting}>
                            <ChevronLeft className="h-4 w-4" />
                            Back
                        </Button>
                    )}
                    {step < lastStep ? (
                        <Button type="submit" className={cn('h-11 px-5 sm:px-6', goldButton)}>
                            Next<span className="hidden sm:inline">: {FORM_STEPS[step + 1].title}</span>
                            <ChevronRight className="h-4 w-4" />
                        </Button>
                    ) : (
                        <Button type="submit" disabled={!consent || submitting} className={cn('h-11 px-5 sm:px-6', goldButton)}>
                            {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                            Send request
                        </Button>
                    )}
                </div>
            </div>
        </form>
    );
}

function RequestDetails({ request }: { request: SponsorshipRequestRecord }) {
    const d = request.details;
    const placements = d.placements.map((id) => SPONSORSHIP_PLACEMENTS.find((p) => p.id === id)?.label).filter(Boolean).join(', ');
    const amount = d.requestedAmount;
    const rows: [string, string][] = [
        ['Name', d.name],
        ['Role', d.role || '—'],
        ['Organisation', d.organisation || '—'],
        ['Email', d.email],
        ['WhatsApp', d.whatsapp || '—'],
        ['Event', d.eventTitle || '—'],
        ['Date', d.eventDate ? formatCalendarDate(d.eventDate) : '—'],
        ['Location', [d.city, d.country].filter(Boolean).join(', ') || '—'],
        ...(d.eventDetails ? [['Event details', d.eventDetails] as [string, string]] : []),
        ['Expected attendance', d.expectedAttendance ? String(d.expectedAttendance) : '—'],
        ['Community size', d.communitySize || '—'],
        ['Further details', d.furtherDetails || '—'],
        ...(d.upcomingEvents ? [['Other upcoming events', d.upcomingEvents] as [string, string]] : []),
        ...(amount ? [['Amount requested', new Intl.NumberFormat('en-GB', {
            style: 'currency', currency: amount.currency, currencyDisplay: 'code',
        }).format(fromSmallestUnit(amount.minorUnits, amount.currency))] as [string, string]] : []),
        ['Placements', placements || '—'],
        ['Other ideas', d.notes || '—'],
    ];
    return (
        <div>
            <DialogTitle className="font-display text-xl">Sponsorship request</DialogTitle>
            <DialogDescription className="mt-1">Sent to MyDeen on {formatWhen(request.createdAt)}</DialogDescription>
            <dl className="mt-5 divide-y divide-border/50 text-sm">
                {rows.map(([k, v]) => (
                    <div key={k} className="grid gap-0.5 py-2 sm:grid-cols-[9rem_1fr] sm:gap-3">
                        <dt className="text-muted-foreground">{k}</dt>
                        <dd className="min-w-0 whitespace-pre-wrap break-words">{v}</dd>
                    </div>
                ))}
            </dl>
        </div>
    );
}
