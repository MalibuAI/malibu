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
  const marker = p.match(/(?:^|\/)((?:console|j|antseed|verify|trust|docs|blog|vs|models|uncensored|unlimited|plans|host|affiliate|pilot|network|privacy|terms)\/.*|index\.html)$/i);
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
  if (/^(?:j|antseed|verify|trust|docs)(?:\/|$)/.test(rel)) return false;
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
// - The <style> keeps the Silktide banner to a slim bar and its preferences
//   window compact; #stcm-wrapper outranks the CSS that GTM adds later. The
//   floating cookie icon is hidden: the footer "Cookie settings" link added by
//   injectGtmSnippets reopens the choices instead. The preferences intro is
//   hidden because its text (set in GTM) points to that icon.
export const GTM_HEAD_SNIPPET = `<!-- Google Tag Manager (Consent Mode v2 default before loader) -->
<script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}(function(){var norm=function(v){v=(v||'').toLowerCase().trim();if(v==='true'||v==='1'||v==='granted')return true;if(v==='false'||v==='0'||v==='denied')return false;return null;};var a=null,m=null,gpc=false;try{a=norm(localStorage.getItem('stcm.consent.analytics'));m=norm(localStorage.getItem('stcm.consent.marketing'));}catch(e){}try{gpc=navigator.globalPrivacyControl===true||navigator.doNotTrack==='1';}catch(e){}var eea=${REGION_ARRAY_LITERAL};gtag('consent','default',{analytics_storage:a===true?'granted':'denied',ad_storage:m===true?'granted':'denied',ad_user_data:m===true?'granted':'denied',ad_personalization:m===true?'granted':'denied',functionality_storage:'denied',personalization_storage:'denied',security_storage:'granted',wait_for_update:500,region:eea});gtag('consent','default',{analytics_storage:(a===false||(gpc&&a!==true))?'denied':'granted',ad_storage:(m===false||(gpc&&m!==true))?'denied':'granted',ad_user_data:(m===false||(gpc&&m!==true))?'denied':'granted',ad_personalization:(m===false||(gpc&&m!==true))?'denied':'granted',functionality_storage:'denied',personalization_storage:'denied',security_storage:'granted'});})();(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src='https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);})(window,document,'script','dataLayer','${GTM_CONTAINER_ID}');</script>
<style>#stcm-wrapper #stcm-banner{padding:10px 14px!important}#stcm-wrapper #stcm-banner p{display:inline;margin:0!important;font-size:12px!important;line-height:17px!important}#stcm-wrapper #stcm-banner .stcm-actions{margin-top:8px!important;gap:8px!important}#stcm-wrapper #stcm-banner .stcm-actions .stcm-button{padding:5px 10px!important;font-size:13px!important;line-height:18px;white-space:nowrap}#stcm-wrapper #stcm-banner .stcm-preferences-button{padding:5px 0!important;font-size:13px!important}#stcm-wrapper #stcm-banner .stcm-actions .stcm-actions-row{flex:none!important}#stcm-wrapper #stcm-banner .stcm-links{white-space:nowrap;margin-left:4px!important}@media(max-width:599px){#stcm-wrapper #stcm-banner .stcm-actions .stcm-button{flex:0 1 auto!important}}@media(min-width:760px){#stcm-wrapper #stcm-banner{left:316px}}@media(min-width:960px){#stcm-wrapper #stcm-banner{display:flex;align-items:center;gap:16px;left:396px;width:760px}#stcm-wrapper #stcm-banner .stcm-actions{flex:none;margin-top:0!important}}#stcm-wrapper #stcm-icon{display:none!important}#stcm-wrapper button:focus:not(:focus-visible){box-shadow:none!important}#stcm-wrapper #stcm-modal{width:460px;max-width:calc(100% - 32px);padding:20px}#stcm-wrapper #stcm-modal header{margin-bottom:8px}#stcm-wrapper #stcm-modal h1{font-size:17px;font-weight:600}#stcm-wrapper #stcm-modal header+p{display:none}#stcm-wrapper #stcm-modal p{font-size:13px;line-height:18px}#stcm-wrapper #stcm-modal .stcm-modal-close{padding:8px;margin:-8px}#stcm-wrapper #stcm-modal .stcm-modal-close svg{width:12px;height:12px;fill:var(--textColor)}#stcm-wrapper #stcm-modal section{margin-top:16px}#stcm-wrapper #stcm-modal fieldset{margin-bottom:16px}#stcm-wrapper #stcm-modal legend{margin-bottom:2px;font-size:14px;font-weight:600}#stcm-wrapper #stcm-modal footer{flex-direction:row;gap:8px;margin-top:20px}#stcm-wrapper #stcm-modal .stcm-button{padding:6px 12px;font-size:13px;line-height:18px}#stcm-wrapper #stcm-modal .stcm-toggle,#stcm-wrapper #stcm-modal .stcm-toggle-track{width:36px;height:20px}#stcm-wrapper #stcm-modal .stcm-toggle-track{background:#fafbff40}#stcm-wrapper #stcm-modal .stcm-toggle input:checked+.stcm-toggle-track{background:var(--primaryColor)}#stcm-wrapper #stcm-modal .stcm-toggle-thumb{width:16px;height:16px;background:var(--textColor)}#stcm-wrapper #stcm-modal .stcm-toggle input:checked~.stcm-toggle-thumb{left:18px}#stcm-wrapper #stcm-modal .stcm-toggle-on,#stcm-wrapper #stcm-modal .stcm-toggle-off{display:none}</style>
<!-- End Google Tag Manager -->`;

