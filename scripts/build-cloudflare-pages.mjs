import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '..');
const outDir = path.join(repoRoot, 'cloudflare-pages');

// Rebuild cloudflare-pages cleanly
fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(path.join(outDir, 'assets'), { recursive: true });

// 1. Copy Afrique Francophone Bundle as BOTH root /index.html AND /afrique-francophone-bundle.html
const bundleSrc = path.join(repoRoot, 'afrique-francophone-bundle.html');
fs.copyFileSync(bundleSrc, path.join(outDir, 'index.html'));
fs.copyFileSync(bundleSrc, path.join(outDir, 'afrique-francophone-bundle.html'));

// 2. Copy Admin Dashboard + PWA Shell assets
const rootFiles = [
  'admin.html',
  'admin-manifest.webmanifest',
  'admin-sw.js',
  'icon.svg',
  'icon-192.png',
  'icon-512.png',
  'icon-maskable-512.png',
  'apple-touch-icon.png',
];
for (const file of rootFiles) {
  fs.copyFileSync(path.join(repoRoot, file), path.join(outDir, file));
}

// 3. Copy French Bundle book cover assets
const assetFiles = [
  'kachabali-cover-fr.jpg',
  'natural-hidden-secrets-fr.jpg',
];
for (const file of assetFiles) {
  fs.copyFileSync(path.join(repoRoot, 'assets', file), path.join(outDir, 'assets', file));
}

// 4. Write _headers (edge caching + security headers, SAMEORIGIN so Admin Heatmap iframe renders cleanly)
const headersContent = `/*
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin
  X-Frame-Options: SAMEORIGIN

/index.html
  Cache-Control: public, max-age=0, must-revalidate

/afrique-francophone-bundle.html
  Cache-Control: public, max-age=0, must-revalidate

/admin.html
  Cache-Control: public, max-age=0, must-revalidate
  X-Robots-Tag: noindex, nofollow

/admin-sw.js
  Cache-Control: public, max-age=0, must-revalidate

/admin-manifest.webmanifest
  Cache-Control: public, max-age=3600

/assets/*
  Cache-Control: public, max-age=31536000, immutable

/icon-*.png
  Cache-Control: public, max-age=31536000, immutable

/apple-touch-icon.png
  Cache-Control: public, max-age=31536000, immutable

/icon.svg
  Cache-Control: public, max-age=31536000, immutable
`;
fs.writeFileSync(path.join(outDir, '_headers'), headersContent, 'utf8');

// 5. Write _routes.json so ONLY /api/* invokes _worker.js (all HTML/images served directly from Cloudflare CDN)
const routesJson = {
  version: 1,
  include: ['/api/*'],
  exclude: [],
};
fs.writeFileSync(path.join(outDir, '_routes.json'), JSON.stringify(routesJson, null, 2) + '\n', 'utf8');

// 6. Write _worker.js (Cloudflare Pages Advanced Mode Edge Function for /api/geo)
const workerContent = `// Kachabali Cloudflare Pages Edge GeoIP Endpoint (/api/geo)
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
`;
fs.writeFileSync(path.join(outDir, '_worker.js'), workerContent, 'utf8');

console.log('Built cloudflare-pages bundle cleanly at:', outDir);
const files = [];
function walk(dir, rel = '') {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    const r = rel ? rel + '/' + entry.name : entry.name;
    if (entry.isDirectory()) walk(p, r);
    else files.push({ file: r, bytes: fs.statSync(p).size });
  }
}
walk(outDir);
console.table(files);
