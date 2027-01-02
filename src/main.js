import { parseItemText } from './parser/item-parser.js';
import { reduceItemMods } from './parser/mod-reducer.js';
import {
  isLikelyPobCode,
  isPobShareUrl,
  parsePoeNinjaUrl,
  isPoeNinjaUrl,
  decodePobCode,
  parsePobCharacterXml,
} from './parser/pob-decoder.js';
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
  fetchPobFromUrl,
  runMarketScan,
  loadUserSettings,
  saveUserSettings,
  loadCharacterProfile,
  saveCharacterProfile,
  listTradeChecks,
  insertTradeCheck,
  updateTradeCheck,
  deleteTradeCheck,
} from './api/supabase.js';
import { renderResultCard, renderHistoryList, renderCharacterCard } from './ui/render.js';

const DEFAULT_POE_NINJA_URL =
  'https://poe.ninja/poe2/profile/Gulergoehli-6343';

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
    default_upgrade_budget: 5,
    auto_market_scan: false,
  },
  characterProfile: null,
  characterCollapsed: true,
  activeCharacterSlot: null,
  mode: 'pricecheck',
  phase: 'leveling',
  buyoutMode: 'available',
  league: 'Standard',
  useCustomLeague: false,
  upgradeBudget: '5',
  upgradeCurrency: 'exalted',
  upgradeMaxLevel: '',
  upgradeFocus: 'auto',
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
  mobileTab: 'check',
  mobileFiltersOpen: false,
  deferredInstallPrompt: null,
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
    'btn-install-pwa',
    'btn-toggle-mobile-filters',
    'header-controls-drawer',
    'mobile-mode-pricecheck',
    'mobile-mode-upgrade',
    'mobile-filter-summary',
    'mobile-gear-empty',
    'btn-mobile-load-char',
    'mobile-tab-bar',
    'btn-open-character',
    'header-char-label',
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
    'upgrade-max-level-input',
    'upgrade-focus-group',
    'currency-exalted',
    'currency-divine',
    'upgrade-uncorrupted',
    'character-card',
    'character-content',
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
    'modal-character',
    'char-ninja-url',
    'btn-open-poe-ninja',
    'char-import-form',
    'char-pob-input',
    'btn-import-pob',
    'char-import-feedback',
    'char-quick-edit-form',
    'char-edit-name',
    'char-edit-level',
    'char-edit-fire',
    'char-edit-cold',
    'char-edit-lightning',
    'char-edit-chaos',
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
  if (dom['mobile-mode-pricecheck'] && dom['mobile-mode-upgrade']) {
    dom['mobile-mode-pricecheck'].classList.toggle('active', !isUpgrade);
    dom['mobile-mode-pricecheck'].setAttribute('aria-pressed', String(!isUpgrade));
    dom['mobile-mode-upgrade'].classList.toggle('active', isUpgrade);
    dom['mobile-mode-upgrade'].setAttribute('aria-pressed', String(isUpgrade));
  }
  if (dom['mobile-filter-summary']) {
    const phaseIcon = state.phase === 'endgame' ? '🔥' : '🌱';
    const budgetSuffix = isUpgrade && state.upgradeBudget
      ? ` · ≤${state.upgradeBudget} ${state.upgradeCurrency === 'divine' ? 'Div' : 'Ex'}`
      : '';
    dom['mobile-filter-summary'].textContent = `${phaseIcon} ${state.league || 'Standard'}${budgetSuffix}`;
  }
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

  if (dom['upgrade-budget-input'] && document.activeElement !== dom['upgrade-budget-input']) {
    dom['upgrade-budget-input'].value = state.upgradeBudget || '';
  }
  if (dom['upgrade-max-level-input'] && document.activeElement !== dom['upgrade-max-level-input']) {
    dom['upgrade-max-level-input'].value = state.upgradeMaxLevel || '';
  }
  if (dom['upgrade-focus-group']) {
    dom['upgrade-focus-group'].querySelectorAll('[data-focus]').forEach((btn) => {
      const isActive = btn.dataset.focus === state.upgradeFocus;
      btn.classList.toggle('active', isActive);
      btn.setAttribute('aria-pressed', String(isActive));
    });
  }
}

