'use client';

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, startTransition, type FormEvent, type ReactNode } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { fetchPublicOrganizerProfile } from '@/lib/organizers-api';
import { LazyMotion, domAnimation, AnimatePresence, useReducedMotion } from 'motion/react';
import * as m from 'motion/react-m';
import {
    Calendar,
    Clock,
    MapPin,
    Globe,
    Share2,
    Ticket,
    Loader2,
    AlertCircle,
    ArrowLeft,
    Plus,
    Minus,
    ShoppingCart,
    Tag,
    ArrowRight,
    Check,
    Navigation,
    Mail,
    Lock,
    X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Separator } from '@/components/ui/separator';
import { FavoriteButton } from '@/components/ui/FavoriteButton';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
    Dialog,
    DialogContent,
    DialogTitle,
} from '@/components/ui/dialog';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";
import { useTrackingConsentRequirement } from '@/hooks/useMarketingConsentRequirement';
import { useCampaignAttribution } from '@/hooks/useCampaignAttribution';
import { useCookieConsent } from '@/context/cookie-consent-context';
import { getPurchaseConsentTokens, readBrowserConsentPreferences } from '@/lib/consent';
import { embedPurchaseAccountMarker, submitEmbedPurchaseHandoff } from '@/lib/embed-purchase-handoff';
import { getMetaTrackingContext } from '@/lib/meta-tracking';
import { isCampaignLanding } from '@/lib/utm-tracking';
import { createMarketingTracker, type MarketingEventName, type MarketingEventPayload, type MarketingTicketItem } from '@/lib/marketing-tracking';
import { configureGoogleTagDestination, getGoogleAnalyticsAttribution, googlePageLocation } from '@/lib/marketing-tracking/google-tag';
import type { EventRecord, PublicEventRecord, PublicTicketRecord, TicketRecord } from '@/lib/events-api';
import { contactOrganizerByEventSlug, joinEventWaitlist } from '@/lib/events-api';
import { handleCheckout, CartItem, validatePromoCode, ValidatePromoResult, fetchUnlockedTickets, getCheckoutQuote, type CheckoutQuoteResponse, type TicketAttendeePayload } from '@/lib/checkout-api';
import { getCheckoutPresentation } from '@/lib/checkout-presentation';
import { formatCurrency, getCurrencySymbol } from '@/lib/fees';
import { formatCreditSplitNote } from '@/lib/credit-notes';
import { useExchangeRates } from '@/hooks/useExchangeRates';
import { LIMITS_GBP, MAX_PER_ORDER, PROMO_CODE_MAX_LENGTH, PROMO_CODE_MIN_LENGTH, roundCurrencyLimit } from '@/lib/input-limits';
import { useOptionalAuth } from '@/context/auth-context';
import { differenceInYears } from 'date-fns';
import { formatCalendarDate } from '@/lib/display-date';
import { getSafeTimeZone } from '@/lib/timezone';
import { cn } from '@/lib/utils';
import styles from './PublicEventPageContent.module.css';
import { LazyEventLocationMap } from './LazyEventLocationMap';
import { MyDeenPromo } from '@/components/partners/MyDeenPromo';
import { ShareDialog } from '@/components/share/ShareDialog';
import { AddToCalendarButton } from '@/components/events/AddToCalendarButton';
import { absoluteUrl } from '@/lib/seo';
import { toast } from '@/lib/notifications';
import { getAuthIdentityRevision, getAuthToken } from '@/lib/api';
import { hasCoordinatePair } from '@/lib/event-location-validation';
import {
    buildTicketAttendeesWithBuyerAsFirst,
    isValidCheckoutAttendeeAge,
    normalizeCheckoutTicketAttendee,
    serializeCheckoutTicketAttendee,
    validateCheckoutTicketAttendee,
    type CheckoutBuyerAttendeeCoreDetails,
    type CheckoutTicketAttendeeForm,
} from '@/lib/checkout-ticket-attendees';
import {
    getPublicOrganizerContactFormError,
    isPublicOrganizerContactFormValid,
    normalizePublicOrganizerContactForm,
} from '@/lib/public-organizer-contact';

type EventLike = EventRecord | PublicEventRecord;
type TicketLike = PublicTicketRecord | TicketRecord;
type TicketSoldOutReason = 'event_capacity' | 'ticket_capacity' | null;

const QUOTE_CACHE_TTL_MS = 30000;
const QUOTE_MAX_AGE_MS = 120000;
const DONATION_QUOTE_DEBOUNCE_MS = 500;
const QUOTE_AGE_TICK_MS = 10000;
const INITIATE_CHECKOUT_QUOTE_WAIT_MS = 2000;
const subscribeToHydration = () => () => {};
const hydratedSnapshot = () => true;
const serverHydrationSnapshot = () => false;
const isUnder18 = (value: string | number) => {
    const age = Number(value);
    return String(value).trim() !== '' && Number.isInteger(age) && age >= 0 && age < 18;
};

interface PublicEventPageContentProps {
    event: EventLike | null;
    tickets: TicketLike[];
    isLoading: boolean;
    error: string | null;
    isPreview?: boolean;
    trackingPageReady?: boolean;
    organizerNameOverride?: string | null;
    embedMode?: 'checkout' | 'full';
    embedShowDetails?: boolean;
    embedMinimal?: boolean;
    accessStatus?: 'required' | 'denied' | null;
    accessMessage?: string | null;
    accessCode?: string | null;
    onAccessSubmit?: (code: string) => void;
    initialRenderTime?: number;
}

type TicketAttendee = CheckoutTicketAttendeeForm;

/**
 * Format a price for display.
 */
function formatPrice(price: string | null, currency: string): string {
    if (!price || price === '0' || price === '0.00') {
        return 'Free';
    }
    const num = parseFloat(price);
    const symbol = currency === 'GBP' ? '£' : currency === 'USD' ? '$' : currency === 'EUR' ? '€' : currency;
    return `${symbol}${num.toFixed(2)}`;
}

function normalizeFeeValue(value?: number | string | null): number | undefined {
    if (value === null || value === undefined) return undefined;
    const parsed = typeof value === 'string' ? parseFloat(value) : value;
    return Number.isFinite(parsed) ? parsed : undefined;
}

function buildInitiateCheckoutSignature(
    eventId: string | null | undefined,
    cartItems: Array<{ ticket: TicketLike; quantity: number; subtotal: number }>,
    options: {
        accessCode?: string | null;
        currency: string;
        promoCode?: string | null;
    }
) {
    if (!eventId || cartItems.length === 0) {
        return null;
    }

    const items = [...cartItems]
        .map((item) => ({
            id: item.ticket.id,
            quantity: item.quantity,
            subtotal: Number(item.subtotal.toFixed(2)),
            unitPrice: Number((item.subtotal / item.quantity).toFixed(2)),
        }))
        .sort((a, b) => a.id.localeCompare(b.id));

    return JSON.stringify({
        eventId,
        items,
        currency: options.currency.toUpperCase(),
        promoCode: options.promoCode?.toUpperCase() ?? '',
        accessCode: options.accessCode ?? '',
    });
}

function buildMarketingTicketItems(
    cartItems: Array<{ ticket: TicketLike; quantity: number; subtotal: number }>,
    getUnitPrice: (item: { ticket: TicketLike; quantity: number; subtotal: number }) => number,
): MarketingTicketItem[] {
    return cartItems
        .map((item) => ({
            ticketTypeId: item.ticket.id,
            quantity: item.quantity,
            unitPrice: Number(getUnitPrice(item).toFixed(2)),
            ticketName: item.ticket.name ?? null,
        }))
        .sort((a, b) => a.ticketTypeId.localeCompare(b.ticketTypeId));
}

/**
 * Ticket card component with quantity selection.
 */
function TicketCard({
    ticket,
    quantity,
    onQuantityChange,
    organizerFeeNote,
    soldOut = false,
    soldOutReason = null,
    waitlistSlot,
    renderTime,
}: {
    ticket: TicketLike;
    quantity: number;
    onQuantityChange: (quantity: number) => void;
    organizerFeeNote?: string | null;
    soldOut?: boolean;
    soldOutReason?: TicketSoldOutReason;
    waitlistSlot?: ReactNode;
    renderTime: number;
}) {
    const regularPrice = formatPrice(ticket.price, ticket.currency);
    const isFree = ticket.type === 'free' || regularPrice === 'Free';
    const perOrderLimit = ticket.maxPerOrder ?? MAX_PER_ORDER;
    const maxQty = Math.min(perOrderLimit, ticket.maxQuantity ?? perOrderLimit);

    // Check if early bird pricing is active
    const earlyBirdPrice = 'earlyBirdPrice' in ticket ? ticket.earlyBirdPrice : null;
    const earlyBirdEndDate = 'earlyBirdEndDate' in ticket ? ticket.earlyBirdEndDate : null;
    const isEarlyBirdActive = !isFree && earlyBirdPrice && earlyBirdEndDate && renderTime < Date.parse(earlyBirdEndDate);
    const displayPrice = isEarlyBirdActive ? formatPrice(earlyBirdPrice, ticket.currency) : regularPrice;
    const soldOutMessage = soldOutReason === 'event_capacity' ? 'Event sold out' : 'Ticket sold out';
    const showWaitlist = soldOut && Boolean(waitlistSlot);

    return (
        <div
            className={cn(
                "p-4 border rounded-lg transition-colors",
                showWaitlist
                    ? "flex flex-col gap-3 border-muted bg-muted/40"
                    : "flex items-center justify-between gap-3",
                !showWaitlist && (soldOut ? "border-muted bg-muted/40 opacity-70" : "hover:border-primary/50"),
            )}
            aria-disabled={soldOut && !showWaitlist}
        >
            <div className="flex-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                    <h4 className="font-medium break-words">{ticket.name}</h4>
                    {soldOut ? (
                        <span className="inline-flex items-center rounded-full bg-rose-100 px-2 py-0.5 text-xs font-semibold uppercase tracking-wide text-rose-700">
                            Sold out
                        </span>
                    ) : null}
                </div>
                {ticket.description && (
                    <p className="text-sm text-muted-foreground mt-1 break-words">{ticket.description}</p>
                )}
                <div className="flex items-center gap-2 mt-1">
                    <p className={`font-semibold ${isFree ? 'text-green-600' : 'text-primary'}`}>
                        {displayPrice}
                    </p>
                    {isEarlyBirdActive && (
                        <>
                            <span className="text-sm text-muted-foreground line-through">{regularPrice}</span>
                            <span className="text-xs bg-amber-100 text-amber-700 px-1.5 py-0.5 rounded font-medium">Early Bird</span>
                        </>
                    )}
                </div>
                {soldOut ? (
                    <p className="text-xs font-medium text-rose-700 mt-1">{soldOutMessage}</p>
                ) : null}
                {organizerFeeNote ? (
                    <p className="text-xs text-muted-foreground mt-1">{organizerFeeNote}</p>
                ) : null}
            </div>
            {showWaitlist ? (
                waitlistSlot
            ) : (
                <div className="flex items-center gap-2 shrink-0">
                    <Button
                        variant="outline"
                        size="icon"
                        className="h-8 w-8"
                        onClick={() => onQuantityChange(Math.max(0, quantity - 1))}
                        disabled={quantity === 0 || soldOut}
                    >
                        <Minus className="h-4 w-4" />
                    </Button>
                    <span className="w-8 text-center font-medium">{quantity}</span>
                    <Button
                        variant="outline"
                        size="icon"
                        className="h-8 w-8"
                        onClick={() => onQuantityChange(Math.min(maxQty, quantity + 1))}
                        disabled={soldOut || quantity >= maxQty}
                    >
                        <Plus className="h-4 w-4" />
                    </Button>
                </div>
            )}
        </div>
    );
}

