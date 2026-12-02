import { readFileSync } from 'node:fs';
import { createServer, request } from 'node:http';
import { createServer as createHttpsServer, request as requestHttps } from 'node:https';
import { connect, type AddressInfo, type Server, type Socket } from 'node:net';
import path from 'node:path';

export const organiserOrigin = 'https://organiser.example';
export const ticketsOrigin = 'https://tickets.test';

async function listen(server: Server) {
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  return (server.address() as AddressInfo).port;
}

export async function startCheckoutProxy(appUrl: string, stripeUrl: string, stripeReturnUrl: string, browserStripeUrl = stripeUrl) {
  const loopback = new URL(appUrl);
  if (!['localhost', '127.0.0.1', '[::1]'].includes(loopback.hostname)) {
    throw new Error('Run the embedded checkout regression against a loopback app server');
  }
  const stripe = new URL(browserStripeUrl);
  const sockets = new Set<Socket>();
  const allowedHosts = new Set([organiserOrigin, ticketsOrigin, stripe.origin].map((origin) => new URL(origin).host));
  const https = createHttpsServer({
    // Test-only certificate and public fixture key. No trust store is modified.
    cert: readFileSync(path.join(__dirname, 'fixture-cert.pem')),
    key: readFileSync(path.join(__dirname, 'fixture-key.pem')),
  }, (incoming, outgoing) => {
    if (incoming.headers.host === stripe.host && incoming.url === stripe.pathname && incoming.method === 'GET') {
      outgoing.writeHead(200, { 'content-type': 'text/html' });
      outgoing.end(`<!doctype html><a href="${stripeReturnUrl.replace('&', '&amp;')}">Pay on Stripe</a>`);
      return;
    }
    if (incoming.headers.host !== new URL(ticketsOrigin).host) {
      outgoing.writeHead(404).end();
      return;
    }
    const browserUrl = new URL(incoming.url ?? '/', ticketsOrigin);
    const upstreamUrl = new URL(loopback);
    upstreamUrl.pathname = browserUrl.pathname;
    upstreamUrl.search = browserUrl.search;
    const forward = upstreamUrl.protocol === 'https:' ? requestHttps : request;
    const upstream = forward(upstreamUrl, {
      method: incoming.method,
      headers: {
        ...incoming.headers,
        'x-forwarded-host': incoming.headers.host,
        'x-forwarded-proto': 'https',
        'x-forwarded-port': '443',
      },
    }, (response) => {
      // WebKit will not accept the fixture certificate for Stripe's real HSTS
      // host. Map only the real handoff route's exact synthetic destination.
      if (response.statusCode === 303 && response.headers.location === stripeUrl) {
        response.headers.location = browserStripeUrl;
      }
      outgoing.writeHead(response.statusCode ?? 502, response.headers);
      response.on('error', () => outgoing.destroy());
      response.pipe(outgoing);
    });
    upstream.on('error', () => {
      if (!outgoing.headersSent) outgoing.writeHead(502);
      outgoing.end();
    });
    incoming.on('error', () => upstream.destroy());
    outgoing.on('close', () => {
      if (!outgoing.writableFinished) upstream.destroy();
    });
    incoming.pipe(upstream);
  });
  const proxy = createServer((_request, response) => response.writeHead(403).end());
  for (const server of [https, proxy]) {
    server.on('connection', (socket) => {
      sockets.add(socket);
      socket.on('error', () => socket.destroy());
      socket.once('close', () => sockets.delete(socket));
    });
  }
  const httpsPort = await listen(https);
  proxy.on('connect', (incoming, browser, head) => {
    if (!incoming.url?.endsWith(':443') || !allowedHosts.has(incoming.url.slice(0, -4))) {
      browser.end('HTTP/1.1 403 Forbidden\r\n\r\n');
      return;
    }
    const tunnel = connect(httpsPort, '127.0.0.1', () => {
      browser.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      tunnel.write(head);
      browser.pipe(tunnel).pipe(browser);
    });
    browser.on('error', () => tunnel.destroy());
    tunnel.on('error', () => browser.destroy());
  });
  const proxyPort = await listen(proxy);
  return {
    url: `http://127.0.0.1:${proxyPort}`,
    async close() {
      for (const socket of sockets) socket.destroy();
      await Promise.all([https, proxy].map((server) =>
        new Promise<void>((resolve) => server.close(() => resolve()))));
    },
  };
}
