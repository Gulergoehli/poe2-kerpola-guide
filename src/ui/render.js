export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const VERDICT_META = {
  valuable: { label: 'Wertvoll', icon: '🟢', className: 'verdict-valuable' },
  situational: { label: 'Situativ', icon: '🟡', className: 'verdict-situational' },
  craft_base: { label: 'Craft-Basis', icon: '🔵', className: 'verdict-craft_base' },
  vendor: { label: 'Vendor', icon: '🔴', className: 'verdict-vendor' },
  upgrade_target: { label: 'Upgrade-Ziel', icon: '🟣', className: 'verdict-upgrade_target' },
};

const RARITY_CLASS = {
  Unique: 'rarity-unique',
  Rare: 'rarity-rare',
  Magic: 'rarity-magic',
  Normal: 'rarity-normal',
};

const BUFFER_OPTIONS = [
  { pct: 25, label: '-25%' },
  { pct: 15, label: '-15%' },
  { pct: 10, label: '-10%' },
  { pct: 0, label: 'Exakt' },
];

export function formatCurrencyAmount(value, currency = 'exalted') {
  const num = Number(value);
  if (!Number.isFinite(num)) return '—';
  const rounded = num >= 10 ? Math.round(num) : Math.round(num * 10) / 10;
  const shortCur = currency === 'divine' ? 'Div' : currency === 'chaos' ? 'Chaos' : 'Ex';
  return `${rounded} ${shortCur}`;
}

function formatRelativeTime(isoString) {
  if (!isoString) return '';
  const ts = Date.parse(isoString);
  if (!Number.isFinite(ts)) return '';
  const diffMin = Math.floor((Date.now() - ts) / 60000);
  if (diffMin < 1) return 'gerade eben';
  if (diffMin < 60) return `vor ${diffMin} Min`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `vor ${diffHr} Std`;
  const diffDay = Math.floor(diffHr / 24);
  return `vor ${diffDay} T`;
}

function buildItemStatPills(parsedItem) {
  const pills = [];
  if (parsedItem?.weapon) {
    const w = parsedItem.weapon;
    if (w.pdps > 0) pills.push(`<span class="stat-pill">pDPS ${escapeHtml(Math.round(w.pdps))}</span>`);
    if (w.edps > 0) pills.push(`<span class="stat-pill">eDPS ${escapeHtml(Math.round(w.edps))}</span>`);
    if (w.chaosDps > 0) pills.push(`<span class="stat-pill">cDPS ${escapeHtml(Math.round(w.chaosDps))}</span>`);
    if (!w.pdps && !w.edps && w.totalDps > 0) {
      pills.push(`<span class="stat-pill">DPS ${escapeHtml(Math.round(w.totalDps))}</span>`);
    }
    if (w.aps > 0) pills.push(`<span class="stat-pill">APS ${escapeHtml(Number(w.aps).toFixed(2))}</span>`);
    if (w.crit > 0) pills.push(`<span class="stat-pill">Crit ${escapeHtml(Number(w.crit).toFixed(1))}%</span>`);
  }
  if (parsedItem?.defense) {
    const d = parsedItem.defense;
    if (d.armour > 0) pills.push(`<span class="stat-pill">AR ${escapeHtml(d.armour)}</span>`);
    if (d.evasion > 0) pills.push(`<span class="stat-pill">EV ${escapeHtml(d.evasion)}</span>`);
    if (d.es > 0) pills.push(`<span class="stat-pill">ES ${escapeHtml(d.es)}</span>`);
    if (d.block > 0) pills.push(`<span class="stat-pill">Block ${escapeHtml(d.block)}%</span>`);
    if (d.spirit > 0) pills.push(`<span class="stat-pill">Spirit ${escapeHtml(d.spirit)}</span>`);
  }
  if (parsedItem?.sockets?.runeSockets > 0) {
    pills.push(
      `<span class="stat-pill">Runen ${escapeHtml(parsedItem.sockets.filledRunes || 0)}/${escapeHtml(parsedItem.sockets.runeSockets)}</span>`,
    );
  }
  if (parsedItem?.flags?.corrupted) pills.push('<span class="stat-pill stat-pill-flag">Corrupted</span>');
  if (parsedItem?.flags?.mirrored) pills.push('<span class="stat-pill stat-pill-flag">Mirrored</span>');
  if (parsedItem?.flags?.sanctified) pills.push('<span class="stat-pill">Sanctified</span>');
  if (parsedItem?.flags?.fractured) pills.push('<span class="stat-pill">Fractured</span>');
  return pills.join('');
}

