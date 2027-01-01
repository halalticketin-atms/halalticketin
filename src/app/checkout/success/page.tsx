'use client';

import { startTransition, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import Image from 'next/image';
import {
    Check,
    CheckCircle,
    Calendar,
    Loader2,
    Download,
    AlertCircle,
    Mail,
    Clock,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ManageCookiesButton } from '@/components/privacy/manage-cookies-button';
import { useTrackingConsentRequirement } from '@/hooks/useMarketingConsentRequirement';
import { useOptionalAuth } from '@/context/auth-context';
import { useCookieConsent } from '@/context/cookie-consent-context';
import {
    createMarketingTracker,
    hasTrackedProviderPurchase,
    markProviderPurchaseTracked,
    type PurchaseTrackingProvider,
    type MarketingEventPayload,
    type MarketingTracker,
} from '@/lib/marketing-tracking';
import { hasWithdrawnPurchaseConsent, registerPurchaseConsentProof } from '@/lib/consent-withdrawals';
import { readBrowserConsentPreferences } from '@/lib/consent';
import { getAuthIdentityRevision } from '@/lib/api';
import { applyTrackingConsent, type TrackingConsentState } from '@/lib/tracking-consent';
import {
    markEmbedPurchaseProviderTracked,
    readEmbedPurchaseHandoff,
    withdrawEmbedPurchaseHandoff,
    type EmbedPurchaseHandoff,
} from '@/lib/embed-purchase-handoff';
import { canUseEmbedReceiptIdentity, getReceiptConsentRefusals } from '@/lib/embed-receipt-identity';
import { QRCodeCanvas } from 'qrcode.react';
import { getBackendErrorMessage, getRetryAfterSeconds } from '@/lib/api-errors';
import { cn } from '@/lib/utils';
import { captureCheckoutProof, type CheckoutProof } from '@/lib/checkout-proof';

interface TicketInfo {
    id: string;
    ticketCode: string;
    ticketType: string;
    attendeeName: string | null;
    attendeeEmail: string | null;
    giftStatus?: 'pending_claim' | 'claimed' | 'expired' | null;
    giftClaimUrl?: string | null;
}

interface TrackingItem {
    ticketTypeId: string;
    ticketName?: string | null;
    quantity: number;
    unitPrice: number;
}

interface OrderStatus {
    orderId: string;
    status: string;
    isPending?: boolean;
    totalAmount: number;
    currency: string;
    organizerId: string;
    eventId: string;
    eventTitle?: string | null;
    organizerName: string | null;
    organizerContactEmail: string | null;
    metaPixelId: string | null;
    metaEventId?: string | null;
    tracking?: {
        purchaseAccountMarker?: string;
        googleAnalyticsMeasurementId?: string | null;
        googleAnalyticsServerPurchase?: boolean;
        tiktokPixelId?: string | null;
        googleAds?: {
            conversionId?: string | null;
            purchaseConversionLabel?: string | null;
        } | null;
    } | null;
    tiktokEventId?: string | null;
    trackingItems?: TrackingItem[];
    tickets?: TicketInfo[];
}

const StepIndicator = ({ currentStep }: { currentStep: number }) => {
    const steps = ['Information', 'Payment', 'Complete'];
    return (
        <div className="flex items-center justify-between mb-6">
            {steps.map((label, idx) => {
                const stepNum = idx + 1;
                const isActive = stepNum === currentStep;
                const isCompleted = stepNum < currentStep;

                return (
                    <div key={label} className="flex flex-col items-center gap-2 relative z-10 flex-1">
                        <div className={cn(
                            "w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold transition-all duration-300 border-2",
                            (isActive || isCompleted)
                                ? "bg-primary border-primary text-primary-foreground"
                                : "bg-transparent border-muted-foreground/30 text-muted-foreground"
                        )}>
                            {isCompleted ? <Check className="w-4 h-4" /> : stepNum}
                        </div>
                        <span className={cn(
                            "text-xs font-medium transition-colors duration-300",
                            (isActive || isCompleted) ? "text-primary" : "text-muted-foreground"
                        )}>{label}</span>
                    </div>
                );
            })}
        </div>
    );
};

function CheckoutSuccessContent() {
    const searchParams = useSearchParams();
    const orderId = searchParams.get('order_id');
    const [checkoutVisit, setCheckoutVisit] = useState<{
        orderId: string; proof: CheckoutProof; handoff: EmbedPurchaseHandoff | null;
    } | null>(null);
    const currentVisit = checkoutVisit?.orderId === orderId ? checkoutVisit : null;
    const proof = currentVisit?.proof.accessToken ?? currentVisit?.proof.sessionId;
    const handoff = currentVisit?.handoff;
    const activeReceiptTracking = useRef<{
        orderId: string; accountId?: string; consent: TrackingConsentState;
    } | null>(null);

    useLayoutEffect(() => {
        if (!orderId) return;
        const proof = captureCheckoutProof(orderId);
        const handoff = readEmbedPurchaseHandoff(orderId);
        startTransition(() => setCheckoutVisit({ orderId, proof, handoff }));
    }, [orderId]);

    useLayoutEffect(() => {
        if (!orderId || !proof) return;
        return registerPurchaseConsentProof({
            orderId,
            proof,
            onWithdraw: (categories) => {
                const analytics = categories.includes('analytics');
                const marketing = categories.includes('marketing');
                withdrawEmbedPurchaseHandoff(orderId, { analytics, marketing });
                const active = activeReceiptTracking.current;
                if (active?.orderId === orderId) {
                    active.consent = {
                        analytics: active.consent.analytics && !analytics,
                        marketing: active.consent.marketing && !marketing,
                    };
                    try { applyTrackingConsent(active.consent, { storageConsent: false }); }
                    catch { /* The withdrawal still applies when an SDK cannot update. */ }
                }
            },
        });
    }, [orderId, proof]);

    const [statusResult, setStatusResult] = useState<{
        order: OrderStatus; proof?: string; tracker: MarketingTracker; refresh: number;
    } | null>(null);
    const orderStatus = statusResult?.order.orderId === orderId && statusResult.proof === proof
        ? statusResult.order : null;
    const [refresh, setRefresh] = useState(0);
    const refreshGeneration = useRef(0);
    const [loading, setLoading] = useState<boolean | 'retrying'>(true);
    const [statusError, setError] = useState<string | null>(null);
    const error = orderStatus ? null : statusError;
    const [emailFallback, setEmailFallback] = useState(false);
    const auth = useOptionalAuth();
    const { analyticsAllowed, marketingAllowed, consentReady, hasResponded, isOptionalTrackingRestricted } = useCookieConsent();
    const marketingTracker = useMemo(
        () => createMarketingTracker({ analyticsAllowed, marketingAllowed }),
        [analyticsAllowed, marketingAllowed],
    );
    const purchaseTrackedProvidersRef = useRef(new Set<string>());
    const checkoutEmailRef = useRef<{ orderId: string; email: string | null } | null>(null);

    useEffect(() => {
        if (!orderId || !proof || !handoff || !consentReady || !auth || auth.isLoading || auth.error || window.top !== window) return;
        const identityRevision = getAuthIdentityRevision();
        const userId = auth.user?.id;
        const refusals = getReceiptConsentRefusals(readBrowserConsentPreferences(userId ?? null), userId);
        if (!refusals) return;

        let disposed = false;
        // Keep a verified buyer's earlier refusal even if they grant it again while payment is pending.
        void canUseEmbedReceiptIdentity(handoff, userId, auth.verifiedIdentityRevision, true).then((verified) => {
            if (verified && !disposed && identityRevision === getAuthIdentityRevision()) {
                withdrawEmbedPurchaseHandoff(orderId, refusals);
            }
        });
        return () => { disposed = true; };
    }, [auth, consentReady, handoff, orderId, proof]);

    useLayoutEffect(() => {
        const active = activeReceiptTracking.current;
        if (!active) return;
        if (!consentReady || isOptionalTrackingRestricted || auth?.error ||
            active.orderId !== orderId || active.accountId !== auth?.user?.id) {
            activeReceiptTracking.current = null;
            applyTrackingConsent({ analytics: false, marketing: false }, { storageConsent: false });
        }
    }, [auth?.error, auth?.user?.id, consentReady, isOptionalTrackingRestricted, orderId]);

    useTrackingConsentRequirement({
        analyticsNeeded: !handoff && Boolean(orderStatus?.tracking?.googleAnalyticsMeasurementId),
        marketingNeeded: !handoff && Boolean(
            orderStatus?.metaPixelId ||
            orderStatus?.tracking?.tiktokPixelId ||
            orderStatus?.tracking?.googleAds,
        ),
        source: 'checkout',
    });

    useLayoutEffect(() => {
        const refreshOnReturn = () => {
            const next = ++refreshGeneration.current;
            if (document.visibilityState === 'visible') setRefresh(next);
        };
        const refreshOnRestore = (event: PageTransitionEvent) => {
            if (event.persisted) refreshOnReturn();
        };
        window.addEventListener('focus', refreshOnReturn);
        window.addEventListener('pageshow', refreshOnRestore);
        document.addEventListener('visibilitychange', refreshOnReturn);
        return () => {
            window.removeEventListener('focus', refreshOnReturn);
            window.removeEventListener('pageshow', refreshOnRestore);
            document.removeEventListener('visibilitychange', refreshOnReturn);
        };
    }, []);

    useEffect(() => {
        if (orderId && !currentVisit) return;
        const controller = new AbortController();
        let timer: ReturnType<typeof setTimeout> | undefined;
        let polls = 0;
        let retriedRateLimit = false;
        const handleFailure = (message: string, status = 0) => {
            if (controller.signal.aborted) return;
            // Keep a verified ticket visible through a connection failure, never an access denial.
            const temporary = status === 0 || status === 429 || status >= 500;
            setStatusResult(previous => temporary && proof && previous?.proof === proof &&
                previous.order.orderId === orderId && previous.order.status === 'completed' && !previous.order.isPending
                ? previous : null);
            setLoading(false);
            setEmailFallback(status === 403);
            setError(message);
        };
        const fetchOrderStatus = async () => {
            if (!orderId) {
                setLoading(false);
                return;
            }
            try {
                const response = await fetch(
                    `${process.env.NEXT_PUBLIC_API_URL}/api/v1/orders/${encodeURIComponent(orderId)}/status`,
                    {
                        cache: 'no-store',
                        headers: proof ? { Authorization: `Bearer ${proof}` } : undefined,
                        signal: controller.signal,
                    },
                );
                if (response.ok) {
                    const data: OrderStatus = await response.json();
                    if (controller.signal.aborted) return;
                    setLoading(false);
                    setStatusResult({ order: data, proof, tracker: marketingTracker, refresh });
                    setError(null);
                    setEmailFallback(false);
                    if ((data.isPending ?? data.status === 'pending') && polls < 10) {
                        // The status route allows ten requests per minute, including the first load.
                        const delay = polls < 5 ? 2000 : (polls - 4) * 4000;
                        polls++;
                        timer = setTimeout(fetchOrderStatus, delay);
                    }
                } else {
                    const errorData = await response.json().catch(() => null);
                    if (controller.signal.aborted) return;
                    if (response.status === 429 && !retriedRateLimit) {
                        retriedRateLimit = true;
                        setLoading(previous => previous && 'retrying');
                        const seconds = getRetryAfterSeconds(response, errorData) ?? 60;
                        timer = setTimeout(fetchOrderStatus, seconds * 1000);
                        return;
                    }
                    handleFailure(getBackendErrorMessage(errorData, 'Failed to load order details'), response.status);
                }
            } catch {
                handleFailure('Failed to load order details');
            }
        };
        void fetchOrderStatus();
        return () => {
            controller.abort();
            clearTimeout(timer);
        };
    }, [currentVisit, orderId, proof, marketingTracker, refresh]);

    useEffect(() => {
        if (!consentReady || !orderId || !orderStatus || statusResult?.tracker !== marketingTracker ||
            statusResult.proof !== proof || statusResult.refresh !== refresh ||
            orderStatus.status !== 'completed' || orderStatus.isPending) return;

        try { sessionStorage.removeItem(`checkout_draft_${orderStatus.eventId}`); }
        catch { /* Storage can be unavailable in embedded checkouts. */ }

        let disposed = false;
        const reportPurchase = async () => {
            if (isOptionalTrackingRestricted) return;
            if (handoff && (handoff.organizerId !== orderStatus.organizerId || window.top !== window)) return;
            const tracking = orderStatus.tracking;
            const orderAccountMarker = tracking?.purchaseAccountMarker;
            if (orderAccountMarker !== undefined && (!orderAccountMarker ||
                (handoff && handoff.accountMarker !== orderAccountMarker))) return;
            if (handoff || orderAccountMarker) {
                if (!proof || !auth || auth.isLoading || auth.error) return;
                const identityRevision = getAuthIdentityRevision();
                const identity = { orderId, accountMarker: orderAccountMarker ?? handoff?.accountMarker };
                if (!await canUseEmbedReceiptIdentity(identity, auth.user?.id, auth.verifiedIdentityRevision, hasResponded) ||
                    identityRevision !== getAuthIdentityRevision()) return;
            }

            // Focus and visibility invalidate the response synchronously, including while identity is being checked.
            if (disposed || refreshGeneration.current !== refresh || document.visibilityState !== 'visible' ||
                window.__htLeavingTrackedPage || window.location.pathname !== '/checkout/success' ||
                new URLSearchParams(window.location.search).get('order_id') !== orderId) return;

            const scoped = handoff ? readEmbedPurchaseHandoff(orderId) : null;
            if (handoff && (!scoped || scoped.organizerId !== handoff.organizerId ||
                scoped.accountMarker !== handoff.accountMarker)) return;

            if (checkoutEmailRef.current?.orderId !== orderId) {
                let email: string | null = null;
                try {
                    if (!scoped && (!hasResponded || marketingAllowed) && (orderStatus.metaPixelId || tracking?.googleAds)) {
                        email = sessionStorage.getItem(`checkout_email_${orderId}`)?.trim() || null;
                    }
                    sessionStorage.removeItem(`checkout_email_${orderId}`);
                } catch { /* Storage can be unavailable in embedded checkouts. */ }
                checkoutEmailRef.current = { orderId, email };
            }

            const refusals = scoped ? getReceiptConsentRefusals(readBrowserConsentPreferences(auth?.user?.id ?? null), auth?.user?.id) : undefined;
            const analyticsDeclined = refusals?.analytics === true || (hasResponded && !analyticsAllowed);
            const marketingDeclined = refusals?.marketing === true || (hasResponded && !marketingAllowed);
            if (scoped && (analyticsDeclined || marketingDeclined)) {
                withdrawEmbedPurchaseHandoff(orderId, { analytics: analyticsDeclined, marketing: marketingDeclined });
            }

            const hasAnalyticsTarget = Boolean(tracking?.googleAnalyticsMeasurementId);
            const hasAdsTarget = Boolean(tracking?.googleAds?.conversionId && tracking.googleAds.purchaseConversionLabel);
            const hasMarketingTarget = Boolean(orderStatus.metaPixelId || tracking?.tiktokPixelId || hasAdsTarget);
            const analytics = !hasWithdrawnPurchaseConsent(orderId, 'analytics') && (scoped
                ? scoped.analytics && hasAnalyticsTarget && !analyticsDeclined
                : analyticsAllowed);
            const marketing = !hasWithdrawnPurchaseConsent(orderId, 'marketing') && (scoped
                ? scoped.marketing && hasMarketingTarget && !marketingDeclined
                : marketingAllowed);
            const tracker = scoped
                ? createMarketingTracker({ analyticsAllowed: analytics, marketingAllowed: marketing })
                : marketingTracker;

            const sendPurchase = (
                provider: PurchaseTrackingProvider,
                providerTargets: MarketingEventPayload['providerTargets'],
                eventId: string,
            ) => {
                const key = `${provider}:${orderId}`;
                if (purchaseTrackedProvidersRef.current.has(key) || scoped?.trackedProviders?.includes(provider) ||
                    hasTrackedProviderPurchase(provider, orderId)) return;
                const payload: MarketingEventPayload = {
                    providerTargets,
                    eventId,
                    organizerId: orderStatus.organizerId,
                    publicEventId: orderStatus.eventId,
                    publicEventTitle: orderStatus.eventTitle,
                    value: orderStatus.totalAmount,
                    currency: orderStatus.currency,
                    numItems: orderStatus.tickets?.length,
                    orderId,
                    userEmail: !scoped && marketing ? checkoutEmailRef.current?.email : undefined,
                    items: orderStatus.trackingItems ?? [],
                    ...(scoped && {
                        receiptScoped: true,
                        campaignParams: (analytics && scoped.campaignParams) || {},
                        googleClickIds: (marketing && scoped.googleClickIds) || {},
                        ga4Attribution: (analytics && scoped.ga4Attribution) || undefined,
                    }),
                };
                try { tracker.trackMarketingEvent('purchase_completed', payload); }
                catch { return; }
                purchaseTrackedProvidersRef.current.add(key);
                if (scoped || orderAccountMarker) {
                    activeReceiptTracking.current = { orderId, accountId: auth?.user?.id, consent: { analytics, marketing } };
                }
                if (scoped) markEmbedPurchaseProviderTracked(orderId, provider);
                else markProviderPurchaseTracked(provider, orderId);
            };
            if (marketing && orderStatus.metaPixelId) {
                sendPurchase('meta', { metaPixelId: orderStatus.metaPixelId }, orderStatus.metaEventId ?? orderId);
            }
            if (analytics && tracking?.googleAnalyticsMeasurementId && !tracking.googleAnalyticsServerPurchase) {
                sendPurchase('ga4', { googleAnalyticsMeasurementId: tracking.googleAnalyticsMeasurementId }, orderId);
            }
            if (marketing && tracking?.tiktokPixelId) {
                sendPurchase('tiktok', { tiktokPixelId: tracking.tiktokPixelId }, orderStatus.tiktokEventId ?? orderId);
            }
            if (marketing && tracking?.googleAds?.conversionId && tracking.googleAds.purchaseConversionLabel) {
                sendPurchase('google_ads', { googleAds: tracking.googleAds }, orderId);
            }
        };
        const report = handoff && navigator.locks
            ? navigator.locks.request(`ht_embed_purchase:${orderId}`, reportPurchase)
            : reportPurchase();
        void report.catch(() => undefined);
        return () => { disposed = true; };
    }, [
        analyticsAllowed, auth, consentReady, handoff, hasResponded, isOptionalTrackingRestricted,
        marketingAllowed, marketingTracker, orderId, orderStatus, proof, refresh, statusResult,
    ]);

    const downloadQRCode = (ticketId: string, ticketCode: string) => {
        const canvas = document.getElementById(`qr-code-${ticketId}`) as HTMLCanvasElement;
        if (canvas) {
            const pngUrl = canvas.toDataURL('image/png');
            const downloadLink = document.createElement('a');
            downloadLink.href = pngUrl;
            downloadLink.download = `ticket-${ticketCode}.png`;
            document.body.appendChild(downloadLink);
            downloadLink.click();
            document.body.removeChild(downloadLink);
        }
    };

    const formatCurrency = (amount: number, currency: string) => {
        try {
            return new Intl.NumberFormat('en-IE', {
                style: 'currency',
                currency: currency.toUpperCase()
            }).format(amount);
        } catch {
            return `${currency} ${amount.toFixed(2)}`;
        }
    };

    if (loading) {
        return (
            <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-slate-50 to-slate-100">
                <div className="text-center">
                    <Loader2 className="w-12 h-12 animate-spin text-primary mx-auto mb-4" />
                    <p role="status" className="text-muted-foreground">
                        {loading === 'retrying'
                            ? 'We’re still checking your order. We’ll retry automatically. You can also check your email for confirmation.'
                            : 'Processing your order...'}
                    </p>
                    {handoff && <ManageCookiesButton source="checkout" />}
                </div>
            </div>
        );
    }

    const isPending = orderStatus ? (orderStatus.isPending ?? orderStatus.status === 'pending') : false;
    const isCompleted = orderStatus?.status === 'completed' && !isPending;
    const tickets = (orderStatus?.tickets ?? []).filter((ticket) => !ticket.giftStatus);

    return (
        <div className="min-h-screen bg-gradient-to-br from-slate-50 to-slate-100 p-4 md:flex md:items-center md:justify-center md:p-8 dark:from-slate-900 dark:to-slate-800">
            <div className="sm:max-w-[850px] w-[95vw] mx-auto">
                <div className="bg-card flex flex-col rounded-3xl border border-primary/10 shadow-2xl md:max-h-[calc(100dvh-4rem)] md:flex-row md:overflow-hidden">

                    {/* LEFT PANEL: Success Message & Actions */}
                    <div className="relative flex w-full flex-col overflow-hidden border-b border-border/50 bg-primary/5 p-5 sm:p-6 md:w-[320px] md:border-b-0 md:border-r">
                        {/* Decorative background */}
                        <div className="absolute top-0 right-0 w-64 h-64 bg-primary/10 rounded-full blur-3xl -mr-32 -mt-32 pointer-events-none" />
                        <div className="absolute bottom-0 left-0 w-48 h-48 bg-primary/5 rounded-full blur-3xl -ml-24 -mb-24 pointer-events-none" />

                        {/* Header */}
                        <div className="mb-6 relative z-10">
                            <Link href="/" className="inline-block relative h-8 w-24 mb-4 opacity-90 hover:opacity-100 transition-opacity">
                                <Image
                                    src="/logos/HTlogocr.png"
                                    alt="Halal Ticketin"
                                    fill
                                    className="object-contain object-left"
                                />
                            </Link>
                        </div>

                        {/* Status Content */}
                        <div className="relative z-10 flex flex-col items-center justify-center py-3 text-center md:flex-1 md:py-0">
                            {isCompleted && (
                                <>
                                    <div className="inline-flex items-center justify-center w-20 h-20 rounded-full bg-green-100 mb-4">
                                        <CheckCircle className="w-12 h-12 text-green-600" />
                                    </div>
                                    <h2 className="text-2xl font-bold text-foreground mb-2">
                                        Payment Successful!
                                    </h2>
                                    <p className="text-muted-foreground text-sm">
                                        Your tickets are ready.
                                    </p>
                                </>
                            )}

                            {isPending && (
                                <>
                                    <div className="inline-flex items-center justify-center w-20 h-20 rounded-full bg-amber-100 mb-4">
                                        <Clock className="w-12 h-12 text-amber-600" />
                                    </div>
                                    <h2 className="text-2xl font-bold text-foreground mb-2">
                                        Processing...
                                    </h2>
                                    <p className="text-muted-foreground text-sm mb-4">
                                        Confirming your payment.
                                    </p>
                                    <Loader2 className="w-6 h-6 animate-spin text-primary" />
                                </>
                            )}

                            {emailFallback && (
                                <>
                                    <div className="inline-flex items-center justify-center w-20 h-20 rounded-full bg-primary/10 mb-4">
                                        <Mail className="w-12 h-12 text-primary" aria-hidden="true" />
                                    </div>
                                    <h2 className="text-2xl font-bold text-foreground mb-2">
                                        Please check your email
                                    </h2>
                                    <p className="text-muted-foreground text-sm">
                                        Open your confirmation email to view and download your tickets.
                                    </p>
                                </>
                            )}

                            {error && !emailFallback && (
                                <>
                                    <div className="inline-flex items-center justify-center w-20 h-20 rounded-full bg-red-100 mb-4">
                                        <AlertCircle className="w-12 h-12 text-red-600" />
                                    </div>
                                    <h2 className="text-2xl font-bold text-foreground mb-2">
                                        Something went wrong
                                    </h2>
                                    <p className="text-muted-foreground text-sm">
                                        {error}
                                    </p>
                                </>
                            )}

                            {!orderStatus && !error && (
                                <>
                                    <div className="inline-flex items-center justify-center w-20 h-20 rounded-full bg-green-100 mb-4">
                                        <CheckCircle className="w-12 h-12 text-green-600" />
                                    </div>
                                    <h2 className="text-2xl font-bold text-foreground mb-2">
                                        Payment Processed
                                    </h2>
                                    <p className="text-muted-foreground text-sm">
                                        Confirmation email coming soon.
                                    </p>
                                </>
                            )}
                        </div>

                        {/* Total Footer */}
                        {orderStatus && (
                            <div className="mt-6 pt-4 border-t border-primary/10 relative z-10">
                                <div className="flex justify-between items-end">
                                    <span className="text-sm font-medium text-muted-foreground uppercase tracking-wider">Total Paid</span>
                                    <span className="text-2xl font-bold text-primary">
                                        {formatCurrency(orderStatus.totalAmount, orderStatus.currency)}
                                    </span>
                                </div>
                                {orderStatus.orderId && (
                                    <p className="text-xs text-muted-foreground mt-2 font-mono">
                                        Order #{orderStatus.orderId.slice(0, 8)}
                                    </p>
                                )}
                            </div>
                        )}

                    </div>

                    {/* RIGHT PANEL: Order Summary & Tickets */}
                    <div className="relative flex flex-1 flex-col bg-card p-5 sm:p-6 md:overflow-y-auto md:p-8">
                        {/* Step Indicators */}
                        <StepIndicator currentStep={3} />

                        {/* Header */}
                        <div className="mb-4">
                            <h3 className="text-lg font-semibold text-foreground">
                                {emailFallback ? 'Your tickets' : 'Ticket Summary'}
                            </h3>
                            <p className="text-sm text-muted-foreground">
                                {emailFallback ? 'Use the tickets in your confirmation email.' : 'Download your QR codes for this order'}
                            </p>
                        </div>

                        {/* Tickets with QR Codes - Scrollable */}
                        <div className="md:min-h-0 md:flex-1">
                            {isCompleted && tickets.length > 0 && (
                                <div className="space-y-3">
                                    {tickets.map((ticket) => (
                                        <div
                                            key={ticket.id}
                                            className="group flex flex-col gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 shadow-sm transition-colors hover:bg-slate-100 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800 dark:bg-slate-900/60 dark:hover:bg-slate-900"
                                        >
                                            <div className="flex-1 min-w-0">
                                                <p className="font-medium text-foreground">{ticket.ticketType}</p>
                                                <p className="text-sm text-muted-foreground truncate">
                                                    {ticket.attendeeName || 'Guest'}
                                                </p>
                                                <p className="text-xs text-muted-foreground font-mono mt-1">
                                                    {ticket.ticketCode}
                                                </p>
                                            </div>

                                            {/* Hidden QR Code Canvas */}
                                            <div style={{ display: 'none' }}>
                                                <QRCodeCanvas
                                                    id={`qr-code-${ticket.id}`}
                                                    value={ticket.ticketCode}
                                                    size={300}
                                                    level="H"
                                                    includeMargin
                                                />
                                            </div>

                                            <Button
                                                variant="outline"
                                                size="sm"
                                                className="h-11 w-full shrink-0 border-primary/20 bg-background hover:bg-primary/5 sm:ml-4 sm:h-9 sm:w-auto"
                                                onClick={() => downloadQRCode(ticket.id, ticket.ticketCode)}
                                            >
                                                <Download className="w-4 h-4 mr-2" />
                                                QR Code
                                            </Button>
                                        </div>
                                    ))}
                                </div>
                            )}

                            {/* Empty state for pending/error */}
                            {!isCompleted && (
                                <div className="flex-1 flex items-center justify-center text-center py-12">
                                    <p className="text-muted-foreground text-sm">
                                        {isPending && 'Tickets will appear here once payment is confirmed...'}
                                        {emailFallback && "If you can't find the email, check your spam or junk folder."}
                                        {error && !emailFallback && 'Unable to load tickets'}
                                        {!orderStatus && !error && 'Loading tickets...'}
                                    </p>
                                </div>
                            )}
                        </div>

                        {/* Action Buttons */}
                        <div className="flex flex-col sm:flex-row gap-3 mt-6 pt-4 border-t border-border/30">
                            <Button asChild variant="outline" className="flex-1">
                                <Link href="/events">
                                    <Calendar className="w-4 h-4 mr-2" />
                                    Browse More Events
                                </Link>
                            </Button>
                            <Button asChild className="flex-1">
                                <Link href="/">
                                    Back to Home
                                </Link>
                            </Button>
                        </div>

                        {/* Help text */}
                        <div className="mt-4 space-y-3 text-center">
                            {orderStatus?.organizerContactEmail ? (
                                <div className="rounded-xl border border-primary/10 bg-primary/5 px-4 py-3 text-sm">
                                    <p className="font-medium text-foreground">Questions about this event?</p>
                                    <p className="mt-1 text-muted-foreground">
                                        Contact {orderStatus.organizerName || 'the organiser'}
                                    </p>
                                    <a
                                        href={`mailto:${orderStatus.organizerContactEmail}`}
                                        className="mt-2 inline-block text-primary hover:underline"
                                    >
                                        {orderStatus.organizerContactEmail}
                                    </a>
                                </div>
                            ) : null}
                            <p className="text-center text-xs text-muted-foreground">
                                Need help?{' '}
                                <Link href="/contact" className="text-primary hover:underline">
                                    Contact us
                                </Link>
                            </p>
                            {handoff && <ManageCookiesButton source="checkout" />}
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}

export default function CheckoutSuccessPage() {
    return (
        <Suspense fallback={<div className="min-h-screen bg-white" />}>
            <CheckoutSuccessContent />
        </Suspense>
    );
}
