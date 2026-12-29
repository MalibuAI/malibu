import { mount as mountBalance } from './balance.js';

export const title = 'Unlimited';

export function mount(root, ctx) {
  return mountBalance(root, { ...ctx, pageMode: 'unlimited' });
}
