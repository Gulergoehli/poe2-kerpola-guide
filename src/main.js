import { parseItemText } from './parser/item-parser.js';
import { reduceItemMods } from './parser/mod-reducer.js';
import { buildTradeQuery } from './trade/query-builder.js';
import {
  OWNER_EMAIL,
  getSession,
  onAuthStateChange,
  signInWithPassword,
  signUpWithPassword,
  signOut,
  fetchApiConfig,
  saveGeminiKeyToVault,
  analyzeItemWithAi,
  runMarketScan,
  loadUserSettings,
  saveUserSettings,
  listTradeChecks,
  insertTradeCheck,
  updateTradeCheck,
  deleteTradeCheck,
} from './api/supabase.js';
import { renderResultCard, renderHistoryList } from './ui/render.js';

const DEMO_ITEMS = {
  'caster-staff': `Item Class: Staves
Rarity: Rare
Blight Spire
Rending Staff
--------
Quality: +20% (augmented)
Requires: Level 62, 138 Int
--------
Sockets: S S
--------
Item Level: 74
--------
+24% increased Spell Damage (rune)
--------
+3 to Level of all Chaos Spell Skills
94% increased Spell Damage
26% increased Cast Speed
+88 to maximum Mana
+142 to Accuracy Rating
+1 to Light Radius`,

  'rare-boots': `Item Class: Boots
Rarity: Rare
Gale Striders
Embossed Boots
--------
Quality: +20% (augmented)
Evasion Rating: 248 (augmented)
Energy Shield: 62 (augmented)
Requires: Level 65, 58 Dex, 58 Int
--------
Item Level: 79
--------
25% increased Movement Speed
+92 to maximum Life
+34% to Fire Resistance
+29% to Cold Resistance
+31% to Lightning Resistance
18% increased Light Radius
1.6 Life Regenerated per second`,

  'spirit-amulet': `Item Class: Amulets
Rarity: Rare
Soul Pendant
Solar Amulet
--------
Requires: Level 60
--------
Item Level: 78
--------
+15 to Spirit (implicit)
--------
+38 to Spirit
+2 to Level of all Spell Skills
+27% to Chaos Resistance
+64 to maximum Life
+28 to Intelligence`,

  'unique-helm': `Item Class: Helmets
Rarity: Unique
Atziri's Disdain
Gold Circlet
--------
Energy Shield: 196 (augmented)
Requires: Level 62, 92 Int
--------
Item Level: 80
--------
+82 to maximum Life
+18% to all Elemental Resistances
Gain 26% of Maximum Life as Extra Maximum Energy Shield
10% of Damage is taken from Mana before Life`,
};

const CUSTOM_LEAGUE_VALUE = '__custom__';

const state = {
  session: null,
  authMode: 'login',
  statBundle: null,
  bundleError: null,
  config: {
    hasGeminiKey: false,
    leagues: [
      { id: 'Conquerors of Wraeclast', text: 'Conquerors of Wraeclast' },
      { id: 'Standard', text: 'Standard' },
      { id: 'Hardcore', text: 'Hardcore' },
    ],
    currencyRates: { divineToExalted: 100 },
  },
  settings: {
    selected_league: 'Standard',
    default_buyout_mode: 'available',
    roll_buffer_pct: 15,
    default_mode: 'pricecheck',
    game_phase: 'leveling',
    auto_market_scan: false,
  },
  mode: 'pricecheck',
  phase: 'leveling',
  buyoutMode: 'available',
  league: 'Standard',
  useCustomLeague: false,
  upgradeBudget: '',
  upgradeCurrency: 'exalted',
  upgradeUncorruptedOnly: true,
  currentRawText: '',
  parsedItem: null,
  reducedAnalysis: null,
  tradeResult: null,
  aiAnalysis: null,
  aiLoading: false,
  marketScan: null,
  marketLoading: false,
  marketError: null,
  currentCheckId: null,
  historyTab: 'all',
  historyItems: [],
  activeCheckToken: 0,
};

const dom = {};

