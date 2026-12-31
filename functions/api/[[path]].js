// Pages is the public API gateway. The Worker URL is kept server-side in
// the Pages Functions secret WORKER_API_URL and is never sent to browsers.
export async function onRequest({request, env}) {
  let workerOrigin;
  try {
    workerOrigin = new URL(String(env.WORKER_API_URL || "").trim());
  } catch {
    return new Response(JSON.stringify({ error: "API gateway is not configured." }), {
      status: 503,
      headers: { "content-type": "application/json", "cache-control": "no-store" }
    });
  }

  if (workerOrigin.protocol !== "https:" || workerOrigin.username || workerOrigin.password) {
    return new Response(JSON.stringify({ error: "API gateway configuration is invalid." }), {
      status: 503,
      headers: { "content-type": "application/json", "cache-control": "no-store" }
    });
  }

  const incoming = new URL(request.url);
  const upstream = new URL(incoming.pathname + incoming.search, workerOrigin.origin);
  const headers = new Headers(request.headers);
  headers.set("x-forwarded-host", incoming.host);
  headers.set("x-pages-proxy-secret", String(env.WORKER_PROXY_SECRET || ""));
  headers.set("x-forwarded-proto", incoming.protocol.slice(0, -1));

  let upstreamRequest;
  try {
    upstreamRequest = new Request(upstream.toString(), {
      method: request.method,
      headers,
      body: ["GET", "HEAD"].includes(request.method) ? undefined : request.body,
      redirect: "manual"
    });
  } catch {
    return new Response(JSON.stringify({ error: "Unable to forward API request." }), {
      status: 400,
      headers: { "content-type": "application/json", "cache-control": "no-store" }
    });
  }

  const response = await fetch(upstreamRequest);
  const responseHeaders = new Headers(response.headers);
  const location = responseHeaders.get("location");
  if (location) {
    try {
      const redirectUrl = new URL(location, workerOrigin.origin);
      if (redirectUrl.origin === workerOrigin.origin) {
        responseHeaders.set("location", incoming.origin + redirectUrl.pathname + redirectUrl.search + redirectUrl.hash);
      }
    } catch {}
  }
  responseHeaders.set("cache-control", "no-store");
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers: responseHeaders
  });
}
