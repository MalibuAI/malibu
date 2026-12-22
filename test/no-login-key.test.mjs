import assert from 'node:assert/strict';
import test from 'node:test';

import { createNoLoginKey, renderNoLoginKeyHtml } from '../console/no-login-key.mjs';

const create = async () => ({ api_key: 'mp_new' });

test('signed out: the key is stored, then shown before anything else happens', async () => {
  const steps = [];
  const choice = await createNoLoginKey({
    create,
    save: (key) => { steps.push(`save ${key}`); return true; },
    hasCurrentKey: false,
    show: async (key) => { steps.push(`show ${key}`); return 'use'; },
  });
  assert.equal(choice, 'use');
  assert.deepEqual(steps, ['save mp_new', 'show mp_new']);
});

test('the key already in this browser is replaced only if the person switches', async () => {
  for (const [choice, saves] of [['keep', []], ['use', ['mp_new']]]) {
    const saved = [];
    const result = await createNoLoginKey({
      create, save: (key) => saved.push(key) > 0, hasCurrentKey: true, show: async () => choice,
    });
    assert.equal(result, choice);
    assert.deepEqual(saved, saves);
  }
});

test('a key this browser cannot store is still shown', async () => {
  let shown = '';
  await assert.rejects(createNoLoginKey({
    create, save: () => false, hasCurrentKey: false, show: async (key) => { shown = key; return 'use'; },
  }), /could not store/);
  assert.equal(shown, 'mp_new');
});

test('the dialog warns, and only offers to stay when there is an account to keep', () => {
  const first = renderNoLoginKeyHtml();
  assert.match(first, /can't recover it/);
  assert.match(first, /data-key-use disabled/);
  assert.doesNotMatch(first, /data-key-keep/);
  assert.match(renderNoLoginKeyHtml({ hasCurrentKey: true }), /signs this browser out[\s\S]*data-key-keep/);
});
