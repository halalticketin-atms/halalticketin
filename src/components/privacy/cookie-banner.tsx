'use client';

import { useState } from 'react';
import { usePathname } from 'next/navigation';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { Switch } from '@/components/ui/switch';
import { useCookieConsent } from '@/context/cookie-consent-context';
import { cn } from '@/lib/utils';

function CookiePreferencesDialog() {
    const isEmbedRoute = Boolean(usePathname()?.startsWith('/embed'));
    const {
        analyticsPreference, marketingPreference, isOptionalTrackingRestricted, isConsentIdentityUnverified, consentSource,
        closeBanner, rejectOptional, savePreferences,
    } = useCookieConsent();
    const [analytics, setAnalytics] = useState(analyticsPreference);
    const [marketing, setMarketing] = useState(marketingPreference);
    const canEnableOptional = !isOptionalTrackingRestricted && !isConsentIdentityUnverified;
    const switchClass = cn(
        'border-muted-foreground',
        isEmbedRoute && 'min-h-0! min-w-0! [&_[data-slot=switch-thumb]]:bg-card-foreground [&_[data-slot=switch-thumb][data-state=checked]]:bg-primary-foreground',
    );

    return (
        <Dialog open onOpenChange={(open) => { if (!open) closeBanner(); }}>
            <DialogContent
                className={isEmbedRoute ? 'bg-card text-card-foreground' : undefined}
                onCloseAutoFocus={(event) => {
                    const source = consentSource === 'footer' || consentSource === 'embed' ? 'footer' : 'banner';
                    const trigger = document.querySelector<HTMLElement>(`[data-cookie-preferences-trigger="${source}"]`) ??
                        document.querySelector<HTMLElement>('[data-cookie-preferences-trigger]');
                    if (trigger) {
                        event.preventDefault();
                        trigger.focus();
                    }
                }}
            >
                <DialogHeader>
                    <DialogTitle>Cookie preferences</DialogTitle>
                    <DialogDescription>
                        {isOptionalTrackingRestricted
                            ? 'Optional tracking is off for buyers under 18. Essential storage keeps booking available.'
                            : isConsentIdentityUnverified
                                ? 'Optional tracking stays off until we can confirm your account. You can continue booking.'
                                : 'Essential storage is always on. You can change your analytics and marketing choices at any time.'}
                    </DialogDescription>
                </DialogHeader>
                <div className="space-y-4 py-2">
                    <label htmlFor="cookie-analytics" className="flex cursor-pointer items-center justify-between gap-3 rounded-lg border p-4">
                        <span>
                            <span id="cookie-analytics-label" className="block font-medium">Analytics storage</span>
                            <span id="cookie-analytics-description" className="block text-sm text-muted-foreground">
                                Helps organisers measure event page visits, checkout and ticket sales, including through Google Analytics and our campaign reports.
                            </span>
                        </span>
                        <Switch
                            id="cookie-analytics"
                            aria-labelledby="cookie-analytics-label"
                            aria-describedby="cookie-analytics-description"
                            checked={canEnableOptional && analytics}
                            disabled={!canEnableOptional}
                            onCheckedChange={setAnalytics}
                            className={switchClass}
                        />
                    </label>
                    <label htmlFor="cookie-marketing" className="flex cursor-pointer items-center justify-between gap-3 rounded-lg border p-4">
                        <span>
                            <span id="cookie-marketing-label" className="block font-medium">Marketing storage</span>
                            <span id="cookie-marketing-description" className="block text-sm text-muted-foreground">
                                Helps organisers measure ads through Meta, TikTok and Google Ads. If you buy a ticket, we may also report the purchase to their configured ad provider.
                            </span>
                        </span>
                        <Switch
                            id="cookie-marketing"
                            aria-labelledby="cookie-marketing-label"
                            aria-describedby="cookie-marketing-description"
                            checked={canEnableOptional && marketing}
                            disabled={!canEnableOptional}
                            onCheckedChange={setMarketing}
                            className={switchClass}
                        />
                    </label>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <Link
                        href="/cookie-policy"
                        target="_blank"
                        rel="noreferrer"
                        className="text-sm text-muted-foreground underline underline-offset-2"
                    >
                        Cookie policy
                    </Link>
                    <div className="flex flex-wrap gap-2">
                        <Button variant="outline" onClick={rejectOptional}>Reject optional</Button>
                        <Button variant="outline" onClick={() => savePreferences({ analytics, marketing })} disabled={!canEnableOptional}>
                            Save preferences
                        </Button>
                    </div>
                </div>
            </DialogContent>
        </Dialog>
    );
}

export function CookieBanner() {
    const isEmbedRoute = Boolean(usePathname()?.startsWith('/embed'));
    const {
        isBannerVisible,
        showDetailedPreferences,
        consentSource,
        analyticsPreference,
        marketingPreference,
        acceptAll,
        rejectOptional,
        openPreferences,
    } = useCookieConsent();

    if (!isBannerVisible) return null;
    if (showDetailedPreferences) {
        return <CookiePreferencesDialog key={`${analyticsPreference}:${marketingPreference}`} />;
    }

    const description = consentSource === 'checkout'
        ? 'Optional analytics and marketing help the organiser measure checkout starts and purchases. They only run after you opt in.'
        : 'Essential storage keeps booking working. Optional analytics and marketing help organisers understand how people find their events. They only run after you opt in.';
    const policyLinkProps = isEmbedRoute ? { target: '_blank', rel: 'noreferrer' } : {};

    return (
        <div
            className={cn(
                'fixed z-50 max-h-[calc(100dvh-1.5rem)] overflow-y-auto overscroll-contain rounded-2xl border bg-card p-4 text-card-foreground shadow-xl',
                isEmbedRoute
                    ? 'right-3 bottom-3 w-[calc(100%-1.5rem)] max-w-[320px]'
                    : 'right-4 bottom-4 w-[calc(100%-2rem)] max-w-sm sm:p-5',
            )}
        >
            <h2 className="text-base font-semibold">We use cookies</h2>
            <p className="mt-1 text-sm text-muted-foreground">{description}</p>
            <div className="mt-3 flex flex-wrap items-center gap-2">
                <Button variant="outline" onClick={acceptAll} size="sm" className="min-h-11 flex-1">Accept all</Button>
                <Button variant="outline" onClick={rejectOptional} size="sm" className="min-h-11 flex-1">Reject optional</Button>
            </div>
            <button
                type="button"
                data-cookie-preferences-trigger="banner"
                onClick={() => openPreferences(consentSource)}
                className="mt-1 min-h-11 text-sm text-muted-foreground underline underline-offset-2 hover:text-foreground"
            >
                Manage settings
            </button>
            <div className="flex flex-wrap items-center gap-x-3 text-xs text-muted-foreground">
                <Link href="/cookie-policy" {...policyLinkProps} className="underline underline-offset-2">Cookie policy</Link>
                <Link href="/privacy" {...policyLinkProps} className="underline underline-offset-2">Privacy policy</Link>
            </div>
        </div>
    );
}
