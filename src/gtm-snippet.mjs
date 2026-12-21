export const GTM_CONTAINER_ID = 'GTM-P5RGC2CV';

export const EEA_UK_CH_REGIONS = Object.freeze([
  'AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR',
  'DE', 'GR', 'HU', 'IS', 'IE', 'IT', 'LV', 'LI', 'LT', 'LU',
  'MT', 'NL', 'NO', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE',
  'GB', 'CH',
]);

function normalizeRelPath(rawPath = '') {
  let p = String(rawPath || '').replace(/\\/g, '/').trim();
  if (!p) return '';
  p = p.replace(/^\.\//, '');
  // Strip Vite absolute filename prefixes if present.
  const marker = p.match(/(?:^|\/)((?:console|j|verify|trust|docs|blog|vs|models|uncensored|unlimited|plans|host|affiliate|pilot|network|privacy|terms)\/.*|index\.html)$/i);
  if (marker) {
    p = marker[1];
  } else {
    p = p.replace(/^\/+/, '');
  }
  return p.toLowerCase();
}

/**
 * Returns true when GTM should be injected into an HTML page.
 * Excludes strict-CSP routes (/j, /verify, /trust) and Console redirect/OAuth
 * callback stubs; only console/index.html receives GTM inside /console.
 */
export function shouldInjectGtm(rawPath = '') {
  const rel = normalizeRelPath(rawPath);
  if (!rel) return false;
  if (/^(?:j|verify|trust|docs)(?:\/|$)/.test(rel)) return false;
  if (rel === 'console/auth/callback.html') return false;
  if (/^console\/[^/]+\//.test(rel)) return false;
  return true;
}

const REGION_ARRAY_LITERAL = JSON.stringify(EEA_UK_CH_REGIONS);

// Consent Mode v2 & security note:
// - GTM-P5RGC2CV hosts the SRI-pinned Silktide Consent Manager v2.0.1 banner
//   across regions (reopened via #cookie-settings) and fires
//   gtag('consent','update',...) within wait_for_update: 500. No Custom JS
//   or DOM scraping runs; console/index.html loads GTM solely to emit zero-PII
//   dataLayer conversion events (sign_up, login, begin_checkout, purchase,
//   plan_activated).
// - Stored stcm.consent.* values are normalized across true/1/granted and
//   false/0/denied (case-insensitive). Outside EEA/UK/CH, Global Privacy Control
//   (GPC) and Do Not Track are read in a separate try block so a localStorage
//   failure never disables them, and default consent to denied unless the
//   visitor explicitly granted consent.
export const GTM_HEAD_SNIPPET = `<!-- Google Tag Manager (Consent Mode v2 default before loader) -->
<script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}(function(){var norm=function(v){v=(v||'').toLowerCase().trim();if(v==='true'||v==='1'||v==='granted')return true;if(v==='false'||v==='0'||v==='denied')return false;return null;};var a=null,m=null,gpc=false;try{a=norm(localStorage.getItem('stcm.consent.analytics'));m=norm(localStorage.getItem('stcm.consent.marketing'));}catch(e){}try{gpc=navigator.globalPrivacyControl===true||navigator.doNotTrack==='1';}catch(e){}var eea=${REGION_ARRAY_LITERAL};gtag('consent','default',{analytics_storage:a===true?'granted':'denied',ad_storage:m===true?'granted':'denied',ad_user_data:m===true?'granted':'denied',ad_personalization:m===true?'granted':'denied',functionality_storage:'denied',personalization_storage:'denied',security_storage:'granted',wait_for_update:500,region:eea});gtag('consent','default',{analytics_storage:(a===false||(gpc&&a!==true))?'denied':'granted',ad_storage:(m===false||(gpc&&m!==true))?'denied':'granted',ad_user_data:(m===false||(gpc&&m!==true))?'denied':'granted',ad_personalization:(m===false||(gpc&&m!==true))?'denied':'granted',functionality_storage:'denied',personalization_storage:'denied',security_storage:'granted'});})();(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src='https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);})(window,document,'script','dataLayer','${GTM_CONTAINER_ID}');</script>
<!-- End Google Tag Manager -->`;

export const GTM_BODY_NOSCRIPT = `<!-- Google Tag Manager (noscript) -->
<noscript><iframe src="https://www.googletagmanager.com/ns.html?id=${GTM_CONTAINER_ID}" height="0" width="0" style="display:none;visibility:hidden"></iframe></noscript>
<!-- End Google Tag Manager (noscript) -->`;

/**
 * Idempotently injects GTM head script immediately after <head> and noscript
 * iframe immediately after <body> for eligible pages.
 */
export function injectGtmSnippets(html, rawPath = '') {
  if (typeof html !== 'string' || !html) return html;
  if (!shouldInjectGtm(rawPath)) return html;
  if (html.includes(`https://www.googletagmanager.com/gtm.js?id=${GTM_CONTAINER_ID}`) || html.includes(`dataLayer','${GTM_CONTAINER_ID}'`)) {
    return html;
  }

  let out = html.replace(/<head\b[^>]*>/i, (match) => `${match}\n${GTM_HEAD_SNIPPET}`);
  out = out.replace(/<body\b[^>]*>/i, (match) => `${match}\n${GTM_BODY_NOSCRIPT}`);
  return out;
}
