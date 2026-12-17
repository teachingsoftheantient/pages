// Kachabali Cloudflare Pages Edge GeoIP Endpoint (/api/geo)
const REGION_OVERRIDES = {
  CI: "Côte d'Ivoire",
  CG: 'Republic of the Congo',
  CD: 'DR Congo',
  US: 'United States',
  GB: 'United Kingdom',
};

let regionNames = null;
function resolveCountryName(code) {
  if (!code || code.length !== 2 || code === 'XX' || code === 'T1') return 'Unknown';
  if (REGION_OVERRIDES[code]) return REGION_OVERRIDES[code];
  try {
    if (!regionNames && typeof Intl !== 'undefined' && Intl.DisplayNames) {
      regionNames = new Intl.DisplayNames(['en'], { type: 'region' });
    }
    const name = regionNames ? regionNames.of(code) : null;
    if (name && name !== code) return name;
  } catch {}
  return code;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === '/api/geo' || url.pathname === '/api/geo/') {
      if (request.method === 'OPTIONS') {
        return new Response(null, {
          status: 204,
          headers: {
            'Access-Control-Allow-Origin': url.origin,
            'Access-Control-Allow-Methods': 'GET, OPTIONS',
            'Access-Control-Max-Age': '86400',
          },
        });
      }

      if (request.method !== 'GET') {
        return new Response(JSON.stringify({ error: 'Method Not Allowed' }), {
          status: 405,
          headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
        });
      }

      const cf = request.cf || {};
      const ip = (
        request.headers.get('cf-connecting-ip') ||
        (request.headers.get('x-forwarded-for') || '').split(',')[0].trim() ||
        'unknown'
      ).slice(0, 64);

      const rawCode = String(cf.country || request.headers.get('cf-ipcountry') || 'XX')
        .trim()
        .toUpperCase()
        .replace(/[^A-Z]/g, '')
        .slice(0, 2);
      const countryCode = rawCode.length === 2 ? rawCode : 'XX';
      const country = resolveCountryName(countryCode);

      const payload = {
        ip,
        country,
        country_code: countryCode,
        city: cf.city ? String(cf.city).slice(0, 80) : '',
        region: cf.region ? String(cf.region).slice(0, 80) : '',
        org: cf.asOrganization ? String(cf.asOrganization).slice(0, 120) : '',
        asn: cf.asn || null,
        timezone: cf.timezone ? String(cf.timezone).slice(0, 64) : '',
        colo: cf.colo ? String(cf.colo).slice(0, 16) : '',
        source: 'cloudflare-edge',
      };

      return new Response(JSON.stringify(payload), {
        status: 200,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store, no-cache, must-revalidate',
          'Vary': 'CF-IPCountry, CF-Connecting-IP',
          'X-Geo-Source': 'cloudflare-edge',
        },
      });
    }

    if (env && env.ASSETS && typeof env.ASSETS.fetch === 'function') {
      return env.ASSETS.fetch(request);
    }

    return new Response(JSON.stringify({ error: 'Not Found' }), {
      status: 404,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
    });
  },
};