function InlineTicketWaitlist({
    slug,
    ticketId,
    accessCode,
}: {
    slug: string;
    ticketId: string;
    accessCode?: string | null;
}) {
    const reduceMotion = useReducedMotion();
    const [expanded, setExpanded] = useState(false);
    const [email, setEmail] = useState('');
    const [trap, setTrap] = useState('');
    const [formStartedAt, setFormStartedAt] = useState<number | null>(null);
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [message, setMessage] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);

    const handleOpen = () => {
        setExpanded(true);
        setFormStartedAt(Date.now());
    };

    const handleSubmit = async (submitEvent: FormEvent<HTMLFormElement>) => {
        submitEvent.preventDefault();
        if (!email.trim()) return;

        setError(null);
        setIsSubmitting(true);
        try {
            const result = await joinEventWaitlist(
                slug,
                {
                    email,
                    ticketTypeId: ticketId,
                    preferredContactMethod: trap,
                    formStartedAt: formStartedAt ?? Date.now(),
                },
                accessCode,
            );
            setMessage(result.message);
            setEmail('');
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Could not join the waitlist. Please try again.');
        } finally {
            setIsSubmitting(false);
        }
    };

    if (message) {
        return (
            <m.div
                initial={reduceMotion ? false : { opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm font-medium text-emerald-800"
            >
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-emerald-500 text-white">
                    <Check className="h-3.5 w-3.5" />
                </span>
                You are on the waitlist
            </m.div>
        );
    }

    if (!expanded) {
        return (
            <div className="flex justify-end">
                <Button
                    type="button"
                    size="sm"
                    onClick={handleOpen}
                    className="bg-amber-500 text-amber-950 shadow-sm hover:bg-amber-400"
                >
                    <Mail className="mr-2 h-4 w-4" />
                    Join waitlist
                </Button>
            </div>
        );
    }

    return (
        <m.form
            onSubmit={handleSubmit}
            initial={reduceMotion ? false : { opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            className="rounded-lg border border-amber-200 bg-amber-50 p-3 shadow-sm"
        >
            <input
                type="text"
                name="preferredContactMethod"
                value={trap}
                onChange={(e) => setTrap(e.target.value)}
                tabIndex={-1}
                autoComplete="off"
                className="hidden"
            />
            <p className="mb-2 text-sm font-medium text-amber-900/90">
                Get notified if a spot opens up.
            </p>
            <div className="flex flex-col gap-2 sm:flex-row">
                <Input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="Email address"
                    required
                    maxLength={254}
                    autoFocus
                    className="border-amber-200 bg-white/90 focus-visible:ring-amber-400"
                />
                <Button
                    type="submit"
                    disabled={isSubmitting || !email.trim()}
                    className="bg-amber-500 text-amber-950 shadow-sm hover:bg-amber-400 sm:w-auto"
                >
                    {isSubmitting ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Join'}
                </Button>
            </div>
            {error && (
                <p className="mt-2 text-xs font-medium text-destructive">{error}</p>
            )}
        </m.form>
    );
}

function DonationCard({
    ticket,
    amount,
    maxAmount,
    currencySymbol,
    onAmountChange,
    onRemove,
}: {
    ticket: TicketLike;
    amount: number | null;
    maxAmount: number;
    currencySymbol: string;
    onAmountChange: (amount: number | null) => void;
    onRemove: () => void;
}) {
    const handleChange = (value: string) => {
        if (value === '') {
            onAmountChange(null);
            return;
        }
        const numeric = Number(value);
        if (Number.isFinite(numeric) && numeric >= 0) {
            onAmountChange(Math.min(numeric, maxAmount));
        }
    };

    return (
        <div className="p-4 border rounded-lg hover:border-primary/50 transition-colors space-y-2">
            <div className="flex items-start justify-between gap-3">
                <div className="flex-1 min-w-0">
                    <h4 className="font-medium break-words">{ticket.name}</h4>
                    {ticket.description && (
                        <p className="text-sm text-muted-foreground mt-1 break-words">{ticket.description}</p>
                    )}
                </div>
                <Button
                    variant="ghost"
                    size="sm"
                    className="text-muted-foreground"
                    onClick={onRemove}
                >
                    Remove
                </Button>
            </div>
            <div className="flex items-center gap-2">
                <Label className="text-xs text-muted-foreground">Amount</Label>
                <div className="relative flex-1">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground text-sm">
                        {currencySymbol}
                    </span>
                    <Input
                        type="number"
                        min="0"
                        max={maxAmount}
                        step="0.01"
                        value={amount === null ? '' : amount.toString()}
                        onChange={(e) => handleChange(e.target.value)}
                        className="h-10 pl-6"
                    />
                </div>
            </div>
        </div>
    );
}

export function PublicEventPageContent(props: PublicEventPageContentProps) {
    return (
        <LazyMotion features={domAnimation} strict>
            <PublicEventPageBody {...props} />
        </LazyMotion>
    );
}

function PublicEventPageBody({
    event,
    tickets,
    isLoading,
    error,
    isPreview = false,
    trackingPageReady = true,
    organizerNameOverride = null,
    embedMode = 'full',
    embedShowDetails = true,
    embedMinimal = false,
    accessStatus = null,
    accessMessage = null,
    accessCode = null,
    onAccessSubmit,
    initialRenderTime,
}: PublicEventPageContentProps) {
    const hasHydrated = useSyncExternalStore(subscribeToHydration, hydratedSnapshot, serverHydrationSnapshot);
    const renderTime = !hasHydrated && initialRenderTime !== undefined ? initialRenderTime : Date.now();
    const isEmbedCheckout = embedMode === 'checkout';
    const [accessCodeInput, setAccessCodeInput] = useState('');

    const handleAccessSubmit = useCallback((event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        if (!onAccessSubmit) {
            return;
        }
        const trimmed = accessCodeInput.trim();
        if (!trimmed) {
            return;
        }
        onAccessSubmit(trimmed);
    }, [accessCodeInput, onAccessSubmit]);
    const safeTickets = useMemo(() => (Array.isArray(tickets) ? tickets : []), [tickets]);
    const visibleTickets = useMemo(
        () => safeTickets.filter((ticket) => ('visibility' in ticket ? ticket.visibility !== 'hidden' : true)),
        [safeTickets],
    );
    const hiddenTickets = useMemo(
        () => safeTickets.filter((ticket) => 'visibility' in ticket && ticket.visibility === 'hidden'),
        [safeTickets],
    );
    const { rates } = useExchangeRates();
    const { analyticsAllowed, marketingAllowed, consentReady, setBuyerTrackingBlocked, confirmBuyerTrackingBlocked } = useCookieConsent();
    const eventPixelId =
        !isPreview && event && 'metaPixelId' in event ? event.metaPixelId : null;
    const eventTracking = !isPreview && event && 'tracking' in event ? event.tracking : null;
    const googleAnalyticsMeasurementId = eventTracking?.googleAnalyticsMeasurementId ?? null;
    const tiktokPixelId = eventTracking?.tiktokPixelId ?? null;
    const googleAdsTarget = eventTracking?.googleAds ?? null;
    const hasGoogleAdsAttribution = Boolean(googleAdsTarget?.conversionId || eventTracking?.googleAnalyticsServerPurchase);
    const trackingProviderTargets = useMemo(
        () => ({
            metaPixelId: eventPixelId,
            googleAnalyticsMeasurementId,
            tiktokPixelId,
            googleAds: googleAdsTarget,
        }),
        [eventPixelId, googleAnalyticsMeasurementId, tiktokPixelId, googleAdsTarget],
    );
    const hasTrackingProviderTarget = Boolean(
        eventPixelId || googleAnalyticsMeasurementId || tiktokPixelId || googleAdsTarget?.conversionId,
    );
    const organizerName =
        organizerNameOverride ?? (event && 'organizerName' in event ? event.organizerName : null);
    const canContactOrganizer =
        !isPreview && event && 'canContactOrganizer' in event ? Boolean(event.canContactOrganizer) : false;

    const auth = useOptionalAuth();
    const user = auth?.user;
    const [previewToken, setPreviewToken] = useState<string | null>(null);

    useEffect(() => {
        if (!isPreview) {
            setPreviewToken(null);
            return;
        }

        const cachedToken = getAuthToken();
        if (cachedToken) {
            setPreviewToken(cachedToken);
        }

        let cancelled = false;
        import('@/lib/supabase')
            .then(({ getSupabase }) => getSupabase().auth.getSession())
            .then(({ data }) => {
                if (!cancelled) {
                    setPreviewToken(data.session?.access_token ?? null);
                }
            })
            .catch(() => {
                if (!cancelled) {
                    setPreviewToken(null);
                }
            });

        return () => {
            cancelled = true;
        };
    }, [isPreview, user?.id]);

    // Fetch organizer profile for avatar
    const [organizerAvatar, setOrganizerAvatar] = useState<string | null>(null);
    useEffect(() => {
        if (!event?.organizerId || isEmbedCheckout) return;
        fetchPublicOrganizerProfile(event.organizerId)
            .then(res => setOrganizerAvatar(res.organizer.avatarUrl))
            .catch(() => setOrganizerAvatar(null));
    }, [event?.organizerId, isEmbedCheckout]);

    // Checkout state
    const [isCheckoutOpen, setIsCheckoutOpen] = useState(false);
    const [isShareOpen, setIsShareOpen] = useState(false);
    const [isPosterViewerOpen, setIsPosterViewerOpen] = useState(false);
    const [isContactDialogOpen, setIsContactDialogOpen] = useState(false);
    const [waitlistEmail, setWaitlistEmail] = useState('');
    const [waitlistTicketTypeId, setWaitlistTicketTypeId] = useState('');
    const [waitlistTrap, setWaitlistTrap] = useState('');
    const [waitlistFormStartedAt, setWaitlistFormStartedAt] = useState<number | null>(null);
    const [isWaitlistSubmitting, setIsWaitlistSubmitting] = useState(false);
    const [waitlistMessage, setWaitlistMessage] = useState<string | null>(null);
    const [waitlistError, setWaitlistError] = useState<string | null>(null);

    const [contactName, setContactName] = useState('');
    const [contactEmail, setContactEmail] = useState('');
    const [contactMessage, setContactMessage] = useState('');
    const [contactTrap, setContactTrap] = useState('');
    const [contactFormStartedAt, setContactFormStartedAt] = useState<number | null>(null);
    const [isContactSubmitting, setIsContactSubmitting] = useState(false);
    const [contactError, setContactError] = useState<string | null>(null);
    const [ticketQuantities, setTicketQuantities] = useState<Record<string, number>>({});
    const [donationAmount, setDonationAmount] = useState<number | null>(null);
    const [donationQuoteAmount, setDonationQuoteAmount] = useState<number | null>(null);
    const [isDonationActive, setIsDonationActive] = useState(false);
    const [attendeeName, setAttendeeName] = useState('');
    const [attendeeEmail, setAttendeeEmail] = useState('');
    const [attendeeAge, setAttendeeAge] = useState('');
    const editedBuyerAge = useRef<string | null>(null);
    const [restoredDraftEventId, setRestoredDraftEventId] = useState<string | null>(null);
    const accountAge = user?.dateOfBirth
        ? differenceInYears(new Date(renderTime), new Date(user.dateOfBirth))
        : null;
    const knownMinor = isUnder18(attendeeAge) || (accountAge !== null && isUnder18(accountAge));
    const isPublicEvent = Boolean(!isPreview && event?.organizerId);
    const trackingReady = trackingPageReady && isPublicEvent && consentReady && !auth?.isLoading && restoredDraftEventId === event?.id;
    const eventAnalyticsAllowed = trackingReady && !knownMinor && analyticsAllowed;
    const eventMarketingAllowed = trackingReady && !knownMinor && marketingAllowed;
    const marketingTracker = useMemo(
        () => createMarketingTracker({ analyticsAllowed: eventAnalyticsAllowed, marketingAllowed: eventMarketingAllowed }),
        [eventAnalyticsAllowed, eventMarketingAllowed],
    );
    const campaignPermissions = useMemo(() => ({
        analytics: eventAnalyticsAllowed,
        meta: eventMarketingAllowed && Boolean(eventPixelId),
        tiktok: eventMarketingAllowed && Boolean(tiktokPixelId),
        googleAds: eventMarketingAllowed && hasGoogleAdsAttribution,
    }), [eventAnalyticsAllowed, eventMarketingAllowed, eventPixelId, hasGoogleAdsAttribution, tiktokPixelId]);
    const locationKey = hasHydrated ? `${window.location.pathname}${window.location.search}` : null;
    const { campaign, ready: campaignReady } = useCampaignAttribution(
        isPublicEvent ? event?.organizerId ?? null : null, locationKey, isEmbedCheckout, campaignPermissions,
    );
    useTrackingConsentRequirement({
        analyticsNeeded: trackingReady && !knownMinor && Boolean(
            googleAnalyticsMeasurementId || isEmbedCheckout ||
            (hasHydrated && isCampaignLanding(window.location.search)),
        ),
        marketingNeeded: trackingReady && !knownMinor && Boolean(eventPixelId || tiktokPixelId || hasGoogleAdsAttribution),
        source: isCheckoutOpen ? 'checkout' : 'event_page',
    });
    useEffect(() => {
        setBuyerTrackingBlocked(knownMinor);
        return () => setBuyerTrackingBlocked(false);
    }, [knownMinor, setBuyerTrackingBlocked]);
    const [attendeeGender, setAttendeeGender] = useState('');
    const [promoCode, setPromoCode] = useState('');
    const [isProcessing, setIsProcessing] = useState(false);
    const [checkoutError, setCheckoutError] = useState<string | null>(null);
    const [checkoutStep, setCheckoutStep] = useState(0);
    const [checkoutQuote, setCheckoutQuote] = useState<CheckoutQuoteResponse | null>(null);
    const [isQuoteLoading, setIsQuoteLoading] = useState(false);
    const [hasQuoteError, setHasQuoteError] = useState(false);
    const [quoteErrorMessage, setQuoteErrorMessage] = useState<string | null>(null);
    const [quoteCooldownUntil, setQuoteCooldownUntil] = useState<number | null>(null);
    const [, setCooldownTick] = useState(0);
    const [quoteAgeTick, setQuoteAgeTick] = useState(0);
    const [hasAttemptedSubmit, setHasAttemptedSubmit] = useState(false);
    const quoteCacheRef = useRef(new Map<string, { quote: CheckoutQuoteResponse; cachedAt: number }>());
    const lastQuoteSignatureRef = useRef<string | null>(null);
    const lastQuoteAtRef = useRef<number | null>(null);
    const quoteRequestIdRef = useRef(0);
    const promoValidationSignatureRef = useRef<string | null>(null);
    const donationDebounceRef = useRef<number | null>(null);
    const previousBuyerAsFirstAttendeeRef = useRef<CheckoutBuyerAttendeeCoreDetails | null>(null);
    const [pendingInitiateCheckout, setPendingInitiateCheckout] = useState<{
        signature: string;
        fallbackValue: number;
    } | null>(null);

    // Autofill user details - only runs once when user data first loads
    useEffect(() => {
        if (user) {
            if (user.name) {
                setAttendeeName(user.name);
            }
            if (user.email) {
                setAttendeeEmail(user.email);
            }
            if (user.gender) {
                setAttendeeGender(user.gender);
            }
            if (user.dateOfBirth) {
                const age = differenceInYears(new Date(), new Date(user.dateOfBirth));
                setAttendeeAge(age.toString());
            }
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [user?.id]); // Only re-run if user changes (login/logout)

    useEffect(() => {
        if (!isContactDialogOpen) {
            return;
        }

        setContactError(null);
        setContactFormStartedAt(Date.now());
        const defaultName = typeof user?.name === 'string' ? user.name : '';
        if (defaultName.trim()) {
            setContactName((current) => (current.trim() ? current : defaultName));
        }
        const defaultEmail = typeof user?.email === 'string' ? user.email : '';
        if (defaultEmail.trim()) {
            setContactEmail((current) => (current.trim() ? current : defaultEmail));
        }
    }, [isContactDialogOpen, user?.email, user?.name]);

    const resetContactForm = useCallback(() => {
        setContactName('');
        setContactEmail('');
        setContactMessage('');
        setContactTrap('');
        setContactFormStartedAt(null);
        setContactError(null);
    }, []);

    const canSubmitContactForm = isPublicOrganizerContactFormValid({
        name: contactName,
        email: contactEmail,
        message: contactMessage,
    });

    const handleContactOrganizerSubmit = useCallback(async (submitEvent: FormEvent<HTMLFormElement>) => {
        submitEvent.preventDefault();
        if (!event?.slug) {
            return;
        }

        const normalizedForm = normalizePublicOrganizerContactForm({
            name: contactName,
            email: contactEmail,
            message: contactMessage,
        });
        const validationError = getPublicOrganizerContactFormError(normalizedForm);
        if (validationError) {
            setContactError(validationError);
            return;
        }

        setContactError(null);
        setIsContactSubmitting(true);
        try {
            await contactOrganizerByEventSlug(
                event.slug,
                {
                    name: normalizedForm.name,
                    email: normalizedForm.email,
                    message: normalizedForm.message,
                    preferredContactMethod: contactTrap,
                    formStartedAt: contactFormStartedAt ?? Date.now(),
                },
                accessCode ? { accessCode } : undefined,
            );
            setIsContactDialogOpen(false);
            resetContactForm();
            toast.success(
                "Your message has been sent. If you don't hear back, check your spam folder for the organiser's reply."
            );
        } catch (submitError) {
            const fallbackMessage = 'We could not send your message right now. Please try again.';
            const apiMessage = submitError instanceof Error ? submitError.message : fallbackMessage;
            setContactError(apiMessage || fallbackMessage);
        } finally {
            setIsContactSubmitting(false);
        }
    }, [
        accessCode,
        contactEmail,
        contactFormStartedAt,
        contactMessage,
        contactName,
        contactTrap,
        event?.slug,
        resetContactForm,
    ]);

    // Attendee info mode states
    const [useSharedInfo, setUseSharedInfo] = useState(true);
    const [ticketAttendees, setTicketAttendees] = useState<TicketAttendee[]>([]);

    // Promo code state
    const [isValidatingPromo, setIsValidatingPromo] = useState(false);
    const [appliedPromo, setAppliedPromo] = useState<ValidatePromoResult | null>(null);
    const [promoError, setPromoError] = useState<string | null>(null);
    const [unlockedTickets, setUnlockedTickets] = useState<TicketLike[]>([]);
    const [restoredAppliedPromoCode, setRestoredAppliedPromoCode] = useState<string | null>(null);

    const regularTickets = useMemo(
        () => visibleTickets.filter((ticket) => ticket.type !== 'donation'),
        [visibleTickets],
    );
    const regularUnlockedTickets = useMemo(
        () => unlockedTickets.filter((ticket) => ticket.type !== 'donation'),
        [unlockedTickets],
    );
    const donationTicket = useMemo(
        () => [...visibleTickets, ...unlockedTickets].find((ticket) => ticket.type === 'donation') ?? null,
        [visibleTickets, unlockedTickets],
    );
    const hasDonationOption = Boolean(donationTicket);
    const hasRegularTickets = regularTickets.length > 0 || regularUnlockedTickets.length > 0;
    const soldOutStateByTicketId = useMemo(() => {
        const allTickets = [...visibleTickets, ...unlockedTickets];
        return new Map<string, { isSoldOut: boolean; soldOutReason: TicketSoldOutReason }>(
            allTickets.map((ticket) => [
                ticket.id,
                {
                    isSoldOut: Boolean(ticket.isSoldOut),
                    soldOutReason: ticket.soldOutReason ?? null,
                },
            ]),
        );
    }, [unlockedTickets, visibleTickets]);
    const waitlistTickets = useMemo(
        () =>
            regularTickets.filter(
                (ticket) =>
                    ticket.waitlistEnabled !== false &&
                    soldOutStateByTicketId.get(ticket.id)?.isSoldOut,
            ),
        [regularTickets, soldOutStateByTicketId],
    );
    const canShowWaitlist = Boolean(!isPreview && event?.slug && event.waitlistEnabled && waitlistTickets.length > 0);
    // The standalone amber card is only for the "everything is gone" cases (overall event
    // capacity sold out, or every public ticket sold out). When only some ticket types are
    // sold out, each sold-out ticket gets an inline "Join waitlist" instead, so the page
    // doesn't read as fully sold out.
    const eventCapacitySoldOut = useMemo(
        () =>
            Boolean(event?.isSoldOut) ||
            regularTickets.some(
                (ticket) => soldOutStateByTicketId.get(ticket.id)?.soldOutReason === 'event_capacity',
            ),
        [event?.isSoldOut, regularTickets, soldOutStateByTicketId],
    );
    const allPublicTicketsSoldOut = regularTickets.length > 0 && waitlistTickets.length === regularTickets.length;
    const showStandaloneWaitlist = canShowWaitlist && (eventCapacitySoldOut || allPublicTicketsSoldOut);
    const showInlineWaitlist = canShowWaitlist && !showStandaloneWaitlist;

    useEffect(() => {
        if (showStandaloneWaitlist) {
            setWaitlistFormStartedAt(Date.now());
            setWaitlistTicketTypeId((current) =>
                current && waitlistTickets.some((ticket) => ticket.id === current)
                    ? current
                    : waitlistTickets[0]?.id ?? '',
            );
        }
    }, [showStandaloneWaitlist, waitlistTickets]);

    const handleWaitlistSubmit = useCallback(async (submitEvent: FormEvent<HTMLFormElement>) => {
        submitEvent.preventDefault();
        if (!event?.slug || !waitlistTicketTypeId) return;

        setWaitlistError(null);
        setWaitlistMessage(null);
        setIsWaitlistSubmitting(true);
        try {
            const result = await joinEventWaitlist(
                event.slug,
                {
                    email: waitlistEmail,
                    ticketTypeId: waitlistTicketTypeId,
                    preferredContactMethod: waitlistTrap,
                    formStartedAt: waitlistFormStartedAt ?? Date.now(),
                },
                accessCode,
            );
            setWaitlistMessage(result.message);
            setWaitlistEmail('');
            setWaitlistFormStartedAt(Date.now());
        } catch (error) {
            setWaitlistError(error instanceof Error ? error.message : 'Could not join the waitlist. Please try again.');
        } finally {
            setIsWaitlistSubmitting(false);
        }
    }, [accessCode, event?.slug, waitlistEmail, waitlistFormStartedAt, waitlistTicketTypeId, waitlistTrap]);

    const donationDefaultAmount = useMemo(() => {
        if (!donationTicket) {
            return 0;
        }
        const parsed = parseFloat(donationTicket.price ?? '0');
        return Number.isFinite(parsed) ? parsed : 0;
    }, [donationTicket]);

    useEffect(() => {
        if (!donationTicket) {
            if (donationDebounceRef.current) {
                window.clearTimeout(donationDebounceRef.current);
                donationDebounceRef.current = null;
            }
            setDonationAmount(null);
            setDonationQuoteAmount(null);
            setIsDonationActive(false);
            return;
        }
        setIsDonationActive(true);
        setDonationAmount((prev) => {
            if (prev !== null) {
                return prev;
            }
            return donationDefaultAmount;
        });
        setDonationQuoteAmount((prev) => {
            if (prev !== null) {
                return prev;
            }
            return donationDefaultAmount;
        });
    }, [donationTicket, donationDefaultAmount]);

    useEffect(() => {
        if (donationAmount === donationQuoteAmount) {
            return;
        }
        if (donationDebounceRef.current) {
            window.clearTimeout(donationDebounceRef.current);
        }
        donationDebounceRef.current = window.setTimeout(() => {
            setDonationQuoteAmount(donationAmount);
            donationDebounceRef.current = null;
        }, DONATION_QUOTE_DEBOUNCE_MS);
        return () => {
            if (donationDebounceRef.current) {
                window.clearTimeout(donationDebounceRef.current);
                donationDebounceRef.current = null;
            }
        };
    }, [donationAmount, donationQuoteAmount]);

    // --- Checkout Draft Persistence ---
    const DRAFT_KEY = event?.id ? `checkout_draft_${event.id}` : null;
    const DRAFT_EXPIRY_MS = 30 * 60 * 1000; // 30 minutes

    // Restore draft from sessionStorage on mount
    useEffect(() => {
        if (!DRAFT_KEY || !event) return;

        try {
            const stored = sessionStorage.getItem(DRAFT_KEY);
            if (!stored) return;

            const draft = JSON.parse(stored);
            const savedAt = draft.savedAt || 0;

            // Check if draft is still valid (< 30 min old)
            if (Date.now() - savedAt > DRAFT_EXPIRY_MS) {
                sessionStorage.removeItem(DRAFT_KEY);
                return;
            }

            // Restore form state (only if fields are empty to not overwrite user input)
            if (draft.ticketQuantities && Object.keys(ticketQuantities).length === 0) {
                setTicketQuantities(draft.ticketQuantities);
            }
            if (draft.attendeeName && !attendeeName) {
                setAttendeeName(draft.attendeeName);
            }
            if (draft.attendeeEmail && !attendeeEmail) {
                setAttendeeEmail(draft.attendeeEmail);
            }
            if (draft.attendeeGender && !attendeeGender) {
                setAttendeeGender(draft.attendeeGender);
            }
            if (typeof draft.attendeeAge === 'string' && draft.attendeeAge && !attendeeAge) {
                setAttendeeAge(draft.attendeeAge);
                if (isUnder18(draft.attendeeAge)) confirmBuyerTrackingBlocked(true);
            }
            if (draft.ticketAttendees && ticketAttendees.length === 0) {
                setTicketAttendees(
                    Array.isArray(draft.ticketAttendees)
                        ? draft.ticketAttendees.map((attendee: Partial<TicketAttendee>) =>
                            ({
                                ...normalizeCheckoutTicketAttendee(attendee),
                                giftDeliveryMode: undefined,
                                email: '',
                            })
                        )
                        : []
                );
            }
            if (draft.promoCode && !promoCode) {
                setPromoCode(draft.promoCode);
            }
            if (typeof draft.appliedPromoCode === 'string' && draft.appliedPromoCode.trim()) {
                setRestoredAppliedPromoCode(draft.appliedPromoCode.trim().toUpperCase());
            }
            if (draft.useSharedInfo !== undefined) {
                setUseSharedInfo(draft.useSharedInfo);
            }
            if (draft.donationAmount === null) {
                setDonationAmount(null);
                setDonationQuoteAmount(null);
                setIsDonationActive(false);
            } else if (typeof draft.donationAmount === 'number') {
                setDonationAmount(draft.donationAmount);
                setDonationQuoteAmount(draft.donationAmount);
                setIsDonationActive(true);
            }
        } catch {
            // Ignore parse errors
        } finally {
            setRestoredDraftEventId(event.id);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [DRAFT_KEY, event?.id]);

    // Save draft to sessionStorage
    const saveDraft = () => {
        if (!DRAFT_KEY) return;

        const draft = {
            ticketQuantities,
            attendeeName,
            attendeeEmail,
            attendeeGender,
            attendeeAge,
            ticketAttendees,
            promoCode,
            appliedPromoCode: appliedPromo && !appliedPromo.revealsHiddenTickets
                ? appliedPromo.code ?? null
                : null,
            useSharedInfo,
            donationAmount,
            savedAt: Date.now()
        };

        try {
            sessionStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
        } catch {
            // Ignore storage errors
        }
    };

    // Clear draft (call after successful order)
    const clearDraft = () => {
        if (DRAFT_KEY) {
            sessionStorage.removeItem(DRAFT_KEY);
        }
    };

    // Helper to get effective price (early bird or regular)
    const getEffectivePrice = useCallback((t: TicketLike) => {
        const now = !hasHydrated && initialRenderTime !== undefined ? initialRenderTime : Date.now();
        const earlyBirdPrice = 'earlyBirdPrice' in t ? t.earlyBirdPrice : null;
        const earlyBirdEndDate = 'earlyBirdEndDate' in t ? t.earlyBirdEndDate : null;
        const isEarlyBirdActive = earlyBirdPrice && earlyBirdEndDate && now < Date.parse(earlyBirdEndDate);
        return isEarlyBirdActive ? parseFloat(earlyBirdPrice) : parseFloat(t.price || '0');
    }, [hasHydrated, initialRenderTime]);

    const getCartItemUnitPrice = useCallback((item: { ticket: TicketLike; quantity: number; subtotal: number }) => {
        if (item.ticket.type === 'donation') {
            return item.subtotal;
        }
        return getEffectivePrice(item.ticket);
    }, [getEffectivePrice]);

    // Calculate totals
    const ticketCartItems = useMemo(() => {
        const allTickets = [...regularTickets, ...regularUnlockedTickets];
        return allTickets
            .filter(t => (ticketQuantities[t.id] || 0) > 0)
            .map(t => ({
                ticket: t,
                quantity: ticketQuantities[t.id] || 0,
                subtotal: (ticketQuantities[t.id] || 0) * getEffectivePrice(t)
            }));
    }, [regularTickets, regularUnlockedTickets, ticketQuantities, getEffectivePrice]);

    const donationItem = useMemo(() => {
        if (!donationTicket || donationAmount === null) {
            return null;
        }
        if (!Number.isFinite(donationAmount) || donationAmount <= 0) {
            return null;
        }
        return {
            ticket: donationTicket,
            quantity: 1,
            subtotal: donationAmount
        };
    }, [donationAmount, donationTicket]);

    const cartItems = useMemo(
        () => (donationItem ? [...ticketCartItems, donationItem] : ticketCartItems),
        [donationItem, ticketCartItems],
    );

    const quoteItems = useMemo<CartItem[]>(() => {
        const items: CartItem[] = ticketCartItems.map((item) => ({
            ticketTypeId: item.ticket.id,
            quantity: item.quantity
        }));
        if (donationTicket && donationQuoteAmount !== null && Number.isFinite(donationQuoteAmount) && donationQuoteAmount > 0) {
            items.push({
                ticketTypeId: donationTicket.id,
                quantity: 1,
                unitPrice: donationQuoteAmount
            });
        }
        return items;
    }, [ticketCartItems, donationTicket, donationQuoteAmount]);

    const totalAmount = useMemo(() =>
        cartItems.reduce((sum, item) => sum + item.subtotal, 0)
        , [cartItems]);

    const ticketSubtotal = useMemo(() =>
        ticketCartItems.reduce((sum, item) => sum + item.subtotal, 0)
        , [ticketCartItems]);

    const donationSubtotal = donationItem?.subtotal ?? 0;
    const shouldShowDonationInCheckoutSummary = donationSubtotal > 0;

    const totalTickets = useMemo(() =>
        ticketCartItems.reduce((sum, item) => sum + item.quantity, 0)
        , [ticketCartItems]);

    const ticketFlowSelections = useMemo(
        () =>
            ticketCartItems.flatMap((item) =>
                Array.from({ length: item.quantity }, () => ({
                    ticket: item.ticket,
                    canGift: getCartItemUnitPrice(item) > 0,
                }))
            ),
        [ticketCartItems, getCartItemUnitPrice]
    );

    const paidTicketCount = useMemo(() =>
        ticketCartItems.reduce((sum, item) => {
            const unitPrice = getCartItemUnitPrice(item);
            return unitPrice > 0 ? sum + item.quantity : sum;
        }, 0),
        [ticketCartItems, getCartItemUnitPrice]
    );
    const resolvedDonationAmount = donationAmount ?? 0;
    const hasSelections = totalTickets > 0 || resolvedDonationAmount > 0;
    const itemCountForTracking = totalTickets + (resolvedDonationAmount > 0 ? 1 : 0);
    const isDonationQuotePending = donationAmount !== donationQuoteAmount;

    const cooldownRemaining = quoteCooldownUntil
        ? Math.max(0, Math.ceil((quoteCooldownUntil - Date.now()) / 1000))
        : 0;
    const isRateLimited = cooldownRemaining > 0;

    const buildQuoteSignature = useCallback((promoCodeValue?: string | null) => {
        if (!event?.id || quoteItems.length === 0) {
            return null;
        }
        const normalizedItems = [...quoteItems]
            .sort((a, b) => a.ticketTypeId.localeCompare(b.ticketTypeId))
            .map((item) => ({
                ticketTypeId: item.ticketTypeId,
                quantity: item.quantity,
                unitPrice: item.unitPrice ?? null
            }));
        return JSON.stringify({
            eventId: event.id,
            items: normalizedItems,
            promoCode: promoCodeValue?.toUpperCase() ?? '',
            accessCode: accessCode ?? ''
        });
    }, [accessCode, event?.id, quoteItems]);

    const quoteSignature = buildQuoteSignature(appliedPromo?.code);

    const customQuestionCount = event?.customQuestions?.length ?? 0;
    const minimumAttendeeAge = event?.minimumAttendeeAge ?? 0;
    const forcePerTicket = customQuestionCount > 0;
    const requiresPerTicket = useMemo(() => {
        if (!event || totalTickets === 0) {
            return false;
        }
        if (forcePerTicket) {
            return true;
        }
        if (event.attendeeInfoMode === 'per_ticket') {
            return true;
        }
        return event.attendeeInfoMode === 'buyer_choice' && !useSharedInfo;
    }, [event, forcePerTicket, totalTickets, useSharedInfo]);

    useEffect(() => {
        if (forcePerTicket && useSharedInfo) {
            startTransition(() => setUseSharedInfo(false));
        }
    }, [forcePerTicket, useSharedInfo]);

    const currencyCode = event?.currency || safeTickets[0]?.currency || 'GBP';
    const trackingPayload = useMemo<MarketingEventPayload>(() => ({
        providerTargets: trackingProviderTargets,
        organizerId: event?.organizerId,
        publicEventId: event?.id,
        publicEventTitle: event?.title,
        currency: currencyCode,
        campaignParams: campaign.utm,
        googleClickIds: {
            gclid: campaign.clicks.gclid,
            gbraid: campaign.clicks.gbraid,
            wbraid: campaign.clicks.wbraid,
        },
    }), [campaign, currencyCode, event?.id, event?.organizerId, event?.title, trackingProviderTargets]);

    const trackTicketsAdded = (item: MarketingTicketItem) => {
        if (!hasTrackingProviderTarget || !marketingTracker.canTrack) return;
        marketingTracker.trackMarketingEvent('tickets_added', {
            ...trackingPayload,
            value: Number((item.unitPrice * item.quantity).toFixed(2)),
            numItems: item.quantity,
            items: [item],
        });
    };

    const handleQuantityChange = (ticketId: string, quantity: number) => {
        const soldOutState = soldOutStateByTicketId.get(ticketId);
        if (soldOutState?.isSoldOut) {
            setTicketQuantities(prev => {
                if ((prev[ticketId] ?? 0) === 0) {
                    return prev;
                }
                return {
                    ...prev,
                    [ticketId]: 0
                };
            });
            setPromoError(null);
            return;
        }

        const addedQuantity = quantity - (ticketQuantities[ticketId] ?? 0);
        const ticket = [...regularTickets, ...regularUnlockedTickets].find((item) => item.id === ticketId);
        if (ticket && addedQuantity > 0) {
            trackTicketsAdded({
                ticketTypeId: ticketId,
                ticketName: ticket.name,
                quantity: addedQuantity,
                unitPrice: getEffectivePrice(ticket),
            });
        }
        setTicketQuantities(prev => ({
            ...prev,
            [ticketId]: quantity
        }));
        setPromoError(null);
    };

    useEffect(() => {
        setTicketQuantities(prev => {
            let changed = false;
            const next = { ...prev };

            for (const [ticketId, quantity] of Object.entries(prev)) {
                if (quantity > 0 && soldOutStateByTicketId.get(ticketId)?.isSoldOut) {
                    next[ticketId] = 0;
                    changed = true;
                }
            }

            return changed ? next : prev;
        });
    }, [soldOutStateByTicketId]);

    const handleDonationChange = (amount: number | null) => {
        if (amount === null || !Number.isFinite(amount)) {
            if (donationDebounceRef.current) {
                window.clearTimeout(donationDebounceRef.current);
                donationDebounceRef.current = null;
            }
            setDonationAmount(null);
            setDonationQuoteAmount(null);
            setPromoError(null);
            return;
        }
        const clamped = Math.min(Math.max(amount, 0), maxDonationAmount);
        if (donationTicket && clamped > 0 && (donationAmount ?? 0) <= 0) {
            trackTicketsAdded({
                ticketTypeId: donationTicket.id,
                ticketName: donationTicket.name,
                quantity: 1,
                unitPrice: clamped,
            });
        }
        setDonationAmount(clamped);
        setPromoError(null);
    };

    const handleAddDonation = () => {
        setIsDonationActive(true);
        handleDonationChange(donationDefaultAmount);
    };

    const handleRemoveDonation = () => {
        if (donationDebounceRef.current) {
            window.clearTimeout(donationDebounceRef.current);
            donationDebounceRef.current = null;
        }
        setIsDonationActive(false);
        setDonationAmount(null);
        setDonationQuoteAmount(null);
        setPromoError(null);
    };

    // Sync ticketAttendees array with total ticket count
    useEffect(() => {
        if (!requiresPerTicket || totalTickets === 0) {
            startTransition(() => setTicketAttendees([]));
            return;
        }

        startTransition(() => {
            setTicketAttendees((prev) => {
                if (prev.length === totalTickets) return prev;

                const newAttendees: TicketAttendee[] = [];
                for (let i = 0; i < totalTickets; i++) {
                    const normalized = prev[i]
                        ? normalizeCheckoutTicketAttendee(prev[i])
                        : normalizeCheckoutTicketAttendee();
                    newAttendees.push({
                        ...normalized,
                        giftDeliveryMode: undefined,
                        email: '',
                    });
                }
                return newAttendees;
            });
        });
    }, [requiresPerTicket, ticketFlowSelections, totalTickets]);

    const handleApplyPromo = async () => {
        if (!event || !promoCode.trim()) return;
        const previewAccessToken = isPreview ? previewToken ?? getAuthToken() ?? undefined : undefined;
        if (isPreview && !previewAccessToken) {
            setPromoError('Promo code validation is temporarily unavailable in preview.');
            return;
        }
        const trimmedCode = promoCode.trim();
        if (trimmedCode.length < PROMO_CODE_MIN_LENGTH) {
            setPromoError(`Promo code must be at least ${PROMO_CODE_MIN_LENGTH} characters.`);
            return;
        }
        if (trimmedCode.length > PROMO_CODE_MAX_LENGTH) {
            setPromoError(`Promo code must be ${PROMO_CODE_MAX_LENGTH} characters or less.`);
            return;
        }

        setIsValidatingPromo(true);
        setPromoError(null);

        const promoItems = cartItems.map((item) => ({
            ticketTypeId: item.ticket.id,
            quantity: item.quantity,
            unitPrice: item.ticket.type === 'donation' ? item.subtotal : undefined
        }));
        const result = await validatePromoCode(
            event.id,
            trimmedCode,
            promoItems,
            totalAmount,
            accessCode ?? undefined,
            previewAccessToken
        );

        if (result.valid) {
            setAppliedPromo(result);
            promoValidationSignatureRef.current = buildQuoteSignature(trimmedCode);
            setPromoError(null);

            // Check if this promo reveals hidden tickets
            if (result.revealsHiddenTickets) {
                if (isPreview) {
                    const applicable = result.applicableTicketTypeIds ?? null;
                    const unlocked = applicable && applicable.length > 0
                        ? hiddenTickets.filter((ticket) => applicable.includes(ticket.id))
                        : hiddenTickets;
                    if (unlocked.length > 0) {
                        setUnlockedTickets(unlocked as TicketLike[]);
                        toast.success(`Unlocked ${unlocked.length} hidden ticket${unlocked.length === 1 ? '' : 's'}!`);
                    } else if (result.discountValue === '0' || result.discountValue === '0.00') {
                        setAppliedPromo(null);
                        promoValidationSignatureRef.current = null;
                        setPromoError('Code is valid but no hidden tickets are currently available.');
                    }
                } else {
                    const unlocked = await fetchUnlockedTickets(
                        event.slug || '',
                        trimmedCode,
                        accessCode ?? undefined
                    );
                    if (unlocked && unlocked.length > 0) {
                        setUnlockedTickets(unlocked as TicketLike[]);
                        toast.success(`Unlocked ${unlocked.length} hidden ticket${unlocked.length === 1 ? '' : 's'}!`);
                    } else if (unlocked && (result.discountValue === '0' || result.discountValue === '0.00')) {
                        setAppliedPromo(null);
                        promoValidationSignatureRef.current = null;
                        // Reveal-only code but no tickets found
                        setPromoError('Code is valid but no hidden tickets are currently available.');
                    } else if (!unlocked) {
                        toast.error('Promo code applied, but hidden tickets could not be loaded. Please try again.');
                    }
                }
            }
        } else {
            setAppliedPromo(null);
            setUnlockedTickets([]);
            promoValidationSignatureRef.current = null;
            setPromoError(result.message || 'Invalid promo code');
        }

        setIsValidatingPromo(false);
    };

    useEffect(() => {
        const code = restoredAppliedPromoCode?.trim().toUpperCase();
        if (!code) {
            return;
        }
        if (promoCode.trim().toUpperCase() !== code) {
            setRestoredAppliedPromoCode(null);
            return;
        }
        if (appliedPromo) {
            setRestoredAppliedPromoCode(null);
            return;
        }
        if (!event) {
            return;
        }

        const previewAccessToken = isPreview ? previewToken ?? getAuthToken() ?? undefined : undefined;
        if (isPreview && !previewAccessToken) {
            setPromoError('Promo code validation is temporarily unavailable in preview.');
            setRestoredAppliedPromoCode(null);
            return;
        }

        let cancelled = false;

        setIsValidatingPromo(true);
        setPromoError(null);

        const promoItems = cartItems.map((item) => ({
            ticketTypeId: item.ticket.id,
            quantity: item.quantity,
            unitPrice: item.ticket.type === 'donation' ? item.subtotal : undefined,
        }));

        void (async () => {
            try {
                const result = await validatePromoCode(
                    event.id,
                    code,
                    promoItems,
                    totalAmount,
                    accessCode ?? undefined,
                    previewAccessToken,
                );
                if (cancelled) {
                    return;
                }

                if (!result.valid) {
                    setUnlockedTickets([]);
                    promoValidationSignatureRef.current = null;
                    setPromoError(result.message || 'This promo code is no longer valid.');
                    return;
                }

                // Draft storage is user-controlled. Do not restore a code that needs hidden tickets
                // without running the normal apply flow that unlocks those tickets first.
                if (result.revealsHiddenTickets) {
                    setUnlockedTickets([]);
                    promoValidationSignatureRef.current = null;
                    setPromoError('Please apply this promo code again to restore hidden tickets.');
                    return;
                }

                setAppliedPromo(result);
                promoValidationSignatureRef.current = buildQuoteSignature(code);
                setPromoError(null);
            } catch {
                if (!cancelled) {
                    setUnlockedTickets([]);
                    promoValidationSignatureRef.current = null;
                    setPromoError('Promo code validation failed. Please try again.');
                }
            } finally {
                if (!cancelled) {
                    setIsValidatingPromo(false);
                    setRestoredAppliedPromoCode(null);
                }
            }
        })();

        return () => {
            cancelled = true;
        };
    }, [
        accessCode,
        appliedPromo,
        buildQuoteSignature,
        cartItems,
        event,
        isPreview,
        previewToken,
        promoCode,
        restoredAppliedPromoCode,
        totalAmount,
    ]);

    const handleRemovePromo = () => {
        setAppliedPromo(null);
        setUnlockedTickets([]);
        setPromoCode('');
        promoValidationSignatureRef.current = null;
        setPromoError(null);
    };

    // Calculate final total after discount
    const appliedPromoDiscountAmount = appliedPromo?.discountAmount ? parseFloat(appliedPromo.discountAmount) : 0;
    const currencySymbol = getCurrencySymbol(currencyCode);
    const maxDonationAmount = useMemo(() => {
        const rate = rates[currencyCode.toUpperCase()] ?? 1;
        return roundCurrencyLimit(LIMITS_GBP.donation * rate);
    }, [currencyCode, rates]);

    const organizerFeeNotes = useMemo(() => {
        const notes = new Map<string, string>();
        if (!event) {
            return notes;
        }

        const eventOrganizerFee = normalizeFeeValue(event.customBookingFee);
        const allTickets = [...regularTickets, ...regularUnlockedTickets];

        for (const ticket of allTickets) {
            const ticketPriceValue = parseFloat(ticket.price ?? '0');
            if (!Number.isFinite(ticketPriceValue) || ticketPriceValue <= 0) {
                continue;
            }
            const ticketCustomFee = 'customFee' in ticket
                ? normalizeFeeValue(ticket.customFee)
                : undefined;
            const resolvedFee = ticketCustomFee ?? eventOrganizerFee;
            if (!resolvedFee || resolvedFee <= 0) {
                continue;
            }

            const noteCurrency = ticket.currency ?? currencyCode;
            notes.set(
                ticket.id,
                `Organiser fee: ${formatCurrency(resolvedFee, noteCurrency)} per ticket`
            );
        }

        return notes;
    }, [currencyCode, event, regularTickets, regularUnlockedTickets]);

    const trackedEvents = useRef(new Map<string, { analytics: boolean; marketing: boolean }>());
    const trackedPage = useRef<string | null>(null);
    const trackOnceByConsent = useCallback((key: string, names: MarketingEventName[], payload: MarketingEventPayload) => {
        if (!hasTrackingProviderTarget || !campaignReady) return;

        const previous = trackedEvents.current.get(key);
        const sendAnalytics = eventAnalyticsAllowed && !previous?.analytics;
        const sendMarketing = eventMarketingAllowed && !previous?.marketing;
        if (!sendAnalytics && !sendMarketing) return;

        trackedEvents.current.set(key, {
            analytics: Boolean(previous?.analytics || sendAnalytics),
            marketing: Boolean(previous?.marketing || sendMarketing),
        });
        for (const name of names) {
            marketingTracker.trackMarketingEvent(name, {
                ...payload,
                providerTargets: {
                    googleAnalyticsMeasurementId: sendAnalytics ? trackingProviderTargets.googleAnalyticsMeasurementId : null,
                    metaPixelId: sendMarketing ? trackingProviderTargets.metaPixelId : null,
                    tiktokPixelId: sendMarketing ? trackingProviderTargets.tiktokPixelId : null,
                    googleAds: sendMarketing ? trackingProviderTargets.googleAds : null,
                },
                suppressDataLayer: Boolean(previous?.analytics || previous?.marketing),
            });
        }
    }, [campaignReady, eventAnalyticsAllowed, eventMarketingAllowed, hasTrackingProviderTarget, marketingTracker, trackingProviderTargets]);

    useEffect(() => {
        if (!event?.id || !locationKey) return;
        const page = `${event.id}:${locationKey}`;
        if (trackedPage.current !== page) {
            trackedEvents.current.clear();
            trackedPage.current = page;
        }
        trackOnceByConsent('view', ['page_viewed', 'event_viewed'], {
            ...trackingPayload,
            pagePath: window.location.pathname,
        });
    }, [event?.id, locationKey, trackOnceByConsent, trackingPayload]);

    useEffect(() => {
        if (!campaignReady || !eventAnalyticsAllowed || !eventMarketingAllowed ||
            !googleAnalyticsMeasurementId || !eventTracking?.googleAnalyticsServerPurchase) return;

        const consent = { analyticsAllowed: true, marketingAllowed: true };
        configureGoogleTagDestination(
            googleAnalyticsMeasurementId,
            consent,
            googlePageLocation(trackingPayload.campaignParams, trackingPayload.googleClickIds, consent),
        );
    }, [campaignReady, eventAnalyticsAllowed, eventMarketingAllowed, eventTracking?.googleAnalyticsServerPurchase,
        googleAnalyticsMeasurementId, trackingPayload.campaignParams, trackingPayload.googleClickIds]);

    const hasOrganizerFeeOverride = useMemo(() => {
        if (!event || cartItems.length === 0) {
            return false;
        }

        return cartItems.some((item) => {
            if (item.ticket.type === 'donation') {
                return false;
            }
            const unitPrice = getCartItemUnitPrice(item);
            if (unitPrice <= 0) {
                return false;
            }
            const ticketCustomFee = 'customFee' in item.ticket
                ? normalizeFeeValue(item.ticket.customFee)
                : undefined;
            return ticketCustomFee !== undefined;
        });
    }, [event, cartItems, getCartItemUnitPrice]);

    const hasQuoteSnapshot = Boolean(checkoutQuote);
    const quoteAgeMs = lastQuoteAtRef.current ? Date.now() - lastQuoteAtRef.current : null;
    const quoteTooOld = hasQuoteSnapshot && quoteAgeMs !== null && quoteAgeMs > QUOTE_MAX_AGE_MS;
    const quoteFresh = hasQuoteSnapshot
        && quoteSignature === lastQuoteSignatureRef.current
        && !quoteTooOld
        && !isDonationQuotePending;
    const activeQuote = quoteFresh ? checkoutQuote : null;
    const initiateCheckoutSignature = buildInitiateCheckoutSignature(event?.id, cartItems, {
        accessCode,
        currency: currencyCode,
        promoCode: appliedPromo?.code ?? null,
    });
    const hasQuote = Boolean(activeQuote);
    const quoteSubtotal = activeQuote?.subtotal ?? totalAmount;
    const isPromoDiscountPendingForCurrentSelection =
        !activeQuote
        && Boolean(appliedPromo)
        && promoValidationSignatureRef.current !== null
        && promoValidationSignatureRef.current === quoteSignature;
    const quoteDiscountAmount = activeQuote?.discount ?? (isPromoDiscountPendingForCurrentSelection ? appliedPromoDiscountAmount : 0);
    const platformFeeAmount = activeQuote?.platformFee ?? 0;
    const organizerFeeAmount = activeQuote?.organizerFee ?? 0;
    const processingFeeAmount = activeQuote?.processingFee ?? 0;
    const processingFeeVatAmount = activeQuote?.processingFeeVat ?? 0;
    const hasProcessingFeeRow = processingFeeAmount > 0 || processingFeeVatAmount > 0;
    const processingFeeLabel = processingFeeVatAmount > 0
        ? 'Processing fee + 23% VAT'
        : 'Processing fee';
    const processingFeeDisplay = processingFeeVatAmount > 0
        ? `${currencySymbol}${processingFeeAmount.toFixed(2)} + ${currencySymbol}${processingFeeVatAmount.toFixed(2)}`
        : `${currencySymbol}${processingFeeAmount.toFixed(2)}`;
    const grandTotal = activeQuote?.total ?? 0;
    const checkoutPresentation = getCheckoutPresentation({
        isFreeOrder: activeQuote?.isFreeOrder === true,
        currencySymbol,
        total: grandTotal,
    });
    const discountedSubtotal = Math.max(0, quoteSubtotal - quoteDiscountAmount);
    const creditsApplied = activeQuote?.creditsApplied ?? 0;
    const quotePaidTicketCount = activeQuote?.paidTicketCount ?? paidTicketCount;
    const creditSplitNote = activeQuote
        ? formatCreditSplitNote(creditsApplied, quotePaidTicketCount)
        : null;
    const isRestoringPromo = Boolean(restoredAppliedPromoCode);
    const hasPromoIntent = Boolean(promoCode.trim());
    const isPromoCheckoutBlocked = hasPromoIntent && (
        isValidatingPromo
        || isRestoringPromo
        || !appliedPromo
        || !quoteFresh
        || activeQuote?.promoCodeApplied !== true
    );
    const promoCheckoutBlockMessage = isValidatingPromo || isRestoringPromo
        ? 'Checking your promo code. Please wait.'
        : !appliedPromo
            ? 'Apply or remove this promo code before checkout.'
            : hasQuoteError || activeQuote?.promoCodeApplied === false
                ? 'This promo code no longer applies to your selection. Remove it or choose eligible tickets.'
                : 'Checking your promo code. Please wait.';
    const isQuoteBlocked = hasSelections && (!quoteFresh || isRestoringPromo || isPromoCheckoutBlocked);
    const isQuoteUpdating = (isQuoteLoading || isDonationQuotePending || quoteTooOld || isRestoringPromo) && !isRateLimited;
    const quoteStatusLabel = isRateLimited
        ? `Retrying in ${cooldownRemaining}s`
        : isQuoteUpdating
            ? 'Calculating...'
            : 'Unable to calculate totals';
    const quoteTotalLabel = hasQuote
        ? `${currencySymbol}${grandTotal.toFixed(2)}`
        : quoteStatusLabel;

    const getFreshInitiateCheckoutTotal = useCallback((signature: string): number | null => {
        if (isDonationQuotePending || !initiateCheckoutSignature || signature !== initiateCheckoutSignature) {
            return null;
        }

        if (activeQuote) {
            return activeQuote.total;
        }

        const cached = quoteSignature ? quoteCacheRef.current.get(quoteSignature) : null;
        if (cached && Date.now() - cached.cachedAt <= QUOTE_MAX_AGE_MS) {
            return cached.quote.total;
        }

        return null;
    }, [activeQuote, initiateCheckoutSignature, isDonationQuotePending, quoteSignature]);

    const sendInitiateCheckout = useCallback((signature: string, value: number) => {
        trackOnceByConsent(`checkout:${signature}`, ['checkout_started'], {
            ...trackingPayload,
            value: Number(value.toFixed(2)),
            numItems: itemCountForTracking,
            items: buildMarketingTicketItems(cartItems, getCartItemUnitPrice),
        });
    }, [cartItems, getCartItemUnitPrice, itemCountForTracking, trackOnceByConsent, trackingPayload]);

    const handleOpenCheckout = useCallback(() => {
        if (isPreview) {
            toast.error('Preview mode: checkout is disabled.');
            return;
        }
        if (isPromoCheckoutBlocked) {
            setPromoError(promoCheckoutBlockMessage);
            return;
        }

        const signature = initiateCheckoutSignature;
        if (hasTrackingProviderTarget && signature && itemCountForTracking > 0) {
            setPendingInitiateCheckout({ signature, fallbackValue: Number(totalAmount.toFixed(2)) });
        }
        setIsCheckoutOpen(true);
    }, [
        hasTrackingProviderTarget,
        initiateCheckoutSignature,
        isPreview,
        isPromoCheckoutBlocked,
        itemCountForTracking,
        promoCheckoutBlockMessage,
        totalAmount,
    ]);

    useEffect(() => {
        if (!isCheckoutOpen || !pendingInitiateCheckout || !campaignReady || !marketingTracker.canTrack ||
            !hasTrackingProviderTarget || pendingInitiateCheckout.signature !== initiateCheckoutSignature || itemCountForTracking <= 0) {
            return;
        }

        const signature = pendingInitiateCheckout.signature;
        const alreadyTracked = trackedEvents.current.get(`checkout:${signature}`);
        if (!(eventAnalyticsAllowed && !alreadyTracked?.analytics) && !(eventMarketingAllowed && !alreadyTracked?.marketing)) return;

        const quotedTotal = getFreshInitiateCheckoutTotal(signature);
        if (quotedTotal !== null) {
            sendInitiateCheckout(signature, quotedTotal);
            return;
        }

        const timeout = window.setTimeout(() => {
            sendInitiateCheckout(signature, pendingInitiateCheckout.fallbackValue);
        }, INITIATE_CHECKOUT_QUOTE_WAIT_MS);
        return () => window.clearTimeout(timeout);
    }, [
        campaignReady,
        eventAnalyticsAllowed,
        eventMarketingAllowed,
        getFreshInitiateCheckoutTotal,
        hasTrackingProviderTarget,
        initiateCheckoutSignature,
        isCheckoutOpen,
        itemCountForTracking,
        marketingTracker.canTrack,
        pendingInitiateCheckout,
        sendInitiateCheckout,
    ]);
    const quoteStatusMessage = isRateLimited
        ? `Too many requests. Retrying in ${cooldownRemaining}s.`
        : isQuoteUpdating
            ? 'Updating totals...'
            : hasQuoteError
                ? (quoteErrorMessage || 'Unable to calculate totals. Please wait or adjust your selection.')
                : null;
    const promoNoDiscountMessage = hasSelections && quoteFresh && quoteDiscountAmount === 0 && unlockedTickets.length === 0;

    const organizerFeeDetails = useMemo(() => {
        const details = new Map<string, { feePerTicket: number; creditQuantity: number; quantity: number }>();
        if (!activeQuote || cartItems.length === 0 || !Array.isArray(activeQuote.lineAllocations) || activeQuote.lineAllocations.length === 0) {
            return details;
        }

        for (const item of cartItems) {
            if (item.ticket.type === 'donation') {
                continue;
            }

            const allocation = activeQuote.lineAllocations.reduce((acc, line) => {
                if (line.ticketTypeId !== item.ticket.id) {
                    return acc;
                }
                acc.creditQuantity += line.creditCoveredQuantity;
                acc.quantity += line.requestedQuantity;
                acc.feePerTicket = Math.max(acc.feePerTicket, line.organizerFeePerCreditUnit);
                return acc;
            }, { feePerTicket: 0, creditQuantity: 0, quantity: 0 });

            if (allocation.creditQuantity <= 0 || allocation.feePerTicket <= 0) {
                continue;
            }

            details.set(item.ticket.id, allocation);
        }

        return details;
    }, [activeQuote, cartItems]);

    useEffect(() => {
        if (!quoteCooldownUntil) {
            return;
        }
        const interval = window.setInterval(() => setCooldownTick((tick) => tick + 1), 1000);
        return () => window.clearInterval(interval);
    }, [quoteCooldownUntil]);

    useEffect(() => {
        if (!checkoutQuote) {
            return;
        }
        const interval = window.setInterval(() => setQuoteAgeTick((tick) => tick + 1), QUOTE_AGE_TICK_MS);
        return () => window.clearInterval(interval);
    }, [checkoutQuote]);

    useEffect(() => {
        if (quoteCooldownUntil && cooldownRemaining <= 0) {
            setQuoteCooldownUntil(null);
        }
    }, [quoteCooldownUntil, cooldownRemaining]);

    useEffect(() => {
        if (!event?.id || !hasSelections) {
            setCheckoutQuote(null);
            setIsQuoteLoading(false);
            setHasQuoteError(false);
            setQuoteErrorMessage(null);
            lastQuoteSignatureRef.current = null;
            lastQuoteAtRef.current = null;
            return;
        }
        if (!quoteSignature || quoteItems.length === 0) {
            setIsQuoteLoading(isDonationQuotePending);
            setHasQuoteError(false);
            setQuoteErrorMessage(null);
            return;
        }

        const previewAccessToken = isPreview ? previewToken ?? getAuthToken() ?? undefined : undefined;
        if (isPreview && !previewAccessToken) {
            setCheckoutQuote(null);
            setIsQuoteLoading(false);
            setHasQuoteError(false);
            setQuoteErrorMessage(null);
            return;
        }

        const isSameSignature = quoteSignature === lastQuoteSignatureRef.current && checkoutQuote;
        const lastQuoteAt = lastQuoteAtRef.current ?? 0;
        const quoteAgeMs = Date.now() - lastQuoteAt;
        const isQuoteStale = isSameSignature && quoteAgeMs > QUOTE_MAX_AGE_MS;
        if (isSameSignature && !isQuoteStale) {
            setHasQuoteError(false);
            setQuoteErrorMessage(null);
            return;
        }

        const cached = quoteCacheRef.current.get(quoteSignature);
        if (cached && Date.now() - cached.cachedAt <= QUOTE_CACHE_TTL_MS) {
            setCheckoutQuote(cached.quote);
            setIsQuoteLoading(false);
            setHasQuoteError(false);
            setQuoteErrorMessage(null);
            lastQuoteSignatureRef.current = quoteSignature;
            lastQuoteAtRef.current = cached.cachedAt;
            return;
        }

        if (quoteCooldownUntil && Date.now() < quoteCooldownUntil) {
            setIsQuoteLoading(false);
            setHasQuoteError(false);
            setQuoteErrorMessage(null);
            return;
        }

        setIsQuoteLoading(true);
        setHasQuoteError(false);
        setQuoteErrorMessage(null);

        const requestId = ++quoteRequestIdRef.current;
        const shouldRequestImmediately = pendingInitiateCheckout?.signature === quoteSignature;
        let cancelled = false;
        const timer = window.setTimeout(async () => {
            const result = await getCheckoutQuote(event.id, {
                items: quoteItems,
                promoCode: appliedPromo?.code
            }, {
                accessCode: accessCode ?? undefined,
                accessToken: previewAccessToken
            });

            if (cancelled || quoteRequestIdRef.current !== requestId) {
                return;
            }

            setIsQuoteLoading(false);
            if (result.quote) {
                const cachedAt = Date.now();
                quoteCacheRef.current.set(quoteSignature, { quote: result.quote, cachedAt });
                lastQuoteSignatureRef.current = quoteSignature;
                lastQuoteAtRef.current = cachedAt;
                setCheckoutQuote(result.quote);
                setHasQuoteError(false);
                setQuoteErrorMessage(null);
                return;
            }

            if (result.error?.code === 'RATE_LIMIT_EXCEEDED' && result.error.retryAfter) {
                setQuoteCooldownUntil(Date.now() + result.error.retryAfter * 1000);
                setHasQuoteError(false);
                setQuoteErrorMessage(null);
                return;
            }

            if ((result.error?.adjustedItems && result.error.adjustedItems.length > 0) || (result.error?.unavailableTypes && result.error.unavailableTypes.length > 0)) {
                const nextQuantities: Record<string, number> = { ...ticketQuantities };
                let changed = false;

                for (const item of result.error.adjustedItems ?? []) {
                    const current = nextQuantities[item.ticketTypeId] ?? 0;
                    if (current !== item.quantity) {
                        nextQuantities[item.ticketTypeId] = item.quantity;
                        changed = true;
                    }
                }

                for (const ticketTypeId of result.error.unavailableTypes ?? []) {
                    const current = nextQuantities[ticketTypeId] ?? 0;
                    if (current !== 0) {
                        nextQuantities[ticketTypeId] = 0;
                        changed = true;
                    }
                }

                if (changed) {
                    setTicketQuantities(nextQuantities);
                    setAppliedPromo(null);
                    promoValidationSignatureRef.current = null;
                    setPromoError(null);
                    setHasQuoteError(false);
                    setQuoteErrorMessage(null);
                    const adjustmentMessage = result.error.message || 'Ticket quantities were adjusted to match availability.';
                    toast.error(adjustmentMessage);
                    return;
                }
            }

            setHasQuoteError(true);
            setCheckoutQuote(null);
            const backendIssues = result.error?.issues?.join(' ');
            setQuoteErrorMessage(backendIssues || result.error?.message || 'Unable to calculate totals. Please wait or adjust your selection.');
        }, shouldRequestImmediately ? 0 : 350);

        return () => {
            cancelled = true;
            window.clearTimeout(timer);
        };
    }, [
        event?.id,
        hasSelections,
        quoteItems,
        quoteSignature,
        isDonationQuotePending,
        appliedPromo?.code,
        accessCode,
        pendingInitiateCheckout?.signature,
        isPreview,
        previewToken,
        checkoutQuote,
        quoteCooldownUntil,
        quoteAgeTick,
        ticketQuantities
    ]);

    // Step-based checkout: Step 0 = Buyer, Step 1..N = Tickets (if per-ticket), Final = Confirm
    const totalCheckoutSteps = requiresPerTicket ? 1 + totalTickets + 1 : 2;
    const stepType: 'buyer' | 'ticket' | 'confirm' =
        checkoutStep === 0 ? 'buyer'
            : checkoutStep <= totalTickets && requiresPerTicket ? 'ticket'
                : 'confirm';
    const currentTicketIndex = stepType === 'ticket' ? checkoutStep - 1 : -1;
    const currentTicketAttendee =
        stepType === 'ticket' && currentTicketIndex >= 0 ? ticketAttendees[currentTicketIndex] : null;
    // Reset step when modal closes
    useEffect(() => {
        if (!isCheckoutOpen) {
            setCheckoutStep(0);
        }
    }, [isCheckoutOpen]);

    useEffect(() => {
        if (!isEmbedCheckout) return;
        const frame = window.requestAnimationFrame(() => {
            const height = Math.max(document.documentElement.scrollHeight, window.innerHeight);
            window.parent?.postMessage(
                {
                    source: 'ht-embed',
                    type: 'resize',
                    height,
                },
                '*',
            );
        });
        return () => window.cancelAnimationFrame(frame);
    }, [isEmbedCheckout, isCheckoutOpen, checkoutStep]);

    // Validate current step before advancing
    const validateCurrentStep = (): string | null => {
        if (stepType === 'buyer') {
            if (!attendeeName.trim()) return 'Please enter your name.';
            if (attendeeName.trim().length < 2) return 'Name must be at least 2 characters.';
            if (!attendeeEmail.trim()) return 'Please enter your email.';
            if (!attendeeAge.trim()) return 'Please enter your age.';
            if (!attendeeGender) return 'Please select your gender.';
            if (!isValidCheckoutAttendeeAge(attendeeAge, minimumAttendeeAge)) {
                return `Please enter a valid age (${minimumAttendeeAge}-120).`;
            }
        } else if (stepType === 'ticket' && currentTicketIndex >= 0) {
            const attendee = ticketAttendees[currentTicketIndex];
            return validateCheckoutTicketAttendee({
                attendee,
                ticketIndex: currentTicketIndex,
                questions: event?.customQuestions ?? undefined,
                allowGifting: false,
                minimumAttendeeAge,
                eventTimezone: event?.timezone,
            });
        }
        return null;
    };

    const getBuyerAgeError = (value: string) => {
        if (!value.trim()) return 'Please enter your age.';
        if (!isValidCheckoutAttendeeAge(value, minimumAttendeeAge)) {
            return `Please enter a valid age (${minimumAttendeeAge}-120).`;
        }
        return null;
    };

    const clearCheckoutErrorIfMatching = (message: string | null) => {
        if (!message) return;
        setCheckoutError((current) => (current === message ? null : current));
    };

    const handleBuyerAgeChange = (value: string) => {
        const previousAgeError = getBuyerAgeError(attendeeAge);
        const enteredMinorAge = isUnder18(value);
        const accountIsMinor = accountAge !== null && isUnder18(accountAge);
        editedBuyerAge.current = value;
        setBuyerTrackingBlocked(enteredMinorAge || accountIsMinor);
        setAttendeeAge(value);
        if (!getBuyerAgeError(value)) {
            clearCheckoutErrorIfMatching(previousAgeError);
        }
    };

    const confirmEditedBuyerAge = () => {
        const value = editedBuyerAge.current;
        editedBuyerAge.current = null;
        if (value === null || !isValidCheckoutAttendeeAge(value, 0)) return;
        if (accountAge !== null && isUnder18(accountAge) && !isUnder18(value)) return;
        confirmBuyerTrackingBlocked(isUnder18(value));
    };

    const handleTicketAttendeeAgeChange = (value: string) => {
        if (currentTicketIndex < 0) return;
        const updated = [...ticketAttendees];
        const nextAttendee = { ...updated[currentTicketIndex], age: value };
        updated[currentTicketIndex] = nextAttendee;
        setTicketAttendees(updated);

        const nextError = validateCheckoutTicketAttendee({
            attendee: nextAttendee,
            ticketIndex: currentTicketIndex,
            questions: event?.customQuestions ?? undefined,
            allowGifting: false,
            minimumAttendeeAge,
            eventTimezone: event?.timezone,
        });
        const currentErrorPrefix = `Ticket ${currentTicketIndex + 1}:`;
        if (!nextError) {
            setCheckoutError((current) =>
                current?.startsWith(currentErrorPrefix) ? null : current,
            );
        }
    };


    const handleNextStep = () => {
        setHasAttemptedSubmit(true);
        const error = validateCurrentStep();
        if (error) {
            setCheckoutError(error);
            return;
        }
        setCheckoutError(null);
        setHasAttemptedSubmit(false);
        if (stepType === 'buyer') confirmEditedBuyerAge();
        if (stepType === 'buyer' && requiresPerTicket) {
            const buyerDetails: CheckoutBuyerAttendeeCoreDetails = {
                name: attendeeName.trim(),
                gender: attendeeGender as 'male' | 'female',
                age: attendeeAge.trim(),
            };
            setTicketAttendees((prev) =>
                buildTicketAttendeesWithBuyerAsFirst({
                    attendees: prev,
                    totalTickets,
                    buyer: buyerDetails,
                    previousBuyer: previousBuyerAsFirstAttendeeRef.current,
                }),
            );
            previousBuyerAsFirstAttendeeRef.current = buyerDetails;
        }
        setCheckoutStep(s => Math.min(s + 1, totalCheckoutSteps - 1));
    };

    const handlePrevStep = () => {
        setCheckoutError(null);
        setCheckoutStep(s => Math.max(s - 1, 0));
    };

    const validateCheckout = (): string | null => {
        if (!attendeeName.trim() || !attendeeEmail.trim() || !attendeeGender || !attendeeAge.trim()) {
            return 'Please provide your name, email, age, and gender.';
        }
        if (attendeeName.trim().length < 2) {
            return 'Name must be at least 2 characters.';
        }

        if (!isValidCheckoutAttendeeAge(attendeeAge, minimumAttendeeAge)) {
            return `Please enter a valid age (${minimumAttendeeAge}-120).`;
        }

        if (!hasSelections) {
            return 'Please select at least one ticket or donation.';
        }
        if (donationAmount !== null && donationAmount > maxDonationAmount) {
            return `Donation amount cannot exceed ${currencySymbol}${maxDonationAmount.toFixed(2)}.`;
        }

        if (requiresPerTicket) {
            if (ticketAttendees.length !== totalTickets) {
                return 'Please add attendee information for each ticket.';
            }

            for (let i = 0; i < ticketAttendees.length; i += 1) {
                const attendeeError = validateCheckoutTicketAttendee({
                    attendee: ticketAttendees[i],
                    ticketIndex: i,
                    questions: event?.customQuestions ?? undefined,
                    allowGifting: false,
                    minimumAttendeeAge,
                    eventTimezone: event?.timezone,
                });
                if (attendeeError) {
                    return attendeeError;
                }
            }
        }

        return null;
    };

    const handleProceedToCheckout = async () => {
        if (isPreview) {
            toast.error('Preview mode: checkout is disabled.');
            return;
        }
        if (!event || !attendeeEmail || !hasSelections) return;

        setIsProcessing(true);
        setCheckoutError(null);

        if (isPromoCheckoutBlocked) {
            setCheckoutError(promoCheckoutBlockMessage);
            setIsProcessing(false);
            return;
        }

        const validationMessage = validateCheckout();
        if (validationMessage) {
            setCheckoutError(validationMessage);
            setIsProcessing(false);
            return;
        }

        // Save form draft before redirecting to Stripe
        saveDraft();

        const latestQuoteAge = lastQuoteAtRef.current ? Date.now() - lastQuoteAtRef.current : null;
        const isLatestQuoteTooOld = latestQuoteAge !== null && latestQuoteAge > QUOTE_MAX_AGE_MS;
        const isQuoteReady = Boolean(checkoutQuote)
            && quoteSignature === lastQuoteSignatureRef.current
            && !isDonationQuotePending
            && !restoredAppliedPromoCode
            && !isPromoCheckoutBlocked
            && !isLatestQuoteTooOld;

        if (!isQuoteReady) {
            setCheckoutError('Calculating totals. Please wait a moment and try again.');
            setIsProcessing(false);
            return;
        }

        const buyerAgeNumber = Number(attendeeAge);
        const buyerCanBeTracked = !knownMinor && buyerAgeNumber >= 18;
        const buyerUserId = user?.id;
        const readBuyerTrackingSession = () => {
            try {
                const token = getAuthToken();
                const identity = getAuthIdentityRevision();
                if (buyerUserId ? token && auth?.verifiedIdentityRevision === identity : !token) {
                    return { token: token ?? undefined, identity };
                }
            } catch {
                // Booking remains available if the session cannot be verified.
            }
            return null;
        };
        const requestedConsent = {
            analytics: buyerCanBeTracked && eventAnalyticsAllowed,
            marketing: buyerCanBeTracked && eventMarketingAllowed && (campaignPermissions.meta || campaignPermissions.tiktok || campaignPermissions.googleAds),
        };
        const trackingSession = requestedConsent.analytics || requestedConsent.marketing ? readBuyerTrackingSession() : null;
        const initialGrant = trackingSession ? getPurchaseConsentTokens(requestedConsent, buyerUserId) : {};
        const isFramedCheckout = isEmbedCheckout && window.top !== window;
        let ga4Attribution: Awaited<ReturnType<typeof getGoogleAnalyticsAttribution>>;
        if (initialGrant.analyticsConsentToken && googleAnalyticsMeasurementId && (isFramedCheckout || eventTracking?.googleAnalyticsServerPurchase)) {
            ga4Attribution = await getGoogleAnalyticsAttribution(googleAnalyticsMeasurementId).catch(() => undefined);
        }
        const readActiveGrant = () => {
            if (!trackingSession) return {};
            const currentSession = readBuyerTrackingSession();
            if (!currentSession || currentSession.identity !== trackingSession.identity) return {};
            const latest = readBrowserConsentPreferences();
            if (!latest || latest.accountUserId !== buyerUserId) return {};
            return {
                accessToken: currentSession.token,
                analyticsConsentToken: latest.analyticsConsentToken === initialGrant.analyticsConsentToken
                    ? initialGrant.analyticsConsentToken : undefined,
                marketingConsentToken: latest.marketingConsentToken === initialGrant.marketingConsentToken
                    ? initialGrant.marketingConsentToken : undefined,
            };
        };
        const { accessToken: buyerAccessToken, analyticsConsentToken, marketingConsentToken } = readActiveGrant();
        const analyticsConsent = Boolean(analyticsConsentToken);
        const marketingConsent = Boolean(marketingConsentToken);
        const organizerId = event.organizerId;
        const googleAdsPurchase = Boolean(
            googleAdsTarget?.conversionId && googleAdsTarget.purchaseConversionLabel && !eventTracking?.googleAnalyticsServerPurchase,
        );
        const handoffAnalytics = analyticsConsent && Boolean(googleAnalyticsMeasurementId);
        const handoffMarketing = marketingConsent && (campaignPermissions.meta || campaignPermissions.tiktok || googleAdsPurchase);
        const embedPurchaseHandoff = isFramedCheckout && organizerId && (handoffAnalytics || handoffMarketing)
            ? async (orderId: string, checkoutUrl?: string, orderAccessToken?: string) => {
                const accountMarker = buyerUserId ? await embedPurchaseAccountMarker(orderId, buyerUserId) : undefined;
                if (buyerUserId && !accountMarker) return false;
                const latest = readActiveGrant();
                return submitEmbedPurchaseHandoff({
                    orderId,
                    organizerId,
                    accountMarker,
                    analytics: handoffAnalytics && analyticsConsentToken === latest.analyticsConsentToken,
                    marketing: handoffMarketing && marketingConsentToken === latest.marketingConsentToken,
                    campaignParams: campaign.utm,
                    googleClickIds: googleAdsPurchase ? trackingPayload.googleClickIds : undefined,
                    ga4Attribution,
                }, checkoutUrl, orderAccessToken);
            } : undefined;

        const ticketAttendeePayload: TicketAttendeePayload[] | undefined = requiresPerTicket
            ? ticketAttendees.map((attendee) => serializeCheckoutTicketAttendee(attendee))
            : undefined;

        const result = await handleCheckout(
            event.id,
            {
                items: quoteItems,
                attendeeName: attendeeName.trim(),
                attendeeEmail: attendeeEmail.trim(),
                attendeeAge: Math.floor(buyerAgeNumber),
                attendeeGender: attendeeGender as 'male' | 'female',
                useSharedInfo: !requiresPerTicket && useSharedInfo,
                ticketAttendees: ticketAttendeePayload,
                promoCode: appliedPromo?.code || undefined,
                tracking: {
                    analyticsConsent,
                    marketingConsent,
                    analyticsConsentToken,
                    marketingConsentToken,
                    ...(analyticsConsent
                        ? {
                            ga4Attribution: eventTracking?.googleAnalyticsServerPurchase ? ga4Attribution : undefined,
                            utmSource: campaign.utm.utm_source,
                            utmMedium: campaign.utm.utm_medium,
                            utmCampaign: campaign.utm.utm_campaign,
                        }
                        : {}),
                    ...getMetaTrackingContext(marketingConsent, campaignPermissions, campaign.clicks),
                },
            },
            {
                redirectTarget: isEmbedCheckout ? 'top' : 'self',
                accessCode: accessCode ?? undefined,
                accessToken: analyticsConsent || marketingConsent ? buyerAccessToken : undefined,
                embedPurchaseHandoff,
            },
        );

        if (!result.success) {
            if (result.adjustedItems && result.adjustedItems.length > 0) {
                setTicketQuantities((prev) => {
                    const next = { ...prev };
                    for (const item of result.adjustedItems ?? []) {
                        next[item.ticketTypeId] = item.quantity;
                    }
                    return next;
                });
                setAppliedPromo(null);
                promoValidationSignatureRef.current = null;
                setPromoError(null);
                const errorMessage = result.error || 'Ticket quantities were adjusted to match availability. Please review and try again.';
                setCheckoutError(errorMessage);
                toast.error(errorMessage);
                setIsProcessing(false);
                return;
            }

            const errorMessage = result.error || 'Checkout failed. Please try again.';
            setCheckoutError(errorMessage);
            toast.error(errorMessage);
            setIsProcessing(false);
            return;
        }

        // If free order, redirect to success
        if (result.isFreeOrder && result.orderId) {
            clearDraft(); // Clear saved form draft
            if (await embedPurchaseHandoff?.(result.orderId, undefined, result.orderAccessToken)) return;
            const successParams = new URLSearchParams({ order_id: result.orderId });
            const proofFragment = result.orderAccessToken
                ? `#access=${encodeURIComponent(result.orderAccessToken)}` : '';
            const successUrl = new URL(`/checkout/success?${successParams.toString()}${proofFragment}`, window.location.origin).href;
            if (isEmbedCheckout && window.top) {
                window.top.location.href = successUrl;
            } else {
                window.location.href = successUrl;
            }
        }
        // Paid orders: clearDraft is handled by success page (draft auto-expires anyway)
    };

    const startDatetime = event?.startDatetime ?? null;
    const endDatetime = event?.endDatetime ?? null;
    const eventEndTimestamp = endDatetime
        ? new Date(endDatetime).getTime()
        : startDatetime
            ? new Date(startDatetime).getTime()
            : null;
    const isPastEvent = !isPreview && eventEndTimestamp !== null && renderTime > eventEndTimestamp;
    const hasShownPastToast = useRef(false);

    useEffect(() => {
        if (!isPastEvent || hasShownPastToast.current) return;
        hasShownPastToast.current = true;
        toast.info('Event has ended', {
            description: 'This event is no longer available. It has already happened.',
        });
    }, [isPastEvent]);

    // Format event date/time
    const eventDateTime = useMemo(() => {
        if (!startDatetime) {
            return { date: 'Date TBD', time: '', endTime: '' };
        }
        const start = new Date(startDatetime);
        if (Number.isNaN(start.getTime())) {
            return { date: 'Date TBD', time: '', endTime: '' };
        }
        const parsedEnd = endDatetime ? new Date(endDatetime) : null;
        const end = parsedEnd && !Number.isNaN(parsedEnd.getTime()) ? parsedEnd : null;
        const timeZone = getSafeTimeZone(event?.timezone);
        const formatInEventTimeZone = (
            value: Date,
            options: Intl.DateTimeFormatOptions,
        ) => new Intl.DateTimeFormat('en-GB', { ...options, timeZone }).format(value);
        const dateOptions: Intl.DateTimeFormatOptions = {
            weekday: 'long',
            day: 'numeric',
            month: 'long',
            year: 'numeric',
        };
        const startDate = formatInEventTimeZone(start, dateOptions);
        const endDate = end ? formatInEventTimeZone(end, dateOptions) : '';
        const date = endDate && endDate !== startDate
            ? `${startDate} to ${endDate}`
            : startDate;
        const timeOptions: Intl.DateTimeFormatOptions = {
            hour: '2-digit',
            minute: '2-digit',
        };
        const time = formatInEventTimeZone(start, timeOptions);
        const endTime = end
            ? formatInEventTimeZone(end, timeOptions)
            : '';

        return { date, time, endTime };
    }, [startDatetime, endDatetime, event?.timezone]);
    const refundPolicyText = event?.refundPolicy?.trim() ?? '';
    const showAccessGate = Boolean(accessStatus) && Boolean(onAccessSubmit);
    const accessSubmitting = isLoading && showAccessGate;
    const accessTitle = accessStatus === 'denied' ? 'Access code incorrect' : 'Access code required';
    const accessDescription =
        accessStatus === 'denied'
            ? accessMessage || 'The access code you entered is not valid. Try again.'
            : accessMessage || 'Enter the access code to view this event.';

    // Loading state
    if (showAccessGate) {
        return (
            <div className={cn(isEmbedCheckout ? 'bg-transparent' : 'min-h-screen bg-muted/30', 'flex items-center justify-center px-4')}>
                <m.div
                    initial={{ opacity: 0, y: 20 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.4 }}
                    className="max-w-lg w-full rounded-3xl border bg-background p-8 text-center shadow-lg"
                >
                    <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-amber-100 text-amber-600">
                        <Lock className="h-6 w-6" />
                    </div>
                    <h1 className="mt-4 font-display text-2xl font-bold">{accessTitle}</h1>
                    <p className="mt-2 text-sm text-muted-foreground">{accessDescription}</p>
                    <form onSubmit={handleAccessSubmit} className="mt-6 space-y-3">
                        <div className="space-y-1.5 text-left">
                            <Label htmlFor="accessCode" className="text-xs uppercase tracking-wide text-muted-foreground">Access code</Label>
                            <Input
                                id="accessCode"
                                type="password"
                                value={accessCodeInput}
                                onChange={(event) => setAccessCodeInput(event.target.value)}
                                placeholder="Enter access code"
                                className={cn(
                                    'h-11',
                                    accessStatus === 'denied' ? 'border-destructive focus-visible:ring-destructive' : ''
                                )}
                            />
                        </div>
                        <Button
                            type="submit"
                            className="w-full gap-2"
                            disabled={!accessCodeInput.trim() || accessSubmitting}
                        >
                            {accessSubmitting ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                            Unlock event
                        </Button>
                    </form>
                    <p className="mt-4 text-xs text-muted-foreground">
                        Don&apos;t have the code? Contact the organiser for access.
                    </p>
                </m.div>
            </div>
        );
    }

    if (isLoading) {
        return (
            <div className="min-h-screen bg-muted/30 flex items-center justify-center">
                <div className="text-center">
                    <Loader2 className="h-8 w-8 animate-spin mx-auto text-primary" />
                    <p className="mt-2 text-muted-foreground">Loading event details...</p>
                </div>
            </div>
        );
    }

    // Error state
    if (error || !event) {
        return (
            <div className="min-h-screen bg-muted/30 flex items-center justify-center px-4">
                <m.div
                    initial={{ opacity: 0, y: 20 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.4 }}
                    className="max-w-2xl rounded-3xl border bg-background p-8 text-center shadow-lg"
                >
                    <AlertCircle className="h-12 w-12 mx-auto text-muted-foreground mb-4" />
                    <h1 className="mt-3 font-display text-3xl font-bold">
                        Event not found
                    </h1>
                    <p className="mt-3 text-muted-foreground">
                        {error || "This event doesn't exist or is no longer available."}
                    </p>
                    <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
                        <Button asChild>
                            <Link href="/events" prefetch={isPreview ? false : undefined}>Browse Events</Link>
                        </Button>
                        <Button variant="outline" asChild>
                            <Link href="/" prefetch={isPreview ? false : undefined}>Go Home</Link>
                        </Button>
                    </div>
                </m.div>
            </div>
        );
    }

    return (
        <div className={cn(isEmbedCheckout ? 'bg-transparent' : 'min-h-screen bg-muted/30', 'overflow-x-hidden')}>
            {!isEmbedCheckout && (
                <>
                    <ShareDialog
                        open={isShareOpen}
                        onOpenChange={setIsShareOpen}
                        title={event.title || 'Event'}
                        text={organizerName ? `Hosted by ${organizerName}` : undefined}
                    />
                    <Dialog
                        open={isContactDialogOpen}
                        onOpenChange={(open) => {
                            setIsContactDialogOpen(open);
                            if (!open && !isContactSubmitting) {
                                resetContactForm();
                            }
                        }}
                    >
                        <DialogContent className="sm:max-w-lg">
                            <DialogTitle>Contact organiser</DialogTitle>
                            <form className="space-y-4" onSubmit={handleContactOrganizerSubmit}>
                                <div className="space-y-2">
                                    <Label htmlFor="contact-organizer-name">Your name</Label>
                                    <Input
                                        id="contact-organizer-name"
                                        value={contactName}
                                        onChange={(inputEvent) => setContactName(inputEvent.target.value)}
                                        placeholder="Enter your name"
                                        maxLength={80}
                                        required
                                    />
                                </div>
                                <div className="space-y-2">
                                    <Label htmlFor="contact-organizer-email">Your email</Label>
                                    <Input
                                        id="contact-organizer-email"
                                        type="email"
                                        value={contactEmail}
                                        onChange={(inputEvent) => setContactEmail(inputEvent.target.value)}
                                        placeholder="you@example.com"
                                        maxLength={254}
                                        required
                                    />
                                </div>
                                <div className="space-y-2">
                                    <Label htmlFor="contact-organizer-message">Message</Label>
                                    <Textarea
                                        id="contact-organizer-message"
                                        value={contactMessage}
                                        onChange={(inputEvent) => setContactMessage(inputEvent.target.value)}
                                        placeholder="Write your message to the organiser"
                                        minLength={20}
                                        maxLength={2000}
                                        rows={6}
                                        required
                                    />
                                    <p className="text-xs text-muted-foreground">
                                        Replies will come from the organiser directly.
                                    </p>
                                </div>
                                <div className="hidden" aria-hidden="true">
                                    <Label htmlFor="contact-organizer-preferred-method">
                                        Preferred contact method
                                    </Label>
                                    <Input
                                        id="contact-organizer-preferred-method"
                                        value={contactTrap}
                                        onChange={(inputEvent) => setContactTrap(inputEvent.target.value)}
                                        tabIndex={-1}
                                        autoComplete="off"
                                    />
                                </div>
                                {contactError ? (
                                    <p className="text-sm text-destructive">{contactError}</p>
                                ) : null}
                                <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                                    <Button
                                        type="button"
                                        variant="outline"
                                        onClick={() => {
                                            setIsContactDialogOpen(false);
                                            resetContactForm();
                                        }}
                                        disabled={isContactSubmitting}
                                    >
                                        Cancel
                                    </Button>
                                    <Button
                                        type="submit"
                                        disabled={isContactSubmitting || !canSubmitContactForm}
                                    >
                                        {isContactSubmitting ? (
                                            <>
                                                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                                                Sending...
                                            </>
                                        ) : (
                                            'Send message'
                                        )}
                                    </Button>
                                </div>
                            </form>
                        </DialogContent>
                    </Dialog>
                    {event.bannerImageUrl && (
                        <Dialog
                            open={isPosterViewerOpen}
                            onOpenChange={setIsPosterViewerOpen}
                        >
                            <DialogContent
                                showCloseButton={false}
                                className="!top-0 !left-0 !translate-x-0 !translate-y-0 h-[100dvh] max-h-[100dvh] w-screen max-w-screen rounded-none border-0 bg-black/95 p-0 gap-0 overflow-auto"
                            >
                                <DialogTitle className="sr-only">Event poster</DialogTitle>
                                <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon"
                                    onClick={() => setIsPosterViewerOpen(false)}
                                    className="absolute right-3 top-[max(env(safe-area-inset-top),0.75rem)] z-30 h-10 w-10 rounded-full border border-[var(--brand-cyan)]/60 bg-black/70 text-[var(--brand-cyan)] hover:bg-black/85 hover:text-[var(--brand-cyan)]"
                                    aria-label="Close poster viewer"
                                >
                                    <X className="h-5 w-5" />
                                </Button>
                                <div className="flex min-h-full min-w-full items-center justify-center p-4 sm:p-6">
                                    <div className="relative h-[calc(100dvh-2rem)] w-[min(100vw-2rem,900px)]">
                                        <Image
                                            src={event.bannerImageUrl}
                                            unoptimized
                                            alt={event.title || 'Event poster'}
                                            fill
                                            className="rounded-lg object-contain"
                                        />
                                    </div>
                                </div>
                            </DialogContent>
                        </Dialog>
                    )}
                    {/* Hero Section - Poster with Blurred Background */}
                    <div className="relative">
                        {/* Blurred Background Layer */}
                        <div className="relative h-[460px] sm:h-[500px] md:h-[520px] overflow-hidden">
                            {event.bannerImageUrl ? (
                                <>
                                    {/* Blurred, zoomed background */}
                                    <div className="absolute inset-0 scale-110">
                                        <Image
                                            src={event.bannerImageUrl}
                                            unoptimized
                                            alt=""
                                            fill
                                            className="object-cover blur-xl"
                                            loading="eager"
                                            fetchPriority="high"
                                        />
                                    </div>
                                    {/* Dark overlay for better contrast */}
                                    <div className="absolute inset-0 bg-black/50" />
                                </>
                            ) : (
                                /* Solid gradient fallback when no image */
                                <div className="absolute inset-0 bg-gradient-to-br from-slate-900 via-slate-800 to-slate-900" />
                            )}

                            {/* Centered Sharp Poster */}
                            <div className="absolute inset-0 flex items-center justify-center px-4">
                                <div
                                    className={cn(styles.posterEnter, "relative w-full max-w-[280px] sm:max-w-[320px] md:max-w-[360px] aspect-[4/5] rounded-2xl overflow-hidden shadow-2xl ring-1 ring-white/10")}
                                >
                                    {event.bannerImageUrl ? (
                                        <button
                                            type="button"
                                            onClick={() => setIsPosterViewerOpen(true)}
                                            className="group relative block h-full w-full"
                                            aria-label="Open event poster in fullscreen"
                                        >
                                            <Image
                                                src={event.bannerImageUrl}
                                                unoptimized
                                                alt={event.title || 'Event'}
                                                fill
                                                className="object-cover"
                                                loading="eager"
                                                fetchPriority="high"
                                            />
                                        </button>
                                    ) : (
                                        <div className="absolute inset-0 flex items-center justify-center bg-gradient-to-br from-primary/30 to-primary/10">
                                            <Calendar className="h-16 w-16 text-white/40" />
                                        </div>
                                    )}
                                </div>
                            </div>

                            {/* Back Button */}
                            <div className="absolute top-4 left-4 z-10">
                                <Button variant="secondary" size="sm" asChild className="backdrop-blur-sm bg-black/30 border-white/10 text-white hover:bg-black/50">
                                    <Link href="/events" prefetch={isPreview ? false : undefined}>
                                        <ArrowLeft className="h-4 w-4 mr-2" />
                                        Back to Events
                                    </Link>
                                </Button>
                            </div>

                            {/* Action Buttons */}
                            <div className="absolute top-4 right-4 flex gap-2 z-10">
                                <FavoriteButton eventId={event.id} size="sm" />
                                <Button
                                    variant="secondary"
                                    size="icon"
                                    className="backdrop-blur-sm bg-black/30 border-white/10 text-white hover:bg-black/50"
                                    onClick={() => setIsShareOpen(true)}
                                    aria-label="Share event"
                                >
                                    <Share2 className="h-4 w-4" />
                                </Button>
                            </div>
                        </div>
                    </div>
                </>
            )}

            {/* Content */}
            <div className={cn('container', isEmbedCheckout ? 'py-4 !px-3' : 'py-8')}>
                <div className={cn('grid gap-8', isEmbedCheckout ? 'grid-cols-1' : 'lg:grid-cols-3')}>
                    {/* Main Content */}
                    {!isEmbedCheckout && (
                        <div className="lg:col-span-2 min-w-0 space-y-8">
                            {/* Title */}
                            <div className={styles.enter}>
                                <h1 className="font-display text-3xl sm:text-4xl font-bold break-words">
                                    {event.title || 'Untitled Event'}
                                </h1>
                            </div>

                            {/* Organizer Card - Prominent Design */}
                            {organizerName && (
                                <div className={cn(styles.enter, styles.delay50, "space-y-3")}>
                                    <Link href={`/organizers/${event.organizerId}`} prefetch={isPreview ? false : undefined}>
                                        <Card className="group hover:border-primary/50 transition-all duration-300 hover:shadow-lg cursor-pointer bg-gradient-to-br from-primary/5 to-transparent">
                                            <CardContent className="p-4">
                                                <div className="flex items-center gap-4">
                                                    {/* Organizer Avatar */}
                                                    <div
                                                        className={cn(
                                                            "relative h-14 w-14 rounded-full flex items-center justify-center text-white font-bold text-xl shadow-md group-hover:scale-110 transition-transform duration-300 overflow-hidden",
                                                            organizerAvatar ? "bg-transparent" : "bg-gradient-to-br from-primary to-primary/60"
                                                        )}
                                                    >
                                                        {organizerAvatar ? (
                                                            <Image
                                                                src={organizerAvatar}
                                                                alt={organizerName}
                                                                fill
                                                                className="object-cover"
                                                            />
                                                        ) : (
                                                            <span>{organizerName.charAt(0).toUpperCase()}</span>
                                                        )}
                                                    </div>

                                                    <div className="flex-1 min-w-0">
                                                        <p className="text-xs text-muted-foreground uppercase tracking-wide mb-1">
                                                            Event Organiser
                                                        </p>
                                                        <p className="font-semibold text-lg leading-snug break-words group-hover:text-primary transition-colors">
                                                            {organizerName}
                                                        </p>
                                                        <p className="text-xs text-muted-foreground group-hover:underline">
                                                            View organiser profile →
                                                        </p>
                                                    </div>
                                                </div>
                                            </CardContent>
                                        </Card>
                                    </Link>

                                    {canContactOrganizer ? (
                                        <div className="rounded-2xl border border-primary/10 bg-primary/5 p-4">
                                            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                                                <div className="min-w-0">
                                                    <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Contact organiser</p>
                                                    <p className="mt-1 text-sm text-muted-foreground">
                                                        Questions about this event? Send a message to the organiser.
                                                    </p>
                                                </div>
                                                <Button
                                                    className="shrink-0"
                                                    onClick={() => setIsContactDialogOpen(true)}
                                                >
                                                    <Mail className="mr-2 h-4 w-4" />
                                                    Contact organiser
                                                </Button>
                                            </div>
                                        </div>
                                    ) : null}
                                </div>
                            )}

                            {/* Date, Time, Location Info */}
                            <div className={cn(styles.enter, styles.delay100, "flex flex-wrap gap-4")}>
                                <div className="flex min-w-0 items-center gap-2 text-muted-foreground">
                                    <Calendar className="h-5 w-5 text-primary" />
                                    <span className="break-words">{eventDateTime.date}</span>
                                </div>
                                {eventDateTime.time && (
                                    <div className="flex min-w-0 items-center gap-2 text-muted-foreground">
                                        <Clock className="h-5 w-5 text-primary" />
                                        <span className="break-words">
                                            {eventDateTime.time}
                                            {eventDateTime.endTime && ` - ${eventDateTime.endTime}`}
                                        </span>
                                    </div>
                                )}
                                <div className="flex min-w-0 items-center gap-2 text-muted-foreground">
                                    {event.locationType === 'online' ? (
                                        <>
                                            <Globe className="h-5 w-5 text-primary" />
                                            <span className="break-words">Online Event</span>
                                        </>
                                    ) : (
                                        <>
                                            <MapPin className="h-5 w-5 text-primary" />
                                            <span className="break-words">
                                                {event.venue && `${event.venue}, `}
                                                {event.city || 'Location TBD'}
                                            </span>
                                        </>
                                    )}
                                </div>
                                {event.startDatetime && (
                                    <div className="basis-full sm:basis-auto sm:ml-auto sm:pr-4">
                                        <AddToCalendarButton
                                            event={{
                                                title: event.title || 'Event',
                                                description: event.description,
                                                start: event.startDatetime,
                                                end: event.endDatetime,
                                                timezone: event.timezone,
                                                location:
                                                    event.locationType === 'online'
                                                        ? event.onlineUrl || 'Online'
                                                        : [event.venue, event.address, event.city, event.country]
                                                              .filter(Boolean)
                                                              .join(', ') || undefined,
                                                url: absoluteUrl(`/events/${event.slug || event.id}`),
                                            }}
                                        />
                                    </div>
                                )}
                            </div>

                            <Separator />

                            {/* Description */}
                            <div className={cn(styles.enter, styles.delay200)}>
                                <h2 className="text-xl font-semibold mb-4">About this event</h2>
                                {event.description ? (
                                    <div className="prose prose-neutral dark:prose-invert max-w-none">
                                        <p className="text-muted-foreground whitespace-pre-wrap">
                                            {event.description}
                                        </p>
                                    </div>
                                ) : (
                                    <p className="text-muted-foreground italic">
                                        No description available for this event.
                                    </p>
                                )}
                            </div>



                            {/* Location Details */}
                            {event.locationType !== 'online' && (event.venue || event.address) && (
                                <div className={cn(styles.enter, styles.delay300)}>
                                    <h2 className="text-xl font-semibold mb-4">Location</h2>
                                    <Card>
                                        <CardContent className="pt-6 space-y-4">
                                            <div className="flex items-start gap-4">
                                                <MapPin className="h-6 w-6 text-primary shrink-0 mt-1" />
                                                <div className="flex-1 min-w-0">
                                                    {event.venue && (
                                                        <p className="font-medium break-words">{event.venue}</p>
                                                    )}
                                                    {event.address && (
                                                        <p className="text-muted-foreground break-words">{event.address}</p>
                                                    )}
                                                    {event.city && (
                                                        <p className="text-muted-foreground break-words">
                                                            {event.city}{event.country && `, ${event.country}`}
                                                        </p>
                                                    )}
                                                </div>
                                            </div>

                                            {/* Interactive Map (if coordinates available) */}
                                            {hasCoordinatePair(event) ? (
                                                <div className="space-y-2">
                                                    <LazyEventLocationMap
                                                        lat={event.latitude}
                                                        lon={event.longitude}
                                                        venueName={event.venue || undefined}
                                                        address={event.address || undefined}
                                                    />
                                                </div>
                                            ) : null}

                                            {/* Get Directions Button */}
                                            <Button
                                                variant="outline"
                                                className="w-full"
                                                asChild
                                            >
                                                <a
                                                    href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
                                                        [event.venue, event.address, event.city, event.country]
                                                            .filter(Boolean)
                                                            .join(', ')
                                                    )}`}
                                                    target="_blank"
                                                    rel="noopener noreferrer"
                                                >
                                                    <Navigation className="h-4 w-4 mr-2" />
                                                    Get Directions
                                                </a>
                                            </Button>
                                        </CardContent>
                                    </Card>
                                </div>
                            )}

                            {/* Refund Policy - Subtle Footer */}
                            {refundPolicyText && (
                                <div className={cn(styles.fadeEnter, styles.delay400, "pt-8 mt-8 border-t border-border/40")}>
                                    <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2">Refund Policy</p>
                                    <p className="text-sm text-muted-foreground/80 leading-relaxed max-w-prose whitespace-pre-wrap">
                                        {refundPolicyText}
                                    </p>
                                </div>
                            )}
                        </div>
                    )}

                    {/* Sidebar - Tickets */}
                    <div className={cn(isEmbedCheckout ? 'w-full' : 'lg:col-span-1', 'min-w-0')}>
                        {isEmbedCheckout && embedShowDetails && (
                            <div className="mb-4 space-y-2">
                                <h1 className="text-2xl font-bold">{event.title || 'Untitled Event'}</h1>
                                <div className="flex flex-wrap gap-3 text-xs text-muted-foreground">
                                    {eventDateTime.date && (
                                        <span className="flex items-center gap-1">
                                            <Calendar className="h-3.5 w-3.5 text-primary" />
                                            {eventDateTime.date}
                                        </span>
                                    )}
                                    {eventDateTime.time && (
                                        <span className="flex items-center gap-1">
                                            <Clock className="h-3.5 w-3.5 text-primary" />
                                            {eventDateTime.time}
                                            {eventDateTime.endTime ? ` - ${eventDateTime.endTime}` : ''}
                                        </span>
                                    )}
                                    <span className="flex items-center gap-1">
                                        {event.locationType === 'online' ? (
                                            <Globe className="h-3.5 w-3.5 text-primary" />
                                        ) : (
                                            <MapPin className="h-3.5 w-3.5 text-primary" />
                                        )}
                                        {event.locationType === 'online'
                                            ? 'Online Event'
                                            : [event.venue, event.city].filter(Boolean).join(', ') || 'Location TBD'}
                                    </span>
                                </div>
                            </div>
                        )}
                        <div className={cn(!isEmbedCheckout && [styles.enter, styles.delay200, 'lg:sticky lg:top-8'])}>
                            <Card className={cn("overflow-hidden", isEmbedCheckout && "gap-0 py-0", isEmbedCheckout && embedMinimal && "border-0 shadow-none bg-transparent")}>
                                {(!isEmbedCheckout || !embedShowDetails) && <CardHeader className={isEmbedCheckout ? "pt-4" : undefined}>
                                    <CardTitle className="flex items-center gap-2">
                                        <Ticket className="h-5 w-5" />
                                        Tickets
                                    </CardTitle>
                                </CardHeader>}
                                <CardContent className={cn("pt-6 space-y-4", isEmbedCheckout && "!px-3 py-4")}>
                                    {!hasRegularTickets && !hasDonationOption ? (
                                        <p className="text-muted-foreground text-center py-4">
                                            No tickets available yet.
                                        </p>
                                    ) : (
                                        <>
                                            {regularTickets.map((ticket) => {
                                                const ticketSoldOut = soldOutStateByTicketId.get(ticket.id)?.isSoldOut ?? false;
                                                return (
                                                    <TicketCard
                                                        key={ticket.id}
                                                        ticket={ticket}
                                                        renderTime={renderTime}
                                                        quantity={ticketQuantities[ticket.id] || 0}
                                                        onQuantityChange={(qty) => handleQuantityChange(ticket.id, qty)}
                                                        organizerFeeNote={organizerFeeNotes.get(ticket.id)}
                                                        soldOut={ticketSoldOut}
                                                        soldOutReason={soldOutStateByTicketId.get(ticket.id)?.soldOutReason ?? null}
                                                        waitlistSlot={
                                                            showInlineWaitlist &&
                                                                ticketSoldOut &&
                                                                ticket.waitlistEnabled !== false &&
                                                                event?.slug ? (
                                                                <InlineTicketWaitlist
                                                                    slug={event.slug}
                                                                    ticketId={ticket.id}
                                                                    accessCode={accessCode}
                                                                />
                                                            ) : undefined
                                                        }
                                                    />
                                                );
                                            })}

                                            {/* Unlocked Hidden Tickets */}
                                            {regularUnlockedTickets.length > 0 && (
                                                <div className="pt-4 mt-4 border-t border-dashed relative">
                                                    <div className="absolute top-0 left-1/2 -translate-x-1/2 -translate-y-1/2 bg-background px-2 text-xs font-medium text-amber-600 flex items-center gap-1">
                                                        Unlocked Tickets
                                                    </div>
                                                    <div className="space-y-4 pt-2">
                                                        {regularUnlockedTickets.map((ticket) => (
                                                            <div key={ticket.id} className="relative">
                                                                <div className="absolute -left-1 top-4 w-1 h-8 bg-amber-500 rounded-r-full" />
                                                                <TicketCard
                                                                    ticket={ticket}
                                                                    renderTime={renderTime}
                                                                    quantity={ticketQuantities[ticket.id] || 0}
                                                                    onQuantityChange={(qty) => handleQuantityChange(ticket.id, qty)}
                                                                    organizerFeeNote={organizerFeeNotes.get(ticket.id)}
                                                                    soldOut={soldOutStateByTicketId.get(ticket.id)?.isSoldOut ?? false}
                                                                    soldOutReason={soldOutStateByTicketId.get(ticket.id)?.soldOutReason ?? null}
                                                                />
                                                            </div>
                                                        ))}
                                                    </div>
                                                </div>
                                            )}

                                            {hasDonationOption && donationTicket && (
                                                <div className="pt-4 mt-4 border-t border-dashed relative">
                                                    <div className="absolute top-0 left-1/2 -translate-x-1/2 -translate-y-1/2 bg-background px-2 text-xs font-medium text-emerald-600">
                                                        Donation
                                                    </div>
                                                    <div className="pt-2">
                                                        {!isDonationActive ? (
                                                            <Button
                                                                variant="outline"
                                                                size="sm"
                                                                onClick={handleAddDonation}
                                                            >
                                                                Add donation
                                                            </Button>
                                                        ) : (
                                                            <DonationCard
                                                                ticket={donationTicket}
                                                                amount={donationAmount}
                                                                maxAmount={maxDonationAmount}
                                                                currencySymbol={currencySymbol}
                                                                onAmountChange={handleDonationChange}
                                                                onRemove={handleRemoveDonation}
                                                            />
                                                        )}
                                                    </div>
                                                </div>
                                            )}
                                        </>
                                    )}

                                    {showStandaloneWaitlist && (
                                        <form
                                            onSubmit={handleWaitlistSubmit}
                                            className="relative overflow-hidden rounded-xl border border-amber-200 bg-amber-50 p-4 shadow-[0_14px_36px_rgba(245,158,11,0.16)]"
                                        >
                                            <input
                                                type="text"
                                                name="preferredContactMethod"
                                                value={waitlistTrap}
                                                onChange={(e) => setWaitlistTrap(e.target.value)}
                                                tabIndex={-1}
                                                autoComplete="off"
                                                className="hidden"
                                            />
                                            <AnimatePresence mode="wait">
                                                {waitlistMessage ? (
                                                    <m.div
                                                        key="waitlist-success"
                                                        initial={{ opacity: 0, scale: 0.96 }}
                                                        animate={{ opacity: 1, scale: 1 }}
                                                        exit={{ opacity: 0, scale: 0.98 }}
                                                        transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
                                                        className="flex min-h-44 flex-col items-center justify-center px-3 py-6 text-center"
                                                    >
                                                        <m.span
                                                            initial={{ scale: 0.6, rotate: -8 }}
                                                            animate={{ scale: 1, rotate: 0 }}
                                                            transition={{ delay: 0.06, type: 'spring', stiffness: 260, damping: 18 }}
                                                            className="mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-emerald-500 text-white shadow-[0_14px_30px_rgba(16,185,129,0.28)]"
                                                        >
                                                            <Check className="h-7 w-7" />
                                                        </m.span>
                                                        <p className="text-base font-semibold text-amber-950">You are on the waitlist</p>
                                                        <p className="mt-1 max-w-sm text-sm leading-5 text-amber-900/80">
                                                            We will email you if tickets become available.
                                                        </p>
                                                    </m.div>
                                                ) : (
                                                    <m.div
                                                        key="waitlist-form"
                                                        initial={{ opacity: 0 }}
                                                        animate={{ opacity: 1 }}
                                                        exit={{ opacity: 0 }}
                                                        transition={{ duration: 0.16 }}
                                                    >
                                                        <div className="mb-3 flex items-start gap-3">
                                                            <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-amber-200 text-amber-900">
                                                                <Mail className="h-4 w-4" />
                                                            </span>
                                                            <div className="min-w-0 space-y-1">
                                                                <Label className="text-base font-semibold text-amber-950">Join waitlist</Label>
                                                                <p className="text-sm leading-5 text-amber-900/80">
                                                                    Be first to know when a sold-out ticket opens up.
                                                                </p>
                                                            </div>
                                                        </div>
                                                        <Select
                                                            value={waitlistTicketTypeId}
                                                            onValueChange={setWaitlistTicketTypeId}
                                                        >
                                                            <SelectTrigger className="border-amber-200 bg-white/85 shadow-sm focus:ring-amber-400">
                                                                <SelectValue placeholder="Select ticket type" />
                                                            </SelectTrigger>
                                                            <SelectContent>
                                                                {waitlistTickets.map((ticket) => (
                                                                    <SelectItem key={ticket.id} value={ticket.id}>
                                                                        {ticket.name}
                                                                    </SelectItem>
                                                                ))}
                                                            </SelectContent>
                                                        </Select>
                                                        <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                                                            <Input
                                                                type="email"
                                                                value={waitlistEmail}
                                                                onChange={(e) => setWaitlistEmail(e.target.value)}
                                                                placeholder="Email address"
                                                                required
                                                                maxLength={254}
                                                                className="border-amber-200 bg-white/90 focus-visible:ring-amber-400"
                                                            />
                                                            <Button
                                                                type="submit"
                                                                disabled={isWaitlistSubmitting || !waitlistEmail.trim()}
                                                                className="bg-amber-500 text-amber-950 shadow-sm hover:bg-amber-400 sm:w-auto"
                                                            >
                                                                {isWaitlistSubmitting ? (
                                                                    <Loader2 className="h-4 w-4 animate-spin" />
                                                                ) : (
                                                                    'Join'
                                                                )}
                                                            </Button>
                                                        </div>
                                                    </m.div>
                                                )}
                                            </AnimatePresence>
                                            {waitlistError && (
                                                <p className="text-xs font-medium text-destructive">{waitlistError}</p>
                                            )}
                                        </form>
                                    )}

                                    <Separator />

                                    {/* Promo Code Input */}
                                    <div className="space-y-2">
                                        <Label htmlFor="promoCodeInput" className="flex items-center gap-2 text-sm">
                                            <Tag className="h-4 w-4" />
                                            Promo Code
                                        </Label>
                                        <div className="flex gap-2">
                                            <Input
                                                id="promoCodeInput"
                                                type="text"
                                                placeholder="Enter code"
                                                value={promoCode}
                                                onChange={(e) => {
                                                    setPromoCode(e.target.value.toUpperCase());
                                                    if (appliedPromo) {
                                                        setAppliedPromo(null);
                                                        promoValidationSignatureRef.current = null;
                                                    }
                                                }}
                                                minLength={PROMO_CODE_MIN_LENGTH}
                                                maxLength={PROMO_CODE_MAX_LENGTH}
                                                disabled={isValidatingPromo || !!appliedPromo}
                                                className="flex-1"
                                            />
                                            {appliedPromo ? (
                                                <Button
                                                    variant="outline"
                                                    size="sm"
                                                    onClick={handleRemovePromo}
                                                >
                                                    Remove
                                                </Button>
                                            ) : (
                                                <Button
                                                    variant="outline"
                                                    size="sm"
                                                    onClick={handleApplyPromo}
                                                    disabled={!promoCode.trim() || isValidatingPromo}
                                                >
                                                    {isValidatingPromo ? (
                                                        <Loader2 className="h-4 w-4 animate-spin" />
                                                    ) : (
                                                        'Apply'
                                                    )}
                                                </Button>
                                            )}
                                        </div>
                                        {promoError && (
                                            <p className="text-xs text-red-600">{promoError}</p>
                                        )}
                                        {appliedPromo && (
                                            <p className={cn(
                                                'text-xs flex items-center gap-1',
                                                promoNoDiscountMessage ? 'text-amber-600' : 'text-green-600'
                                            )}>
                                                {promoNoDiscountMessage
                                                    ? 'Code valid for this event, but no discount applies to this selection'
                                                    : `${quoteDiscountAmount > 0
                                                        ? (appliedPromo.discountType === 'percentage'
                                                            ? `✓ Code applied: ${appliedPromo.discountValue}% off`
                                                            : `✓ Code applied: ${currencySymbol}${appliedPromo.discountValue} off`)
                                                        : unlockedTickets.length > 0
                                                            ? '✓ Code applied: hidden tickets unlocked'
                                                            : hasSelections
                                                                ? '✓ Code applied: updating discount...'
                                                                : appliedPromo.revealsHiddenTickets
                                                                    ? '✓ Code applied: hidden tickets will unlock if available'
                                                                    : appliedPromo.applicableTicketTypeIds?.length
                                                                        ? '✓ Code applied: will apply to eligible tickets in your basket'
                                                                        : '✓ Code applied: will apply to tickets in your basket'}`}
                                            </p>
                                        )}
                                    </div>

                                    {hasSelections && (
                                        <div className="space-y-2 bg-primary/5 p-3 rounded-lg">
                                            {totalTickets > 0 && (
                                                <div className="flex justify-between text-sm">
                                                    <span>{totalTickets} ticket{totalTickets > 1 ? 's' : ''}</span>
                                                    <span>{currencySymbol}{ticketSubtotal.toFixed(2)}</span>
                                                </div>
                                            )}
                                            {donationSubtotal > 0 && (
                                                <div className="flex justify-between text-sm">
                                                    <span>Donation</span>
                                                    <span>{currencySymbol}{donationSubtotal.toFixed(2)}</span>
                                                </div>
                                            )}
                                            {appliedPromo && quoteDiscountAmount > 0 && (
                                                <div className="flex justify-between text-sm text-green-600">
                                                    <span>Discount ({appliedPromo.code})</span>
                                                    <span>-{currencySymbol}{quoteDiscountAmount.toFixed(2)}</span>
                                                </div>
                                            )}
                                            {hasQuote ? (
                                                <>
                                                    {organizerFeeAmount > 0 && (
                                                        <div className="flex justify-between text-sm text-muted-foreground">
                                                            <span>{hasOrganizerFeeOverride ? 'Organiser fee (custom)' : 'Organiser fee'}</span>
                                                            <span>{currencySymbol}{organizerFeeAmount.toFixed(2)}</span>
                                                        </div>
                                                    )}
                                                    {platformFeeAmount > 0 && (
                                                        <div className="flex justify-between text-sm text-muted-foreground">
                                                            <span>Platform fee</span>
                                                            <span>{currencySymbol}{platformFeeAmount.toFixed(2)}</span>
                                                        </div>
                                                    )}
                                                    {hasProcessingFeeRow && (
                                                        <div className="flex items-start justify-between gap-3 text-sm text-muted-foreground">
                                                            <span className="min-w-0">{processingFeeLabel}</span>
                                                            <span className="shrink-0 text-right whitespace-nowrap">{processingFeeDisplay}</span>
                                                        </div>
                                                    )}
                                                    <Separator />
                                                    <div className="flex justify-between font-semibold">
                                                        <span>Total</span>
                                                        <span>{currencySymbol}{grandTotal.toFixed(2)}</span>
                                                    </div>
                                                    {quoteFresh && discountedSubtotal > 0 && platformFeeAmount === 0 && organizerFeeAmount === 0 && processingFeeAmount === 0 && (
                                                        <p className="text-xs text-muted-foreground text-center">
                                                            No additional fees! 🎉
                                                        </p>
                                                    )}
                                                    {quoteFresh && discountedSubtotal > 0 && platformFeeAmount === 0 && organizerFeeAmount === 0 && processingFeeAmount > 0 && processingFeeVatAmount === 0 && (
                                                        <p className="text-xs text-muted-foreground text-center">
                                                            Processing fee applies.
                                                        </p>
                                                    )}
                                                    {quoteFresh && discountedSubtotal > 0 && platformFeeAmount === 0 && organizerFeeAmount > 0 && processingFeeAmount > 0 && processingFeeVatAmount === 0 && (
                                                        <p className="text-xs text-muted-foreground text-center">
                                                            Organiser fee and processing fee apply.
                                                        </p>
                                                    )}
                                                    {creditSplitNote && (
                                                        <p className="text-xs text-muted-foreground text-center">
                                                            {creditSplitNote}
                                                        </p>
                                                    )}
                                                </>
                                            ) : (
                                                <>
                                                    <Separator />
                                                    <div className="flex justify-between font-semibold text-muted-foreground">
                                                        <span>Total</span>
                                                        <span>{quoteStatusLabel}</span>
                                                    </div>
                                                    {quoteStatusMessage && (
                                                        <p className="text-xs text-muted-foreground text-center">
                                                            {quoteStatusMessage}
                                                        </p>
                                                    )}
                                                </>
                                            )}
                                        </div>
                                    )}

                                    <Button
                                        type="button"
                                        className={isEmbedCheckout && isPreview ? 'w-full disabled:opacity-100' : 'w-full'}
                                        size="lg"
                                        disabled={(isEmbedCheckout && isPreview) || (!hasRegularTickets && !hasDonationOption) || !hasSelections}
                                        onClick={handleOpenCheckout}
                                    >
                                        <ShoppingCart className="h-4 w-4 mr-2" />
                                        {!hasRegularTickets && !hasDonationOption
                                            ? 'No Tickets Available'
                                            : !hasSelections
                                                ? hasDonationOption && !hasRegularTickets
                                                    ? 'Add Donation'
                                                    : 'Select Tickets'
                                                : 'Proceed to Checkout'
                                        }
                                    </Button>


                                </CardContent>
                            </Card>

                            {!isEmbedCheckout && !isPreview && <MyDeenPromo className="mt-8" />}
                        </div>
                    </div>
                </div>
            </div>

            {/* Checkout Dialog - Multi-step wizard with softer styling */}
            <Dialog open={isCheckoutOpen} onOpenChange={setIsCheckoutOpen}>
                <DialogContent
                    showCloseButton={false}
                    className="w-[calc(100vw-2rem)] sm:w-[95vw] sm:max-w-[850px] p-0 overflow-hidden border-0 bg-transparent shadow-none gap-0 max-h-[calc(100dvh-2rem)] !top-1/2 !translate-y-[-50%]"
                    onOpenAutoFocus={(e) => e.preventDefault()}
                >
                    <div className="relative bg-card flex min-h-0 max-h-[calc(100dvh-2rem)] flex-col overflow-hidden rounded-2xl border border-primary/10 shadow-2xl md:min-h-[540px] md:max-h-[85vh] md:flex-row md:rounded-3xl">
                        <button
                            type="button"
                            aria-label="Close checkout"
                            onClick={() => setIsCheckoutOpen(false)}
                            className="absolute top-2 right-2 z-30 inline-flex h-11 w-11 items-center justify-center rounded-full bg-white/90 text-muted-foreground shadow-sm ring-1 ring-black/5 transition-colors hover:text-foreground active:scale-[0.98] md:top-3 md:right-3"
                        >
                            <X className="h-5 w-5" />
                        </button>

                        {/* LEFT PANEL: Brand & Order Summary */}
                        <div className="w-full max-h-[38dvh] min-w-0 md:max-h-none md:w-[340px] bg-primary/5 border-b md:border-b-0 md:border-r border-border/50 p-3.5 md:p-6 flex flex-col relative overflow-hidden group shrink-0 md:shrink">
                            {/* Decorative background accent */}
                            <div className="absolute top-0 right-0 w-64 h-64 bg-primary/10 rounded-full blur-3xl -mr-32 -mt-32 pointer-events-none transition-opacity duration-700 group-hover:opacity-70" />
                            <div className="absolute bottom-0 left-0 w-48 h-48 bg-primary/5 rounded-full blur-3xl -ml-24 -mb-24 pointer-events-none" />

                            {/* Header */}
                            <div className="mb-4 md:mb-6 relative z-10">
                                <Link href="/" prefetch={isPreview ? false : undefined} className="inline-block relative h-7 w-24 md:h-8 mb-3 md:mb-4 opacity-90 hover:opacity-100 transition-opacity">
                                    <Image
                                        src="/logos/HTlogocr.png"
                                        alt="Halal Ticketin"
                                        fill
                                        className="object-contain object-left"
                                    />
                                </Link>
                                <h3 className="text-lg md:text-xl font-display font-bold text-foreground leading-tight">
                                    Order Summary
                                </h3>
                                {(event?.title) && (
                                    <p className="text-xs md:text-sm text-muted-foreground mt-1 line-clamp-1">{event.title}</p>
                                )}
                            </div>

                            {/* Items List */}
                            <div className="flex-1 overflow-y-auto pr-1 md:pr-2 space-y-2.5 md:space-y-3 relative z-10 custom-scrollbar">
                                {cartItems.filter(item => item.ticket.type !== 'donation').map(item => {
                                    const isDonation = item.ticket.type === 'donation';
                                    const feeDetail = !isDonation ? organizerFeeDetails.get(item.ticket.id) : undefined;
                                    const feeNote = feeDetail
                                        ? `Organiser fee: ${formatCurrency(feeDetail.feePerTicket, currencyCode)} per ticket` +
                                        (feeDetail.creditQuantity < feeDetail.quantity
                                            ? ` (applies to ${feeDetail.creditQuantity} of ${feeDetail.quantity})`
                                            : '')
                                        : null;
                                    return (
                                        <div key={item.ticket.id} className="flex justify-between items-start text-sm group/item">
                                            <div className="flex flex-col">
                                                <span className="font-medium text-foreground">{item.ticket.name}</span>
                                                <span className="text-xs text-muted-foreground">
                                                    {isDonation ? 'Donation' : `Qty: ${item.quantity}`}
                                                </span>
                                                {feeNote ? (
                                                    <span className="text-xs text-muted-foreground">{feeNote}</span>
                                                ) : null}
                                            </div>
                                            <span className="font-semibold text-foreground">{currencySymbol}{item.subtotal.toFixed(2)}</span>
                                        </div>
                                    );
                                })}
                                {shouldShowDonationInCheckoutSummary && donationTicket && (
                                    <div className="flex justify-between items-start text-sm">
                                        <div className="flex flex-col">
                                            <span className="font-medium text-foreground">{donationTicket.name}</span>
                                            <span className="text-xs text-muted-foreground">Optional donation</span>
                                        </div>
                                        <span className="font-semibold text-foreground">{currencySymbol}{donationSubtotal.toFixed(2)}</span>
                                    </div>
                                )}

                                {/* Fees & Discounts */}
                                <Separator className="my-3 bg-primary/10" />

                                {(totalTickets > 0 || donationSubtotal > 0) && (
                                    <div className="space-y-2">
                                        {totalTickets > 0 && (
                                            <div className="flex justify-between items-center text-sm text-muted-foreground">
                                                <span>{totalTickets} ticket{totalTickets > 1 ? 's' : ''}</span>
                                                <span>{currencySymbol}{ticketSubtotal.toFixed(2)}</span>
                                            </div>
                                        )}
                                        {donationSubtotal > 0 && (
                                            <div className="flex justify-between items-center text-sm text-muted-foreground">
                                                <span>Donation</span>
                                                <span>{currencySymbol}{donationSubtotal.toFixed(2)}</span>
                                            </div>
                                        )}
                                    </div>
                                )}

                                {hasQuote ? (
                                    <>
                                        {organizerFeeAmount > 0 && (
                                            <div className="flex justify-between items-center text-sm text-muted-foreground">
                                                <span>{hasOrganizerFeeOverride ? 'Organiser fee (custom)' : 'Organiser fee'}</span>
                                                <span>{currencySymbol}{organizerFeeAmount.toFixed(2)}</span>
                                            </div>
                                        )}
                                        {platformFeeAmount > 0 && (
                                            <div className="flex justify-between items-center text-sm text-muted-foreground">
                                                <span>Platform fee</span>
                                                <span>{currencySymbol}{platformFeeAmount.toFixed(2)}</span>
                                            </div>
                                        )}
                                        {hasProcessingFeeRow && (
                                            <div className="flex items-start justify-between gap-3 text-sm text-muted-foreground">
                                                <span className="min-w-0">{processingFeeLabel}</span>
                                                <span className="shrink-0 text-right whitespace-nowrap">{processingFeeDisplay}</span>
                                            </div>
                                        )}
                                    </>
                                ) : (
                                    <div className="flex justify-between items-center text-sm text-muted-foreground">
                                        <span>Total</span>
                                        <span>{quoteStatusLabel}</span>
                                    </div>
                                )}

                                {appliedPromo && quoteDiscountAmount > 0 && (
                                    <div className="flex justify-between items-center text-sm text-emerald-600 font-medium my-1">
                                        <span className="flex items-center gap-1"><Tag className="w-3 h-3" /> {appliedPromo.code}</span>
                                        <span>−{currencySymbol}{quoteDiscountAmount.toFixed(2)}</span>
                                    </div>
                                )}
                                {creditSplitNote && (
                                    <p className="text-xs text-muted-foreground">
                                        {creditSplitNote}
                                    </p>
                                )}
                            </div>

                            {/* Total Footer */}
                            <div className="mt-3 md:mt-6 pt-2.5 md:pt-4 border-t border-primary/10 relative z-10">
                                <div className="flex justify-between items-center md:items-end">
                                    <span className="text-[11px] md:text-sm font-medium text-muted-foreground uppercase tracking-wider">Total</span>
                                    <span
                                        className={cn(
                                            'text-xl md:text-3xl font-bold text-primary',
                                            !hasQuote && 'text-sm md:text-base text-muted-foreground font-medium'
                                        )}
                                    >
                                        {quoteTotalLabel}
                                    </span>
                                </div>
                                {quoteStatusMessage && (
                                    <p className="mt-2 text-xs text-muted-foreground">
                                        {quoteStatusMessage}
                                    </p>
                                )}
                            </div>
                        </div>

                        {/* RIGHT PANEL: Wizard Form */}
                        <div className="flex-1 min-w-0 flex flex-col bg-card relative min-h-0 overflow-hidden">
                            {/* Wizard Header */}
                            <div className="px-4 pt-4 pb-1.5 md:px-8 md:pt-6 md:pb-2">
                                {/* Step Indicators */}
                                <div className="flex items-center justify-between mb-4 md:mb-6">
                                    {checkoutPresentation.stepLabels.map((label, idx) => {
                                        // Logic to map current detailed step to these 3 high level buckets
                                        // Information: Buyer & Ticket steps
                                        // Payment/Review: Confirm step, based on the fresh quote
                                        // Complete: (Future)

                                        const isActive =
                                            idx === 0 ? stepType !== 'confirm'
                                                : idx === 1 ? stepType === 'confirm'
                                                    : false;

                                        const isCompleted =
                                            idx === 0 ? stepType === 'confirm'
                                                : false;

                                        return (
                                            <div key={label} className="flex flex-col items-center gap-1.5 md:gap-2 relative z-10 flex-1">
                                                <div className={cn(
                                                    "w-7 h-7 md:w-8 md:h-8 rounded-full flex items-center justify-center text-[11px] md:text-xs font-bold transition-all duration-300 border-2",
                                                    (isActive || isCompleted)
                                                        ? "bg-primary border-primary text-primary-foreground"
                                                        : "bg-transparent border-muted-foreground/30 text-muted-foreground"
                                                )}>
                                                    {isCompleted ? <Check className="w-4 h-4" /> : idx + 1}
                                                </div>
                                                <span className={cn(
                                                    "text-[11px] md:text-xs font-medium transition-colors duration-300",
                                                    (isActive || isCompleted) ? "text-primary" : "text-muted-foreground"
                                                )}>{label}</span>
                                            </div>
                                        );
                                    })}
                                </div>

                                <DialogTitle className="sr-only">Checkout</DialogTitle>
                            </div>

                            {/* Scrollable Form Area */}
                            <div className="flex-1 overflow-y-auto overflow-x-hidden px-4 md:px-8 py-2 md:py-2.5 custom-scrollbar min-h-0">
                                <AnimatePresence mode="wait">
                                    <m.div
                                        key={checkoutStep}
                                        initial={{ opacity: 0, x: 10 }}
                                        animate={{ opacity: 1, x: 0 }}
                                        exit={{ opacity: 0, x: -10 }}
                                        transition={{ duration: 0.2 }}
                                        className="space-y-5"
                                    >
                                        {/* Step Title */}
                                        <div className="mb-4">
                                            <div className="flex flex-col items-start gap-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
                                                <h4 className="min-w-0 text-base md:text-lg font-bold text-foreground">
                                                    {stepType === 'buyer' && 'Contact Information'}
                                                    {stepType === 'ticket' && `Ticket ${currentTicketIndex + 1} Details`}
                                                    {stepType === 'confirm' && checkoutPresentation.confirmTitle}
                                                </h4>
                                            </div>
                                            <p className="text-xs text-muted-foreground mt-0.5">
                                                {stepType === 'buyer' && 'Where should we send your tickets?'}
                                                {stepType === 'ticket' && 'Provide attendee information for this ticket.'}
                                                {stepType === 'confirm' && checkoutPresentation.confirmDescription}
                                            </p>
                                        </div>

                                        {/* Buyer Details Step */}
                                        {stepType === 'buyer' && (
                                            <>
                                                <div className="space-y-1.5">
                                                    <Label htmlFor="buyerName" className={cn("text-xs font-medium", hasAttemptedSubmit && !attendeeName.trim() ? "text-destructive" : "text-muted-foreground")}>Full Name</Label>
                                                    <Input
                                                        id="buyerName"
                                                        value={attendeeName}
                                                        onChange={(e) => setAttendeeName(e.target.value)}
                                                        disabled={isProcessing}
                                                        autoFocus={false}
                                                        minLength={2}
                                                        maxLength={80}
                                                        className={cn("h-10 bg-muted/30 border-input/60 focus:bg-background transition-colors", hasAttemptedSubmit && !attendeeName.trim() && "border-destructive ring-1 ring-destructive/30")}
                                                    />
                                                    {hasAttemptedSubmit && !attendeeName.trim() && (
                                                        <p className="text-xs text-destructive">Please enter your name</p>
                                                    )}
                                                </div>
                                                <div className="space-y-1.5">
                                                    <Label htmlFor="buyerEmail" className={cn("text-xs font-medium", hasAttemptedSubmit && !attendeeEmail.trim() ? "text-destructive" : "text-muted-foreground")}>Email Address</Label>
                                                    <Input
                                                        id="buyerEmail"
                                                        type="email"
                                                        value={attendeeEmail}
                                                        onChange={(e) => setAttendeeEmail(e.target.value)}
                                                        disabled={isProcessing}
                                                        maxLength={254}
                                                        className={cn("h-10 bg-muted/30 border-input/60 focus:bg-background transition-colors", hasAttemptedSubmit && !attendeeEmail.trim() && "border-destructive ring-1 ring-destructive/30")}
                                                    />
                                                    {hasAttemptedSubmit && !attendeeEmail.trim() && (
                                                        <p className="text-xs text-destructive">Please enter your email</p>
                                                    )}
                                                </div>
                                                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                                                    <div className="space-y-1.5">
                                                        <Label htmlFor="buyerAge" className={cn("text-xs font-medium", hasAttemptedSubmit && !isValidCheckoutAttendeeAge(attendeeAge, minimumAttendeeAge) ? "text-destructive" : "text-muted-foreground")}>Age</Label>
                                                        <Input
                                                            id="buyerAge"
                                                            type="number"
                                                            min={minimumAttendeeAge}
                                                            max="120"
                                                            value={attendeeAge}
                                                            onChange={(e) => handleBuyerAgeChange(e.target.value)}
                                                            onBlur={confirmEditedBuyerAge}
                                                            disabled={isProcessing}
                                                            className={cn("h-10 bg-muted/30 border-input/60 focus:bg-background transition-colors", hasAttemptedSubmit && !isValidCheckoutAttendeeAge(attendeeAge, minimumAttendeeAge) && "border-destructive ring-1 ring-destructive/30")}
                                                        />
                                                        {hasAttemptedSubmit && !isValidCheckoutAttendeeAge(attendeeAge, minimumAttendeeAge) && (
                                                            <p className="text-xs text-destructive">Enter age {minimumAttendeeAge}-120</p>
                                                        )}
                                                    </div>
                                                    <div className="space-y-1.5">
                                                        <Label className={cn("text-xs font-medium", hasAttemptedSubmit && !attendeeGender ? "text-destructive" : "text-muted-foreground")}>Gender</Label>
                                                        <Select value={attendeeGender} onValueChange={setAttendeeGender} disabled={isProcessing}>
                                                            <SelectTrigger className={cn("h-10 bg-muted/30 border-input/60 focus:bg-background transition-colors", hasAttemptedSubmit && !attendeeGender && "border-destructive ring-1 ring-destructive/30")}>
                                                                <SelectValue />
                                                            </SelectTrigger>
                                                            <SelectContent>
                                                                <SelectItem value="male">Male</SelectItem>
                                                                <SelectItem value="female">Female</SelectItem>
                                                            </SelectContent>
                                                        </Select>
                                                        {hasAttemptedSubmit && !attendeeGender && (
                                                            <p className="text-xs text-destructive">Required</p>
                                                        )}
                                                    </div>
                                                </div>

                                                {/* Shared Info Toggle */}
                                                {event?.attendeeInfoMode === 'buyer_choice' && totalTickets > 0 && !forcePerTicket && (
                                                    <div className="flex items-center gap-2 mt-2">
                                                        <input
                                                            type="checkbox"
                                                            id="useSharedInfo"
                                                            checked={useSharedInfo}
                                                            onChange={(e) => setUseSharedInfo(e.target.checked)}
                                                            className="h-4 w-4 rounded border-border text-primary focus:ring-primary"
                                                            disabled={isProcessing}
                                                        />
                                                        <label htmlFor="useSharedInfo" className="text-xs text-muted-foreground cursor-pointer select-none">
                                                            {totalTickets > 1
                                                                ? 'Save time: use this info for all tickets'
                                                                : 'Save time: use this info for this ticket'}
                                                        </label>
                                                    </div>
                                                )}
                                            </>
                                        )}

                                        {/* Ticket Step (Same as before but styled) */}
                                        {stepType === 'ticket' && currentTicketIndex >= 0 && currentTicketAttendee && (
                                            <>
                                                    <>
                                                        <div className="space-y-1.5">
                                                            <Label
                                                                htmlFor={`ticketAttendeeName-${currentTicketIndex}`}
                                                                className="text-xs font-medium text-muted-foreground"
                                                            >
                                                                Attendee Name
                                                            </Label>
                                                            <Input
                                                                id={`ticketAttendeeName-${currentTicketIndex}`}
                                                                value={currentTicketAttendee.name}
                                                                onChange={(e) => {
                                                                    const updated = [...ticketAttendees];
                                                                    updated[currentTicketIndex] = { ...updated[currentTicketIndex], name: e.target.value };
                                                                    setTicketAttendees(updated);
                                                                }}
                                                                disabled={isProcessing}
                                                                minLength={2}
                                                                maxLength={80}
                                                                className="h-10 bg-muted/30"
                                                            />
                                                        </div>
                                                        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                                                            <div className="space-y-1.5">
                                                                <Label
                                                                    htmlFor={`ticketAttendeeAge-${currentTicketIndex}`}
                                                                    className="text-xs font-medium text-muted-foreground"
                                                                >
                                                                    Age
                                                                </Label>
                                                                <Input
                                                                    id={`ticketAttendeeAge-${currentTicketIndex}`}
                                                                    type="number"
                                                                    value={currentTicketAttendee.age}
                                                                    onChange={(e) => handleTicketAttendeeAgeChange(e.target.value)}
                                                                    disabled={isProcessing}
                                                                    min={minimumAttendeeAge}
                                                                    max="120"
                                                                    className="h-10 bg-muted/30"
                                                                />
                                                            </div>
                                                            <div className="space-y-1.5">
                                                                <Label
                                                                    htmlFor={`ticketAttendeeGender-${currentTicketIndex}`}
                                                                    className="text-xs font-medium text-muted-foreground"
                                                                >
                                                                    Gender
                                                                </Label>
                                                                <Select
                                                                    value={currentTicketAttendee.gender}
                                                                    onValueChange={(value) => {
                                                                        const updated = [...ticketAttendees];
                                                                        updated[currentTicketIndex] = { ...updated[currentTicketIndex], gender: value as 'male' | 'female' };
                                                                        setTicketAttendees(updated);
                                                                    }}
                                                                    disabled={isProcessing}
                                                                >
                                                                    <SelectTrigger
                                                                        id={`ticketAttendeeGender-${currentTicketIndex}`}
                                                                        aria-label={`Ticket ${currentTicketIndex + 1} attendee gender`}
                                                                        className="h-10 bg-muted/30"
                                                                    >
                                                                        <SelectValue />
                                                                    </SelectTrigger>
                                                                    <SelectContent>
                                                                        <SelectItem value="male">Male</SelectItem>
                                                                        <SelectItem value="female">Female</SelectItem>
                                                                    </SelectContent>
                                                                </Select>
                                                            </div>
                                                        </div>
                                                        {/* Customer questions */}
                                                        {event?.customQuestions && event.customQuestions.length > 0 && (
                                                            <div className="space-y-3 pt-2 border-t border-border/50 mt-2">
                                                                {event.customQuestions.map((q, questionIndex) => (
                                                                    <div key={q.id} className="space-y-1.5">
                                                                        <Label className="text-xs font-medium text-muted-foreground">
                                                                            {questionIndex + 1}. {q.label}{q.required && <span className="text-destructive ml-0.5">*</span>}
                                                                        </Label>
                                                                        {q.type === 'text' && (
                                                                            <Input
                                                                                value={currentTicketAttendee.customAnswers[q.id] || ''}
                                                                                onChange={(e) => {
                                                                                    const updated = [...ticketAttendees];
                                                                                    updated[currentTicketIndex] = {
                                                                                        ...updated[currentTicketIndex],
                                                                                        customAnswers: { ...updated[currentTicketIndex].customAnswers, [q.id]: e.target.value }
                                                                                    };
                                                                                    setTicketAttendees(updated);
                                                                                }}
                                                                                disabled={isProcessing}
                                                                                maxLength={500}
                                                                                className="h-10 bg-muted/30"
                                                                            />
                                                                        )}
                                                                        {q.type === 'date' && (
                                                                            <>
                                                                                <Input
                                                                                    type="date"
                                                                                    value={currentTicketAttendee.customAnswers[q.id] || ''}
                                                                                    onChange={(e) => {
                                                                                        const updated = [...ticketAttendees];
                                                                                        updated[currentTicketIndex] = {
                                                                                            ...updated[currentTicketIndex],
                                                                                            customAnswers: { ...updated[currentTicketIndex].customAnswers, [q.id]: e.target.value }
                                                                                        };
                                                                                        setTicketAttendees(updated);
                                                                                    }}
                                                                                    disabled={isProcessing}
                                                                                    className="h-10 bg-muted/30"
                                                                                />
                                                                                {currentTicketAttendee.customAnswers[q.id] && (
                                                                                    <p className="text-xs text-muted-foreground">
                                                                                        {formatCalendarDate(currentTicketAttendee.customAnswers[q.id])}
                                                                                    </p>
                                                                                )}
                                                                            </>
                                                                        )}
                                                                        {q.type === 'checkbox' && q.options && q.options.length > 0 ? (
                                                                            <div className="space-y-2">
                                                                                {q.options.map((opt) => {
                                                                                    const currentAnswers = (currentTicketAttendee.customAnswers[q.id] || '').split(',').filter(Boolean);
                                                                                    const isChecked = currentAnswers.includes(opt);
                                                                                    return (
                                                                                        <label key={opt} className="flex items-center gap-2 text-sm text-foreground cursor-pointer">
                                                                                            <input
                                                                                                type="checkbox"
                                                                                                checked={isChecked}
                                                                                                onChange={(e) => {
                                                                                                    const updated = [...ticketAttendees];
                                                                                                    let newAnswers: string[];
                                                                                                    if (e.target.checked) {
                                                                                                        newAnswers = [...currentAnswers, opt];
                                                                                                    } else {
                                                                                                        newAnswers = currentAnswers.filter(a => a !== opt);
                                                                                                    }
                                                                                                    updated[currentTicketIndex] = {
                                                                                                        ...updated[currentTicketIndex],
                                                                                                        customAnswers: { ...updated[currentTicketIndex].customAnswers, [q.id]: newAnswers.join(',') }
                                                                                                    };
                                                                                                    setTicketAttendees(updated);
                                                                                                }}
                                                                                                disabled={isProcessing}
                                                                                                className="h-4 w-4 rounded border-border"
                                                                                            />
                                                                                            {opt}
                                                                                        </label>
                                                                                    );
                                                                                })}
                                                                            </div>
                                                                        ) : q.type === 'checkbox' && (
                                                                            <label className="flex items-center gap-2 text-sm text-foreground">
                                                                                <input
                                                                                    type="checkbox"
                                                                                    checked={currentTicketAttendee.customAnswers[q.id] === 'true'}
                                                                                    onChange={(e) => {
                                                                                        const updated = [...ticketAttendees];
                                                                                        updated[currentTicketIndex] = {
                                                                                            ...updated[currentTicketIndex],
                                                                                            customAnswers: { ...updated[currentTicketIndex].customAnswers, [q.id]: e.target.checked ? 'true' : 'false' }
                                                                                        };
                                                                                        setTicketAttendees(updated);
                                                                                    }}
                                                                                    disabled={isProcessing}
                                                                                    className="h-4 w-4 rounded border-border"
                                                                                />
                                                                                Yes
                                                                            </label>
                                                                        )}
                                                                        {q.type === 'select' && q.options && (
                                                                            <Select
                                                                                value={currentTicketAttendee.customAnswers[q.id] || ''}
                                                                                onValueChange={(value) => {
                                                                                    const updated = [...ticketAttendees];
                                                                                    updated[currentTicketIndex] = {
                                                                                        ...updated[currentTicketIndex],
                                                                                        customAnswers: { ...updated[currentTicketIndex].customAnswers, [q.id]: value }
                                                                                    };
                                                                                    setTicketAttendees(updated);
                                                                                }}
                                                                                disabled={isProcessing}
                                                                            >
                                                                                <SelectTrigger className="h-10 bg-muted/30">
                                                                                    <SelectValue />
                                                                                </SelectTrigger>
                                                                                <SelectContent>
                                                                                    {q.options.map((opt) => (
                                                                                        <SelectItem key={opt} value={opt}>{opt}</SelectItem>
                                                                                    ))}
                                                                                </SelectContent>
                                                                            </Select>
                                                                        )}
                                                                    </div>
                                                                ))}
                                                            </div>
                                                        )}
                                                    </>
                                            </>
                                        )}

                                        {/* Confirm/Payment Simulation Step */}
                                        {stepType === 'confirm' && (
                                            <div className="space-y-4">
                                                <div className="bg-muted/30 rounded-xl p-4 border border-border/50">
                                                    <div className="flex justify-between items-center mb-3">
                                                        <span className="text-xs font-medium text-muted-foreground uppercase tracking-wider">Order Total</span>
                                                        <span
                                                            className={cn(
                                                                'text-2xl font-bold text-foreground',
                                                                !hasQuote && 'text-sm font-medium text-muted-foreground'
                                                            )}
                                                        >
                                                            {quoteTotalLabel}
                                                        </span>
                                                    </div>
                                                    <div className="space-y-1.5 text-sm">
                                                        {cartItems.map(item => {
                                                            const isDonation = item.ticket.type === 'donation';
                                                            const feeDetail = !isDonation ? organizerFeeDetails.get(item.ticket.id) : undefined;
                                                            const feeNote = feeDetail
                                                                ? `Organiser fee: ${formatCurrency(feeDetail.feePerTicket, currencyCode)} per ticket` +
                                                                (feeDetail.creditQuantity < feeDetail.quantity
                                                                    ? ` (applies to ${feeDetail.creditQuantity} of ${feeDetail.quantity})`
                                                                    : '')
                                                                : null;
                                                            return (
                                                                <div key={item.ticket.id} className="flex flex-col text-muted-foreground">
                                                                    <div className="flex justify-between">
                                                                        <span>{isDonation ? item.ticket.name : `${item.quantity}× ${item.ticket.name}`}</span>
                                                                        <span>{currencySymbol}{item.subtotal.toFixed(2)}</span>
                                                                    </div>
                                                                    {feeNote ? (
                                                                        <span className="text-xs text-muted-foreground">{feeNote}</span>
                                                                    ) : null}
                                                                </div>
                                                            );
                                                        })}
                                                        {appliedPromo && quoteDiscountAmount > 0 && (
                                                            <div className="flex justify-between text-green-600">
                                                                <span>Discount ({appliedPromo.code})</span>
                                                                <span>−{currencySymbol}{quoteDiscountAmount.toFixed(2)}</span>
                                                            </div>
                                                        )}
                                                        {hasQuote && organizerFeeAmount > 0 && (
                                                            <div className="flex justify-between text-muted-foreground">
                                                                <span>{hasOrganizerFeeOverride ? 'Organiser fee (custom)' : 'Organiser fee'}</span>
                                                                <span>{currencySymbol}{organizerFeeAmount.toFixed(2)}</span>
                                                            </div>
                                                        )}
                                                        {hasQuote && platformFeeAmount > 0 && (
                                                            <div className="flex justify-between text-muted-foreground">
                                                                <span>Platform fee</span>
                                                                <span>{currencySymbol}{platformFeeAmount.toFixed(2)}</span>
                                                            </div>
                                                        )}
                                                        {hasQuote && hasProcessingFeeRow && (
                                                            <div className="flex items-start justify-between gap-3 text-muted-foreground">
                                                                <span className="min-w-0">{processingFeeLabel}</span>
                                                                <span className="shrink-0 text-right whitespace-nowrap">{processingFeeDisplay}</span>
                                                            </div>
                                                        )}
                                                        {creditSplitNote && (
                                                            <p className="text-xs text-muted-foreground">
                                                                {creditSplitNote}
                                                            </p>
                                                        )}
                                                    </div>
                                                </div>

                                                <div className="bg-muted/30 rounded-xl p-4 border border-border/50">
                                                    <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-2">Buyer</p>
                                                    <p className="font-medium text-foreground">{attendeeName}</p>
                                                    <p className="text-sm text-muted-foreground">{attendeeEmail}</p>
                                                </div>

                                                {requiresPerTicket && ticketAttendees.length > 0 && (
                                                    <div className="bg-muted/30 rounded-xl p-4 border border-border/50">
                                                        <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-2">Attendees</p>
                                                        <div className="space-y-1.5">
                                                            {ticketAttendees.map((att, i) => (
                                                                <p key={i} className="text-sm text-foreground">
                                                                    <span className="text-muted-foreground">Ticket {i + 1}:</span>{' '}
                                                                    {att.name}
                                                                </p>
                                                            ))}
                                                        </div>
                                                    </div>
                                                )}
                                            </div>
                                        )}
                                    </m.div>
                                </AnimatePresence>

                                {checkoutError && (
                                    <div className="mt-4 text-xs text-destructive bg-destructive/10 p-2 rounded border border-destructive/20">
                                        <p className="font-semibold">Checkout error</p>
                                        <p>{checkoutError}</p>
                                    </div>
                                )}
                            </div>

                            {/* Footer Navigation */}
                            <div className="px-3.5 md:px-8 pb-3.5 md:pb-6 pt-2.5 md:pt-4 mt-auto shrink-0 border-t md:border-t-0 border-border/30">
                                {stepType !== 'confirm' ? (
                                    <Button
                                        type="button"
                                        className="w-full h-10 md:h-11 text-sm md:text-base shadow-lg shadow-primary/20"
                                        onClick={handleNextStep}
                                        disabled={isProcessing}
                                    >
                                        Continue
                                        <ArrowRight className="h-4 w-4 ml-2" />
                                    </Button>
                                ) : (
                                    <Button
                                        type="button"
                                        className="w-full h-10 md:h-11 text-sm md:text-base font-bold shadow-lg shadow-primary/20"
                                        onClick={handleProceedToCheckout}
                                        disabled={isProcessing || isQuoteBlocked}
                                    >
                                        {isProcessing ? (
                                            <>
                                                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                                                Processing...
                                            </>
                                        ) : isRateLimited ? (
                                            `Retry in ${cooldownRemaining}s`
                                        ) : isPromoCheckoutBlocked ? (
                                            isValidatingPromo || isRestoringPromo || !quoteFresh ? (
                                                <>
                                                    <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                                                    Checking promo...
                                                </>
                                            ) : (
                                                'Apply or remove promo'
                                            )
                                        ) : isQuoteUpdating ? (
                                            <>
                                                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                                                Calculating...
                                            </>
                                        ) : isQuoteBlocked ? (
                                            'Totals unavailable'
                                        ) : (
                                            checkoutPresentation.submitLabel
                                        )}
                                    </Button>
                                )}

                                {checkoutStep > 0 && (
                                    <button
                                        onClick={handlePrevStep}
                                        disabled={isProcessing}
                                        className="w-full text-center text-xs text-muted-foreground hover:text-foreground mt-3 md:mt-4 transition-colors"
                                    >
                                        Go Back
                                    </button>
                                )}
                            </div>
                        </div>
                    </div>
                </DialogContent>
            </Dialog>
        </div>
    );
}
