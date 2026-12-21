import { formatMediaUsd } from '../catalog-helpers.mjs';
import {
  authMode,
  editImages,
  formatUsd,
  generateImages,
  getBalance,
  getMediaCharges,
  listMediaModels,
} from '../api.js';
import {
  ALLOWED_OUTPUT_FORMATS,
  DEFAULT_IMAGE_QUALITIES,
  DEFAULT_IMAGE_SIZES,
  MAX_IMAGE_PROMPT_BYTES,
  MAX_EDIT_FILES,
  promptByteLength,
  buildImageEditFormData,
  buildImageGenerationPayload,
  clampImageCount,
  estimateImageCostUsd,
  imageUnitPriceUsd,
  extractImageModels,
  formatImageError,
  pickImageModelForMode,
  safeB64ImageSrc,
  supportsImageEdits,
} from '../images-helpers.mjs';

import { dataUrlToBlob, firstStartFrameModel, startFrameProblem, stashStartFrame } from '../start-frame.mjs';
import { extractVideoModels } from '../videos-helpers.mjs';
import { STUDIO_BONUS_CLARITY_NOTE, formatStudioBalanceLabel, parseBalanceSplit } from './promo-helpers.mjs';

export const title = 'Images';

export function mount(root, { navigate, esc, toast, openSignIn }) {
  let disposed = false;
  let mode = 'generate'; // 'generate' | 'edit'
  let imageModels = [];
  // ?model=<id> preselects a model when it is live; otherwise the first
  // live model is used.
  let selectedModelId = String(new URLSearchParams(globalThis.location?.search || '').get('model') || '').trim().toLowerCase();
  // Model selected before Edit switched to an edit-capable one; Generate
  // restores it. Cleared when the user picks a model by hand.
  let modelBeforeEdit = '';
  let balanceUsd = null;
  let modelsLoaded = false;
  let modelsError = '';
  let running = false;
  let abortCtrl = null;
  let editFiles = [];
  // A live video model accepts a start frame (GET /v1/models).
  let animateAvailable = false;
  let maskFile = null;
  let gallery = []; // [{ src, ext, model, size, quality, requestId, revisedPrompt, createdAt }]
  let chargesOpen = false;
  let chargesList = null;

  root.innerHTML = `
    <div class="img-studio">
      <div class="img-header-bar">
        <div class="img-header-copy">
          <p class="sub">Generate or edit images inline via <code>/v1/images/generations</code> and <code>/v1/images/edits</code>. Billed per delivered image; upstream failures and timeouts refund in full.</p>
        </div>
        <div class="img-header-meta">
          <span class="img-status-pill" data-models-pill>Checking models…</span>
          <button type="button" class="btn ghost sm" data-refresh-models>Refresh</button>
          <button type="button" class="btn ghost sm" data-go-balance>
            <span data-balance-label>Balance</span>
          </button>
        </div>
      </div>

      <div class="img-banner" data-no-models-banner hidden>
        <div>
          <strong>No image generation models are live on the network yet.</strong>
          <div class="hint">Image models appear here automatically once enabled in <code>GET /v1/models</code>.</div>
        </div>
        <button type="button" class="btn ghost sm" data-refresh-models-banner>Check again</button>
      </div>

      <div class="img-grid">
        <section class="panel img-controls" aria-label="Image generation controls">
          <div class="img-mode-row">
            <div class="scope-toggle" role="group" aria-label="Mode">
              <button type="button" class="scope-btn is-active" data-mode="generate" aria-pressed="true">Generate</button>
              <button type="button" class="scope-btn" data-mode="edit" aria-pressed="false">Edit</button>
            </div>
            <span class="img-mono-hint" data-mode-hint>JSON · b64_json</span>
          </div>

          <div class="field">
            <label for="img-model">Model</label>
            <select id="img-model" data-model></select>
          </div>

          <div class="field">
            <div class="img-label-row">
              <label for="img-prompt">Prompt</label>
              <span class="img-mono-hint" data-prompt-count>0 / ${MAX_IMAGE_PROMPT_BYTES.toLocaleString('en-US')} bytes</span>
            </div>
            <textarea id="img-prompt" class="img-prompt-input" rows="4" maxlength="${MAX_IMAGE_PROMPT_BYTES}" placeholder="Describe the image you want to create…" data-prompt></textarea>
          </div>

          <div class="img-edit-uploads" data-edit-box hidden>
            <div class="field">
              <label for="img-files">Source images (1 to 4 PNG, JPEG, or WebP; a mask counts toward the 4)</label>
              <input id="img-files" type="file" accept="image/png,image/jpeg,image/webp" multiple data-edit-files />
              <div class="img-upload-list" data-edit-files-list></div>
            </div>
            <div class="field">
              <label for="img-mask">Mask (optional PNG, JPEG, or WebP)</label>
              <input id="img-mask" type="file" accept="image/png,image/jpeg,image/webp" data-mask-file />
              <div class="img-upload-list" data-mask-label></div>
            </div>
          </div>

          <div class="img-params-grid">
            <div class="field">
              <label for="img-size">Size</label>
              <select id="img-size" data-size></select>
            </div>
            <div class="field">
              <label for="img-quality">Quality</label>
              <select id="img-quality" data-quality></select>
            </div>
            <div class="field">
              <label for="img-count">Count</label>
              <select id="img-count" data-count></select>
            </div>
            <div class="field">
              <label for="img-format">Format</label>
              <select id="img-format" data-format>
                ${ALLOWED_OUTPUT_FORMATS.map((f) => `<option value="${f}">${f.toUpperCase()}</option>`).join('')}
              </select>
            </div>
            <div class="field" data-style-wrap>
              <label for="img-style">Style</label>
              <select id="img-style" data-style>
                <option value="">Default</option>
                <option value="vivid">Vivid</option>
                <option value="natural">Natural</option>
              </select>
            </div>
            <div class="field">
              <label for="img-bg">Background</label>
              <select id="img-bg" data-bg>
                <option value="">Auto</option>
                <option value="opaque">Opaque</option>
                <option value="transparent">Transparent</option>
              </select>
            </div>
          </div>

          <div class="img-submit-row">
            <div class="img-cost-note" data-cost-note>Billed per delivered image.</div>
            <div class="row" style="margin-top:0">
              <button type="button" class="btn ghost" data-cancel hidden>Cancel</button>
              <button type="button" class="btn" data-submit>Generate</button>
            </div>
          </div>
          <p class="studio-bonus-note" data-bonus-clarity-note hidden>${esc(STUDIO_BONUS_CLARITY_NOTE)}</p>

          <div class="img-error-box" data-error-box hidden role="alert"></div>
        </section>

        <section class="panel img-output-pane" aria-label="Generated images">
          <div class="img-output-head">
            <h2>Output</h2>
            <div class="row" style="margin-top:0">
              <button type="button" class="btn ghost sm" data-toggle-charges>Recent charges</button>
              <button type="button" class="btn ghost sm" data-clear-gallery hidden>Clear</button>
            </div>
          </div>

          <div class="img-charges-box" data-charges-box hidden></div>

          <div class="img-loading" data-loading hidden>
            <div class="thinking-row">
              <span class="activity-dots sm" aria-hidden="true"><span></span><span></span><span></span></span>
              <span data-loading-text>Generating…</span>
            </div>
          </div>

          <div class="empty" data-empty-gallery>Generated images appear here with 1-click download.</div>
          <div class="img-gallery" data-gallery></div>
        </section>
      </div>

      <dialog class="img-lightbox" data-lightbox>
        <div class="img-lightbox-inner">
          <img data-lightbox-img alt="Generated image preview" />
          <div class="img-lightbox-bar">
            <span class="img-mono-hint" data-lightbox-meta></span>
            <div class="row" style="margin-top:0">
              <a class="btn sm" data-lightbox-download download>Download</a>
              <button type="button" class="btn ghost sm" data-lightbox-close>Close</button>
            </div>
          </div>
        </div>
      </dialog>
    </div>
  `;

  const $ = (sel) => root.querySelector(sel);
  const modelsPillEl = $('[data-models-pill]');
  const balanceLabelEl = $('[data-balance-label]');
  const noModelsBannerEl = $('[data-no-models-banner]');
  const modelEl = $('[data-model]');
  const promptEl = $('[data-prompt]');
  const promptCountEl = $('[data-prompt-count]');
  const editBoxEl = $('[data-edit-box]');
  const editFilesEl = $('[data-edit-files]');
  const editFilesListEl = $('[data-edit-files-list]');
  const maskFileEl = $('[data-mask-file]');
  const maskLabelEl = $('[data-mask-label]');
  const sizeEl = $('[data-size]');
  const qualityEl = $('[data-quality]');
  const countEl = $('[data-count]');
  const formatEl = $('[data-format]');
  const styleWrapEl = $('[data-style-wrap]');
  const styleEl = $('[data-style]');
  const bgEl = $('[data-bg]');
  const costNoteEl = $('[data-cost-note]');
  const submitBtn = $('[data-submit]');
  const cancelBtn = $('[data-cancel]');
  const errorBoxEl = $('[data-error-box]');
  const loadingEl = $('[data-loading]');
  const loadingTextEl = $('[data-loading-text]');
  const emptyGalleryEl = $('[data-empty-gallery]');
  const galleryEl = $('[data-gallery]');
  const clearGalleryBtn = $('[data-clear-gallery]');
  const chargesBoxEl = $('[data-charges-box]');
  const lightboxEl = $('[data-lightbox]');
  const lightboxImgEl = $('[data-lightbox-img]');
  const lightboxMetaEl = $('[data-lightbox-meta]');
  const lightboxDownloadEl = $('[data-lightbox-download]');
  const modeHintEl = $('[data-mode-hint]');

  function currentModel() {
    return imageModels.find((m) => m.id === selectedModelId) || null;
  }

  function updateCostNote() {
    const m = currentModel();
    const n = Number(countEl.value) || 1;
    const opts = { size: sizeEl.value, quality: qualityEl.value };
    const est = estimateImageCostUsd(m, n, opts);
    if (est != null) {
      const unit = imageUnitPriceUsd(m, opts);
      costNoteEl.textContent = n > 1
        ? `Estimated ${formatMediaUsd(est)} (${n} images at ${formatMediaUsd(unit)} each). Failed or timed-out jobs refund in full.`
        : `Estimated ${formatMediaUsd(est)} per image. Failed or timed-out jobs refund in full.`;
    } else {
      costNoteEl.textContent = 'Billed per delivered image. Failed or timed-out jobs refund in full.';
    }
  }

  function syncModelOptions() {
    const m = currentModel();
    const sizes = m?.sizes?.length ? m.sizes : [...DEFAULT_IMAGE_SIZES];
    const qualities = m?.qualities?.length ? m.qualities : [...DEFAULT_IMAGE_QUALITIES];
    const maxN = m?.maxImages || 4;

    const prevSize = sizeEl.value;
    sizeEl.innerHTML = sizes.map((s) => `<option value="${esc(s)}">${esc(s)}</option>`).join('');
    if (sizes.includes(prevSize)) sizeEl.value = prevSize;

    const prevQuality = qualityEl.value;
    qualityEl.innerHTML = qualities.map((q) => `<option value="${esc(q)}">${esc(q)}</option>`).join('');
    if (qualities.includes(prevQuality)) qualityEl.value = prevQuality;

    const prevCount = clampImageCount(countEl.value || 1, maxN);
    countEl.innerHTML = Array.from({ length: maxN }, (_, i) => {
      const val = i + 1;
      return `<option value="${val}">${val}</option>`;
    }).join('');
    countEl.value = String(prevCount);

    // Edit stays available while any live model accepts edits; entering
    // Edit selects one of them (setMode).
    const editBtn = root.querySelector('[data-mode="edit"]');
    if (editBtn) {
      editBtn.disabled = imageModels.length > 0 && !imageModels.some(supportsImageEdits);
      if (mode === 'edit' && m && !supportsImageEdits(m)) setMode('generate');
    }

    updateCostNote();
  }

  function syncSubmitState() {
    const hasModels = !modelsError && imageModels.length > 0;
    const trimmedPrompt = String(promptEl.value || '').trim();
    const hasPrompt = Boolean(trimmedPrompt);
    // The gateway counts the prompt in UTF-8 bytes, which maxlength cannot
    // express, so an over-long prompt keeps the button disabled.
    const promptFits = promptByteLength(trimmedPrompt) <= MAX_IMAGE_PROMPT_BYTES;
    const editCount = editFiles.length + (maskFile ? 1 : 0);
    const hasEditInput = mode !== 'edit' || (editFiles.length > 0 && editCount <= MAX_EDIT_FILES);
    submitBtn.disabled = running || !hasModels || !hasPrompt || !promptFits || !hasEditInput;
    submitBtn.textContent = running
      ? (mode === 'edit' ? 'Editing…' : 'Generating…')
      : (mode === 'edit' ? 'Run edit' : 'Generate');
    cancelBtn.hidden = !running;
    loadingEl.hidden = !running;
    loadingTextEl.textContent = mode === 'edit' ? 'Running image edit…' : 'Generating images…';
  }

  function selectModel(id) {
    if (!id || id === selectedModelId) return;
    selectedModelId = id;
    modelEl.value = id;
    syncModelOptions();
  }

  function setMode(next) {
    mode = next === 'edit' ? 'edit' : 'generate';
    const target = pickImageModelForMode(imageModels, mode, selectedModelId, modelBeforeEdit);
    if (mode === 'edit') {
      if (target && target !== selectedModelId) modelBeforeEdit = selectedModelId;
    } else {
      modelBeforeEdit = '';
    }
    selectModel(target);
    root.querySelectorAll('[data-mode]').forEach((btn) => {
      const active = btn.dataset.mode === mode;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
    editBoxEl.hidden = mode !== 'edit';
    styleWrapEl.hidden = mode === 'edit';
    modeHintEl.textContent = mode === 'edit' ? 'multipart · b64_json' : 'JSON · b64_json';
    syncSubmitState();
  }

  function renderModelsState() {
    if (!modelsLoaded) {
      modelsPillEl.textContent = 'Checking models…';
      noModelsBannerEl.hidden = true;
      modelEl.innerHTML = '<option value="">Loading…</option>';
      modelEl.disabled = true;
    } else if (modelsError) {
      modelsPillEl.textContent = 'Model list unavailable';
      noModelsBannerEl.hidden = false;
      noModelsBannerEl.querySelector('strong').textContent = 'Could not load live models.';
      noModelsBannerEl.querySelector('.hint').textContent = modelsError;
      modelEl.innerHTML = '<option value="">Unavailable</option>';
      modelEl.disabled = true;
    } else if (imageModels.length === 0) {
      modelsPillEl.textContent = '0 image models live';
      noModelsBannerEl.hidden = false;
      noModelsBannerEl.querySelector('strong').textContent = 'No image generation models are live on the network yet.';
      noModelsBannerEl.querySelector('.hint').innerHTML = 'Image models appear here automatically once enabled in <code>GET /v1/models</code>.';
      modelEl.innerHTML = '<option value="">No image models live</option>';
      modelEl.disabled = true;
    } else {
      modelsPillEl.textContent = `${imageModels.length} image model${imageModels.length === 1 ? '' : 's'} live`;
      noModelsBannerEl.hidden = true;
      modelEl.disabled = false;
      modelEl.innerHTML = imageModels.map((m) => (
        `<option value="${esc(m.id)}">${esc(m.name)}${m.available === false ? ' (busy)' : ''}</option>`
      )).join('');
      if (!imageModels.some((m) => m.id === selectedModelId)) {
        selectedModelId = imageModels[0].id;
      }
      modelEl.value = selectedModelId;
    }
    syncModelOptions();
    syncSubmitState();
  }

  function showError(info) {
    if (!info) {
      errorBoxEl.hidden = true;
      errorBoxEl.innerHTML = '';
      return;
    }
    errorBoxEl.hidden = false;
    errorBoxEl.innerHTML = `
      <div class="img-error-title">${esc(info.title)}</div>
      <div class="img-error-detail">${esc(info.detail)}</div>
      <div class="row" style="margin-top:10px">
        ${info.showBillingCta ? '<button type="button" class="btn sm" data-err-billing>Add credits or Malibu Plans</button>' : ''}
        ${info.showKeysCta ? '<button type="button" class="btn sm" data-err-keys>Manage API keys</button>' : ''}
        ${info.showChargesLookup ? '<button type="button" class="btn ghost sm" data-err-charges>Check media charges</button>' : ''}
        ${authMode() === 'anonymous' ? '<button type="button" class="btn ghost sm" data-err-signin>Sign in</button>' : ''}
      </div>
    `;
    errorBoxEl.querySelector('[data-err-billing]')?.addEventListener('click', () => navigate('balance'));
    errorBoxEl.querySelector('[data-err-keys]')?.addEventListener('click', () => navigate('keys'));
    errorBoxEl.querySelector('[data-err-charges]')?.addEventListener('click', () => {
      chargesOpen = true;
      loadCharges();
    });
    errorBoxEl.querySelector('[data-err-signin]')?.addEventListener('click', () => openSignIn?.());
  }

  function renderGallery() {
    emptyGalleryEl.hidden = gallery.length > 0;
    clearGalleryBtn.hidden = gallery.length === 0;
    galleryEl.innerHTML = gallery.map((item, idx) => `
      <figure class="img-card">
        <button type="button" class="img-thumb-btn" data-open-idx="${idx}" aria-label="Preview generated image ${idx + 1}">
          <img src="${esc(item.src)}" alt="${esc(item.prompt || 'Generated image')}" loading="lazy" />
        </button>
        <figcaption class="img-card-meta">
          <div class="img-mono-hint">${esc(item.model)} · ${esc(item.size)} · ${esc(item.quality)}</div>
          ${item.revisedPrompt ? `<p class="img-revised">${esc(item.revisedPrompt)}</p>` : ''}
          <div class="img-card-actions">
            ${item.requestId ? `<span class="img-mono-hint" title="Request ID">${esc(item.requestId)}</span>` : '<span></span>'}
            <span class="row" style="margin-top:0;gap:6px;">
              ${animateAvailable ? `<button type="button" class="btn ghost sm" data-animate-idx="${idx}">Animate in Video Studio</button>` : ''}
              <a class="btn ghost sm" href="${esc(item.src)}" download="${esc(item.filename)}">Download</a>
            </span>
          </div>
        </figcaption>
      </figure>
    `).join('');

    galleryEl.querySelectorAll('[data-animate-idx]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const item = gallery[Number(btn.dataset.animateIdx)];
        const blob = item ? dataUrlToBlob(item.src) : null;
        const problem = blob ? startFrameProblem(blob) : 'This image cannot be used as a start frame.';
        if (problem) {
          toast?.(problem, 'error');
          return;
        }
        btn.disabled = true;
        await stashStartFrame(blob);
        navigate('videos');
      });
    });

    galleryEl.querySelectorAll('[data-open-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const item = gallery[Number(btn.dataset.openIdx)];
        if (!item) return;
        lightboxImgEl.src = item.src;
        lightboxMetaEl.textContent = `${item.model} · ${item.size} · ${item.quality}${item.requestId ? ` · ${item.requestId}` : ''}`;
        lightboxDownloadEl.href = item.src;
        lightboxDownloadEl.download = item.filename;
        lightboxEl.showModal?.();
      });
    });
  }

  async function refreshBalance() {
    const goBtn = $('[data-go-balance]');
    const noteEl = $('[data-bonus-clarity-note]');
    if (authMode() !== 'key') {
      balanceUsd = null;
      balanceLabelEl.textContent = authMode() === 'demo' ? 'Demo · Billing' : 'Sign in / Billing';
      if (goBtn) goBtn.removeAttribute('title');
      if (noteEl) noteEl.hidden = true;
      return;
    }
    try {
      const b = await getBalance();
      if (disposed) return;
      const split = parseBalanceSplit(b);
      if (split.known) {
        balanceUsd = split.paidUsd + split.bonusUsd;
        balanceLabelEl.textContent = formatStudioBalanceLabel(b);
        if (goBtn) {
          if (split.bonusUsd > 0) goBtn.setAttribute('title', STUDIO_BONUS_CLARITY_NOTE);
          else goBtn.removeAttribute('title');
        }
        if (noteEl) noteEl.hidden = !(split.bonusUsd > 0);
      } else {
        balanceLabelEl.textContent = 'Billing';
        if (goBtn) goBtn.removeAttribute('title');
        if (noteEl) noteEl.hidden = true;
      }
    } catch {
      if (!disposed) {
        balanceLabelEl.textContent = 'Billing';
        if (goBtn) goBtn.removeAttribute('title');
        if (noteEl) noteEl.hidden = true;
      }
    }
  }

  async function refreshModels() {
    modelsLoaded = false;
    modelsError = '';
    renderModelsState();
    try {
      const resp = await listMediaModels();
      if (disposed) return;
      imageModels = extractImageModels(resp);
      const nextAnimate = Boolean(firstStartFrameModel(extractVideoModels(resp)));
      if (nextAnimate !== animateAvailable) {
        animateAvailable = nextAnimate;
        renderGallery();
      }
      modelsLoaded = true;
    } catch (err) {
      if (disposed) return;
      imageModels = [];
      selectedModelId = '';
      modelsLoaded = true;
      modelsError = err?.message || 'Could not reach /v1/models.';
    }
    renderModelsState();
  }

  async function loadCharges() {
    if (!chargesOpen) {
      chargesBoxEl.hidden = true;
      return;
    }
    chargesBoxEl.hidden = false;
    if (authMode() !== 'key') {
      chargesBoxEl.innerHTML = '<div class="hint">Sign in with an API key to view media billing line items.</div>';
      return;
    }
    chargesBoxEl.innerHTML = '<div class="hint">Loading recent media charges…</div>';
    try {
      const data = await getMediaCharges({ limit: 15 });
      if (disposed) return;
      const rows = Array.isArray(data?.charges) ? data.charges : (Array.isArray(data?.data) ? data.data : []);
      chargesList = rows;
      if (!rows.length) {
        chargesBoxEl.innerHTML = '<div class="hint">No media charges recorded on this account yet.</div>';
        return;
      }
      chargesBoxEl.innerHTML = `
        <table class="table">
          <thead><tr><th>Request ID</th><th>Model</th><th>Spec</th><th>Units</th><th>Outcome</th></tr></thead>
          <tbody>
            ${rows.map((c) => `
              <tr>
                <td><code>${esc(c.request_id || '')}</code></td>
                <td>${esc(c.model || '')}</td>
                <td>${esc([c.size, c.quality].filter(Boolean).join(' · '))}</td>
                <td>${esc(String(c.billed_units ?? c.units ?? 0))}</td>
                <td>${esc(c.outcome || '')}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      `;
    } catch (err) {
      if (!disposed) {
        chargesBoxEl.innerHTML = `<div class="err">${esc(err?.message || 'Could not load media charges.')}</div>`;
      }
    }
  }

  async function handleSubmit() {
    if (running) return;
    showError(null);
    const m = currentModel();
    if (!m) {
      showError({ title: 'No image model selected.', detail: 'Refresh models or wait for an image model to go live.', showBillingCta: false, showChargesLookup: false });
      return;
    }
    if (authMode() === 'anonymous') {
      openSignIn?.();
      return;
    }

    abortCtrl = new AbortController();
    running = true;
    syncSubmitState();

    try {
      const outFmt = formatEl.value || 'png';
      let resp;
      if (mode === 'edit') {
        const fd = buildImageEditFormData({
          model: m.id,
          prompt: promptEl.value,
          n: Number(countEl.value) || 1,
          size: sizeEl.value,
          quality: qualityEl.value,
          outputFormat: outFmt,
          background: bgEl.value,
          maxImages: m.maxImages,
          images: editFiles,
          mask: maskFile,
        });
        resp = await editImages(fd, { signal: abortCtrl.signal });
      } else {
        const payload = buildImageGenerationPayload({
          model: m.id,
          prompt: promptEl.value,
          n: Number(countEl.value) || 1,
          size: sizeEl.value,
          quality: qualityEl.value,
          outputFormat: outFmt,
          background: bgEl.value,
          style: styleEl.value,
          maxImages: m.maxImages,
        });
        resp = await generateImages(payload, { signal: abortCtrl.signal });
      }
      if (disposed) return;

      const effectiveFmt = ALLOWED_OUTPUT_FORMATS.includes(String(resp?.output_format || '').toLowerCase())
        ? String(resp.output_format).toLowerCase()
        : outFmt;
      const items = Array.isArray(resp?.data) ? resp.data : [];
      const ts = new Date().toISOString().replace(/[:.]/g, '-');
      const slug = m.id.replace(/[^a-z0-9._-]+/gi, '-');
      const added = [];
      items.forEach((d, i) => {
        const src = safeB64ImageSrc(d?.b64_json, effectiveFmt);
        if (!src) return;
        added.push({
          src,
          ext: effectiveFmt,
          filename: `malibu-${slug}-${ts}-${i + 1}.${effectiveFmt}`,
          model: m.id,
          size: sizeEl.value,
          quality: qualityEl.value,
          prompt: String(promptEl.value || '').trim(),
          revisedPrompt: String(d?.revised_prompt || '').trim(),
          requestId: resp.requestId || '',
        });
      });

      if (added.length === 0) {
        showError({
          title: 'No valid image data returned.',
          detail: 'The response contained no valid base64 image payload.',
          showBillingCta: false,
          showChargesLookup: true,
        });
      } else {
        gallery = [...added, ...gallery].slice(0, 32);
        renderGallery();
        toast?.(`Delivered ${added.length} image${added.length === 1 ? '' : 's'}`);
        refreshBalance();
        if (chargesOpen) loadCharges();
      }
    } catch (err) {
      if (disposed) return;
      if (err?.name === 'AbortError') {
        toast?.('Request cancelled in browser. Note: admitted image jobs still finish on the gateway.');
      } else {
        showError(formatImageError(err));
      }
    } finally {
      if (!disposed) {
        running = false;
        abortCtrl = null;
        syncSubmitState();
      }
    }
  }

  root.querySelectorAll('[data-mode]').forEach((btn) => {
    btn.addEventListener('click', () => setMode(btn.dataset.mode));
  });
  modelEl.addEventListener('change', () => {
    modelBeforeEdit = '';
    selectedModelId = modelEl.value;
    syncModelOptions();
  });
  countEl.addEventListener('change', updateCostNote);
  sizeEl.addEventListener('change', updateCostNote);
  qualityEl.addEventListener('change', updateCostNote);
  promptEl.addEventListener('input', () => {
    const len = promptByteLength(promptEl.value);
    promptCountEl.textContent = `${len.toLocaleString('en-US')} / ${MAX_IMAGE_PROMPT_BYTES.toLocaleString('en-US')} bytes${len > MAX_IMAGE_PROMPT_BYTES ? ' (too long)' : ''}`;
    syncSubmitState();
  });
  promptEl.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && !submitBtn.disabled) {
      e.preventDefault();
      handleSubmit();
    }
  });
  editFilesEl.addEventListener('change', () => {
    editFiles = Array.from(editFilesEl.files || []);
    editFilesListEl.textContent = editFiles.length
      ? editFiles.map((f) => `${f.name} (${Math.round(f.size / 1024)} KB)`).join(', ')
      : '';
    syncSubmitState();
  });
  maskFileEl.addEventListener('change', () => {
    maskFile = maskFileEl.files?.[0] || null;
    maskLabelEl.textContent = maskFile ? `${maskFile.name} (${Math.round(maskFile.size / 1024)} KB)` : '';
    syncSubmitState();
  });

  submitBtn.addEventListener('click', handleSubmit);
  cancelBtn.addEventListener('click', () => abortCtrl?.abort());
  $('[data-refresh-models]')?.addEventListener('click', refreshModels);
  $('[data-refresh-models-banner]')?.addEventListener('click', refreshModels);
  $('[data-go-balance]')?.addEventListener('click', () => navigate('balance'));
  clearGalleryBtn.addEventListener('click', () => {
    gallery = [];
    renderGallery();
  });
  $('[data-toggle-charges]')?.addEventListener('click', () => {
    chargesOpen = !chargesOpen;
    if (chargesOpen && !chargesList) loadCharges();
    else if (chargesOpen) loadCharges();
    else chargesBoxEl.hidden = true;
  });
  $('[data-lightbox-close]')?.addEventListener('click', () => lightboxEl.close?.());
  lightboxEl.addEventListener('click', (e) => {
    if (e.target === lightboxEl) lightboxEl.close?.();
  });

  refreshModels();
  refreshBalance();

  return () => {
    disposed = true;
    abortCtrl?.abort();
  };
}