function renderFilterChip(filter, kind) {
  const isNoise = !filter.enabled;
  const key = escapeHtml(filter.key);
  const label = escapeHtml(filter.label || filter.rawLine || filter.id || filter.key);
  const metaParts = [];
  if (filter.section) metaParts.push(escapeHtml(filter.section));
  if (filter.tierHint) metaParts.push(escapeHtml(filter.tierHint));
  if (filter.reasonTag) metaParts.push(escapeHtml(filter.reasonTag));
  if (filter.isPseudo) metaParts.push('Pseudo');
  const rollVal = kind === 'equipment' ? filter.value : filter.rollValue;
  if (Number.isFinite(Number(rollVal))) {
    metaParts.push(`Roll: ${escapeHtml(rollVal)}`);
  }

  const minVal = filter.min !== null && filter.min !== undefined ? escapeHtml(filter.min) : '';

  return `
    <div class="mod-chip ${isNoise ? 'is-noise' : ''}" data-filter-kind="${escapeHtml(kind)}" data-filter-key="${key}">
      <label class="mod-chip-toggle">
        <input
          type="checkbox"
          data-action="toggle-filter"
          data-filter-kind="${escapeHtml(kind)}"
          data-filter-key="${key}"
          ${filter.enabled ? 'checked' : ''}
        />
        <span class="mod-chip-text">
          <span class="mod-chip-label">${label}</span>
          ${metaParts.length ? `<span class="mod-chip-meta">${metaParts.join(' · ')}</span>` : ''}
        </span>
      </label>
      <div class="mod-min-wrap">
        <span class="mod-min-prefix">min</span>
        <input
          type="number"
          class="mod-min-input"
          step="any"
          inputmode="decimal"
          value="${minVal}"
          placeholder="—"
          aria-label="Mindestwert für ${label}"
          data-action="edit-filter-min"
          data-filter-kind="${escapeHtml(kind)}"
          data-filter-key="${key}"
        />
      </div>
    </div>
  `;
}

