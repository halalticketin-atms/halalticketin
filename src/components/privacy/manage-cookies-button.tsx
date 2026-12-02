'use client';

import { cn } from '@/lib/utils';
import { useCookieConsent } from '@/context/cookie-consent-context';
import type { ConsentEventSource } from '@/lib/consent-events';

export function ManageCookiesButton({ className, source = 'footer' }: { className?: string; source?: ConsentEventSource }) {
    const { openPreferences } = useCookieConsent();

    return (
        <button
            type="button"
            data-cookie-preferences-trigger="footer"
            onClick={() => openPreferences(source)}
            className={cn(
                'inline-flex min-h-8 items-center rounded-md px-2 -ml-2 text-sm text-muted-foreground hover:text-foreground transition-colors text-left',
                className,
            )}
        >
            Manage cookies
        </button>
    );
}
