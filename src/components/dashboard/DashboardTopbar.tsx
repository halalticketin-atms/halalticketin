'use client';

import Link from 'next/link';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import { ArrowLeft, Menu } from 'lucide-react';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useAuth } from '@/context/auth-context';
import { useOrganizers } from '@/context/organizer-context';
import { buildDashboardPath } from '@/lib/organizer-path';

interface DashboardTopbarProps {
    organizerId?: string;
    mobileMenuOpen?: boolean;
    onMobileMenuToggle?: () => void;
}

/**
 * Sticky application top bar above the organiser dashboard content area.
 * - Desktop (lg+): pairs with the fixed DashboardSidebar ("Back to site", Create Event, Account menu).
 * - Mobile web (< lg): replaces the floating marketing header with a burger toggle for the left
 *   organiser drawer, the brand logo on the left, and a "Back to site" button on the right.
 */
export function DashboardTopbar({
    organizerId,
    mobileMenuOpen = false,
    onMobileMenuToggle,
}: DashboardTopbarProps) {
    const router = useRouter();
    const { user, signOut } = useAuth();
    const { organizers, activeOrganizerId } = useOrganizers();

    const activeOrganizer = organizers.find((org) => org.id === (organizerId || activeOrganizerId));
    const isCheckInOnly = activeOrganizer?.role === 'check_in';
    const logoHref = organizerId
        ? buildDashboardPath(organizerId, isCheckInOnly ? '/check-in' : '')
        : '/dashboard';

    const displayName = user?.name || user?.email || 'User';
    const displayEmail = user?.email || '';
    const avatarInitial = displayName.charAt(0).toUpperCase();

    const handleSignOut = () => {
        signOut();
        router.push('/login');
    };

    return (
        <header className="sticky top-0 z-30 border-b border-border/50 bg-card/95 pt-[env(safe-area-inset-top)] lg:bg-card/80 lg:backdrop-blur-md lg:supports-[backdrop-filter]:bg-card/70">
            <div className="flex h-16 items-center gap-3 px-4 lg:px-6">
                {/* Mobile left controls: side-panel burger + logo */}
                <div className="flex min-w-0 items-center gap-2 lg:hidden">
                    <button
                        type="button"
                        onClick={onMobileMenuToggle}
                        aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
                        aria-expanded={mobileMenuOpen}
                        aria-controls="mobile-dashboard-drawer"
                        className="inline-flex h-11 w-11 -ml-1.5 shrink-0 items-center justify-center rounded-xl text-foreground hover:bg-muted active:bg-muted/80 transition-colors touch-manipulation"
                    >
                        <Menu className="h-5 w-5" />
                    </button>
                    <Link
                        href={logoHref}
                        className="flex shrink-0 items-center py-1 touch-manipulation"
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
                </div>

                {/* Mobile right action: Back to website */}
                <Link
                    href="/"
                    className="ml-auto inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full border border-border/80 bg-background px-3.5 text-sm font-medium text-foreground shadow-2xs transition-colors hover:bg-muted active:bg-muted/80 touch-manipulation whitespace-nowrap lg:hidden"
                >
                    <ArrowLeft className="h-4 w-4 shrink-0" />
                    <span>Back to site</span>
                </Link>

                {/* Desktop left action: Back to site */}
                <Link
                    href="/"
                    className="hidden items-center gap-2 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground lg:flex"
                >
                    <ArrowLeft className="h-4 w-4" />
                    Back to site
                </Link>

                {/* Desktop right actions: Create Event + Account menu */}
                <div className="ml-auto hidden items-center gap-3 lg:flex">
                    <Button
                        className="rounded-full bg-gradient-to-r from-[var(--brand-cyan)] to-[var(--brand-teal)] px-6 font-semibold text-white shadow-md hover:opacity-90"
                        asChild
                    >
                        <Link href="/events/new">Create Event</Link>
                    </Button>

                    <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                            <Button
                                variant="ghost"
                                className="relative h-9 w-9 rounded-full p-0 ring-2 ring-white transition-shadow hover:ring-[var(--brand-cyan)]"
                                aria-label="Account menu"
                            >
                                <Avatar className="h-9 w-9">
                                    <AvatarImage src={user?.avatarUrl ?? undefined} alt={displayName} className="object-cover" />
                                    <AvatarFallback className="bg-[var(--brand-mint)] font-bold text-[var(--brand-teal)]">
                                        {avatarInitial}
                                    </AvatarFallback>
                                </Avatar>
                            </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent className="w-56 bg-white shadow-xl" align="end" forceMount>
                            <DropdownMenuLabel className="font-normal">
                                <div className="flex flex-col space-y-1">
                                    <p className="truncate text-sm font-medium">{displayName}</p>
                                    {displayEmail && (
                                        <p className="truncate text-xs text-muted-foreground">{displayEmail}</p>
                                    )}
                                </div>
                            </DropdownMenuLabel>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem asChild>
                                <Link href="/profile">Profile</Link>
                            </DropdownMenuItem>
                            <DropdownMenuItem asChild>
                                <Link href="/settings">Settings</Link>
                            </DropdownMenuItem>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem
                                onClick={(e) => {
                                    e.preventDefault();
                                    handleSignOut();
                                }}
                            >
                                Sign Out
                            </DropdownMenuItem>
                        </DropdownMenuContent>
                    </DropdownMenu>
                </div>
            </div>
        </header>
    );
}
