export interface CheckoutProof {
    accessToken?: string;
    sessionId?: string;
}

const checkoutProofKey = (orderId: string) => `ht-checkout-proof:${orderId}`;

export function readCheckoutProof(orderId: string): CheckoutProof {
    try {
        const saved = JSON.parse(window.sessionStorage.getItem(checkoutProofKey(orderId)) ?? 'null');
        return {
            accessToken: typeof saved?.accessToken === 'string' ? saved.accessToken : undefined,
            sessionId: typeof saved?.sessionId === 'string' ? saved.sessionId : undefined,
        };
    } catch { return {}; }
}

// Capture before purchase tracking; fragments also keep new free-order proof out of HTTP logs.
export function captureCheckoutProof(orderId: string): CheckoutProof {
    const url = new URL(window.location.href);
    const fragment = new URLSearchParams(url.hash.slice(1));
    const urlProof: CheckoutProof = {
        accessToken: fragment.get('access') ?? url.searchParams.get('access') ?? undefined,
        sessionId: fragment.get('session_id') ?? url.searchParams.get('session_id') ?? undefined,
    };
    const proof = urlProof.accessToken || urlProof.sessionId ? urlProof : readCheckoutProof(orderId);
    if (urlProof.accessToken || urlProof.sessionId) {
        try { window.sessionStorage.setItem(checkoutProofKey(orderId), JSON.stringify(proof)); }
        catch { /* The in-memory proof still supports this visit. */ }
    }
    for (const key of ['access', 'session_id']) {
        url.searchParams.delete(key);
        fragment.delete(key);
    }
    url.hash = fragment.toString();
    window.history.replaceState(window.history.state, '', url.toString());
    return proof;
}
