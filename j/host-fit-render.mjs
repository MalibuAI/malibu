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

function fmtUsd(value) {
  if (!Number.isFinite(value) || value <= 0) return '';
  if (value >= 1) return `$${value.toFixed(2).replace(/\.00$/, '')}`;
  return `$${Number(value.toFixed(4))}`;
}

function speedTitle(speed) {
  if (!speed) return 'Decode throughput is measured during local autotune when Malibu launches on this Mac.';
  if (speed.source === 'omlx') {
    return `${speed.modelName} on ${speed.benchmarkChip} ${speed.benchmarkRamGb} GB, ${Math.round(speed.contextTokens / 1024)}k context, observed ${speed.observedAt}.`;
  }
  if (speed.source === 'catalog_bench') {
    return `Measured in Malibu catalog qualification on ${speed.benchmarkChip}.`;
  }
  if (speed.source === 'canirun') {
    return `${speed.modelName || 'Model'} ${speed.quantization || ''}, estimated by CanIRun from hardware memory bandwidth.`;
  }
  return '';
}

export function hostFitProfileText(data) {
  const minNote = data.hardware.ramGb < 32 ? ' · Host minimum 32 GB+' : '';
  return `${data.hardware.chip} · ${data.hardware.ramGb} GB unified memory${minNote}`;
}

export function hostFitSourceText(data) {
  const mode = data.catalog.feedSource === 'live' ? 'verified live catalog' : 'catalog fallback';
  const sha = data.catalog.candidateCatalogSha256
    ? data.catalog.candidateCatalogSha256.slice(0, 12) + '...'
    : (data.catalog.generatedAt || 'snapshot');
  return `Malibu ${mode} · ${sha}`;
}

export function renderHostFitResults(data) {
  const eligibleRows = data.rows.filter((row) => row.eligiblePreview);
  const bestRow = eligibleRows[0];
  const allFit = data.compatibleCount === data.rows.length;
  const highCeiling = data.catalogCeiling.state === 'above_current_preview';
  const headline = bestRow
    ? `Best pick: ${bestRow.name}`
    : 'No current Malibu pick for this profile';
  const minWarning = data.hardware.ramGb < 32
    ? ' Hosting requires 32 GB+ unified memory and macOS 27+.'
    : '';
  const baseDetail = highCeiling
    ? 'This Mac fits every current catalog model.'
    : allFit
      ? 'This Mac fits every current catalog model.'
      : bestRow
        ? `Showing top picks across ${data.compatibleCount} compatible catalog models.`
        : data.catalogCeiling.message;
  const detail = `${baseDetail}${minWarning}`;

  let html = `<div class="fit-summary"><div class="big">${esc(headline)}</div><div class="small">${esc(detail)}</div></div>`;
  eligibleRows.slice(0, 3).forEach((row, index) => {
    const buildTag = `<span class="fit-build-pill" data-build="${row.uncensored ? 'uncensored' : 'stock'}">${esc(row.buildLabel || (row.uncensored ? 'Uncensored' : 'Stock'))}</span>`;
    const metaParts = [`${row.minRamGb} GB min`];
    if (row.rateUsd?.prompt && row.rateUsd?.completion) {
      metaParts.push(`${fmtUsd(row.rateUsd.prompt)}/${fmtUsd(row.rateUsd.completion)} per 1M`);
    }
    if (row.supply) {
      metaParts.push(
        row.supply.activeMacs > 0
          ? `${row.supply.activeMacs} active Mac${row.supply.activeMacs === 1 ? '' : 's'}`
          : 'Needs supply',
      );
    }
    html += `<div class="fit-card" data-fit="${esc(row.fit)}">`
      + `<div class="fit-grade">${esc(row.grade)}</div>`
      + '<div class="fit-model">'
      + `<div class="name">${esc(row.name)} ${buildTag}</div>`
      + `<div class="meta">${esc(metaParts.join(' · '))}</div>`
      + `<div class="speed" title="${esc(speedTitle(row.advisorySpeed))}">${esc(row.speedLabel || 'Measured during local autotune')}</div>`
      + '</div>'
      + `<div class="fit-pill">${esc(index === 0 ? 'Best pick' : row.label)}</div>`
      + '</div>';
  });
  return html;
}
