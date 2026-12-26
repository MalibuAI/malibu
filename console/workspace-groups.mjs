import { PARTNER_TERMS_VERSION } from '../src/partner-program.mjs';

// Sidebar groups (#286): several views share one rail row and switch with
// in-view tabs. Every view keeps its own id, so /console/<view>/ and ?view=<id>
// deep links route exactly as before; the group id only picks the rail row.
export const GROUPS = {
  studio: { title: 'Studio', tabs: [['images', 'Images'], ['videos', 'Videos']] },
  usage: { title: 'Usage', tabs: [['activity', 'Activity'], ['limits', 'Limits']] },
  keys: { title: 'API keys', tabs: [['keys', 'Keys'], ['agent-docs', 'Agent SDK']] },
  account: {
    title: 'Account',
    tabs: [['settings', 'Settings'], ['affiliates', 'Referrals'], ['partner', 'Partner'], ['flop', 'FLOP Miners'], ['team', 'Team']],
  },
};

const GROUP_OF = { referrals: 'account' };
for (const [groupId, group] of Object.entries(GROUPS)) {
  for (const [viewId] of group.tabs) GROUP_OF[viewId] = groupId;
}

export function groupOf(viewId) {
  return GROUP_OF[viewId] || null;
}

// The Partner tab shows once the program is launched. Before that only a direct
// link opens it, for example from an enrolled partner's Referrals page.
export function visibleTabs(groupId, currentView, launched = Boolean(PARTNER_TERMS_VERSION)) {
  return GROUPS[groupId].tabs.filter(([id]) => id !== 'partner' || launched || currentView === 'partner');
}

const RAIL_ALIAS = { support: 'tickets' };

// The rail row a view lights up: its group, alias, or the view itself.
export function railTarget(viewId) {
  return groupOf(viewId) || RAIL_ALIAS[viewId] || viewId || 'chat';
}
