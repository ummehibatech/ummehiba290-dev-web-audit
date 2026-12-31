export async function onRequest({request}) {
  const base = new URL(request.url).origin;
  const paths = [
    ["/", "1.0"],
    ["/privacy.html", "0.4"],
    ["/terms.html", "0.4"],
    ["/unsubscribe.html", "0.3"],
    ["/blog.html", "0.8"],
    ["/blog/why-slow-website-costs-you-customers.html", "0.8"],
    ["/blog/core-web-vitals-explained-for-business-owners.html", "0.8"],
    ["/blog/how-to-improve-website-speed-in-2027.html", "0.8"],
    ["/audit/harley-street-clinics-london", "0.7"],
    ["/audit/dubai-luxury-real-estate", "0.7"],
    ["/audit/manhattan-dental-practices", "0.7"]
  ];
  const body = '<?xml version="1.0" encoding="UTF-8"?>' +
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' +
    paths.map(([path, priority]) => '<url><loc>' + base + path + '</loc><changefreq>weekly</changefreq><priority>' + priority + '</priority></url>').join("") +
    '</urlset>';
  return new Response(body, { headers: { "content-type": "application/xml; charset=utf-8", "cache-control": "public, max-age=3600" } });
}
