const DEFAULT_TIMEZONE = 'UTC';

export const getSafeTimeZone = (timeZone?: string | null) => {
    if (!timeZone) {
        return DEFAULT_TIMEZONE;
    }

    try {
        new Intl.DateTimeFormat('en-GB', { timeZone });
        return timeZone;
    } catch {
        return DEFAULT_TIMEZONE;
    }
};

// Reuse the formatter across event cards, keeping the server cache bounded.
export function createEventDateFormatter(options: Intl.DateTimeFormatOptions, locale = 'en-GB') {
    const formatters = new Map<string, Intl.DateTimeFormat>();
    return (zone?: string | null) => {
        const key = zone || DEFAULT_TIMEZONE;
        let formatter = formatters.get(key);
        if (!formatter) {
            formatter = new Intl.DateTimeFormat(locale, { ...options, timeZone: getSafeTimeZone(key) });
            if (formatters.size >= 32) formatters.clear();
            formatters.set(key, formatter);
        }
        return formatter;
    };
}

const eventDate = createEventDateFormatter({ weekday: 'short', day: 'numeric', month: 'long' });
const eventDateWithYear = createEventDateFormatter({ weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' });
const eventTime = createEventDateFormatter({ hour: '2-digit', minute: '2-digit' });

export function formatEventDateTime(
    event: { startDatetime?: string | null; timezone?: string | null },
    includeYear = false,
) {
    if (!event.startDatetime) return { date: 'Date TBD', time: '' };
    const start = new Date(event.startDatetime);
    if (Number.isNaN(start.getTime())) return { date: 'Invalid Date', time: 'Invalid Date' };
    return {
        date: (includeYear ? eventDateWithYear : eventDate)(event.timezone).format(start),
        time: eventTime(event.timezone).format(start),
    };
}

const zoneParts = createEventDateFormatter({
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
}, 'en-US');

const getTimeZoneParts = (date: Date, timeZone?: string) => {
    const parts = zoneParts(timeZone).formatToParts(date);
    const values: Record<string, string> = {};
    for (const part of parts) {
        if (part.type !== 'literal') {
            values[part.type] = part.value;
        }
    }

    return values;
};

const getTimeZoneOffset = (date: Date, timeZone?: string) => {
    const parts = getTimeZoneParts(date, timeZone);
    const year = Number(parts.year);
    const month = Number(parts.month);
    const day = Number(parts.day);
    const hour = Number(parts.hour);
    const minute = Number(parts.minute);
    const second = Number(parts.second);

    if ([year, month, day, hour, minute, second].some((value) => Number.isNaN(value))) {
        return 0;
    }

    const utcTime = Date.UTC(year, month - 1, day, hour, minute, second);
    return utcTime - date.getTime();
};

export const toUtcIsoString = (
    date?: string,
    time?: string | null,
    timeZone?: string,
) => {
    if (!date) {
        return null;
    }

    const safeTime = time && time.trim().length > 0 ? time : '00:00';
    const [year, month, day] = date.split('-').map(Number);
    const [hour, minute] = safeTime.split(':').map(Number);

    if ([year, month, day, hour, minute].some((value) => Number.isNaN(value))) {
        return null;
    }

    const utcDate = new Date(Date.UTC(year, month - 1, day, hour, minute, 0));
    const offset = getTimeZoneOffset(utcDate, timeZone);
    const zonedDate = new Date(utcDate.getTime() - offset);

    if (Number.isNaN(zonedDate.getTime())) {
        return null;
    }

    return zonedDate.toISOString();
};

export const formatDateInTimeZone = (
    iso?: string | null,
    timeZone?: string,
) => {
    if (!iso) {
        return '';
    }

    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) {
        return '';
    }

    const parts = getTimeZoneParts(date, timeZone);
    if (!parts.year || !parts.month || !parts.day) {
        return '';
    }

    return `${parts.year}-${parts.month}-${parts.day}`;
};

export const formatTimeInTimeZone = (
    iso?: string | null,
    timeZone?: string,
) => {
    if (!iso) {
        return '';
    }

    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) {
        return '';
    }

    const parts = getTimeZoneParts(date, timeZone);
    if (!parts.hour || !parts.minute) {
        return '';
    }

    return `${parts.hour}:${parts.minute}`;
};
