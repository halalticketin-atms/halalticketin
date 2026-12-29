const formatters = new Map<string, Intl.NumberFormat>();

export function formatCurrency(amount: number, currency: string, fallbackSymbol = '£'): string {
    try {
        let formatter = formatters.get(currency);
        if (!formatter) {
            formatter = new Intl.NumberFormat('en-GB', { style: 'currency', currency });
            if (formatters.size >= 32) formatters.clear();
            formatters.set(currency, formatter);
        }
        return formatter.format(amount);
    } catch {
        return `${fallbackSymbol}${amount.toFixed(2)}`;
    }
}

export function buildRevenueSplitLabel(ticketRevenue: number, donationRevenue: number, currency: string) {
    if (donationRevenue > 0) {
        return `Tickets ${formatCurrency(ticketRevenue, currency)} • Donations ${formatCurrency(donationRevenue, currency)}`;
    }
}