function getEffectiveMaxLevel() {
  const manual = Number(state.upgradeMaxLevel);
  if (Number.isFinite(manual) && manual > 0) return Math.min(100, Math.round(manual));
  const charLvl = Number(state.characterProfile?.level);
  if (Number.isFinite(charLvl) && charLvl > 0) return Math.min(100, Math.round(charLvl));
  return null;
}

function buildCharacterContext() {
  const p = state.characterProfile;
  if (!p) return null;
  return {
    name: p.character_name,
    level: p.level,
    className: p.class_name,
    ascendancy: p.ascendancy_name,
    stats: p.stats,
    skills: Array.isArray(p.skills) ? p.skills.slice(0, 12) : [],
    activeSlot: state.activeCharacterSlot || null,
  };
}

function isMobileViewport() {
  return window.matchMedia('(max-width: 900px)').matches;
}

function setMobileTab(tab) {
  const validTab = tab === 'gear' || tab === 'history' ? tab : 'check';
  state.mobileTab = validTab;
  if (dom['app-shell']) dom['app-shell'].dataset.mobileTab = validTab;
  if (dom['mobile-tab-bar']) {
    dom['mobile-tab-bar'].querySelectorAll('[data-mobile-tab]').forEach((btn) => {
      const isActive = btn.dataset.mobileTab === validTab;
      btn.classList.toggle('active', isActive);
      btn.setAttribute('aria-pressed', String(isActive));
    });
  }
  renderCharacterSection();
  if (isMobileViewport()) {
    window.scrollTo({ top: 0, behavior: 'instant' });
  }
}

function renderCharacterSection() {
  const profile = state.characterProfile;
  if (dom['header-char-label']) {
    dom['header-char-label'].textContent = profile
      ? `${profile.character_name || 'Char'} · Lvl ${profile.level}`
      : 'Charakter laden';
  }
  if (dom['mobile-gear-empty']) {
    dom['mobile-gear-empty'].hidden = Boolean(profile);
  }
  if (!dom['character-card'] || !dom['character-content']) return;
  if (!profile) {
    dom['character-card'].hidden = true;
    dom['character-content'].innerHTML = '';
    return;
  }
  const isMobileGearTab = state.mobileTab === 'gear' && isMobileViewport();
  dom['character-card'].hidden = false;
  dom['character-content'].innerHTML = renderCharacterCard(profile, {
    collapsed: isMobileGearTab ? false : state.characterCollapsed,
    activeSlot: state.activeCharacterSlot,
  });
}

function syncCharacterModalInputs() {
  const p = state.characterProfile;
  const url = p?.poe_ninja_url || DEFAULT_POE_NINJA_URL;
  const ninjaMeta = parsePoeNinjaUrl(url);
  if (dom['char-ninja-url']) dom['char-ninja-url'].value = url;
  if (dom['btn-open-poe-ninja']) dom['btn-open-poe-ninja'].href = url;
  if (dom['char-edit-name']) {
    dom['char-edit-name'].value = p?.character_name || ninjaMeta?.characterName || '';
  }
  if (dom['char-edit-level']) dom['char-edit-level'].value = p?.level ?? '';
  if (dom['char-edit-fire']) dom['char-edit-fire'].value = p?.stats?.res?.fire ?? 0;
  if (dom['char-edit-cold']) dom['char-edit-cold'].value = p?.stats?.res?.cold ?? 0;
  if (dom['char-edit-lightning']) dom['char-edit-lightning'].value = p?.stats?.res?.lightning ?? 0;
  if (dom['char-edit-chaos']) dom['char-edit-chaos'].value = p?.stats?.res?.chaos ?? 0;
}

async function copyTextWithFallback(text) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall back to execCommand for Steam Overlay CEF
  }
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.style.position = 'fixed';
  ta.style.left = '-9999px';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  ta.remove();
  return ok;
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