function renderMarketBox(marketScan, marketLoading, marketError, divineToExalted) {
  if (marketLoading) {
    return `
      <div class="market-box">
        <div class="alert-box">⏳ Prüfe Live-Marktpreise &amp; filtere Price-Fixer…</div>
      </div>
    `;
  }

  if (marketError) {
    return `
      <div class="market-box">
        <div class="alert-box alert-error">⚠️ Marktscan fehlgeschlagen: ${escapeHtml(marketError)}</div>
      </div>
    `;
  }

  if (!marketScan) {
    return '';
  }

  if (marketScan.rateLimited || marketScan.source === 'fallback') {
    return `
      <div class="market-box">
        <div class="alert-box alert-warning">
          <strong>Live-Marktscan pausiert:</strong>
          ${escapeHtml(
            marketScan.messageDe ||
              'GGG Trade-API drosselt gerade Server-Anfragen (Cloudflare/Rate-Limit). Nutze direkt den 1-Klick-Trade-Link – der funktioniert ohne Limit!',
          )}
        </div>
      </div>
    `;
  }

  const est = marketScan.priceEstimate || null;
  const divRate = marketScan.divineToExalted || divineToExalted || 100;
  const filteredOutliers = Number(est?.filteredOutliers || 0);
  const listings = Array.isArray(marketScan.listings) ? marketScan.listings : [];
  const sampleSize = Number(est?.sampleSize ?? listings.length);

  const kpiHtml = est
    ? `
      <div class="market-kpi-row">
        <div class="market-kpi">
          <div class="market-kpi-label">Quick-Sell</div>
          <div class="market-kpi-value">${escapeHtml(formatCurrencyAmount(est.quickSell, est.currency))}</div>
        </div>
        <div class="market-kpi">
          <div class="market-kpi-label">Fair Median</div>
          <div class="market-kpi-value">${escapeHtml(formatCurrencyAmount(est.fairMedian, est.currency))}</div>
        </div>
        <div class="market-kpi">
          <div class="market-kpi-label">High-End</div>
          <div class="market-kpi-value">${escapeHtml(formatCurrencyAmount(est.highEnd, est.currency))}</div>
        </div>
      </div>
    `
    : `<div class="alert-box alert-warning">Keine passenden Vergleichs-Listings gefunden.</div>`;

  const badges = [
    `<span class="info-badge">1 Div ≈ ${escapeHtml(Math.round(divRate))} Ex</span>`,
    `<span class="info-badge">${escapeHtml(sampleSize)} Listings geprüft</span>`,
  ];

  if (typeof marketScan.totalMatches === 'number') {
    badges.push(`<span class="info-badge">${escapeHtml(marketScan.totalMatches)} Treffer gesamt</span>`);
  }
  const isWeightedSort = Boolean(marketScan.isWeightedSort);
  if (isWeightedSort) {
    badges.push('<span class="info-badge info-badge-emerald">⚡ Nach Upgrade-Score sortiert</span>');
  } else if (filteredOutliers > 0) {
    badges.push(
      `<span class="info-badge info-badge-amber">🛡️ ${escapeHtml(filteredOutliers)} Price-Fixer herausgefiltert</span>`,
    );
  } else if (est && sampleSize >= 4) {
    badges.push('<span class="info-badge info-badge-emerald">✓ Keine Ausreißer erkannt</span>');
  }

  const shortLinkHtml = marketScan.shortTradeUrl
    ? `<a class="btn-secondary market-short-link" href="${escapeHtml(marketScan.shortTradeUrl)}" target="poe2_trade">Kurze Live-Suche öffnen ↗</a>`
    : '';

  const listingsHtml = listings.length
    ? `
      <details class="listings-details" ${isWeightedSort ? 'open' : ''}>
        <summary>${isWeightedSort ? 'Top-Upgrades nach Score' : 'Vergleichbare Listings anzeigen'} (${escapeHtml(listings.length)})</summary>
        <div class="listings-table">
          ${listings
            .map((item) => {
              const isOutlier = Boolean(item.isOutlier);
              const priceLabel = formatCurrencyAmount(item.priceAmount ?? item.amount ?? item.exaltedPrice, item.currency || 'exalted');
              const buyout = item.buyoutType || item.listingType || '';
              const age = formatRelativeTime(item.indexedAt);
              const scoreVal = Number(item.weightedSum);
              const scoreBadge = Number.isFinite(scoreVal) && scoreVal > 0
                ? `<span class="listing-score-pill">Score ${escapeHtml(Math.round(scoreVal * 10) / 10)}</span>`
                : '';
              const modsPreview = Array.isArray(item.mods) ? item.mods.slice(0, 3).join(' · ') : '';
              return `
                <div class="listing-row ${isOutlier ? 'is-outlier' : ''}">
                  <div>
                    <span class="listing-price">${escapeHtml(priceLabel)}</span>
                    ${scoreBadge}
                    ${buyout ? `<span class="listing-meta"> · ${escapeHtml(buyout)}</span>` : ''}
                    ${isOutlier ? '<span class="listing-meta"> · Price-Fixer</span>' : ''}
                  </div>
                  <div class="listing-meta">${escapeHtml(age)}</div>
                  ${modsPreview ? `<div class="listing-meta" style="width:100%">${escapeHtml(modsPreview)}</div>` : ''}
                </div>
              `;
            })
            .join('')}
        </div>
      </details>
    `
    : '';

  return `
    <div class="market-box">
      ${kpiHtml}
      <div class="market-badges-row">${badges.join('')}</div>
      ${shortLinkHtml}
      ${listingsHtml}
    </div>
  `;
}

