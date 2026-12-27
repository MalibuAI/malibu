/** Simplified Chinese: everything src/i18n and the build need besides text.json. */
export default {
  code: 'zh-CN',
  dir: 'zh',
  ogLocale: 'zh_CN',
  name: '简体中文',
  short: '中文',
  menuLabel: '语言',
  mascot: '/images/brand/sea-lion-hero-zh.webp', // Tang-style jacket
  suggest: '查看中文版页面',
  suggestHome: '查看 Malibu 中文版',
  suggestClose: '关闭',
  done: /[\u4e00-\u9fff]/, // already Chinese
  notice: '本页为中文译文，仅供参考。如与英文版不一致，以<a href="PAGE" hreflang="en" data-lang-switch>英文版</a>及英文<a href="/terms/">服务条款</a>为准。Console 和文档目前仍为英文。',
  // Wording that carries a model name, so new models need no new entry.
  patterns: [
    [/^Copy model ID (.+)$/, '复制模型 ID $1'],
    [/^View (.+) details$/, '查看 $1 详情'],
    [/^Code (.+) will be checked at monthly or annual checkout \(not the (\$\{\d+\}) trial\)\.$/, '优惠码 $1 将在月付或年付结账时验证（不适用于 $2 试用）。'],
    // Demo chat result line: any of first-token time, token count and speed.
    [/^(No visible reply returned \()?((?:First token \{\d+\}m?s|\{\d+\} (?:output )?tokens|\{\d+\} tok\/s)(?: \| (?:\{\d+\} (?:output )?tokens|\{\d+\} tok\/s))*)(?:\)\.)?$/, (_, empty, stats) => {
      const zh = stats.replace(/First token (\{\d+\}m?s)/, '首个 Token $1').replace(/(\{\d+\}) output tokens/, '输出 $1 Token').replace(/(\{\d+\}) tokens/, '$1 Token');
      return empty ? `没有返回可见的回复（${zh}）。` : zh;
    }],
  ],
};
