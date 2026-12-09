import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const agentSource = await readFile(new URL('../console/agent.js', import.meta.url), 'utf8');
const consoleSource = await readFile(new URL('../console/index.html', import.meta.url), 'utf8');
const modelsViewSource = await readFile(new URL('../console/views/models.js', import.meta.url), 'utf8');

const { agentMessagesFromConversation } = Function(`${agentSource
  .replace(/^import .*;\n/gm, '')
  .replaceAll('export ', '')}
return { agentMessagesFromConversation };`)();

test('agentMessagesFromConversation flattens image_ref and image_url parts to text placeholders', () => {
  const conv = [
    { role: 'system', content: 'skip' },
    {
      role: 'user',
      content: [
        { type: 'text', text: 'Look at this' },
        { type: 'image_url', name: 'chart.png', image_url: { url: 'data:image/png;base64,AAAA' } },
      ],
    },
    { role: 'assistant', content: 'I see a chart.' },
    {
      role: 'user',
      content: [
        { type: 'image_ref', name: 'photo.jpg' },
        { type: 'text', text: 'Use a tool to check now' },
      ],
    },
  ];
  const msgs = agentMessagesFromConversation(conv);
  assert.equal(msgs.length, 3);
  assert.equal(msgs[0].content, 'Look at this\n[Attached image: chart.png]');
  assert.equal(msgs[1].content, 'I see a chart.');
  assert.equal(msgs[2].content, '[Attached image: photo.jpg]\nUse a tool to check now');
});

test('console index includes vision error mappings, white JPEG canvas fill, loadThread sync, and strict image data URL check', () => {
  for (const code of ['unsupported_media', 'invalid_image_input', 'request_too_large', 'request_body_too_large', 'image_input_too_large', 'vision_capacity_unavailable']) {
    assert.ok(consoleSource.includes(code), `missing error code mapping for ${code}`);
  }
  assert.match(consoleSource, /ctx\.fillStyle\s*=\s*'#ffffff'/);
  assert.match(consoleSource, /loadThread[\s\S]*clearPendingImages\(\);[\s\S]*updateModelPrice\(\);[\s\S]*syncVisionUi\(\);/);
  assert.match(consoleSource, /\/\^data:image\\\/\(png\|jpeg\|webp\|gif\);base64,\/i\.test\(url\)/);
  assert.match(consoleSource, /ensureDemoToken\(\)/);
});

test('models view excludes image-generation modality from vision-chat badge/filter', () => {
  assert.doesNotMatch(modelsViewSource, /modality === 'image'/);
  assert.match(modelsViewSource, /<option value="vision">Vision<\/option>/);
  assert.match(modelsViewSource, /ensureDemoToken\(\)/);
});