function cacheDom() {
  const ids = [
    'auth-gate',
    'auth-tab-login',
    'auth-tab-signup',
    'auth-form',
    'auth-email',
    'auth-password',
    'auth-hint',
    'auth-error',
    'auth-success',
    'auth-submit-btn',
    'app-shell',
    'rate-badge',
    'btn-open-vault',
    'vault-status-dot',
    'mode-pricecheck',
    'mode-upgrade',
    'phase-leveling',
    'phase-endgame',
    'league-select',
    'league-custom-input',
    'buyout-available',
    'buyout-securable',
    'upgrade-options-bar',
    'upgrade-budget-input',
    'currency-exalted',
    'currency-divine',
    'upgrade-uncorrupted',
    'btn-clear-input',
    'btn-paste-check',
    'item-input',
    'btn-analyze-manual',
    'bundle-status',
    'result-section',
    'result-content',
    'result-empty',
    'btn-refresh-history',
    'history-tab-all',
    'history-tab-favorites',
    'history-list',
    'modal-vault',
    'vault-modal-dot',
    'vault-status-text',
    'vault-key-form',
    'vault-gemini-key',
    'btn-save-vault-key',
    'vault-feedback',
    'vault-auto-scan',
    'vault-user-email',
    'btn-sign-out',
    'toast',
  ];
  for (const id of ids) {
    dom[id] = document.getElementById(id);
  }
}

let toastTimer = null;
function showToast(message) {
  if (!dom.toast) return;
  dom.toast.textContent = message;
  dom.toast.hidden = false;
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    dom.toast.hidden = true;
  }, 2600);
}

function setAuthAlert(type, message) {
  dom['auth-error'].hidden = type !== 'error' || !message;
  dom['auth-success'].hidden = type !== 'success' || !message;
  if (type === 'error') dom['auth-error'].textContent = message || '';
  if (type === 'success') dom['auth-success'].textContent = message || '';
}

function setAuthMode(mode) {
  state.authMode = mode;
  const isLogin = mode === 'login';
  dom['auth-tab-login'].classList.toggle('active', isLogin);
  dom['auth-tab-login'].setAttribute('aria-selected', String(isLogin));
  dom['auth-tab-signup'].classList.toggle('active', !isLogin);
  dom['auth-tab-signup'].setAttribute('aria-selected', String(!isLogin));
  dom['auth-submit-btn'].textContent = isLogin ? 'Einloggen' : 'Passwort anlegen & starten';
  dom['auth-password'].setAttribute('autocomplete', isLogin ? 'current-password' : 'new-password');
  dom['auth-hint'].textContent = isLogin
    ? 'Geschützter Einzelbenutzer-Zugang (nur autorisierter Owner).'
    : 'Legt einmalig dein Passwort für gulergoehli@gmail.com an.';
  setAuthAlert(null, '');
}

