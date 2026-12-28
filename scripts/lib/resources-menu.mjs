/**
 * The Resources menu in the site nav. Source pages carry a plain Docs link;
 * scripts/build-languages.mjs swaps it for this menu in every built page, so
 * a new item is added here once. New labels need an entry in every
 * src/<language>/text.json.
 */
export const RESOURCES = [
  ['/docs/integrations', 'Setup guides'],
  ['/docs/guides/troubleshooting', 'Fix setup errors'],
  ['/docs/api/chat-completions', 'API reference'],
  ['/docs/getting-started/introduction', 'All docs'],
];

const CHEVRON = '<svg width="10" height="6" viewBox="0 0 10 6" fill="none" aria-hidden="true"><path d="M1 1l4 4 4-4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';

export function addResourcesMenu(html, page) {
  const items = RESOURCES.map(([href, label]) => `\n          <li><a href="${href}">${label}</a></li>`).join('');
  const menu = `<details class="resources-menu" data-resources-menu>
        <summary><span>Resources</span>${CHEVRON}</summary>
        <ul class="resources-menu-list">${items}
        </ul>
      </details>`;
  const out = html.replace(/<div class="nav-links">[\s\S]*?<\/div>/, (nav) => nav
    .replace(/<a href="https:\/\/malibu\.tech\/docs">Docs<\/a>/, () => menu));
  if (!out.includes('data-resources-menu')) throw new Error(`${page}: no Docs link in the nav to replace with the Resources menu`);
  return out;
}
