export const getCookieDomains = () => {
    if (typeof window === 'undefined') {
        return [null];
    }

    const hostname = window.location.hostname;
    const labels = hostname.split('.').filter(Boolean);
    const registrableDomain = labels.length >= 2 ? labels.slice(-2).join('.') : hostname;

    return Array.from(new Set([
        null,
        hostname,
        `.${hostname}`,
        registrableDomain,
        `.${registrableDomain}`,
    ]));
};
