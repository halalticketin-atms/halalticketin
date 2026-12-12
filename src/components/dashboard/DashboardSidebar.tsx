'use client';

import { useEffect } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import Link from 'next/link';
import Image from 'next/image';
import {
    LayoutDashboard,
    Calendar,
    BarChart3,
    Settings,
    LogOut,
    Receipt,
    ScanLine,
    Users,
    Mail,
    Wallet,
    Lock,
    Handshake,
    Plus,
    User,
    X,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { OrganizerSwitcher } from './OrganizerSwitcher';
import { buildDashboardPath } from '@/lib/organizer-path';
import { useAuth } from '@/context/auth-context';
import { useOrganizers } from '@/context/organizer-context';
import type { OrganizerRole } from '@/types';
import {
    Tooltip,
    TooltipContent,
    TooltipProvider,
    TooltipTrigger,
} from '@/components/ui/tooltip';
import {
    Sheet,
    SheetContent,
    SheetDescription,
    SheetTitle,
} from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';

export interface DashboardNavItem {
    title: string;
    href: string;
    icon: React.ElementType;
    // Roles that can access this item (empty = all roles)
    allowedRoles?: OrganizerRole[];
    // Partner items get the faint gold fill and glint used by the wizard's Sponsorship step.
    accent?: 'gold';
}

interface DashboardSidebarProps {
    organizerId?: string;
    mobileOpen?: boolean;
    onMobileOpenChange?: (open: boolean) => void;
}

// Define which roles can access which nav items
// Empty array means all roles can access
export const buildDashboardNavItems = (organizerId?: string): DashboardNavItem[] => {
    const base = organizerId ? buildDashboardPath(organizerId) : '/dashboard';
    return [
        {
            title: 'Overview',
            href: base,
            icon: LayoutDashboard,
            allowedRoles: ['owner', 'co_owner', 'admin', 'editor'] // check_in excluded
        },
        {
            title: 'My Events',
            href: `${base}/events`,
            icon: Calendar,
            allowedRoles: ['owner', 'co_owner', 'admin', 'editor'] // check_in excluded
        },
        {
            title: 'Orders & Tickets',
            href: `${base}/orders`,
            icon: Receipt,
            allowedRoles: ['owner', 'co_owner', 'admin', 'editor'] // check_in excluded
        },
        {
            title: 'Email Attendees',
            href: `${base}/email-attendees`,
            icon: Mail,
            allowedRoles: ['owner', 'co_owner', 'admin', 'editor'] // check_in excluded
        },
        {
            title: 'Team',
            href: `${base}/team`,
            icon: Users,
            allowedRoles: ['owner', 'co_owner', 'admin'] // editor, check_in excluded
        },
        {
            title: 'Check-in',
            href: `${base}/check-in`,
            icon: ScanLine,
            // All roles can access check-in
        },
        {
            title: 'Analytics',
            href: `${base}/analytics`,
            icon: BarChart3,
            allowedRoles: ['owner', 'co_owner', 'admin', 'editor'] // check_in excluded
        },
        {
            title: 'Credits',
            href: `${base}/billing`,
            icon: Wallet,
            allowedRoles: ['owner', 'co_owner'] // admin, editor, check_in excluded
        },
        {
            title: 'Sponsorship',
            href: `${base}/sponsorship`,
            icon: Handshake,
            allowedRoles: ['owner', 'co_owner', 'admin', 'editor'], // check_in excluded
            accent: 'gold',
        },
    ];
};

const bottomNavItems: DashboardNavItem[] = [{ title: 'Settings', href: '/settings', icon: Settings }];

function isNavItemActive(pathname: string, href: string, organizerId?: string): boolean {
    const overviewHref = organizerId ? buildDashboardPath(organizerId) : '/dashboard';
    if (href === overviewHref) {
        return pathname === overviewHref;
    }
    if (href === '/dashboard') {
        return pathname === '/dashboard';
    }
    return pathname.startsWith(href);
}

function canRoleAccessItem(item: DashboardNavItem, role: OrganizerRole): boolean {
    if (!item.allowedRoles || item.allowedRoles.length === 0) {
        return true;
    }
    return item.allowedRoles.includes(role);
}

function SidebarNavLink({
    item,
    active,
    hasAccess,
    showTooltip = true,
    onNavigate,
}: {
    item: DashboardNavItem;
    active: boolean;
    hasAccess: boolean;
    showTooltip?: boolean;
    onNavigate?: () => void;
}) {
    if (!hasAccess) {
        const disabledRow = (
            <div
                aria-disabled="true"
                className={cn(
                    'flex min-h-[44px] items-center gap-3 px-4 py-2.5 lg:py-3 rounded-xl text-sm font-medium cursor-not-allowed',
                    'text-muted-foreground/50'
                )}
            >
                <item.icon className="h-5 w-5 shrink-0" />
                <span className="flex-1">{item.title}</span>
                <Lock className="h-3.5 w-3.5 text-muted-foreground/40" />
            </div>
        );

        if (!showTooltip) {
            return disabledRow;
        }

        return (
            <TooltipProvider delayDuration={100}>
                <Tooltip>
                    <TooltipTrigger asChild>{disabledRow}</TooltipTrigger>
                    <TooltipContent side="right" className="text-xs">
                        You don&apos;t have access to this feature
                    </TooltipContent>
                </Tooltip>
            </TooltipProvider>
        );
    }

    return (
        <Link
            href={item.href}
            aria-current={active ? 'page' : undefined}
            onClick={onNavigate}
            className={cn(
                'flex min-h-[40px] items-center gap-3 px-4 py-2 lg:py-3 rounded-xl transition-colors lg:transition-all text-sm font-medium touch-manipulation',
                item.accent === 'gold'
                    ? cn(
                        'gold-glint bg-[#D4AF37]/15 shadow-[inset_0_1px_0_rgba(255,255,255,0.7)]',
                        active ? 'text-[#5E4510] ring-1 ring-inset ring-[#D4AF37]/50' : 'text-[#7A5C1A] hover:bg-[#D4AF37]/20',
                    )
                    : active
                        ? 'bg-primary text-primary-foreground shadow-md shadow-primary/20'
                        : 'text-muted-foreground hover:text-foreground hover:bg-muted active:bg-muted/80'
            )}
        >
            <item.icon className="h-5 w-5 shrink-0" />
            <span>{item.title}</span>
        </Link>
    );
}

interface DashboardMobileNavContentProps {
    organizerId?: string;
    onNavigate?: () => void;
    onClose?: () => void;
}

/**
 * Mobile web slide-over drawer body for organiser dashboard navigation.
 * Keeps management destinations hidden until organiser role is known and hides
 * management tabs for check_in staff.
 */
export function DashboardMobileNavContent({
    organizerId,
    onNavigate,
    onClose,
}: DashboardMobileNavContentProps) {
    const pathname = usePathname();
    const router = useRouter();
    const { signOut } = useAuth();
    const { organizers, activeOrganizerId } = useOrganizers();

    const activeOrganizer = organizers.find((org) => org.id === (organizerId || activeOrganizerId));
    const role = activeOrganizer?.role as OrganizerRole | undefined;
    const isCheckInOnly = role === 'check_in';
    const mainNavItems = buildDashboardNavItems(organizerId);
    const logoHref = organizerId
        ? buildDashboardPath(organizerId, isCheckInOnly ? '/check-in' : '')
        : '/dashboard';

    // Wait until organiser role is known before rendering role-gated navigation.
    if (!role) {
        return null;
    }

    const visibleNavItems = isCheckInOnly
        ? mainNavItems.filter((item) => canRoleAccessItem(item, role))
        : mainNavItems;

    const handleSignOut = () => {
        onNavigate?.();
        signOut();
        router.push('/login');
    };

    return (
        <div className="flex h-full min-h-[26rem] flex-col bg-card">
            {/* Drawer Header */}
            <div className="flex h-16 shrink-0 items-center justify-between border-b border-border/50 px-4">
                <Link
                    href={logoHref}
                    onClick={onNavigate}
                    className="flex items-center gap-2 py-1 pl-1 touch-manipulation"
                >
                    <Image
                        src="/logos/HTlogocr.png"
                        alt="HalalTicketin' Logo"
                        width={120}
                        height={45}
                        className="h-7 w-auto"
                        priority
                    />
                </Link>
                <button
                    type="button"
                    onClick={onClose ?? onNavigate}
                    aria-label="Close navigation menu"
                    className="inline-flex h-11 w-11 items-center justify-center rounded-xl text-muted-foreground hover:bg-muted hover:text-foreground active:bg-muted/80 transition-colors touch-manipulation"
                >
                    <X className="h-5 w-5" />
                </button>
            </div>

            <div className="shrink-0 [&_>div]:py-2.5">
                <OrganizerSwitcher size="md" onSelect={onNavigate} />
            </div>

            {/* Main Navigation */}
            <nav aria-label="Organiser navigation" className="flex-1 overflow-y-auto overscroll-y-contain px-3 pt-1 pb-2 space-y-0.5">
                <p className="text-[11px] font-medium text-muted-foreground uppercase tracking-wider px-3 mb-1">
                    Menu
                </p>
                {visibleNavItems.map((item) => (
                    <SidebarNavLink
                        key={item.href}
                        item={item}
                        active={isNavItemActive(pathname, item.href, organizerId)}
                        hasAccess={canRoleAccessItem(item, role)}
                        showTooltip={false}
                        onNavigate={onNavigate}
                    />
                ))}
            </nav>

            {/* Bottom Actions */}
            <div className="shrink-0 border-t border-border/50 bg-card px-3 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] space-y-0.5">
                {!isCheckInOnly && (
                    <Button
                        className="mb-1.5 h-10 w-full rounded-xl bg-gradient-to-r from-[var(--brand-cyan)] to-[var(--brand-teal)] font-semibold text-white shadow-sm hover:opacity-90"
                        asChild
                    >
                        <Link href="/events/new" onClick={onNavigate}>
                            <Plus className="h-4 w-4" />
                            Create Event
                        </Link>
                    </Button>
                )}

                <SidebarNavLink
                    item={{ title: 'Profile', href: '/profile', icon: User }}
                    active={isNavItemActive(pathname, '/profile', organizerId)}
                    hasAccess
                    showTooltip={false}
                    onNavigate={onNavigate}
                />
                {!isCheckInOnly && bottomNavItems.map((item) => (
                    <SidebarNavLink
                        key={item.href}
                        item={item}
                        active={isNavItemActive(pathname, item.href, organizerId)}
                        hasAccess
                        showTooltip={false}
                        onNavigate={onNavigate}
                    />
                ))}
                <button
                    type="button"
                    className={cn(
                        'flex min-h-[40px] w-full items-center gap-3 px-4 py-2 rounded-xl transition-colors text-sm font-medium touch-manipulation',
                        'text-muted-foreground hover:text-red-600 hover:bg-red-50 active:bg-red-100/70 dark:hover:bg-red-950/20'
                    )}
                    onClick={handleSignOut}
                >
                    <LogOut className="h-4 w-4 shrink-0" />
                    <span>Sign Out</span>
                </button>
            </div>
        </div>
    );
}

function useDrawerPreview(
    userId: string | undefined,
    onOverview: boolean,
    mobileOpen: boolean,
    onOpenChange: DashboardSidebarProps['onMobileOpenChange'],
) {
    const key = userId ? `halal-ticketin:drawer-preview:${userId}` : null;
    useEffect(() => {
        if (!mobileOpen || !key) return;
        try {
            localStorage.setItem(key, 'seen');
        } catch {
            // Storage can be unavailable in private browsing.
        }
    }, [key, mobileOpen]);

    useEffect(() => {
        if (!key || !onOpenChange || !onOverview || document.hidden) return;
        const eligible = window.matchMedia('(max-width: 1023px) and (prefers-reduced-motion: no-preference)');
        if (!eligible.matches) return;
        try {
            if (localStorage.getItem(key)) return;
        } catch {
            return;
        }

        // A gesture before the preview cancels it. During the preview it hands control to the user.
        const listeners = new AbortController();
        let closeTimer: number | undefined;
        const openTimer = window.setTimeout(() => {
            if (document.hidden || !eligible.matches || document.activeElement !== document.body ||
                document.querySelector('[role="dialog"][data-state="open"]')) return;
            onOpenChange(true);
            closeTimer = window.setTimeout(() => {
                onOpenChange(false);
                listeners.abort();
            }, 1400);
        }, 450);

        const cancel = () => {
            window.clearTimeout(openTimer);
            window.clearTimeout(closeTimer);
            listeners.abort();
        };
        for (const event of ['pointerdown', 'keydown', 'wheel', 'touchstart']) {
            window.addEventListener(event, cancel, { capture: true, passive: true, signal: listeners.signal });
        }
        document.addEventListener('visibilitychange', cancel, { signal: listeners.signal });
        eligible.addEventListener('change', cancel, { signal: listeners.signal });
        return cancel;
    }, [key, onOverview, onOpenChange]);
}

export function DashboardSidebar({
    organizerId,
    mobileOpen = false,
    onMobileOpenChange,
}: DashboardSidebarProps) {
    const pathname = usePathname();
    const { user, signOut } = useAuth();
    const { organizers, activeOrganizerId } = useOrganizers();
    const mainNavItems = buildDashboardNavItems(organizerId);
    const logoHref = organizerId ? buildDashboardPath(organizerId) : '/dashboard';

    // Get the current user's role for the active organizer
    const activeOrganizer = organizers.find((org) => org.id === (organizerId || activeOrganizerId));
    const userRole = (activeOrganizer?.role as OrganizerRole) || 'check_in';
    useDrawerPreview(
        user?.id,
        !!organizerId && activeOrganizer?.status === 'active' && userRole !== 'check_in'
            && pathname === buildDashboardPath(organizerId),
        mobileOpen,
        onMobileOpenChange,
    );
    const closeMobileDrawer = () => onMobileOpenChange?.(false);

    return (
        <>
            {/* Mobile Slide-Over Side Panel (< lg only) */}
            {onMobileOpenChange && (
                <Sheet open={mobileOpen} onOpenChange={onMobileOpenChange}>
                    <SheetContent
                        id="mobile-dashboard-drawer"
                        side="right"
                        hideCloseButton
                        className="w-[min(85vw,320px)] max-w-[320px] gap-0 p-0 pt-[env(safe-area-inset-top)] lg:hidden data-[state=open]:duration-200 data-[state=closed]:duration-150"
                    >
                        <SheetTitle className="sr-only">Organiser navigation</SheetTitle>
                        <SheetDescription className="sr-only">
                            Switch organisers and navigate between dashboard sections.
                        </SheetDescription>
                        <DashboardMobileNavContent
                            organizerId={organizerId}
                            onNavigate={closeMobileDrawer}
                            onClose={closeMobileDrawer}
                        />
                    </SheetContent>
                </Sheet>
            )}

            {/* Desktop Sidebar - Always visible on lg+ screens */}
            <aside className="fixed left-0 top-0 z-40 hidden h-[100dvh] w-[280px] flex-col overflow-y-auto overscroll-y-contain border-r border-border/50 bg-card shadow-sm lg:flex">
                {/* Brand: bottom edge aligns with the top bar to read as one line */}
                <div className="flex h-16 shrink-0 items-center border-b border-border/50 px-5">
                    <Link href={logoHref} className="flex items-center gap-2">
                        <Image
                            src="/logos/HTlogocr.png"
                            alt="HalalTicketin' Logo"
                            width={120}
                            height={45}
                            className="h-8 w-auto"
                            priority
                        />
                    </Link>
                </div>

                {/* Organiser switcher, with no divider, blends into the nav below */}
                <div className="shrink-0">
                    <OrganizerSwitcher size="lg" />
                </div>

                {/* Main Navigation */}
                <nav className="flex-1 flex flex-col justify-start px-4 pt-4 space-y-2">
                    <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider px-4 mb-2">
                        Menu
                    </p>
                    {mainNavItems.map((item) => (
                        <SidebarNavLink
                            key={item.href}
                            item={item}
                            active={isNavItemActive(pathname, item.href, organizerId)}
                            hasAccess={canRoleAccessItem(item, userRole)}
                        />
                    ))}
                </nav>

                {/* Bottom Navigation */}
                <div className="shrink-0 p-4 border-t border-border/50 space-y-1 bg-card">
                    {bottomNavItems.map((item) => (
                        <SidebarNavLink
                            key={item.href}
                            item={item}
                            active={isNavItemActive(pathname, item.href, organizerId)}
                            hasAccess
                        />
                    ))}
                    <button
                        type="button"
                        className={cn(
                            'w-full flex items-center gap-3 px-4 py-3 rounded-xl transition-colors text-sm font-medium',
                            'text-muted-foreground hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/20'
                        )}
                        onClick={() => signOut()}
                    >
                        <LogOut className="h-5 w-5 shrink-0" />
                        <span>Sign Out</span>
                    </button>
                </div>
            </aside>
        </>
    );
}
