/**
 * Turns an English page into another language, one block of text at a time.
 *
 * The English pages stay the only source. A block's key is its text with every
 * number replaced by {n} and every child element by [n], so prices and limits
 * always come from the English page and cannot drift. A block without a
 * translation stays in English.
 *
 * scripts/build-languages.mjs runs this over the built HTML, and
 * src/i18n/runtime.mjs runs it in the browser for text that page scripts write
 * later. A `lang` is src/<language>/locale.mjs plus its text.json as `dict`.
 */
export const PAGES = Object.freeze(['/', '/plans/', '/unlimited/', '/uncensored/']);

const SKIP_TAGS = new Set(['script', 'style', 'svg', 'code', 'pre', 'noscript']);
const TEXT_ATTRS = ['aria-label', 'title', 'alt', 'placeholder', 'data-label', 'data-try-prompt'];
// Names, IDs, units and paths that read the same in every language.
const KEEP = [
  /^[^A-Za-z]*\{\d+\}[^A-Za-z]*(?:[BMK]|ms|tok\/s|UTC)?$/,
  /^[a-z][\w.\-/]*[\-/{][\w.\-/{}]*$/,
  /^(?:POST )?(?:https?:)?\/[\w./:{}-]+$/,
  /^(?:\[0\] )?(?:DeepSeek|GLM|GPT|Gemini|Qwen|Kimi|Claude|MiMo|Grok|Kling|MiniMax|Nano|Seedance|Wan|Llama|Astra|Sol|Starter|Builder|Pro|Max|OpenAI|Anthropic|Google|Meta|NVIDIA|Unlimited)(?:[ \-]?(?:(?:[VKHA]?\{\d+\}B?|Flash|Pro|Max|Uncensored|Fast|TEE|Neon|Fable|Sonnet|Opus|Highspeed|Astra|Sol|Argon|Carbon|Image|Edit|Banana|Prime|Instruct|Code|GPT|Claude|Gemini|Llama|adaptive|Adaptive|\+|\/|·)|\([^A-Za-z]*\)))*$/,
  /^(?:Malibu(?: ?\[0\]| Unlimited| Unlimited Pro| Router)?|malibu\.tech\/\S+|@malibuonbase|Telegram|Discord|Trustpilot|GitHub|Instagram|Threads|Cursor|VS Code|IntelliJ IDEA|Windsurf|Zed|PyCharm|Visual Studio|Xcode|Android Studio|Neovim|Codex|OpenCode|Cline|Roo Code|Pi|Hermes|Account MCP|N|English|Unlimited Standard|UTC)$/,
];
const NUMBER = /\d+(?:[.,]\d+)*/g;

function lookup(lang, key, onMissing, el) {
  if (lang.done?.test(key)) return null;
  if (Object.hasOwn(lang.dict, key)) return lang.dict[key];
  for (const [pattern, next] of lang.patterns) {
    const match = pattern.exec(key);
    if (match) return typeof next === 'function' ? next(...match) : key.replace(pattern, next);
  }
  if (!KEEP.some((pattern) => pattern.test(key))) onMissing?.(key, el);
  return null;
}

/** Same key for the same wording, whatever the numbers are. */
export function textKey(text) {
  const numbers = [];
  const key = String(text).replace(/\s+/g, ' ').trim().replace(NUMBER, (n) => `{${numbers.push(n) - 1}}`);
  return { key, numbers };
}

export function translateText(text, lang, onMissing = null) {
  const { key, numbers } = textKey(text);
  if (!/[A-Za-z]/.test(key)) return null;
  const hit = lookup(lang, key, onMissing);
  if (hit === null) return null;
  return hit.replace(/\{(\d+)\}/g, (_, i) => numbers[i] ?? '');
}

/** The address of an English page in another language. */
export function localPath(page, lang) {
  return `/${lang.dir}${page}`;
}

export function localHref(href, lang) {
  const match = /^(\/[^?#]*)([?#].*)?$/.exec(String(href || ''));
  return match && PAGES.includes(match[1]) ? localPath(match[1], lang) + (match[2] || '') : null;
}

/** `dom` hides the difference between the browser DOM and the build's parser. */
export function translateTree(root, lang, dom, onMissing = null) {
  const visit = (el) => {
    const tag = dom.tag(el);
    // Chat messages are the visitor's and the model's own words.
    if (SKIP_TAGS.has(tag) || dom.attr(el, 'translate') === 'no' || dom.attr(el, 'data-conversation') !== null) return;
    for (const name of TEXT_ATTRS) {
      const value = dom.attr(el, name);
      const next = value ? translateText(value, lang, onMissing) : null;
      if (next !== null && next !== value) dom.setAttr(el, name, next);
    }
    if (tag === 'textarea') return; // its attributes are page text, its value is not
    if (tag === 'a' && dom.attr(el, 'data-lang-switch') === null) {
      const next = localHref(dom.attr(el, 'href'), lang);
      if (next) dom.setAttr(el, 'href', next);
    }

    const kids = dom.children(el);
    const elements = kids.filter(dom.isElement);
    let text = '';
    let hasLetters = false;
    let index = 0;
    for (const kid of kids) {
      if (dom.isText(kid)) {
        text += dom.text(kid);
        hasLetters ||= /[A-Za-z]/.test(dom.text(kid));
      } else if (dom.isElement(kid)) {
        // Marked with a private-use character so its index is not read as a number.
        text += `[${String.fromCharCode(0xe000 + index)}]`;
        index += 1;
      }
    }
    if (hasLetters) {
      const { key, numbers } = textKey(text);
      const readable = key.replace(/[\ue000-\uf8ff]/g, (c) => String(c.charCodeAt(0) - 0xe000));
      const hit = lookup(lang, readable, onMissing, el);
      if (hit !== null && hit.trim() !== readable) {
        const nodes = [];
        for (const part of hit.split(/(\[\d+\])/)) {
          const slot = /^\[(\d+)\]$/.exec(part);
          if (slot) {
            if (elements[slot[1]]) nodes.push(elements[slot[1]]);
          } else if (part) {
            nodes.push(dom.createText(part.replace(/\{(\d+)\}/g, (_, i) => numbers[i] ?? '')));
          }
        }
        if (/^\s/.test(text)) nodes.unshift(dom.createText(' '));
        if (/\s$/.test(text)) nodes.push(dom.createText(' '));
        dom.setChildren(el, nodes);
      }
    }
    elements.forEach(visit);
  };
  if (dom.isElement(root)) visit(root);
}
