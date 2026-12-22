/**
 * Turns an English page into Simplified Chinese, one block of text at a time.
 *
 * The English pages stay the only source. A block's key is its text with every
 * number replaced by {n} and every child element by [n], so prices and limits
 * always come from the English page and cannot drift. A block without a
 * translation stays in English.
 *
 * scripts/build-zh.mjs runs this over the built HTML, and src/zh/runtime.mjs
 * runs it in the browser for text that page scripts write later.
 */
export const ZH_PAGES = Object.freeze({ '/': '/zh/', '/plans/': '/zh/plans/', '/unlimited/': '/zh/unlimited/', '/uncensored/': '/zh/uncensored/' });

const SKIP_TAGS = new Set(['script', 'style', 'svg', 'code', 'pre', 'noscript', 'textarea']);
const TEXT_ATTRS = ['aria-label', 'title', 'alt', 'placeholder', 'data-label', 'data-try-prompt'];
// Wording that carries a model name, so new models need no new entry.
const PATTERNS = [
  [/^Copy model ID (.+)$/, '复制模型 ID $1'],
  [/^View (.+) details$/, '查看 $1 详情'],
  [/^Code (.+) will be checked at monthly or annual checkout \(not the (\$\{\d+\}) trial\)\.$/, '优惠码 $1 将在月付或年付结账时验证（不适用于 $2 试用）。'],
  [/^(.+?) on (.+ \(.+\))\. (Live|Published) PAYG rate (.+) per (\{\d+\}M)\. (\{\d+\}%) of deposit stays spendable forever\.$/,
    (_, mix, model, source, rate, unit, kept, dict) => `${dict[mix] ?? mix}，模型：${model}。${source === 'Live' ? '实时' : '公布的'}按量付费价为每 ${unit} ${rate}。充值金额的 ${kept} 永久可用。`],
  // Demo chat result line: any of first-token time, token count and speed.
  [/^(No visible reply returned \()?((?:First token \{\d+\}m?s|\{\d+\} (?:output )?tokens|\{\d+\} tok\/s)(?: \| (?:\{\d+\} (?:output )?tokens|\{\d+\} tok\/s))*)(?:\)\.)?$/, (_, empty, stats) => {
    const zh = stats.replace(/First token (\{\d+\}m?s)/, '首个 Token $1').replace(/(\{\d+\}) output tokens/, '输出 $1 Token').replace(/(\{\d+\}) tokens/, '$1 Token');
    return empty ? `没有返回可见的回复（${zh}）。` : zh;
  }],
];
// Names, IDs, units and paths that read the same in both languages.
const KEEP = [
  /^[^A-Za-z]*\{\d+\}[^A-Za-z]*(?:[BMK]|ms|tok\/s|UTC)?$/,
  /^[a-z][\w.\-/]*[\-/{][\w.\-/{}]*$/,
  /^(?:POST )?(?:https?:)?\/[\w./:{}-]+$/,
  /^(?:\[0\] )?(?:DeepSeek|GLM|GPT|Gemini|Qwen|Kimi|Claude|MiMo|Grok|Kling|MiniMax|Nano|Seedance|Wan|Llama|Astra|Sol|Starter|Builder|Pro|Max|OpenAI|Anthropic|Google|Meta|NVIDIA|Unlimited)(?:[ \-]?(?:(?:[VKHA]?\{\d+\}B?|Flash|Pro|Max|Uncensored|Fast|TEE|Neon|Fable|Sonnet|Opus|Highspeed|Astra|Sol|Argon|Carbon|Image|Edit|Banana|Prime|Instruct|Code|GPT|Claude|Gemini|Llama|adaptive|Adaptive|\+|\/|·)|\([^A-Za-z]*\)))*$/,
  /^\$\{\d+\} · (?:Starter|Builder|Pro|Max) \(\{\d+\}%\)$/,
  /^(?:Malibu(?: ?\[0\]| Unlimited| Unlimited Pro| Router)?|malibu\.tech\/\S+|@malibuonbase|Telegram|Trustpilot|GitHub|Instagram|Threads|Cursor|VS Code|IntelliJ IDEA|Windsurf|Zed|PyCharm|Visual Studio|Xcode|Android Studio|Neovim|Codex|OpenCode|Cline|Roo Code|Pi|Hermes|Account MCP|N|English|Unlimited Standard|UTC)$/,
];
const NUMBER = /\d+(?:[.,]\d+)*/g;

function lookup(dict, key, onMissing, el) {
  if (/[\u4e00-\u9fff]/.test(key)) return null; // already Chinese
  if (Object.hasOwn(dict, key)) return dict[key];
  for (const [pattern, zh] of PATTERNS) {
    const match = pattern.exec(key);
    if (match) return typeof zh === 'function' ? zh(...match, dict) : key.replace(pattern, zh);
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

export function translateText(text, dict, onMissing = null) {
  const { key, numbers } = textKey(text);
  if (!/[A-Za-z]/.test(key)) return null;
  const hit = lookup(dict, key, onMissing);
  if (hit === null) return null;
  return hit.replace(/\{(\d+)\}/g, (_, i) => numbers[i] ?? '');
}

export function zhHref(href) {
  const match = /^(\/[^?#]*)([?#].*)?$/.exec(String(href || ''));
  return match && Object.hasOwn(ZH_PAGES, match[1]) ? ZH_PAGES[match[1]] + (match[2] || '') : null;
}

/** `dom` hides the difference between the browser DOM and the build's parser. */
export function translateTree(root, dict, dom, onMissing = null) {
  const visit = (el) => {
    const tag = dom.tag(el);
    // Chat messages are the visitor's and the model's own words.
    if ((SKIP_TAGS.has(tag) && tag !== 'textarea') || dom.attr(el, 'translate') === 'no' || dom.attr(el, 'data-conversation') !== null) return;
    for (const name of TEXT_ATTRS) {
      const value = dom.attr(el, name);
      const next = value ? translateText(value, dict, onMissing) : null;
      if (next !== null && next !== value) dom.setAttr(el, name, next);
    }
    if (tag === 'textarea') return; // its attributes are page text, its value is not
    if (tag === 'a' && dom.attr(el, 'data-lang-switch') === null) {
      const next = zhHref(dom.attr(el, 'href'));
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
      const hit = lookup(dict, readable, onMissing, el);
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