export const GTM_BODY_NOSCRIPT = `<!-- Google Tag Manager (noscript) -->
<noscript><iframe src="https://www.googletagmanager.com/ns.html?id=${GTM_CONTAINER_ID}" height="0" width="0" style="display:none;visibility:hidden"></iframe></noscript>
<!-- End Google Tag Manager (noscript) -->`;

export const CONSOLE_PRIVACY_SCRUB_SNIPPET = `<!-- Scrub private Console params before GTM loads -->
<script>(function(){try{var p=new URLSearchParams(location.search),rh=location.hash?location.hash.slice(1):'',hp=rh.indexOf('=')!==-1?new URLSearchParams(rh):null,q=p.get('q'),ht=p.get('thread'),hh=hp?hp.get('thread'):null,tk=p.get('ticket'),htk=hp?hp.get('ticket'):null,hasQ=p.has('q'),hasTh=p.has('thread')||!!(hp&&hp.has('thread')),hasTk=p.has('ticket')||!!(hp&&hp.has('ticket'));if(!hasQ&&!hasTh&&!hasTk)return;var now=Date.now(),mRe=/^[a-zA-Z0-9._:\\/-]+$/,tRe=/^[A-Za-z0-9_-]{1,64}$/,thRe=/^[A-Za-z0-9_-]{1,128}$/;if(typeof q==='string'){var cp=q.trim().slice(0,2000);if(cp){try{var ex=sessionStorage.getItem('malibu.console.pending_chat'),validEx=false;if(ex){var o=JSON.parse(ex);if(o&&typeof o==='object'&&!Array.isArray(o)&&typeof o.prompt==='string'&&o.prompt.trim()){var ts=Number(o.ts),om=o.model;if(isFinite(ts)&&ts>0&&now-ts<=1800000&&ts-now<=300000&&(om===undefined||om===null||om===''||(typeof om==='string'&&om.trim().length<=160&&mRe.test(om.trim())))){validEx=true;}}}if(!validEx){var rm=p.get('model'),sm='glm-5.3-flash-uncensored';if(typeof rm==='string'&&rm.trim()&&rm.trim().length<=160&&mRe.test(rm.trim()))sm=rm.trim();sessionStorage.setItem('malibu.console.pending_chat',JSON.stringify({model:sm,prompt:cp,ts:now}));}}catch(e){}}}var th=(ht||hh||'').trim();if(th&&thRe.test(th)){try{sessionStorage.setItem('malibu.console.active_thread',th);}catch(e){}}var tv=(tk||htk||'').trim(),validTk=tRe.test(tv);if(validTk){try{sessionStorage.setItem('malibu.console.pending_ticket',tv);}catch(e){}}if(hasTk&&validTk&&!p.has('view')){p.set('view','tickets');}else if((hasQ||hasTh)&&!p.has('view')){p.set('view','chat');}p.delete('q');p.delete('thread');p.delete('ticket');if(hp){hp.delete('thread');hp.delete('ticket');}var qs=p.toString(),nh=hp?hp.toString():rh,clean=location.pathname+(qs?'?'+qs:'')+(nh?'#'+nh:'');history.replaceState(history.state,'',clean);}catch(e){}})();</script>`;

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

  const headBlock = normalizeRelPath(rawPath) === 'console/index.html'
    ? `${CONSOLE_PRIVACY_SCRUB_SNIPPET}\n${GTM_HEAD_SNIPPET}`
    : GTM_HEAD_SNIPPET;

  let out = html.replace(/<head\b[^>]*>/i, (match) => `${match}\n${headBlock}`);
  out = out.replace(/<body\b[^>]*>/i, (match) => `${match}\n${GTM_BODY_NOSCRIPT}`);
  out = out.replace(
    /(<footer\b[\s\S]*?)(\s*)(<a href="\/privacy\/"[^>]*>Privacy Policy<\/a>)/i,
    '$1$2$3$2<a href="#cookie-settings">Cookie settings</a>',
  );
  return out;
}