async function importCharacterInput(rawInput, { silentModal = false } = {}) {
  const cleaned = String(rawInput || '').trim();
  if (!cleaned) {
    throw new Error('Bitte einen poe.ninja-Charakter-Link, PoB2-Export-Code, pobb.in-Link oder XML einfügen.');
  }

  if (isPoeNinjaUrl(cleaned)) {
    const ninjaMeta = parsePoeNinjaUrl(cleaned);
    if (!ninjaMeta.isPoeNinjaUrl) {
      throw new Error('Die poe.ninja-URL konnte nicht erkannt werden.');
    }
    const cleanUrl = ninjaMeta.cleanUrl || cleaned;
    const existing = state.characterProfile || {
      character_name: 'Mein Charakter',
      league: state.league || 'Conquerors of Wraeclast',
      class_name: '',
      ascendancy_name: '',
      level: 1,
      stats: { life: 0, es: 0, mana: 0, spirit: 0, res: { fire: 0, cold: 0, lightning: 0, chaos: 0 } },
      skills: [],
      equipment: {},
      poe_ninja_url: cleanUrl,
    };
    const nextProfile = {
      ...existing,
      poe_ninja_url: cleanUrl,
      character_name: ninjaMeta.characterName || existing.character_name,
      league: existing.league || state.league || 'Conquerors of Wraeclast',
    };
    state.characterProfile = state.session?.user?.id
      ? await saveCharacterProfile(state.session.user.id, nextProfile)
      : nextProfile;
    if (dom['char-ninja-url']) dom['char-ninja-url'].value = cleanUrl;
    if (dom['btn-open-poe-ninja']) dom['btn-open-poe-ninja'].href = cleanUrl;
    renderCharacterSection();
    syncCharacterModalInputs();

    const msg = ninjaMeta.characterName
      ? `✓ poe.ninja-Charakter „${ninjaMeta.characterName}“ übernommen! Für Gear & Resistenzen auf der Seite kurz „Copy PoB Code“ klicken und hier einfügen.`
      : '✓ poe.ninja-Profil gespeichert! Wähle dort deinen aktuellen Charakter und füge dessen URL oder PoB2-Export-Code ein.';
    showToast(
      ninjaMeta.characterName
        ? `✓ Charakter „${ninjaMeta.characterName}“ aus poe.ninja übernommen!`
        : '✓ poe.ninja-Profil-URL gespeichert!'
    );
    if (!silentModal && dom['char-import-feedback']) {
      dom['char-import-feedback'].className = 'alert-box alert-success';
      dom['char-import-feedback'].textContent = msg;
      dom['char-import-feedback'].hidden = false;
    }
    return state.characterProfile;
  }

  let pobPayload = cleaned;
  if (isPobShareUrl(cleaned)) {
    const fetched = await fetchPobFromUrl(cleaned);
    if (!fetched?.pobCode) {
      throw new Error(fetched?.error || 'PoB-Link konnte nicht abgerufen werden.');
    }
    pobPayload = fetched.pobCode;
  }

  const bundle = await ensureStatBundle();
  const xmlText = await decodePobCode(pobPayload);
  const ninjaUrl = dom['char-ninja-url']?.value?.trim() || state.characterProfile?.poe_ninja_url || DEFAULT_POE_NINJA_URL;
  const ninjaMeta = parsePoeNinjaUrl(ninjaUrl);
  const charNameOverride = ninjaMeta?.characterName || undefined;

  const parsedProfile = parsePobCharacterXml(xmlText, bundle, {
    characterName: charNameOverride,
    league: ninjaMeta?.league || state.league || 'Conquerors of Wraeclast',
    poeNinjaUrl: ninjaUrl,
  });

  if (state.session?.user?.id) {
    const saved = await saveCharacterProfile(state.session.user.id, parsedProfile);
    state.characterProfile = saved;
  } else {
    state.characterProfile = parsedProfile;
  }

  state.upgradeMaxLevel = String(state.characterProfile.level);
  syncHeaderControlsUi();
  renderCharacterSection();
  syncCharacterModalInputs();

  const slotCount = Object.keys(state.characterProfile.equipment || {}).length;
  showToast(`✅ Charakter aktualisiert (Lvl ${state.characterProfile.level}, ${slotCount} Slots geladen)!`);

  if (!silentModal && dom['char-import-feedback']) {
    dom['char-import-feedback'].className = 'alert-box alert-success';
    dom['char-import-feedback'].textContent = `✓ Importiert: ${state.characterProfile.character_name} (Lvl ${state.characterProfile.level}, ${slotCount} Slots).`;
    dom['char-import-feedback'].hidden = false;
  }
  return state.characterProfile;
}

