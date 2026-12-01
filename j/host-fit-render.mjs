// Pure renderer for the /host Mac-fit preview. The Vite build prerenders the
// default profile into the page with it, and the page script re-renders with
// it when the visitor's Mac is detected or the selects change.

function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function speedTitle(speed) {
  if (!speed) return 'Waiting for a public oMLX or CanIRun speed match. This does not affect Malibu preview fit.';
  if (speed.source === 'omlx') {
    return `${speed.modelName} on ${speed.benchmarkChip} ${speed.benchmarkRamGb} GB, ${Math.round(speed.contextTokens / 1024)}k context, observed ${speed.observedAt}.`;
  }
  if (speed.source === 'canirun') {
    return `${speed.modelName || 'Model'} ${speed.quantization || ''}, estimated by CanIRun from hardware memory bandwidth.`;
  }
  return '';
}

export function hostFitProfileText(data) {
  return `${data.hardware.chip} · ${data.hardware.ramGb} GB unified memory`;
}

export function hostFitSourceText(data) {
  return `Malibu signed candidate feed · ${data.catalog.candidateCatalogSha256.slice(0, 12)}...`;
}

export function renderHostFitResults(data) {
  const eligibleRows = data.rows.filter((row) => row.eligiblePreview);
  const bestRow = eligibleRows[0];
  const allFit = data.compatibleCount === data.rows.length;
  const highCeiling = data.catalogCeiling.state === 'above_current_preview';
  const headline = bestRow
    ? `Best pick: ${bestRow.name}`
    : 'No current Malibu pick for this profile';
  const detail = highCeiling
    ? 'This Mac fits every current preview pick. More catalog rows can appear here after Malibu publishes their benchmark-backed host recommendations.'
    : allFit
      ? 'This Mac fits every current preview pick in the signed candidate feed.'
      : bestRow
        ? 'These are the strongest current preview picks for this Mac. More catalog rows appear here after Malibu benchmarks and signs their host recommendations.'
        : data.catalogCeiling.message;

  let html = `<div class="fit-summary"><div class="big">${esc(headline)}</div><div class="small">${esc(detail)}</div></div>`;
  eligibleRows.slice(0, 3).forEach((row, index) => {
    html += `<div class="fit-card" data-fit="${esc(row.fit)}">`
      + `<div class="fit-grade">${esc(row.grade)}</div>`
      + '<div class="fit-model">'
      + `<div class="name">${esc(row.name)}</div>`
      + `<div class="meta">${esc(row.minRamGb)} GB min · current Malibu preview</div>`
      + `<div class="speed" title="${esc(speedTitle(row.advisorySpeed))}">${esc(row.speedLabel || 'Speed estimate pending')}</div>`
      + '</div>'
      + `<div class="fit-pill">${esc(index === 0 ? 'Best pick' : row.label)}</div>`
      + '</div>';
  });
  return html;
}