async function ensureStatBundle() {
  if (state.statBundle) return state.statBundle;
  try {
    const res = await fetch('./data/poe2-trade-stats.json', { cache: 'no-cache' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    state.statBundle = await res.json();
    state.bundleError = null;
    dom['bundle-status'].hidden = true;
    return state.statBundle;
  } catch (err) {
    state.bundleError = err?.message || 'Unbekannter Fehler';
    dom['bundle-status'].textContent = `⚠️ Stat-Bundle (data/poe2-trade-stats.json) konnte nicht geladen werden: ${state.bundleError}`;
    dom['bundle-status'].hidden = false;
    throw err;
  }
}

function updateVaultStatusUi() {
  const hasKey = Boolean(state.config.hasGeminiKey);
  dom['vault-status-dot'].classList.toggle('active', hasKey);
  dom['vault-modal-dot'].classList.toggle('active', hasKey);
  dom['vault-status-text'].textContent = hasKey
    ? 'Gemini-Key sicher im Supabase Vault aktiv'
    : 'Noch kein Key hinterlegt';

  const divRate = state.config.currencyRates?.divineToExalted;
  if (Number.isFinite(Number(divRate)) && Number(divRate) > 0) {
    dom['rate-badge'].textContent = `1 Div ≈ ${Math.round(Number(divRate))} Ex`;
    dom['rate-badge'].hidden = false;
  }

  dom['vault-auto-scan'].checked = Boolean(state.settings.auto_market_scan);
  dom['vault-user-email'].textContent = state.session?.user?.email || OWNER_EMAIL;

  document.querySelectorAll('.vault-buffer-btn').forEach((btn) => {
    const pct = Number(btn.dataset.defaultBuffer);
    btn.classList.toggle('active', pct === Number(state.settings.roll_buffer_pct));
  });
}

function populateLeagues() {
  const leagues = Array.isArray(state.config.leagues) && state.config.leagues.length
    ? state.config.leagues
    : [{ id: 'Standard', text: 'Standard' }];

  const selected = state.settings.selected_league || leagues[0].id || 'Standard';
  const foundInList = leagues.some((l) => l.id === selected);

  dom['league-select'].innerHTML = '';
  for (const league of leagues) {
    const opt = document.createElement('option');
    opt.value = league.id;
    opt.textContent = league.text || league.id;
    dom['league-select'].appendChild(opt);
  }
  const customOpt = document.createElement('option');
  customOpt.value = CUSTOM_LEAGUE_VALUE;
  customOpt.textContent = 'Andere League…';
  dom['league-select'].appendChild(customOpt);

  if (foundInList) {
    state.league = selected;
    state.useCustomLeague = false;
    dom['league-select'].value = selected;
    dom['league-custom-input'].hidden = true;
  } else {
    state.league = selected;
    state.useCustomLeague = true;
    dom['league-select'].value = CUSTOM_LEAGUE_VALUE;
    dom['league-custom-input'].value = selected;
    dom['league-custom-input'].hidden = false;
  }
}

function syncHeaderControlsUi() {
  const isUpgrade = state.mode === 'upgrade';
  dom['mode-pricecheck'].classList.toggle('active', !isUpgrade);
  dom['mode-pricecheck'].setAttribute('aria-pressed', String(!isUpgrade));
  dom['mode-upgrade'].classList.toggle('active', isUpgrade);
  dom['mode-upgrade'].setAttribute('aria-pressed', String(isUpgrade));
  dom['upgrade-options-bar'].hidden = !isUpgrade;

  const isLeveling = state.phase !== 'endgame';
  if (dom['phase-leveling'] && dom['phase-endgame']) {
    dom['phase-leveling'].classList.toggle('active', isLeveling);
    dom['phase-leveling'].setAttribute('aria-pressed', String(isLeveling));
    dom['phase-endgame'].classList.toggle('active', !isLeveling);
    dom['phase-endgame'].setAttribute('aria-pressed', String(!isLeveling));
  }

  const isSecurable = state.buyoutMode === 'securable';
  dom['buyout-available'].classList.toggle('active', !isSecurable);
  dom['buyout-available'].setAttribute('aria-pressed', String(!isSecurable));
  dom['buyout-securable'].classList.toggle('active', isSecurable);
  dom['buyout-securable'].setAttribute('aria-pressed', String(isSecurable));

  const isDiv = state.upgradeCurrency === 'divine';
  dom['currency-exalted'].classList.toggle('active', !isDiv);
  dom['currency-exalted'].setAttribute('aria-pressed', String(!isDiv));
  dom['currency-divine'].classList.toggle('active', isDiv);
  dom['currency-divine'].setAttribute('aria-pressed', String(isDiv));

  dom['upgrade-uncorrupted'].checked = Boolean(state.upgradeUncorruptedOnly);
}

async function persistSettings(patch) {
  if (!state.session?.user?.id) return;
  state.settings = { ...state.settings, ...patch };
  try {
    const saved = await saveUserSettings(state.session.user.id, patch);
    if (saved) state.settings = saved;
  } catch (err) {
    showToast(`Einstellung nicht gespeichert: ${err.message}`);
  }
}

function recomputeTradeQuery() {
  if (!state.parsedItem || !state.reducedAnalysis) return null;
  const maxPriceNum = Number(state.upgradeBudget);
  const tradeOptions = {
    league: state.league || 'Standard',
    buyoutMode: state.buyoutMode || 'available',
    phase: state.phase || 'leveling',
    maxPrice: state.mode === 'upgrade' && Number.isFinite(maxPriceNum) && maxPriceNum > 0 ? maxPriceNum : null,
    priceCurrency: state.upgradeCurrency || 'exalted',
    uncorruptedOnly: state.mode === 'upgrade' ? Boolean(state.upgradeUncorruptedOnly) : false,
  };
  state.tradeResult = buildTradeQuery(state.parsedItem, state.reducedAnalysis, tradeOptions);
  return state.tradeResult;
}

function renderActiveResult() {
  if (!state.parsedItem || !state.reducedAnalysis) {
    dom['result-section'].hidden = true;
    dom['result-empty'].hidden = false;
    return;
  }

  dom['result-empty'].hidden = true;
  dom['result-section'].hidden = false;
  dom['result-content'].innerHTML = renderResultCard({
    parsedItem: state.parsedItem,
    reducedAnalysis: state.reducedAnalysis,
    tradeResult: state.tradeResult,
    aiAnalysis: state.aiAnalysis,
    aiLoading: state.aiLoading,
    marketScan: state.marketScan,
    marketLoading: state.marketLoading,
    marketError: state.marketError,
    divineToExalted: state.config.currencyRates?.divineToExalted || 100,
    currentMode: state.mode,
  });
}

function renderHistory() {
  dom['history-list'].innerHTML = renderHistoryList(state.historyItems, state.historyTab);
}

async function refreshHistory() {
  if (!state.session?.user?.id) return;
  try {
    state.historyItems = await listTradeChecks({
      favoritesOnly: state.historyTab === 'favorites',
      limit: 50,
    });
    renderHistory();
  } catch (err) {
    dom['history-list'].innerHTML = `<div class="alert-box alert-error">Historie konnte nicht geladen werden: ${err.message}</div>`;
  }
}

async function processItemText(rawText, { skipSave = false, triggerAutoScan = true } = {}) {
  const cleaned = String(rawText || '').trim();
  if (!cleaned) {
    showToast('Bitte zuerst ein Item einfügen.');
    return;
  }

  const token = ++state.activeCheckToken;
  state.currentRawText = cleaned;
  state.marketScan = null;
  state.marketError = null;
  state.marketLoading = false;
  state.aiAnalysis = null;
  state.aiLoading = true;
  state.currentCheckId = null;

  let bundle;
  try {
    bundle = await ensureStatBundle();
  } catch {
    state.aiLoading = false;
    return;
  }

  const parsedItem = parseItemText(cleaned, bundle);
  const maxBudgetNum = Number(state.upgradeBudget);
  const reducedAnalysis = reduceItemMods(parsedItem, {
    mode: state.mode,
    phase: state.phase || 'leveling',
    rollBufferPct: Number(state.settings.roll_buffer_pct ?? 15),
    maxBudget: state.mode === 'upgrade' && Number.isFinite(maxBudgetNum) && maxBudgetNum > 0 ? maxBudgetNum : null,
    budgetCurrency: state.upgradeCurrency || 'exalted',
  });

  state.parsedItem = parsedItem;
  state.reducedAnalysis = reducedAnalysis;
  recomputeTradeQuery();
  renderActiveResult();

  if (!skipSave && state.session?.user?.id) {
    try {
      const inserted = await insertTradeCheck({
        user_id: state.session.user.id,
        mode: state.mode,
        league: state.league || 'Standard',
        item_name: parsedItem.name || null,
        base_type: parsedItem.baseType || 'Unknown Base',
        item_category: parsedItem.tradeCategory || 'unknown',
        rarity: parsedItem.rarity || 'Normal',
        item_level: parsedItem.itemLevel || null,
        raw_item_text: cleaned,
        parsed_payload: parsedItem,
        ai_verdict: reducedAnalysis.heuristicVerdict || null,
        ai_explanation: reducedAnalysis.heuristicExplanationDe || null,
        price_estimate: null,
        trade_query: state.tradeResult?.queryPayload || {},
        trade_url: state.tradeResult?.directUrl || '',
        is_favorite: false,
      });
      if (token === state.activeCheckToken) {
        state.currentCheckId = inserted.id;
      }
      refreshHistory();
    } catch (err) {
      console.warn('trade_checks insert failed:', err);
    }
  }

  // Stage 1: Gemini Helium analysis
  try {
    const aiRes = await analyzeItemWithAi({
      parsedItem,
      reducedAnalysis,
      mode: state.mode,
      phase: state.phase || 'leveling',
      league: state.league || 'Standard',
    });
    if (token !== state.activeCheckToken) return;
    state.aiAnalysis = aiRes;
    state.aiLoading = false;
    renderActiveResult();

    if (state.currentCheckId && aiRes) {
      try {
        await updateTradeCheck(state.currentCheckId, {
          ai_verdict: aiRes.verdict || reducedAnalysis.heuristicVerdict || null,
          ai_explanation: aiRes.explanationDe || reducedAnalysis.heuristicExplanationDe || null,
        });
        refreshHistory();
      } catch (err) {
        console.warn('trade_checks ai update failed:', err);
      }
    }
  } catch (err) {
    if (token !== state.activeCheckToken) return;
    state.aiAnalysis = {
      source: 'heuristic-fallback',
      verdict: reducedAnalysis.heuristicVerdict || 'situational',
      explanationDe: reducedAnalysis.heuristicExplanationDe || `KI-Analyse nicht erreichbar (${err.message}).`,
      archetypes: [],
    };
    state.aiLoading = false;
    renderActiveResult();
  }

  // Optional Stage 2 Auto-Market-Scan
  if (triggerAutoScan && state.settings.auto_market_scan && token === state.activeCheckToken) {
    await executeMarketScan();
  }
}

async function executeMarketScan() {
  if (!state.parsedItem || !state.tradeResult?.queryPayload) return;
  const token = state.activeCheckToken;
  state.marketLoading = true;
  state.marketError = null;
  renderActiveResult();

  try {
    const scanRes = await runMarketScan({
      league: state.league || 'Standard',
      queryPayload: state.tradeResult.queryPayload,
      rarity: state.parsedItem.rarity,
      itemName: state.parsedItem.name,
      baseType: state.parsedItem.baseType,
    });
    if (token !== state.activeCheckToken) return;
    state.marketScan = scanRes;
    state.marketLoading = false;
    if (scanRes?.divineToExalted) {
      state.config.currencyRates = {
        ...state.config.currencyRates,
        divineToExalted: scanRes.divineToExalted,
      };
      updateVaultStatusUi();
    }
    renderActiveResult();

    if (state.currentCheckId && scanRes?.priceEstimate) {
      try {
        await updateTradeCheck(state.currentCheckId, {
          price_estimate: scanRes.priceEstimate,
        });
        refreshHistory();
      } catch (err) {
        console.warn('trade_checks price update failed:', err);
      }
    }
  } catch (err) {
    if (token !== state.activeCheckToken) return;
    state.marketError = err.message || 'Unbekannter Fehler';
    state.marketLoading = false;
    renderActiveResult();
  }
}

function updateLiveTradeLinkOnly() {
  recomputeTradeQuery();
  const linkEl = document.getElementById('trade-direct-link');
  if (linkEl && state.tradeResult?.directUrl) {
    linkEl.href = state.tradeResult.directUrl;
  }
}

function findFilter(kind, key) {
  if (!state.reducedAnalysis) return null;
  const list = kind === 'equipment' ? state.reducedAnalysis.equipmentFilters : state.reducedAnalysis.statFilters;
  if (!Array.isArray(list)) return null;
  return list.find((f) => f.key === key) || null;
}

async function hydrateAuthenticatedSession(session) {
  state.session = session;
  dom['auth-gate'].hidden = true;
  dom['app-shell'].hidden = false;

  // Auto-focus textarea for instant Ctrl+V inside GFN Steam-Overlay Browser
  setTimeout(() => dom['item-input']?.focus(), 80);

  await Promise.allSettled([
    ensureStatBundle(),
    (async () => {
      try {
        const cfg = await fetchApiConfig();
        if (cfg) {
          state.config = {
            ...state.config,
            ...cfg,
            leagues: Array.isArray(cfg.leagues) && cfg.leagues.length ? cfg.leagues : state.config.leagues,
          };
        }
      } catch (err) {
        console.warn('config load warning:', err);
      }
    })(),
    (async () => {
      try {
        const dbSettings = await loadUserSettings(session.user.id);
        if (dbSettings) {
          state.settings = { ...state.settings, ...dbSettings };
          state.mode = dbSettings.default_mode || 'pricecheck';
          state.phase = dbSettings.game_phase === 'endgame' ? 'endgame' : 'leveling';
          state.buyoutMode = dbSettings.default_buyout_mode === 'securable' ? 'securable' : 'available';
        }
      } catch (err) {
        console.warn('user_settings load warning:', err);
      }
    })(),
  ]);

  populateLeagues();
  syncHeaderControlsUi();
  updateVaultStatusUi();
  await refreshHistory();
}

function showSignedOutState() {
  state.session = null;
  state.historyItems = [];
  state.parsedItem = null;
  state.reducedAnalysis = null;
  state.tradeResult = null;
  state.marketScan = null;
  state.aiAnalysis = null;
  dom['app-shell'].hidden = true;
  dom['auth-gate'].hidden = false;
  if (dom['modal-vault']?.open) dom['modal-vault'].close();
}

function bindEvents() {
  // Auth mode tabs
  dom['auth-tab-login'].addEventListener('click', () => setAuthMode('login'));
  dom['auth-tab-signup'].addEventListener('click', () => setAuthMode('signup'));

  // Auth form submit
  dom['auth-form'].addEventListener('submit', async (event) => {
    event.preventDefault();
    const email = dom['auth-email'].value.trim().toLowerCase();
    const password = dom['auth-password'].value;
    setAuthAlert(null, '');
    dom['auth-submit-btn'].disabled = true;

    try {
      if (state.authMode === 'login') {
        await signInWithPassword(email, password);
        dom['auth-password'].value = '';
      } else {
        const data = await signUpWithPassword(email, password);
        dom['auth-password'].value = '';
        if (!data.session) {
          setAuthAlert(
            'success',
            'Account angelegt! Falls E-Mail-Bestätigung aktiv ist, bestätige bitte kurz den Link in deinem Postfach.',
          );
        }
      }
    } catch (err) {
      setAuthAlert('error', err.message || 'Anmeldung fehlgeschlagen.');
    } finally {
      dom['auth-submit-btn'].disabled = false;
    }
  });

  // Mode switcher
  dom['mode-pricecheck'].addEventListener('click', () => {
    state.mode = 'pricecheck';
    syncHeaderControlsUi();
    persistSettings({ default_mode: 'pricecheck' });
    if (state.currentRawText) processItemText(state.currentRawText, { skipSave: true, triggerAutoScan: false });
  });
  dom['mode-upgrade'].addEventListener('click', () => {
    state.mode = 'upgrade';
    syncHeaderControlsUi();
    persistSettings({ default_mode: 'upgrade' });
    if (state.currentRawText) processItemText(state.currentRawText, { skipSave: true, triggerAutoScan: false });
  });

  // League selector
  dom['league-select'].addEventListener('change', () => {
    const val = dom['league-select'].value;
    if (val === CUSTOM_LEAGUE_VALUE) {
      state.useCustomLeague = true;
      dom['league-custom-input'].hidden = false;
      dom['league-custom-input'].focus();
      return;
    }
    state.useCustomLeague = false;
    dom['league-custom-input'].hidden = true;
    state.league = val;
    persistSettings({ selected_league: val });
    updateLiveTradeLinkOnly();
  });

  dom['league-custom-input'].addEventListener('change', () => {
    const val = dom['league-custom-input'].value.trim();
    if (!val) return;
    state.league = val;
    persistSettings({ selected_league: val });
    updateLiveTradeLinkOnly();
  });

  // Buyout mode toggle
  dom['buyout-available'].addEventListener('click', () => {
    state.buyoutMode = 'available';
    syncHeaderControlsUi();
    persistSettings({ default_buyout_mode: 'available' });
    updateLiveTradeLinkOnly();
  });
  dom['buyout-securable'].addEventListener('click', () => {
    state.buyoutMode = 'securable';
    syncHeaderControlsUi();
    persistSettings({ default_buyout_mode: 'securable' });
    updateLiveTradeLinkOnly();
  });

  // Upgrade options
  dom['upgrade-budget-input'].addEventListener('input', () => {
    state.upgradeBudget = dom['upgrade-budget-input'].value.trim();
    updateLiveTradeLinkOnly();
  });
  dom['currency-exalted'].addEventListener('click', () => {
    state.upgradeCurrency = 'exalted';
    syncHeaderControlsUi();
    updateLiveTradeLinkOnly();
  });
  dom['currency-divine'].addEventListener('click', () => {
    state.upgradeCurrency = 'divine';
    syncHeaderControlsUi();
    updateLiveTradeLinkOnly();
  });
  dom['upgrade-uncorrupted'].addEventListener('change', () => {
    state.upgradeUncorruptedOnly = dom['upgrade-uncorrupted'].checked;
    updateLiveTradeLinkOnly();
  });

  // Game phase switcher (Leveling vs Endgame)
  const switchPhase = (nextPhase) => {
    if (state.phase === nextPhase) return;
    state.phase = nextPhase;
    syncHeaderControlsUi();
    persistSettings({ game_phase: nextPhase });
    showToast(
      nextPhase === 'leveling'
        ? '🌱 Leveling-Modus aktiv (Akt 1–6, faire Level-Suche)'
        : '🔥 Endgame-Modus aktiv (strenger Atlas-Filter)'
    );
    if (state.currentRawText) {
      processItemText(state.currentRawText, { skipSave: true, triggerAutoScan: false });
    }
  };
  dom['phase-leveling']?.addEventListener('click', () => switchPhase('leveling'));
  dom['phase-endgame']?.addEventListener('click', () => switchPhase('endgame'));

  // GFN Clipboard Button & Global Ctrl+V Auto-Paste
  dom['btn-paste-check'].addEventListener('click', async () => {
    try {
      if (!navigator.clipboard?.readText) {
        dom['item-input'].focus({ preventScroll: true });
        showToast('Steam-Browser blockiert den Button – drücke einfach überall Strg+V (oder Rechtsklick → Einfügen).');
        return;
      }
      const text = await navigator.clipboard.readText();
      if (!text || !text.trim()) {
        showToast('Zwischenablage ist leer.');
        return;
      }
      dom['item-input'].value = text;
      await processItemText(text);
    } catch {
      dom['item-input'].focus({ preventScroll: true });
      showToast('Steam-Browser blockiert den Button – drücke einfach überall Strg+V (oder Rechtsklick → Einfügen).');
    }
  });

  window.addEventListener('paste', (event) => {
    if (!state.session || dom['modal-vault']?.open) return;
    const tag = event.target?.tagName;
    if (tag === 'INPUT' || tag === 'SELECT') return;
    const text = event.clipboardData?.getData('text') || '';
    if (!text.trim()) return;
    event.preventDefault();
    dom['item-input'].value = text;
    processItemText(text);
  });

  window.addEventListener('focus', () => {
    if (!state.session || dom['modal-vault']?.open) return;
    const activeTag = document.activeElement?.tagName;
    if (activeTag === 'INPUT' || activeTag === 'SELECT' || activeTag === 'TEXTAREA') return;
    dom['item-input']?.focus({ preventScroll: true });
  });

  dom['btn-analyze-manual'].addEventListener('click', () => {
    processItemText(dom['item-input'].value);
  });

  dom['btn-clear-input'].addEventListener('click', () => {
    dom['item-input'].value = '';
    state.currentRawText = '';
    state.parsedItem = null;
    state.reducedAnalysis = null;
    state.tradeResult = null;
    state.marketScan = null;
    state.aiAnalysis = null;
    renderActiveResult();
    dom['item-input'].focus();
  });

  // Demo item pills
  document.querySelectorAll('[data-demo]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const key = btn.dataset.demo;
      const sample = DEMO_ITEMS[key];
      if (!sample) return;
      dom['item-input'].value = sample;
      processItemText(sample);
    });
  });

  // Result card delegated events
  dom['result-content'].addEventListener('click', (event) => {
    const bufferBtn = event.target.closest('[data-action="set-buffer"]');
    if (bufferBtn && state.parsedItem) {
      const pct = Number(bufferBtn.dataset.buffer);
      const maxBudgetNum = Number(state.upgradeBudget);
      state.reducedAnalysis = reduceItemMods(state.parsedItem, {
        mode: state.mode,
        phase: state.phase || 'leveling',
        rollBufferPct: pct,
        maxBudget: state.mode === 'upgrade' && Number.isFinite(maxBudgetNum) && maxBudgetNum > 0 ? maxBudgetNum : null,
        budgetCurrency: state.upgradeCurrency || 'exalted',
      });
      state.marketScan = null;
      recomputeTradeQuery();
      renderActiveResult();
      return;
    }

    const scanBtn = event.target.closest('[data-action="market-scan"]');
    if (scanBtn) {
      executeMarketScan();
    }
  });

  dom['result-content'].addEventListener('change', (event) => {
    const toggle = event.target.closest('[data-action="toggle-filter"]');
    if (!toggle) return;
    const filter = findFilter(toggle.dataset.filterKind, toggle.dataset.filterKey);
    if (!filter) return;
    filter.enabled = Boolean(toggle.checked);
    state.marketScan = null;
    recomputeTradeQuery();
    renderActiveResult();
  });

  dom['result-content'].addEventListener('input', (event) => {
    const input = event.target.closest('[data-action="edit-filter-min"]');
    if (!input) return;
    const filter = findFilter(input.dataset.filterKind, input.dataset.filterKey);
    if (!filter) return;
    const raw = input.value.trim();
    filter.min = raw === '' ? null : Number(raw);
    updateLiveTradeLinkOnly();
  });

  // History tabs & actions
  dom['history-tab-all'].addEventListener('click', () => {
    state.historyTab = 'all';
    dom['history-tab-all'].classList.add('active');
    dom['history-tab-all'].setAttribute('aria-selected', 'true');
    dom['history-tab-favorites'].classList.remove('active');
    dom['history-tab-favorites'].setAttribute('aria-selected', 'false');
    refreshHistory();
  });
  dom['history-tab-favorites'].addEventListener('click', () => {
    state.historyTab = 'favorites';
    dom['history-tab-favorites'].classList.add('active');
    dom['history-tab-favorites'].setAttribute('aria-selected', 'true');
    dom['history-tab-all'].classList.remove('active');
    dom['history-tab-all'].setAttribute('aria-selected', 'false');
    refreshHistory();
  });
  dom['btn-refresh-history'].addEventListener('click', () => refreshHistory());

  dom['history-list'].addEventListener('click', async (event) => {
    const loadBtn = event.target.closest('[data-action="load-history"]');
    if (loadBtn) {
      const row = state.historyItems.find((x) => x.id === loadBtn.dataset.historyId);
      if (!row) return;
      dom['item-input'].value = row.raw_item_text || '';
      if (row.mode === 'upgrade' || row.mode === 'pricecheck') {
        state.mode = row.mode;
        syncHeaderControlsUi();
      }
      await processItemText(row.raw_item_text || '', { skipSave: true, triggerAutoScan: false });
      state.currentCheckId = row.id;
      if (row.ai_verdict || row.ai_explanation) {
        state.aiAnalysis = {
          source: 'saved',
          verdict: row.ai_verdict || state.reducedAnalysis?.heuristicVerdict,
          explanationDe: row.ai_explanation || state.reducedAnalysis?.heuristicExplanationDe,
          archetypes: [],
        };
      }
      if (row.price_estimate) {
        state.marketScan = {
          source: 'trade2',
          priceEstimate: row.price_estimate,
          divineToExalted: state.config.currencyRates?.divineToExalted || 100,
          listings: [],
        };
      }
      renderActiveResult();
      return;
    }

    const favBtn = event.target.closest('[data-action="toggle-favorite"]');
    if (favBtn) {
      const row = state.historyItems.find((x) => x.id === favBtn.dataset.historyId);
      if (!row) return;
      try {
        await updateTradeCheck(row.id, { is_favorite: !row.is_favorite });
        await refreshHistory();
      } catch (err) {
        showToast(`Favorit-Update fehlgeschlagen: ${err.message}`);
      }
      return;
    }

    const delBtn = event.target.closest('[data-action="delete-history"]');
    if (delBtn) {
      const id = delBtn.dataset.historyId;
      try {
        await deleteTradeCheck(id);
        if (state.currentCheckId === id) state.currentCheckId = null;
        await refreshHistory();
        showToast('Check gelöscht.');
      } catch (err) {
        showToast(`Löschen fehlgeschlagen: ${err.message}`);
      }
    }
  });

  // Cloud-Tresor Dialog
  dom['btn-open-vault'].addEventListener('click', () => {
    dom['vault-feedback'].hidden = true;
    dom['vault-gemini-key'].value = '';
    updateVaultStatusUi();
    dom['modal-vault'].showModal();
  });

  dom['vault-key-form'].addEventListener('submit', async (event) => {
    event.preventDefault();
    const rawKey = dom['vault-gemini-key'].value.trim();
    // Immediately clear input so key never lingers in DOM
    dom['vault-gemini-key'].value = '';

    dom['vault-feedback'].hidden = true;
    dom['btn-save-vault-key'].disabled = true;

    try {
      await saveGeminiKeyToVault(rawKey);
      state.config.hasGeminiKey = true;
      updateVaultStatusUi();
      dom['vault-feedback'].className = 'alert-box alert-success';
      dom['vault-feedback'].textContent = '✓ Gemini-Key verschlüsselt im Supabase Vault gespeichert.';
      dom['vault-feedback'].hidden = false;
    } catch (err) {
      dom['vault-feedback'].className = 'alert-box alert-error';
      dom['vault-feedback'].textContent = `Fehler beim Speichern: ${err.message}`;
      dom['vault-feedback'].hidden = false;
    } finally {
      dom['btn-save-vault-key'].disabled = false;
    }
  });

  document.querySelectorAll('.vault-buffer-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const pct = Number(btn.dataset.defaultBuffer);
      await persistSettings({ roll_buffer_pct: pct });
      updateVaultStatusUi();
      showToast(`Standard Roll-Buffer: ${pct}%`);
    });
  });

  dom['vault-auto-scan'].addEventListener('change', async () => {
    const enabled = Boolean(dom['vault-auto-scan'].checked);
    await persistSettings({ auto_market_scan: enabled });
    showToast(enabled ? 'Auto-Market-Scan aktiviert.' : 'Auto-Market-Scan deaktiviert.');
  });

  dom['btn-sign-out'].addEventListener('click', async () => {
    try {
      await signOut();
      showToast('Erfolgreich ausgeloggt.');
    } catch (err) {
      showToast(`Logout-Fehler: ${err.message}`);
    }
  });
}

async function init() {
  cacheDom();
  setAuthMode('login');
  bindEvents();

  onAuthStateChange(async (_event, session) => {
    if (session?.user) {
      await hydrateAuthenticatedSession(session);
    } else {
      showSignedOutState();
    }
  });

  try {
    const session = await getSession();
    if (session?.user) {
      await hydrateAuthenticatedSession(session);
    } else {
      showSignedOutState();
    }
  } catch (err) {
    console.warn('Initial session check failed:', err);
    showSignedOutState();
  }
}

init();