function recomputeTradeQuery() {
  if (!state.parsedItem || !state.reducedAnalysis) return null;
  const maxPriceNum = Number(state.upgradeBudget);
  const effectiveMaxLevel = getEffectiveMaxLevel();
  const tradeOptions = {
    league: state.league || 'Standard',
    buyoutMode: state.buyoutMode || 'available',
    phase: state.phase || 'leveling',
    maxPrice: state.mode === 'upgrade' && Number.isFinite(maxPriceNum) && maxPriceNum > 0 ? maxPriceNum : null,
    priceCurrency: state.upgradeCurrency || 'exalted',
    uncorruptedOnly: state.mode === 'upgrade' ? Boolean(state.upgradeUncorruptedOnly) : false,
    maxLevel: state.mode === 'upgrade' ? effectiveMaxLevel : null,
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
  const effectiveMaxLevel = getEffectiveMaxLevel();
  const reducedAnalysis = reduceItemMods(parsedItem, {
    mode: state.mode,
    phase: state.phase || 'leveling',
    rollBufferPct: Number(state.settings.roll_buffer_pct ?? 15),
    maxBudget: state.mode === 'upgrade' && Number.isFinite(maxBudgetNum) && maxBudgetNum > 0 ? maxBudgetNum : null,
    budgetCurrency: state.upgradeCurrency || 'exalted',
    characterProfile: state.characterProfile,
    upgradeFocus: state.upgradeFocus || 'auto',
    maxLevel: state.mode === 'upgrade' ? effectiveMaxLevel : null,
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
      characterContext: buildCharacterContext(),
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
          if (Number.isFinite(Number(dbSettings.default_upgrade_budget)) && Number(dbSettings.default_upgrade_budget) > 0) {
            state.upgradeBudget = String(dbSettings.default_upgrade_budget);
          } else {
            state.upgradeBudget = state.phase === 'endgame' ? '25' : '5';
          }
        }
      } catch (err) {
        console.warn('user_settings load warning:', err);
      }
    })(),
    (async () => {
      try {
        const profile = await loadCharacterProfile(session.user.id);
        if (profile) {
          state.characterProfile = profile;
          if (!state.upgradeMaxLevel && profile.level) {
            state.upgradeMaxLevel = String(profile.level);
          }
        }
      } catch (err) {
        console.warn('character_profiles load warning:', err);
      }
    })(),
  ]);

  populateLeagues();
  syncHeaderControlsUi();
  updateVaultStatusUi();
  renderCharacterSection();
  syncCharacterModalInputs();
  await refreshHistory();
}

