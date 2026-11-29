const calendarDateFormatter = new Intl.DateTimeFormat('en-GB', {
    dateStyle: 'long',
    timeZone: 'UTC',
});

export function formatCalendarDate(value: string): string {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;

    const date = new Date(value);
    if (Number.isNaN(date.getTime()) || date.getUTCFullYear() === 0 || date.toISOString().slice(0, 10) !== value) {
        return value;
    }

    return calendarDateFormatter.format(date);
}
