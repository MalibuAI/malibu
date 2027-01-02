import { formatMediaUsd } from '../catalog-helpers.mjs';
import { STUDIO_BONUS_CLARITY_NOTE, formatStudioBalanceLabel, parseBalanceSplit } from './promo-helpers.mjs';
import {
  authMode,
  cancelVideo,
  createVideo,
  deleteVideo,
  fetchVideoContent,
  formatUsd,
  getBalance,
  getMediaCharges,
  getVideo,
  listMediaModels,
  listVideos,
} from '../api.js';
import {
  MAX_VIDEO_PROMPT_CHARS,
  promptBytes,
  VIDEO_CANCELS_PER_HOUR,
  buildVideoCreatePayload,
  estimateVideoCostUsd,
  extractVideoModels,
  formatVideoError,
  isActiveVideo,
  isExpiredVideo,
  mediaChargeUsd,
  mergeVideoJobs,
  normalizeVideoList,
  normalizeVideoStatus,
  videoFilename,
  videoJobErrorText,
  videoPollDelayMs,
  videoStatusLabel,
} from '../videos-helpers.mjs';
import { START_FRAME_TYPES, endFrameProblem, firstStartFrameModel, startFrameProblem, takeStartFrame } from '../start-frame.mjs';

export const title = 'Videos';

