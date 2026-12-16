const SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none">
  <defs>
    <linearGradient id="ss-bg" x1="6" y1="4" x2="58" y2="60" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#1e40af"/>
      <stop offset="52%" stop-color="#2553c7"/>
      <stop offset="100%" stop-color="#0284c7"/>
    </linearGradient>
    <linearGradient id="ss-ribbon-top" x1="16" y1="14" x2="48" y2="36" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#ffffff"/>
      <stop offset="100%" stop-color="#dbeafe"/>
    </linearGradient>
    <linearGradient id="ss-ribbon-bottom" x1="16" y1="30" x2="48" y2="50" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#bae6fd"/>
      <stop offset="100%" stop-color="#ffffff"/>
    </linearGradient>
  </defs>
  <rect x="2" y="2" width="60" height="60" rx="16" fill="url(#ss-bg)"/>
  <rect x="2.75" y="2.75" width="58.5" height="58.5" rx="15.25" stroke="rgba(255,255,255,0.22)" stroke-width="1.5"/>
  <path d="M44.5 18.5H27.2C22.4 18.5 18.5 22.1 18.5 26.6C18.5 31.1 22.4 34.5 27.2 34.5H36.8C38.6 34.5 40 35.8 40 37.4C40 39 38.6 40.3 36.8 40.3H19.5" stroke="url(#ss-ribbon-top)" stroke-width="5.2" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M19.5 45.5H36.8C41.6 45.5 45.5 41.9 45.5 37.4C45.5 32.9 41.6 29.5 36.8 29.5H27.2C25.4 29.5 24 28.2 24 26.6C24 25 25.4 23.7 27.2 23.7H44.5" stroke="url(#ss-ribbon-bottom)" stroke-width="5.2" stroke-linecap="round" stroke-linejoin="round" opacity="0.92"/>
  <circle cx="45.5" cy="18.5" r="3.2" fill="#7dd3fc"/>
</svg>`;

export const dynamic = 'force-static';

export function GET() {
  return new Response(SVG, {
    headers: {
      'content-type': 'image/svg+xml; charset=utf-8',
      'cache-control': 'public, max-age=86400, must-revalidate',
    },
  });
}