function showSignedOutState() {
  state.session = null;
  state.characterProfile = null;
  state.activeCharacterSlot = null;
  state.historyItems = [];
  state.parsedItem = null;
  state.reducedAnalysis = null;
  state.tradeResult = null;
  state.marketScan = null;
  state.aiAnalysis = null;
  renderCharacterSection();
  dom['app-shell'].hidden = true;
  dom['auth-gate'].hidden = false;
  if (dom['modal-vault']?.open) dom['modal-vault'].close();
  if (dom['modal-character']?.open) dom['modal-character'].close();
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

  // Mode switcher (desktop + mobile quick bar)
  const switchMode = (nextMode) => {
    state.mode = nextMode;
    syncHeaderControlsUi();
    persistSettings({ default_mode: nextMode });
    if (state.currentRawText) processItemText(state.currentRawText, { skipSave: true, triggerAutoScan: false });
  };
  dom['mode-pricecheck'].addEventListener('click', () => switchMode('pricecheck'));
  dom['mode-upgrade'].addEventListener('click', () => switchMode('upgrade'));
  dom['mobile-mode-pricecheck']?.addEventListener('click', () => switchMode('pricecheck'));
  dom['mobile-mode-upgrade']?.addEventListener('click', () => switchMode('upgrade'));

  // Mobile collapsible filter drawer
  const toggleMobileFilters = () => {
    state.mobileFiltersOpen = !state.mobileFiltersOpen;
    dom['header-controls-drawer']?.classList.toggle('is-open', state.mobileFiltersOpen);
    dom['btn-toggle-mobile-filters']?.setAttribute('aria-expanded', String(state.mobileFiltersOpen));
  };
  dom['btn-toggle-mobile-filters']?.addEventListener('click', toggleMobileFilters);
  dom['mobile-filter-summary']?.addEventListener('click', toggleMobileFilters);

  // Mobile bottom tab bar
  dom['mobile-tab-bar']?.addEventListener('click', (event) => {
    const btn = event.target.closest('[data-mobile-tab]');
    if (!btn) return;
    setMobileTab(btn.dataset.mobileTab);
  });

  // Mobile gear empty CTA
  dom['btn-mobile-load-char']?.addEventListener('click', () => {
    syncCharacterModalInputs();
    dom['modal-character']?.showModal();
  });

  // PWA install button
  dom['btn-install-pwa']?.addEventListener('click', async () => {
    const promptEvent = state.deferredInstallPrompt;
    if (!promptEvent) return;
    try {
      promptEvent.prompt();
      await promptEvent.userChoice;
    } finally {
      state.deferredInstallPrompt = null;
      dom['btn-install-pwa'].hidden = true;
    }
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
  let budgetPersistTimer = null;
  dom['upgrade-budget-input'].addEventListener('input', () => {
    state.upgradeBudget = dom['upgrade-budget-input'].value.trim();
    updateLiveTradeLinkOnly();
    const numeric = Number(state.upgradeBudget);
    if (Number.isFinite(numeric) && numeric >= 1 && numeric <= 100000) {
      clearTimeout(budgetPersistTimer);
      budgetPersistTimer = setTimeout(() => {
        persistSettings({ default_upgrade_budget: Math.round(numeric) });
      }, 600);
    }
  });
  dom['upgrade-max-level-input']?.addEventListener('input', () => {
    state.upgradeMaxLevel = dom['upgrade-max-level-input'].value.trim();
    if (state.parsedItem && state.mode === 'upgrade') {
      state.reducedAnalysis = reduceItemMods(state.parsedItem, {
        mode: state.mode,
        phase: state.phase || 'leveling',
        rollBufferPct: Number(state.settings.roll_buffer_pct ?? 15),
        maxBudget: Number(state.upgradeBudget) > 0 ? Number(state.upgradeBudget) : null,
        budgetCurrency: state.upgradeCurrency || 'exalted',
        characterProfile: state.characterProfile,
        upgradeFocus: state.upgradeFocus || 'auto',
        maxLevel: getEffectiveMaxLevel(),
      });
      state.marketScan = null;
      recomputeTradeQuery();
      renderActiveResult();
    }
  });
  dom['upgrade-focus-group']?.addEventListener('click', (event) => {
    const btn = event.target.closest('[data-focus]');
    if (!btn) return;
    state.upgradeFocus = btn.dataset.focus || 'auto';
    syncHeaderControlsUi();
    if (state.parsedItem && state.mode === 'upgrade') {
      state.reducedAnalysis = reduceItemMods(state.parsedItem, {
        mode: state.mode,
        phase: state.phase || 'leveling',
        rollBufferPct: Number(state.settings.roll_buffer_pct ?? 15),
        maxBudget: Number(state.upgradeBudget) > 0 ? Number(state.upgradeBudget) : null,
        budgetCurrency: state.upgradeCurrency || 'exalted',
        characterProfile: state.characterProfile,
        upgradeFocus: state.upgradeFocus,
        maxLevel: getEffectiveMaxLevel(),
      });
      state.marketScan = null;
      recomputeTradeQuery();
      renderActiveResult();
    }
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

  // GFN Clipboard Button & Global Ctrl+V Auto-Paste (detects items AND PoB2 codes!)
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
      if (isLikelyPobCode(text) || isPoeNinjaUrl(text)) {
        await importCharacterInput(text, { silentModal: true });
        return;
      }
      dom['item-input'].value = text;
      await processItemText(text);
    } catch {
      dom['item-input'].focus({ preventScroll: true });
      showToast('Steam-Browser blockiert den Button – drücke einfach überall Strg+V (oder Rechtsklick → Einfügen).');
    }
  });

  window.addEventListener('paste', async (event) => {
    if (!state.session || dom['modal-vault']?.open || dom['modal-character']?.open) return;
    const tag = event.target?.tagName;
    if (tag === 'INPUT' || tag === 'SELECT') return;
    const text = event.clipboardData?.getData('text') || '';
    if (!text.trim()) return;
    event.preventDefault();
    if (isLikelyPobCode(text) || isPoeNinjaUrl(text)) {
      try {
        showToast(
          isPoeNinjaUrl(text)
            ? 'poe.ninja-Link erkannt – übernehme Charakter…'
            : 'PoB2-Code erkannt – importiere Charakter…'
        );
        await importCharacterInput(text, { silentModal: true });
      } catch (err) {
        showToast(`Import fehlgeschlagen: ${err.message}`);
      }
      return;
    }
    state.activeCharacterSlot = null;
    renderCharacterSection();
    dom['item-input'].value = text;
    processItemText(text);
  });

  window.addEventListener('focus', () => {
    if (!state.session || dom['modal-vault']?.open || dom['modal-character']?.open) return;
    const activeTag = document.activeElement?.tagName;
    if (activeTag === 'INPUT' || activeTag === 'SELECT' || activeTag === 'TEXTAREA') return;
    dom['item-input']?.focus({ preventScroll: true });
  });

  dom['btn-analyze-manual'].addEventListener('click', () => {
    state.activeCharacterSlot = null;
    renderCharacterSection();
    processItemText(dom['item-input'].value);
  });

  dom['btn-clear-input'].addEventListener('click', () => {
    dom['item-input'].value = '';
    state.activeCharacterSlot = null;
    state.currentRawText = '';
    state.parsedItem = null;
    state.reducedAnalysis = null;
    state.tradeResult = null;
    state.marketScan = null;
    state.aiAnalysis = null;
    renderCharacterSection();
    renderActiveResult();
    dom['item-input'].focus();
  });

  // Character Modal open/close & actions
  dom['btn-open-character']?.addEventListener('click', () => {
    if (dom['char-import-feedback']) dom['char-import-feedback'].hidden = true;
    syncCharacterModalInputs();
    dom['modal-character']?.showModal();
  });

  dom['char-ninja-url']?.addEventListener('input', () => {
    const val = dom['char-ninja-url'].value.trim() || DEFAULT_POE_NINJA_URL;
    if (dom['btn-open-poe-ninja']) dom['btn-open-poe-ninja'].href = val;
    const ninjaMeta = parsePoeNinjaUrl(val);
    if (ninjaMeta?.characterName && dom['char-edit-name']) {
      dom['char-edit-name'].value = ninjaMeta.characterName;
    }
  });

  dom['char-import-form']?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const raw = dom['char-pob-input']?.value || '';
    dom['btn-import-pob'].disabled = true;
    if (dom['char-import-feedback']) dom['char-import-feedback'].hidden = true;
    try {
      await importCharacterInput(raw);
      dom['char-pob-input'].value = '';
    } catch (err) {
      if (dom['char-import-feedback']) {
        dom['char-import-feedback'].className = 'alert-box alert-error';
        dom['char-import-feedback'].textContent = `Fehler: ${err.message}`;
        dom['char-import-feedback'].hidden = false;
      }
    } finally {
      dom['btn-import-pob'].disabled = false;
    }
  });

  dom['char-quick-edit-form']?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const urlVal = dom['char-ninja-url']?.value?.trim() || DEFAULT_POE_NINJA_URL;
    const ninjaMeta = parsePoeNinjaUrl(urlVal);
    const base = state.characterProfile || {
      character_name: ninjaMeta?.characterName || 'Mein Charakter',
      league: ninjaMeta?.league || state.league || 'Conquerors of Wraeclast',
      class_name: '',
      ascendancy_name: '',
      level: 1,
      stats: { life: 0, es: 0, mana: 0, spirit: 0, res: { fire: 0, cold: 0, lightning: 0, chaos: 0 } },
      skills: [],
      equipment: {},
      poe_ninja_url: urlVal,
    };
    const updated = {
      ...base,
      character_name: dom['char-edit-name']?.value?.trim() || base.character_name,
      level: Math.max(1, Math.min(100, Number(dom['char-edit-level']?.value) || base.level)),
      poe_ninja_url: dom['char-ninja-url']?.value?.trim() || base.poe_ninja_url,
      stats: {
        ...(base.stats || {}),
        res: {
          fire: Number(dom['char-edit-fire']?.value ?? 0),
          cold: Number(dom['char-edit-cold']?.value ?? 0),
          lightning: Number(dom['char-edit-lightning']?.value ?? 0),
          chaos: Number(dom['char-edit-chaos']?.value ?? 0),
        },
      },
    };
    try {
      state.characterProfile = state.session?.user?.id
        ? await saveCharacterProfile(state.session.user.id, updated)
        : updated;
      state.upgradeMaxLevel = String(state.characterProfile.level);
      syncHeaderControlsUi();
      renderCharacterSection();
      showToast('✓ Charakterwerte gespeichert!');
      dom['modal-character']?.close();
    } catch (err) {
      showToast(`Speichern fehlgeschlagen: ${err.message}`);
    }
  });

  // Character card delegated actions
  dom['character-content']?.addEventListener('click', async (event) => {
    const upgradeBtn = event.target.closest('[data-action="upgrade-slot"]');
    if (upgradeBtn && state.characterProfile) {
      const slotKey = upgradeBtn.dataset.slotKey;
      const slot = state.characterProfile.equipment?.[slotKey];
      if (!slot?.rawText) {
        showToast('Für diesen Slot liegt noch kein Item-Text vor.');
        return;
      }
      state.activeCharacterSlot = slotKey;
      state.mode = 'upgrade';
      state.upgradeMaxLevel = String(state.characterProfile.level);
      syncHeaderControlsUi();
      renderCharacterSection();
      dom['item-input'].value = slot.rawText;
      if (isMobileViewport()) setMobileTab('check');
      await processItemText(slot.rawText, { skipSave: true, triggerAutoScan: false });
      dom['result-section']?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }

    const lvlBtn = event.target.closest('[data-action="char-level-delta"]');
    if (lvlBtn && state.characterProfile) {
      const delta = Number(lvlBtn.dataset.delta || 0);
      const nextLvl = Math.max(1, Math.min(100, Number(state.characterProfile.level || 1) + delta));
      if (nextLvl === state.characterProfile.level) return;
      state.characterProfile = { ...state.characterProfile, level: nextLvl };
      state.upgradeMaxLevel = String(nextLvl);
      syncHeaderControlsUi();
      renderCharacterSection();
      if (state.session?.user?.id) {
        try {
          await saveCharacterProfile(state.session.user.id, state.characterProfile);
        } catch (err) {
          showToast(`Level-Sync fehlgeschlagen: ${err.message}`);
        }
      }
      if (state.parsedItem && state.mode === 'upgrade') {
        updateLiveTradeLinkOnly();
      }
      return;
    }

    if (event.target.closest('[data-action="open-character-modal"]')) {
      syncCharacterModalInputs();
      dom['modal-character']?.showModal();
      return;
    }

    if (event.target.closest('[data-action="toggle-character-collapse"]')) {
      state.characterCollapsed = !state.characterCollapsed;
      renderCharacterSection();
    }
  });

  // Demo item pills
  document.querySelectorAll('[data-demo]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const key = btn.dataset.demo;
      const sample = DEMO_ITEMS[key];
      if (!sample) return;
      state.activeCharacterSlot = null;
      renderCharacterSection();
      dom['item-input'].value = sample;
      processItemText(sample);
    });
  });

  // Result card delegated events
  dom['result-content'].addEventListener('click', async (event) => {
    const copyBtn = event.target.closest('[data-action="copy-trade-url"]');
    if (copyBtn && state.tradeResult?.directUrl) {
      const ok = await copyTextWithFallback(state.tradeResult.directUrl);
      showToast(ok ? '🔗 Trade-Link kopiert! Oben auf + → Strg+V.' : 'Kopieren fehlgeschlagen.');
      return;
    }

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
        characterProfile: state.characterProfile,
        upgradeFocus: state.upgradeFocus || 'auto',
        maxLevel: state.mode === 'upgrade' ? getEffectiveMaxLevel() : null,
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
      if (isMobileViewport()) setMobileTab('check');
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
  if (dom['app-shell']) dom['app-shell'].dataset.mobileTab = state.mobileTab;
  setAuthMode('login');
  bindEvents();

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch((err) => {
      console.warn('SW registration failed:', err);
    });
  }

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    state.deferredInstallPrompt = event;
    if (dom['btn-install-pwa']) dom['btn-install-pwa'].hidden = false;
  });

  window.addEventListener('appinstalled', () => {
    state.deferredInstallPrompt = null;
    if (dom['btn-install-pwa']) dom['btn-install-pwa'].hidden = true;
    showToast('📲 App wurde installiert!');
  });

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