function formatTime(sec) {
  const n = Number(sec);
  if (!Number.isFinite(n) || n <= 0) return '';
  return new Date(n * 1000).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export function mount(root, { navigate, esc, toast, openSignIn }) {
  let disposed = false;
  let videoModels = [];
  // ?model=<id> preselects a model when it is live; otherwise the first
  // live model is used.
  let selectedModelId = String(new URLSearchParams(globalThis.location?.search || '').get('model') || '').trim().toLowerCase();
  let modelsLoaded = false;
  let modelsError = '';
  let submitting = false;
  let jobs = [];
  let hasMore = false;
  let lastId = '';
  let jobsError = '';
  let jobsLoaded = false;
  let pollTimer = null;
  let pollFailures = 0;
  let polling = false;
  let contentAbort = new AbortController();
  let generation = 0; // bumped when the API key changes; stale answers are dropped
  let chargesOpen = false;
  const blobUrls = new Map(); // job id -> object URL
  const loadingBlobs = new Set();
  const busyJobs = new Set();

  root.innerHTML = `
    <div class="img-studio vid-studio">
      <div class="img-header-bar">
        <div class="img-header-copy">
          <p class="sub">Create videos with <code>/v1/videos</code>. Jobs render in the background and you can leave this page. You are billed per second only when a video completes; failed and cancelled jobs are refunded in full.</p>
        </div>
        <div class="img-header-meta">
          <span class="img-status-pill" data-models-pill>Checking models…</span>
          <button type="button" class="btn ghost sm" data-refresh-models>Refresh</button>
          <button type="button" class="btn ghost sm" data-go-balance><span data-balance-label>Balance</span></button>
        </div>
      </div>

      <div class="img-banner" data-no-models-banner hidden>
        <div>
          <strong>No video generation models are live on the network yet.</strong>
          <div class="hint">Video models appear here automatically once enabled in <code>GET /v1/models</code>.</div>
        </div>
        <button type="button" class="btn ghost sm" data-refresh-models-banner>Check again</button>
      </div>

      <div class="img-grid">
        <section class="panel img-controls" aria-label="Video generation controls">
          <div class="field">
            <label for="vid-model">Model</label>
            <select id="vid-model" data-model></select>
          </div>

          <div class="field">
            <div class="img-label-row">
              <label for="vid-prompt">Prompt</label>
              <span class="img-mono-hint" data-prompt-count>0 / ${MAX_VIDEO_PROMPT_CHARS.toLocaleString('en-US')}</span>
            </div>
            <textarea id="vid-prompt" class="img-prompt-input" rows="5" placeholder="Describe the shot: subject, setting, camera movement, lighting…" data-prompt></textarea>
          </div>

          <div class="vid-frames" data-frames>
            <div class="vid-frames-grid">
              <div class="field vid-frame-field" data-frame-field="start">
                <div class="img-label-row">
                  <label for="vid-frame">Start frame <span class="img-mono-hint">optional</span></label>
                  <button type="button" class="btn ghost sm" data-frame-clear hidden>Remove</button>
                </div>
                <label class="vid-frame-drop" data-frame-drop>
                  <input id="vid-frame" type="file" accept="${START_FRAME_TYPES.join(',')}" data-frame-input />
                  <img data-frame-preview alt="Start frame preview" hidden />
                  <span class="vid-frame-text" data-frame-text>Drop a PNG, JPEG or WebP image, or click to choose one. Up to 10 MB.</span>
                </label>
              </div>
              <div class="field vid-frame-field" data-frame-field="end" hidden>
                <div class="img-label-row">
                  <label for="vid-end-frame">End frame <span class="img-mono-hint">optional</span></label>
                  <button type="button" class="btn ghost sm" data-frame-clear hidden>Remove</button>
                </div>
                <label class="vid-frame-drop" data-frame-drop>
                  <input id="vid-end-frame" type="file" accept="${START_FRAME_TYPES.join(',')}" data-frame-input />
                  <img data-frame-preview alt="End frame preview" hidden />
                  <span class="vid-frame-text" data-frame-text>The image the video ends on. PNG, JPEG or WebP, up to 10 MB.</span>
                </label>
              </div>
            </div>
          </div>

          <div class="img-params-grid">
            <div class="field">
              <label for="vid-size">Resolution</label>
              <select id="vid-size" data-size></select>
            </div>
            <div class="field">
              <label for="vid-seconds">Duration</label>
              <select id="vid-seconds" data-seconds></select>
            </div>
          </div>

          <div class="img-submit-row">
            <div class="img-cost-note" data-cost-note>Billed per second when the video completes.</div>
            <button type="button" class="btn" data-submit>Create video</button>
          </div>
          <p class="studio-bonus-note" data-bonus-clarity-note hidden>${esc(STUDIO_BONUS_CLARITY_NOTE)}</p>

          <div class="img-error-box" data-error-box hidden role="alert"></div>
        </section>

        <section class="panel img-output-pane" aria-label="Video jobs">
          <div class="img-output-head">
            <h2>Your videos</h2>
            <div class="row" style="margin-top:0">
              <button type="button" class="btn ghost sm" data-toggle-charges aria-expanded="false">Recent charges</button>
              <button type="button" class="btn ghost sm" data-refresh-jobs>Refresh</button>
            </div>
          </div>

          <div class="img-charges-box" data-charges-box hidden></div>
          <div class="empty" data-jobs-empty>Your video jobs appear here. Each one updates on its own while it renders.</div>
          <div class="vid-jobs" data-jobs aria-live="polite"></div>
          <div class="vid-more-row" data-more-row hidden>
            <button type="button" class="btn ghost sm" data-load-more>Load older videos</button>
          </div>
        </section>
      </div>
    </div>
  `;

  const $ = (sel) => root.querySelector(sel);
  const modelsPillEl = $('[data-models-pill]');
  const balanceLabelEl = $('[data-balance-label]');
  const bannerEl = $('[data-no-models-banner]');
  const modelEl = $('[data-model]');
  const promptEl = $('[data-prompt]');
  const promptCountEl = $('[data-prompt-count]');
  const sizeEl = $('[data-size]');
  const secondsEl = $('[data-seconds]');
  const costNoteEl = $('[data-cost-note]');
  const submitBtn = $('[data-submit]');
  const errorBoxEl = $('[data-error-box]');
  const jobsEl = $('[data-jobs]');
  const jobsEmptyEl = $('[data-jobs-empty]');
  const moreRowEl = $('[data-more-row]');
  const chargesBoxEl = $('[data-charges-box]');
  const chargesBtn = $('[data-toggle-charges]');
  const framesEl = $('[data-frames]');
  // Frames stay in this tab only; they are sent with the create.
  const startSlot = frameSlot($('[data-frame-field="start"]'), startFrameProblem, () => frameAccepted());
  const endSlot = frameSlot($('[data-frame-field="end"]'), endFrameProblem, () => endFrameAccepted());
  let handoffChecked = false;

  // One frame picker: its file, preview and drag-and-drop. `accepts()` says
  // whether the selected model takes this frame right now; drops are refused
  // otherwise.
  function frameSlot(fieldEl, problemFor, accepts) {
    const slot = {
      fieldEl,
      dropEl: fieldEl.querySelector('[data-frame-drop]'),
      inputEl: fieldEl.querySelector('[data-frame-input]'),
      previewEl: fieldEl.querySelector('[data-frame-preview]'),
      textEl: fieldEl.querySelector('[data-frame-text]'),
      clearBtn: fieldEl.querySelector('[data-frame-clear]'),
      file: null,
      previewUrl: '',
      accepts,
      revoke() {
        if (slot.previewUrl) URL.revokeObjectURL(slot.previewUrl);
        slot.previewUrl = '';
      },
      set(file) {
        slot.revoke();
        slot.file = null;
        if (file) {
          const problem = problemFor(file);
          if (problem) {
            showError({ title: problem, detail: 'Choose another image.' });
          } else {
            showError(null);
            slot.file = file;
            slot.previewUrl = URL.createObjectURL(file);
            slot.previewEl.src = slot.previewUrl;
          }
        }
        if (!slot.file) slot.previewEl.removeAttribute('src');
        slot.inputEl.value = '';
        syncFrameState();
        syncSubmitState();
      },
    };
    slot.inputEl.addEventListener('change', () => slot.set(slot.inputEl.files?.[0] || null));
    slot.clearBtn.addEventListener('click', () => slot.set(null));
    slot.dropEl.addEventListener('dragover', (e) => {
      if (!slot.accepts()) return;
      e.preventDefault();
      slot.dropEl.classList.add('is-over');
    });
    slot.dropEl.addEventListener('dragleave', () => slot.dropEl.classList.remove('is-over'));
    slot.dropEl.addEventListener('drop', (e) => {
      slot.dropEl.classList.remove('is-over');
      if (!slot.accepts()) return;
      e.preventDefault();
      const file = e.dataTransfer?.files?.[0];
      if (file) slot.set(file);
    });
    return slot;
  }

  function frameSizeLabel(file) {
    return file.size < 1024 * 1024
      ? `${Math.max(1, Math.round(file.size / 1024))} KB`
      : `${(file.size / (1024 * 1024)).toFixed(1)} MB`;
  }

  const currentModel = () => videoModels.find((m) => m.id === selectedModelId) || null;
  const signedIn = () => authMode() === 'key';

  function updateCostNote() {
    const m = currentModel();
    const secs = Number(secondsEl.value);
    const est = estimateVideoCostUsd(m, secs, sizeEl.value);
    const rate = est != null ? Math.round((est / secs) * 1e6) / 1e6 : null;
    costNoteEl.textContent = est != null
      ? `Estimated ${formatMediaUsd(est)} (${secs} s at ${formatMediaUsd(rate)}/s). Charged only if it completes.`
      : 'Billed per second when the video completes. Failed or cancelled jobs are refunded in full.';
  }

  function syncModelOptions() {
    const m = currentModel();
    const sizes = m?.sizes || [];
    const seconds = m?.seconds || [];
    const prevSize = sizeEl.value;
    sizeEl.innerHTML = sizes.length
      ? sizes.map((s) => `<option value="${esc(s)}">${esc(s)}</option>`).join('')
      : '<option value="">Model default</option>';
    if (sizes.includes(prevSize)) sizeEl.value = prevSize;
    const prevSecs = Number(secondsEl.value);
    secondsEl.innerHTML = seconds.length
      ? seconds.map((s) => `<option value="${s}">${s} seconds</option>`).join('')
      : '<option value="">Model default</option>';
    if (seconds.includes(prevSecs)) secondsEl.value = String(prevSecs);
    sizeEl.disabled = !m;
    secondsEl.disabled = !m;
    updateCostNote();
    // An end frame only makes sense on a model that takes one: drop it on switch.
    if (endSlot.file && !endFrameAccepted()) endSlot.set(null);
    syncFrameState();
  }

  function frameAccepted() {
    return currentModel()?.inputReference === true;
  }

  function endFrameAccepted() {
    return currentModel()?.endReference === true;
  }

  function syncFrameState() {
    const accepted = frameAccepted();
    const endAccepted = endFrameAccepted();
    const anyModel = Boolean(firstStartFrameModel(videoModels));
    const startFrame = startSlot.file;
    startSlot.dropEl.classList.toggle('is-disabled', !accepted);
    startSlot.inputEl.disabled = !accepted || submitting;
    startSlot.clearBtn.hidden = !startFrame;
    startSlot.previewEl.hidden = !startFrame;
    if (startFrame) {
      startSlot.textEl.textContent = accepted
        ? `${startFrame.name || 'Start frame'} · ${frameSizeLabel(startFrame)}. The video starts from this image.`
        : 'This model takes a text prompt only. Pick a model that accepts a start frame, or remove the image.';
    } else if (accepted) {
      startSlot.textEl.textContent = endAccepted
        ? 'The image the video starts from. PNG, JPEG or WebP, up to 10 MB.'
        : 'Drop a PNG, JPEG or WebP image, or click to choose one. Up to 10 MB.';
    } else {
      startSlot.textEl.textContent = anyModel
        ? 'This model takes a text prompt only.'
        : 'Start frames are not available yet. Text prompts work on every model.';
    }

    // The end frame picker only appears on models that take one.
    const endFrame = endSlot.file;
    endSlot.fieldEl.hidden = !endAccepted;
    framesEl.classList.toggle('has-end', endAccepted);
    endSlot.inputEl.disabled = !endAccepted || submitting;
    endSlot.clearBtn.hidden = !endFrame;
    endSlot.previewEl.hidden = !endFrame;
    endSlot.textEl.textContent = endFrame
      ? `${endFrame.name || 'End frame'} · ${frameSizeLabel(endFrame)}. The video ends on this image.`
      : 'The image the video ends on. PNG, JPEG or WebP, up to 10 MB.';
  }

  function setStartFrame(file) {
    startSlot.set(file);
  }

  async function pickUpHandoff() {
    if (handoffChecked) return;
    handoffChecked = true;
    const handoff = await takeStartFrame();
    if (disposed || !handoff) return;
    const target = firstStartFrameModel(videoModels);
    if (target && !frameAccepted()) {
      selectedModelId = target.id;
      modelEl.value = selectedModelId;
      syncModelOptions();
    }
    const type = handoff.blob.type || 'image/png';
    const ext = type === 'image/jpeg' ? 'jpg' : (type === 'image/webp' ? 'webp' : 'png');
    setStartFrame(new File([handoff.blob], `start-frame.${ext}`, { type }));
    if (!target) toast?.('Start frames are not available yet; the image is attached for when a model accepts one.', 'error');
  }

  function syncSubmitState() {
    const hasModel = !modelsError && videoModels.length > 0;
    const hasPrompt = Boolean(String(promptEl.value || '').trim());
    const frameBlocked = (Boolean(startSlot.file) && !frameAccepted()) || (Boolean(endSlot.file) && !endFrameAccepted());
    submitBtn.disabled = submitting || !hasModel || !hasPrompt || frameBlocked;
    submitBtn.textContent = submitting ? 'Submitting…' : (signedIn() ? 'Create video' : 'Sign in to create');
    if (!signedIn() && hasModel) submitBtn.disabled = submitting;
  }

  function renderModelsState() {
    if (!modelsLoaded) {
      modelsPillEl.textContent = 'Checking models…';
      bannerEl.hidden = true;
      modelEl.innerHTML = '<option value="">Loading…</option>';
      modelEl.disabled = true;
    } else if (modelsError) {
      modelsPillEl.textContent = 'Model list unavailable';
      bannerEl.hidden = false;
      bannerEl.querySelector('strong').textContent = 'Could not load live models.';
      bannerEl.querySelector('.hint').textContent = modelsError;
      modelEl.innerHTML = '<option value="">Unavailable</option>';
      modelEl.disabled = true;
    } else if (!videoModels.length) {
      modelsPillEl.textContent = '0 video models live';
      bannerEl.hidden = false;
      bannerEl.querySelector('strong').textContent = 'No video generation models are live on the network yet.';
      bannerEl.querySelector('.hint').innerHTML = 'Video models appear here automatically once enabled in <code>GET /v1/models</code>.';
      modelEl.innerHTML = '<option value="">No video models live</option>';
      modelEl.disabled = true;
    } else {
      modelsPillEl.textContent = `${videoModels.length} video model${videoModels.length === 1 ? '' : 's'} live`;
      bannerEl.hidden = true;
      modelEl.disabled = false;
      modelEl.innerHTML = videoModels.map((m) => `<option value="${esc(m.id)}">${esc(m.name)}</option>`).join('');
      if (!videoModels.some((m) => m.id === selectedModelId)) selectedModelId = videoModels[0].id;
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
      ${(info.showBillingCta || info.showKeysCta) ? `<div class="row" style="margin-top:10px">
        ${info.showBillingCta ? '<button type="button" class="btn sm" data-err-billing>Add credits</button>' : ''}
        ${info.showKeysCta ? '<button type="button" class="btn sm" data-err-keys>Manage API keys</button>' : ''}
      </div>` : ''}
    `;
    errorBoxEl.querySelector('[data-err-billing]')?.addEventListener('click', () => navigate('balance'));
    errorBoxEl.querySelector('[data-err-keys]')?.addEventListener('click', () => navigate('keys'));
  }

  function jobCardHtml(job) {
    const status = normalizeVideoStatus(job.status);
    const expired = isExpiredVideo(job);
    const active = isActiveVideo(job);
    const progress = Math.max(0, Math.min(100, Math.round(Number(job.progress) || 0)));
    const url = blobUrls.get(job.id);
    const busy = busyJobs.has(job.id);
    const errText = videoJobErrorText(job);
    const meta = [job.model, job.size, job.seconds ? `${job.seconds} s` : '', formatTime(job.created_at)].filter(Boolean).join(' · ');
    let media = '';
    if (status === 'completed' && expired) {
      media = '<p class="vid-job-error">This video\'s download window has ended.</p>';
    } else if (status === 'completed') {
      media = url
        ? `<video class="vid-player" src="${esc(url)}" controls playsinline preload="metadata"></video>`
        : `<button type="button" class="vid-load" data-play="${esc(job.id)}" ${loadingBlobs.has(job.id) ? 'disabled' : ''}>
             ${loadingBlobs.has(job.id) ? 'Loading video…' : 'Load video'}
           </button>`;
    } else if (active) {
      media = `<div class="vid-progress" role="progressbar" aria-label="Render progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${progress}">
                 <span style="width:${Math.max(progress, 4)}%"></span>
               </div>`;
    }
    return `
      <article class="vid-job" data-job="${esc(job.id)}">
        <div class="vid-job-head">
          <span class="vid-status vid-status-${esc(status)}">${esc(videoStatusLabel(job))}</span>
          <span class="img-mono-hint vid-meta">${esc(meta)}</span>
        </div>
        ${media}
        ${errText && (status === 'failed' || status === 'cancelled') ? `<p class="vid-job-error">${esc(errText)}</p>` : ''}
        ${status === 'unknown' ? '<p class="vid-job-error">This job is not visible with the current API key. Refresh to reload your videos.</p>' : ''}
        <div class="vid-job-actions">
          <span class="img-mono-hint vid-id" title="Video ID">${esc(job.id)}</span>
          <div class="row" style="margin-top:0">
            ${status === 'completed' && !expired && url ? `<a class="btn sm" href="${esc(url)}" download="${esc(videoFilename(job))}">Download MP4</a>` : ''}
            ${active ? `<button type="button" class="btn ghost sm" data-cancel="${esc(job.id)}" ${busy ? 'disabled' : ''}>Cancel</button>` : ''}
            ${status === 'completed' && !expired ? `<button type="button" class="btn ghost sm" data-delete="${esc(job.id)}" ${busy ? 'disabled' : ''}>Delete</button>` : ''}
          </div>
        </div>
      </article>
    `;
  }

  function renderJobs() {
    if (!signedIn()) {
      jobsEmptyEl.hidden = false;
      jobsEmptyEl.textContent = 'Sign in with an API key to create videos and see your jobs.';
      jobsEl.innerHTML = '';
      moreRowEl.hidden = true;
      return;
    }
    if (jobsError) {
      jobsEmptyEl.hidden = false;
      jobsEmptyEl.textContent = jobsError;
    } else if (!jobsLoaded) {
      jobsEmptyEl.hidden = false;
      jobsEmptyEl.textContent = 'Loading your videos…';
    } else {
      jobsEmptyEl.hidden = jobs.length > 0;
      jobsEmptyEl.textContent = 'Your video jobs appear here. Each one updates on its own while it renders.';
    }
    // Keep playing <video> elements in place: only re-render cards whose markup changed.
    const existing = new Map([...jobsEl.querySelectorAll('[data-job]')].map((el) => [el.dataset.job, el]));
    const frag = document.createDocumentFragment();
    for (const job of jobs) {
      const html = jobCardHtml(job).trim();
      let el = existing.get(job.id);
      if (!el || el.dataset.html !== html) {
        const tpl = document.createElement('template');
        tpl.innerHTML = html;
        el = tpl.content.firstElementChild;
        el.dataset.html = html;
      }
      frag.appendChild(el);
    }
    jobsEl.replaceChildren(frag);
    moreRowEl.hidden = !(hasMore && lastId);
  }

  function schedulePoll() {
    clearTimeout(pollTimer);
    pollTimer = null;
    if (disposed || document.hidden || !signedIn()) return;
    const delay = videoPollDelayMs(jobs, Date.now() / 1000, pollFailures);
    if (delay == null) return;
    pollTimer = setTimeout(pollActive, delay);
  }

  async function pollActive() {
    pollTimer = null;
    if (polling) return;
    polling = true;
    try {
      await pollOnce();
    } finally {
      polling = false;
    }
    schedulePoll();
  }

  async function pollOnce() {
    const active = jobs.filter(isActiveVideo);
    if (!active.length || disposed) return;
    const gen = generation;
    try {
      const settled = await Promise.allSettled(active.map((j) => getVideo(j.id)));
      if (disposed || gen !== generation) return;
      const fresh = [];
      let failed = 0;
      settled.forEach((r, i) => {
        if (r.status === 'fulfilled') fresh.push(r.value);
        else if (r.reason?.code === 'video_not_found') {
          // Not visible to the current key (for example a key switch in
          // another tab). The job may still be running and be charged, so
          // make no claim about its outcome; stop polling it.
          fresh.push({ ...active[i], status: 'unknown', error: null });
        } else failed += 1;
      });
      pollFailures = failed && !fresh.length ? pollFailures + 1 : 0;
      const finished = fresh.filter((j) => normalizeVideoStatus(j.status) === 'completed' && !isActiveVideo(j));
      jobs = mergeVideoJobs(jobs, fresh);
      renderJobs();
      if (finished.length) {
        toast?.(finished.length === 1 ? 'Your video is ready.' : `${finished.length} videos are ready.`);
        refreshBalance();
        if (chargesOpen) loadCharges();
      }
    } catch {
      pollFailures += 1;
    }
  }

  async function loadJobs({ append = false } = {}) {
    if (!signedIn()) {
      renderJobs();
      return;
    }
    try {
      const gen = generation;
      const resp = normalizeVideoList(await listVideos({ limit: 20, after: append ? lastId : '' }));
      if (disposed || gen !== generation) return;
      jobs = append ? mergeVideoJobs(jobs, resp.jobs) : mergeVideoJobs([], resp.jobs);
      if (!append) {
        const keep = new Set(jobs.map((j) => j.id));
        for (const id of [...blobUrls.keys()]) if (!keep.has(id)) revokeBlob(id);
      }
      hasMore = resp.hasMore;
      lastId = resp.lastId;
      jobsError = '';
    } catch (err) {
      if (disposed) return;
      jobsError = formatVideoError(err).title;
    }
    jobsLoaded = true;
    renderJobs();
    schedulePoll();
  }

  async function loadBlob(jobId) {
    if (blobUrls.has(jobId) || loadingBlobs.has(jobId)) return;
    loadingBlobs.add(jobId);
    renderJobs();
    try {
      const gen = generation;
      const raw = await fetchVideoContent(jobId, { signal: contentAbort.signal });
      if (disposed || gen !== generation) return;
      // Never hand the page a Blob URL of a non-video type.
      const type = /^video\/[a-z0-9.+-]+$/i.test(raw.type) ? raw.type : 'video/mp4';
      const blob = raw.type === type ? raw : new Blob([raw], { type });
      blobUrls.set(jobId, URL.createObjectURL(blob));
    } catch (err) {
      if (!disposed) {
        const info = formatVideoError(err);
        toast?.(info.title, 'error');
        if (err?.code === 'video_expired') {
          jobs = jobs.map((j) => (j.id === jobId ? { ...j, expired: true } : j));
        }
      }
    } finally {
      loadingBlobs.delete(jobId);
      if (!disposed) renderJobs();
    }
  }

  function revokeBlob(jobId) {
    const url = blobUrls.get(jobId);
    if (url) URL.revokeObjectURL(url);
    blobUrls.delete(jobId);
  }

  async function handleCancel(jobId) {
    const ok = window.confirm(`Cancel this video? It is refunded in full. After ${VIDEO_CANCELS_PER_HOUR} cancels in an hour, you cannot start new videos until that hour has passed.`);
    if (!ok) return;
    busyJobs.add(jobId);
    renderJobs();
    try {
      const job = await cancelVideo(jobId);
      if (disposed) return;
      jobs = mergeVideoJobs(jobs, [job]);
      toast?.(normalizeVideoStatus(job.status) === 'completed' ? 'This video had already finished.' : 'Video cancelled and refunded.');
    } catch (err) {
      if (!disposed) {
        toast?.(formatVideoError(err).title, 'error');
        const fresh = await getVideo(jobId).catch(() => null);
        if (fresh && !disposed) jobs = mergeVideoJobs(jobs, [fresh]);
      }
    } finally {
      busyJobs.delete(jobId);
      if (!disposed) {
        renderJobs();
        schedulePoll();
      }
    }
  }

  async function handleDelete(jobId) {
    const ok = window.confirm('Delete this video? The download is removed for good. You keep the charge for a completed video.');
    if (!ok) return;
    busyJobs.add(jobId);
    renderJobs();
    try {
      await deleteVideo(jobId);
      if (disposed) return;
      revokeBlob(jobId);
      // The gateway keeps the row and ends its download window.
      jobs = jobs.map((j) => (j.id === jobId ? { ...j, expired: true } : j));
      toast?.('Video deleted.');
    } catch (err) {
      if (!disposed) toast?.(formatVideoError(err).title, 'error');
    } finally {
      busyJobs.delete(jobId);
      if (!disposed) renderJobs();
    }
  }

  async function handleSubmit() {
    if (submitting) return;
    showError(null);
    if (!signedIn()) {
      openSignIn?.();
      return;
    }
    let payload;
    try {
      payload = buildVideoCreatePayload({
        model: selectedModelId,
        prompt: promptEl.value,
        size: sizeEl.value,
        seconds: secondsEl.value,
        models: videoModels,
        startFrame: startSlot.file,
        endFrame: endSlot.file,
      });
    } catch (err) {
      showError({ title: err.message, detail: 'Fix the highlighted option and try again.' });
      return;
    }
    submitting = true;
    syncSubmitState();
    try {
      const job = await createVideo(payload);
      if (disposed) return;
      jobs = mergeVideoJobs(jobs, [job]);
      jobsLoaded = true;
      renderJobs();
      toast?.('Video job started. It keeps rendering if you leave this page.');
      schedulePoll();
    } catch (err) {
      if (!disposed) showError(formatVideoError(err));
    } finally {
      if (!disposed) {
        submitting = false;
        syncSubmitState();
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
      videoModels = extractVideoModels(resp);
    } catch (err) {
      if (disposed) return;
      videoModels = [];
      selectedModelId = '';
      modelsError = err?.message || 'Could not reach /v1/models.';
    }
    modelsLoaded = true;
    renderModelsState();
    if (!modelsError) pickUpHandoff().catch(() => {});
  }

  async function refreshBalance() {
    const goBtn = $('[data-go-balance]');
    const noteEl = $('[data-bonus-clarity-note]');
    if (!signedIn()) {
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

  async function loadCharges() {
    chargesBtn.setAttribute('aria-expanded', chargesOpen ? 'true' : 'false');
    if (!chargesOpen) {
      chargesBoxEl.hidden = true;
      return;
    }
    chargesBoxEl.hidden = false;
    if (!signedIn()) {
      chargesBoxEl.innerHTML = '<div class="hint">Sign in with an API key to see media charges.</div>';
      return;
    }
    chargesBoxEl.innerHTML = '<div class="hint">Loading recent media charges…</div>';
    try {
      const data = await getMediaCharges({ limit: 100 });
      if (disposed) return;
      const rows = (Array.isArray(data?.data) ? data.data : (Array.isArray(data?.charges) ? data.charges : []))
        .filter((c) => !c.kind || c.kind === 'video').slice(0, 20);
      if (!rows.length) {
        chargesBoxEl.innerHTML = '<div class="hint">No video charges on this account yet.</div>';
        return;
      }
      chargesBoxEl.innerHTML = `
        <table class="table">
          <thead><tr><th>Request</th><th>Model</th><th>Resolution</th><th>Seconds</th><th>Charged</th><th>Outcome</th></tr></thead>
          <tbody>
            ${rows.map((c) => {
              const usd = mediaChargeUsd(c);
              return `<tr>
                <td><code>${esc(c.request_id || '')}</code></td>
                <td>${esc(c.model || '')}</td>
                <td>${esc(c.size || '')}</td>
                <td>${esc(String(c.billed_units ?? 0))}</td>
                <td>${usd == null ? '' : (usd === 0 ? '$0.00' : esc(formatUsd(usd)))}</td>
                <td>${esc(c.outcome || '')}</td>
              </tr>`;
            }).join('')}
          </tbody>
        </table>
      `;
    } catch (err) {
      if (!disposed) chargesBoxEl.innerHTML = `<div class="err">${esc(err?.message || 'Could not load media charges.')}</div>`;
    }
  }

  function onVisibility() {
    if (document.hidden) {
      clearTimeout(pollTimer);
      pollTimer = null;
    } else {
      pollFailures = 0;
      if (jobs.some(isActiveVideo)) pollActive();
    }
  }

  modelEl.addEventListener('change', () => {
    selectedModelId = modelEl.value;
    syncModelOptions();
  });
  secondsEl.addEventListener('change', updateCostNote);
  sizeEl.addEventListener('change', updateCostNote);
  promptEl.addEventListener('input', () => {
    const len = promptBytes(promptEl.value);
    promptCountEl.textContent = `${len.toLocaleString('en-US')} / ${MAX_VIDEO_PROMPT_CHARS.toLocaleString('en-US')}`;
    syncSubmitState();
  });
  promptEl.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && !submitBtn.disabled) {
      e.preventDefault();
      handleSubmit();
    }
  });
  submitBtn.addEventListener('click', handleSubmit);
  jobsEl.addEventListener('click', (e) => {
    const t = e.target.closest('button');
    if (!t) return;
    if (t.dataset.play) loadBlob(t.dataset.play);
    else if (t.dataset.cancel) handleCancel(t.dataset.cancel);
    else if (t.dataset.delete) handleDelete(t.dataset.delete);
  });
  $('[data-refresh-models]').addEventListener('click', refreshModels);
  $('[data-refresh-models-banner]').addEventListener('click', refreshModels);
  $('[data-refresh-jobs]').addEventListener('click', () => loadJobs());
  $('[data-load-more]').addEventListener('click', () => loadJobs({ append: true }));
  $('[data-go-balance]').addEventListener('click', () => navigate('balance'));
  chargesBtn.addEventListener('click', () => {
    chargesOpen = !chargesOpen;
    loadCharges();
  });
  document.addEventListener('visibilitychange', onVisibility);
  const onStorage = (e) => {
    if (e.key !== 'malibu.mp.key' || disposed) return;
    generation += 1;
    contentAbort.abort();
    contentAbort = new AbortController();
    for (const id of [...blobUrls.keys()]) revokeBlob(id);
    jobs = [];
    jobsLoaded = false;
    renderJobs();
    refreshBalance();
    loadJobs();
  };
  window.addEventListener('storage', onStorage);

  refreshModels();
  refreshBalance();
  loadJobs();

  return () => {
    disposed = true;
    clearTimeout(pollTimer);
    contentAbort.abort();
    document.removeEventListener('visibilitychange', onVisibility);
    window.removeEventListener('storage', onStorage);
    for (const url of blobUrls.values()) URL.revokeObjectURL(url);
    blobUrls.clear();
    startSlot.revoke();
    endSlot.revoke();
  };
}
