export async function onRequest({request}) {
  const origin = new URL(request.url).origin;
  const title = "Dubai Luxury Real Estate Website Performance Engineering";
  const description = "Mobile speed, property media delivery and conversion-path diagnostics for luxury real estate.";
  const path = new URL(request.url).pathname;
  const html = '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + title + ' | Umme Hiba &amp; Partners</title><meta name="description" content="' + description + '"><link rel="canonical" href="' + origin + path + '"><meta name="robots" content="index,follow"></head><body style="margin:0;background:#09090b;color:#f4f4f5;font:16px system-ui;max-width:850px;padding:12vh 24px;margin-inline:auto"><p style="color:#a7f3d0;letter-spacing:.12em">UMME HIBA &amp; PARTNERS · LONDON</p><h1>' + title + '</h1><p style="color:#a1a1aa;line-height:1.8">' + description + '</p><p>Request a measured website audit and receive a diagnostic based on available PageSpeed Insights data.</p><a style="color:#a7f3d0" href="/#audit-form">Run an executive performance audit →</a><p style="color:#71717a;font-size:12px;margin-top:64px">71-75 Shelton Street, Covent Garden, London, WC2H 9JQ, United Kingdom.</p></body></html>';
  return new Response(html, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "public, max-age=1800" } });
}