export function renderResultCard({
  parsedItem,
  reducedAnalysis,
  tradeResult,
  aiAnalysis,
  aiLoading,
  marketScan,
  marketLoading,
  marketError,
  divineToExalted,
  currentMode,
}) {
  const displayName = parsedItem.name ? parsedItem.name : parsedItem.baseType;
  const rarityClass = RARITY_CLASS[parsedItem.rarity] || 'rarity-normal';
  const verdictKey = aiAnalysis?.verdict || reducedAnalysis?.heuristicVerdict || 'situational';
  const verdict = VERDICT_META[verdictKey] || VERDICT_META.situational;
  const statPills = buildItemStatPills(parsedItem);

  const aiSourceLabel = aiLoading
    ? 'Gemini Helium analysiert…'
    : aiAnalysis?.source === 'gemini-helium'
      ? 'Gemini Helium · Meta-Check'
      : 'Regelbasierte Heuristik';

  const explanationText = aiLoading
    ? 'Analysiere Wert-Treiber und Cross-Class-Synergien…'
    : aiAnalysis?.explanationDe || reducedAnalysis?.heuristicExplanationDe || 'Keine Einschätzung verfügbar.';

  const archetypes = Array.isArray(aiAnalysis?.archetypes) ? aiAnalysis.archetypes : [];
  const archetypeHtml = archetypes.length
    ? `<div class="archetype-tags">${archetypes
        .map((tag) => `<span class="archetype-tag">${escapeHtml(tag)}</span>`)
        .join('')}</div>`
    : '';

  const eqFilters = Array.isArray(reducedAnalysis?.equipmentFilters) ? reducedAnalysis.equipmentFilters : [];
  const statFilters = Array.isArray(reducedAnalysis?.statFilters) ? reducedAnalysis.statFilters : [];

  const activeFiltersHtml = [
    ...eqFilters.filter((f) => f.enabled).map((f) => renderFilterChip(f, 'equipment')),
    ...statFilters.filter((f) => f.enabled).map((f) => renderFilterChip(f, 'stat')),
  ].join('');

  const inactiveFiltersHtml = [
    ...eqFilters.filter((f) => !f.enabled).map((f) => renderFilterChip(f, 'equipment')),
    ...statFilters.filter((f) => !f.enabled).map((f) => renderFilterChip(f, 'stat')),
  ].join('');

  const bufferPillsHtml = BUFFER_OPTIONS.map((opt) => {
    const isActive = Number(reducedAnalysis?.rollBufferPct) === opt.pct;
    return `<button type="button" class="pill-btn ${isActive ? 'active' : ''}" data-action="set-buffer" data-buffer="${opt.pct}">${escapeHtml(opt.label)}</button>`;
  }).join('');

  const directUrl = tradeResult?.directUrl || '#';
  const modeLabel = currentMode === 'upgrade' ? 'Upgrade-Suche auf PoE-2-Trade öffnen' : 'Auf PoE-2-Trade öffnen (Vorbefüllte Suche)';

  const weightFilters = Array.isArray(reducedAnalysis?.upgradeWeightFilters)
    ? reducedAnalysis.upgradeWeightFilters
    : [];
  const upgradeSummaryHtml =
    currentMode === 'upgrade' && weightFilters.length > 0
      ? `
        <div class="upgrade-weight-box">
          <div class="upgrade-weight-head">
            <span class="upgrade-weight-title">⚡ Gewichtete Upgrade-Suche (ab Score ${escapeHtml(reducedAnalysis.minWeightScore)})</span>
            ${reducedAnalysis.maxLevel ? `<span class="info-badge">Max-Lvl ${escapeHtml(reducedAnalysis.maxLevel)}</span>` : ''}
            ${Number.isFinite(Number(reducedAnalysis.currentWeightedScore)) ? `<span class="info-badge">Aktuell: ${escapeHtml(reducedAnalysis.currentWeightedScore)}</span>` : ''}
          </div>
          <div class="upgrade-weight-pills">
            ${weightFilters
              .map((w) => `<span class="weight-pill">${escapeHtml(w.label.replace(/^#(%?)\s+/, '$1 '))} <strong>×${escapeHtml(w.weight)}</strong></span>`)
              .join('')}
          </div>
        </div>
      `
      : '';

  return `
    <div class="result-header">
      <div class="item-title-block">
        <h2 class="item-name ${rarityClass}">${escapeHtml(displayName)}</h2>
        <p class="item-meta-line">
          <span>${escapeHtml(parsedItem.baseType)}</span>
          ${parsedItem.itemLevel ? `<span>· iLvl ${escapeHtml(parsedItem.itemLevel)}</span>` : ''}
          ${parsedItem.rarity ? `<span>· ${escapeHtml(parsedItem.rarity)}</span>` : ''}
          ${parsedItem.tradeCategory ? `<span class="mono">· ${escapeHtml(parsedItem.tradeCategory)}</span>` : ''}
        </p>
        ${statPills ? `<div class="item-stat-pills">${statPills}</div>` : ''}
      </div>
      <div class="verdict-badge ${verdict.className}">
        <span aria-hidden="true">${verdict.icon}</span>
        <span>${escapeHtml(verdict.label)}</span>
      </div>
    </div>

    <div class="ai-box">
      <div class="ai-box-header">
        <span class="ai-source-label">${escapeHtml(aiSourceLabel)}</span>
      </div>
      <p class="ai-explanation">${escapeHtml(explanationText)}</p>
      ${archetypeHtml}
    </div>

    ${upgradeSummaryHtml}

    <div class="action-box">
      <div class="cta-row">
        <a
          id="trade-direct-link"
          class="btn-primary btn-lg"
          href="${escapeHtml(directUrl)}"
          target="poe2_trade"
        >
          <span>${escapeHtml(modeLabel)}</span>
          <span aria-hidden="true">↗</span>
        </a>
        <button
          type="button"
          id="btn-copy-trade-url"
          class="btn-secondary btn-lg"
          data-action="copy-trade-url"
          title="Link kopieren und oben im Browser in neuem Tab einfügen"
        >
          <span aria-hidden="true">🔗</span>
          <span>Link kopieren</span>
        </button>
        <button
          type="button"
          id="btn-market-scan"
          class="btn-secondary btn-lg"
          data-action="market-scan"
          ${marketLoading ? 'disabled' : ''}
        >
          <span aria-hidden="true">📊</span>
          <span>${currentMode === 'upgrade' ? 'Top-Upgrades hier scannen' : 'Live-Marktpreis &amp; Ausreißer prüfen'}</span>
        </button>
      </div>

      ${renderMarketBox(marketScan, marketLoading, marketError, divineToExalted)}
    </div>

    <div class="mods-section">
      <div class="section-row-head">
        <h3 class="section-heading">${currentMode === 'upgrade' ? 'Optionale Pflicht-Filter (AND)' : 'Mod-Reduktion &amp; Filter'}</h3>
        <div class="buffer-pills" role="group" aria-label="Roll-Buffer wählen">
          ${bufferPillsHtml}
        </div>
      </div>

      ${
        activeFiltersHtml
          ? `<div class="mod-group-label">${currentMode === 'upgrade' ? 'Aktive Pflicht-Filter (AND)' : 'Aktive Wert-Treiber (in Trade-Suche enthalten)'}</div>
             <div class="mod-chips-grid">${activeFiltersHtml}</div>`
          : `<div class="mod-group-label">${currentMode === 'upgrade' ? 'Keine harten Pflicht-Filter (alle Stats werden oben gewichtet)' : 'Keine aktiven Stat-Filter (Basispreis-Suche)'}</div>`
      }

      ${
        inactiveFiltersHtml
          ? `<div class="mod-group-label">${currentMode === 'upgrade' ? 'Weitere Item-Mods (1-Klick für Pflicht-AND)' : 'Deaktiviert / Noise (1-Klick zum Zuschalten)'}</div>
             <div class="mod-chips-grid">${inactiveFiltersHtml}</div>`
          : ''
      }
    </div>
  `;
}

export function renderHistoryList(items, activeTab) {
  if (!Array.isArray(items) || items.length === 0) {
    return `<div class="history-empty">${
      activeTab === 'favorites'
        ? 'Noch keine Favoriten markiert. Tippe auf ★ bei einem Check.'
        : 'Noch keine Checks in der Cloud-Historie gespeichert.'
    }</div>`;
  }

  return items
    .map((row) => {
      const title = row.item_name ? `${row.item_name}` : row.base_type;
      const verdict = VERDICT_META[row.ai_verdict] || null;
      const est = row.price_estimate;
      const priceText =
        est && Number.isFinite(Number(est.fairMedian))
          ? `Median ${formatCurrencyAmount(est.fairMedian, est.currency)}`
          : '';
      const modeBadge = row.mode === 'upgrade' ? 'Upgrade' : 'Check';
      const relTime = formatRelativeTime(row.created_at);

      return `
        <article class="history-item" data-history-id="${escapeHtml(row.id)}">
          <div class="history-item-top">
            <button type="button" class="history-load-btn" data-action="load-history" data-history-id="${escapeHtml(row.id)}">
              <span class="history-item-title">${escapeHtml(title)}</span>
              <span class="history-item-sub">${escapeHtml(row.base_type)} · ${escapeHtml(row.league)} · ${escapeHtml(modeBadge)} ${relTime ? `· ${escapeHtml(relTime)}` : ''}</span>
            </button>
            <div class="history-item-actions">
              <button
                type="button"
                class="icon-btn ${row.is_favorite ? 'is-fav' : ''}"
                data-action="toggle-favorite"
                data-history-id="${escapeHtml(row.id)}"
                aria-label="${row.is_favorite ? 'Favorit entfernen' : 'Als Favorit markieren'}"
                aria-pressed="${row.is_favorite ? 'true' : 'false'}"
              >
                ${row.is_favorite ? '★' : '☆'}
              </button>
              <button
                type="button"
                class="icon-btn btn-del"
                data-action="delete-history"
                data-history-id="${escapeHtml(row.id)}"
                aria-label="Check löschen"
              >
                🗑
              </button>
            </div>
          </div>
          <div class="history-item-bottom">
            ${verdict ? `<span class="verdict-badge ${verdict.className}" style="min-height:26px;font-size:0.74rem;padding:0 9px;">${verdict.icon} ${escapeHtml(verdict.label)}</span>` : '<span></span>'}
            ${priceText ? `<span class="history-price-pill">${escapeHtml(priceText)}</span>` : ''}
          </div>
        </article>
      `;
    })
    .join('');
}

const CHARACTER_SLOT_ORDER = [
  { key: 'Weapon 1', labelDe: 'Waffe 1' },
  { key: 'Weapon 2', labelDe: 'Offhand / Set 2' },
  { key: 'Helmet', labelDe: 'Helm' },
  { key: 'Body Armour', labelDe: 'Brustrüstung' },
  { key: 'Gloves', labelDe: 'Armschützer' },
  { key: 'Boots', labelDe: 'Stiefel' },
  { key: 'Amulet', labelDe: 'Amulett' },
  { key: 'Ring 1', labelDe: 'Ring 1' },
  { key: 'Ring 2', labelDe: 'Ring 2' },
  { key: 'Belt', labelDe: 'Gürtel' },
];

function resPillClass(val, isChaos = false) {
  const n = Number(val || 0);
  if (isChaos) return n >= 20 ? 'res-good' : n >= 0 ? 'res-warn' : 'res-bad';
  if (n >= 70) return 'res-good';
  if (n >= 40) return 'res-warn';
  return 'res-bad';
}

export function renderCharacterCard(profile, { collapsed = false, activeSlot = null } = {}) {
  if (!profile) return '';
  const stats = profile.stats || {};
  const res = stats.res || { fire: 0, cold: 0, lightning: 0, chaos: 0 };
  const eq = profile.equipment || {};
  const classText = [profile.class_name, profile.ascendancy_name].filter(Boolean).join(' · ');

  const slotCardsHtml = CHARACTER_SLOT_ORDER.map(({ key, labelDe }) => {
    const slot = eq[key];
    const isActive = activeSlot === key;
    if (!slot) {
      return `
        <div class="gear-slot-card is-empty">
          <div class="gear-slot-meta">
            <span class="gear-slot-label">${escapeHtml(labelDe)}</span>
            <span class="gear-slot-empty">Nicht belegt</span>
          </div>
        </div>
      `;
    }
    const rarityClass = RARITY_CLASS[slot.rarity] || 'rarity-normal';
    return `
      <div class="gear-slot-card ${isActive ? 'is-active' : ''}">
        <div class="gear-slot-meta">
          <span class="gear-slot-label">${escapeHtml(labelDe)}</span>
          <span class="gear-slot-name ${rarityClass}">${escapeHtml(slot.itemName || slot.baseType || labelDe)}</span>
          <span class="gear-slot-summary">${escapeHtml(slot.summaryLine || slot.baseType || '')}</span>
        </div>
        <button
          type="button"
          class="btn-slot-upgrade"
          data-action="upgrade-slot"
          data-slot-key="${escapeHtml(key)}"
          aria-label="Upgrade für ${escapeHtml(labelDe)} suchen"
        >
          ⬆️ Upgrade
        </button>
      </div>
    `;
  }).join('');

  return `
    <div class="char-card-head">
      <div class="char-title-group">
        <span class="char-avatar" aria-hidden="true">🧙</span>
        <div>
          <div class="char-name-row">
            <strong class="char-name">${escapeHtml(profile.character_name || 'Charakter')}</strong>
            <div class="char-lvl-stepper" role="group" aria-label="Charakter-Level anpassen">
              <button type="button" class="stepper-btn" data-action="char-level-delta" data-delta="-1" aria-label="Level verringern">−</button>
              <span class="char-lvl-badge">Lvl ${escapeHtml(profile.level)}</span>
              <button type="button" class="stepper-btn" data-action="char-level-delta" data-delta="1" aria-label="Level erhöhen">+</button>
            </div>
            ${classText ? `<span class="char-class-pill">${escapeHtml(classText)}</span>` : ''}
          </div>
          <div class="char-res-row">
            ${stats.life ? `<span class="res-pill res-neutral">HP ${escapeHtml(stats.life)}</span>` : ''}
            ${stats.es ? `<span class="res-pill res-neutral">ES ${escapeHtml(stats.es)}</span>` : ''}
            ${stats.spirit ? `<span class="res-pill res-neutral">Spirit ${escapeHtml(stats.spirit)}</span>` : ''}
            <span class="res-pill ${resPillClass(res.fire)}">🔥 ${escapeHtml(res.fire ?? 0)}%</span>
            <span class="res-pill ${resPillClass(res.cold)}">❄️ ${escapeHtml(res.cold ?? 0)}%</span>
            <span class="res-pill ${resPillClass(res.lightning)}">⚡ ${escapeHtml(res.lightning ?? 0)}%</span>
            <span class="res-pill ${resPillClass(res.chaos, true)}">☠️ ${escapeHtml(res.chaos ?? 0)}%</span>
          </div>
        </div>
      </div>

      <div class="char-head-actions">
        <button type="button" class="btn-ghost btn-sm" data-action="open-character-modal">Aktualisieren</button>
        <button type="button" class="btn-ghost btn-sm" data-action="toggle-character-collapse" aria-expanded="${String(!collapsed)}">
          ${collapsed ? 'Gear zeigen ▾' : 'Einklappen ▴'}
        </button>
      </div>
    </div>

    ${collapsed ? '' : `<div class="gear-slots-grid">${slotCardsHtml}</div>`}
  `;
}
