/**
 * Official Path of Exile 2 Trade API query payload & URL builder.
 * Generates payloads compatible with https://www.pathofexile.com/trade2/search/poe2/<League>
 */

const VALID_BUYOUT_MODES = new Set(['available', 'securable', 'online', 'any', 'onlineleague']);

/**
 * Build a PoE 2 Trade query payload and direct browser URL.
 *
 * @param {object} parsedItem - Output of parseItemText()
 * @param {object} reducedAnalysis - Output of reduceItemMods()
 * @param {object} [tradeOptions]
 * @param {string} [tradeOptions.league='Standard']
 * @param {string} [tradeOptions.buyoutMode='available']
 * @param {number|null} [tradeOptions.maxPrice=null]
 * @param {string} [tradeOptions.priceCurrency='exalted']
 * @param {boolean} [tradeOptions.uncorruptedOnly=false]
 * @returns {{ queryPayload: object, directUrl: string }}
 */
export function buildTradeQuery(parsedItem, reducedAnalysis, tradeOptions = {}) {
  const league = String(tradeOptions.league || 'Standard').trim() || 'Standard';
  const rawMode = String(tradeOptions.buyoutMode || 'available').toLowerCase();
  const buyoutMode = VALID_BUYOUT_MODES.has(rawMode) ? rawMode : 'available';

  const effectiveMaxPrice =
    tradeOptions.maxPrice !== undefined
      ? tradeOptions.maxPrice
      : reducedAnalysis?.maxBudget ?? null;
  const rawCurrency = String(
    tradeOptions.priceCurrency || reducedAnalysis?.budgetCurrency || 'exalted'
  ).toLowerCase();
  const uncorruptedOnly =
    tradeOptions.uncorruptedOnly !== undefined
      ? Boolean(tradeOptions.uncorruptedOnly)
      : Boolean(reducedAnalysis?.uncorruptedOnly);

  const query = {
    status: { option: buyoutMode },
    stats: [{ type: 'and', filters: [] }],
  };

  // Match Unique items by exact name + baseType
  if (parsedItem?.rarity === 'Unique') {
    if (parsedItem.name) {
      query.name = parsedItem.name;
    }
    if (parsedItem.baseType) {
      query.type = parsedItem.baseType;
    }
  }

  const isUpgrade = reducedAnalysis?.mode === 'upgrade';
  const weightFilters = Array.isArray(reducedAnalysis?.upgradeWeightFilters)
    ? reducedAnalysis.upgradeWeightFilters
    : [];
  const useWeightedUpgrade = isUpgrade && parsedItem?.rarity !== 'Unique' && weightFilters.length > 0;

  // Enabled stat filters (must-have AND filters)
  const enabledAndFilters = [];
  const statFilters = Array.isArray(reducedAnalysis?.statFilters) ? reducedAnalysis.statFilters : [];
  for (const f of statFilters) {
    if (!f.enabled || !f.id) continue;
    const filterEntry = { id: f.id };
    if (f.min !== null && f.min !== undefined && Number.isFinite(Number(f.min))) {
      filterEntry.value = { min: Number(f.min) };
    }
    enabledAndFilters.push(filterEntry);
  }

  if (useWeightedUpgrade) {
    const minW = Number(reducedAnalysis?.minWeightScore);
    const weightGroup = {
      type: 'weight',
      filters: weightFilters.map((w) => ({
        id: w.id,
        value: { weight: Number(w.weight) },
      })),
    };
    if (Number.isFinite(minW) && minW > 0) {
      weightGroup.value = { min: Math.round(minW) };
    }
    query.stats = [weightGroup];
    if (enabledAndFilters.length > 0) {
      query.stats.push({ type: 'and', filters: enabledAndFilters });
    }
  } else {
    query.stats[0].filters = enabledAndFilters;
  }

  const filters = {};

  // Type filters (category + rarity)
  const typeInner = {};
  if (parsedItem?.tradeCategory && parsedItem.tradeCategory !== 'unknown') {
    typeInner.category = { option: parsedItem.tradeCategory };
  }
  if (parsedItem?.rarity === 'Unique') {
    typeInner.rarity = { option: 'unique' };
  } else if (isUpgrade || (reducedAnalysis?.mode === 'pricecheck' && parsedItem?.rarity && parsedItem.rarity !== 'Normal')) {
    // Allow rares to compare/upgrade against non-uniques cleanly
    typeInner.rarity = { option: 'nonunique' };
  }
  if (Object.keys(typeInner).length > 0) {
    filters.type_filters = { filters: typeInner };
  }

  // Equipment filters (pdps, edps, ar, ev, es)
  const eqInner = {};
  const eqFilters = Array.isArray(reducedAnalysis?.equipmentFilters) ? reducedAnalysis.equipmentFilters : [];
  for (const eq of eqFilters) {
    if (!eq.enabled || !eq.key) continue;
    if (eq.min !== null && eq.min !== undefined && Number.isFinite(Number(eq.min)) && Number(eq.min) > 0) {
      eqInner[eq.key] = { min: Number(eq.min) };
    }
  }
  if (Object.keys(eqInner).length > 0) {
    filters.equipment_filters = { filters: eqInner };
  }

  // Misc filters (uncorrupted)
  if (uncorruptedOnly) {
    filters.misc_filters = {
      filters: {
        corrupted: { option: 'false' },
      },
    };
  }

  // Requirement filter:
  // - Upgrade mode: cap to explicit maxLevel (character level) or fallback reqLevel + 8
  // - Leveling pricecheck mode: cap to reqLevel + 6 so campaign items compare fairly
  const phase = String(tradeOptions.phase || reducedAnalysis?.phase || 'endgame').toLowerCase();
  const reqLevel = Number(parsedItem?.requirements?.level || 0);
  const explicitMaxLevel = Number(
    tradeOptions.maxLevel !== undefined && tradeOptions.maxLevel !== null
      ? tradeOptions.maxLevel
      : reducedAnalysis?.maxLevel ?? 0,
  );

  if (isUpgrade && parsedItem?.rarity !== 'Unique') {
    const cap =
      Number.isFinite(explicitMaxLevel) && explicitMaxLevel > 0
        ? Math.min(100, Math.round(explicitMaxLevel))
        : Number.isFinite(reqLevel) && reqLevel > 0
          ? Math.min(90, Math.round(reqLevel) + 8)
          : null;
    if (cap !== null) {
      filters.req_filters = {
        filters: {
          lvl: { max: cap },
        },
      };
    }
  } else if (
    phase === 'leveling' &&
    !isUpgrade &&
    parsedItem?.rarity !== 'Unique' &&
    Number.isFinite(reqLevel) &&
    reqLevel > 0 &&
    reqLevel <= 64
  ) {
    filters.req_filters = {
      filters: {
        lvl: { max: Math.min(68, Math.round(reqLevel) + 6) },
      },
    };
  }

  // Trade price filter
  const numericMax = Number(effectiveMaxPrice);
  const hasMaxBudget =
    effectiveMaxPrice !== null && effectiveMaxPrice !== undefined && Number.isFinite(numericMax) && numericMax > 0;
  if (hasMaxBudget) {
    filters.trade_filters = {
      filters: {
        price: {
          option: rawCurrency === 'divine' ? 'divine' : 'exalted',
          max: numericMax,
        },
      },
    };
  }

  if (Object.keys(filters).length > 0) {
    query.filters = filters;
  }

  const sort =
    useWeightedUpgrade && (hasMaxBudget || tradeOptions.sortByWeight !== false)
      ? { 'statgroup.0': 'desc' }
      : { price: 'asc' };

  const queryPayload = {
    query,
    sort,
  };

  const directUrl = `https://www.pathofexile.com/trade2/search/poe2/${encodeURIComponent(league)}?q=${encodeURIComponent(JSON.stringify(queryPayload))}`;

  return { queryPayload, directUrl };
}
