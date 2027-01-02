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

  // Enabled stat filters
  const statFilters = Array.isArray(reducedAnalysis?.statFilters) ? reducedAnalysis.statFilters : [];
  for (const f of statFilters) {
    if (!f.enabled || !f.id) continue;
    const filterEntry = { id: f.id };
    if (f.min !== null && f.min !== undefined && Number.isFinite(Number(f.min))) {
      filterEntry.value = { min: Number(f.min) };
    }
    query.stats[0].filters.push(filterEntry);
  }

  const filters = {};

  // Type filters (category + rarity)
  const typeInner = {};
  if (parsedItem?.tradeCategory && parsedItem.tradeCategory !== 'unknown') {
    typeInner.category = { option: parsedItem.tradeCategory };
  }
  if (parsedItem?.rarity === 'Unique') {
    typeInner.rarity = { option: 'unique' };
  } else if (reducedAnalysis?.mode === 'pricecheck' && parsedItem?.rarity && parsedItem.rarity !== 'Normal') {
    // Allow rares to compare against rares/non-uniques cleanly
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

  // Requirement filter: in leveling mode, cap max level requirement so campaign items compare fairly
  const phase = String(tradeOptions.phase || reducedAnalysis?.phase || 'endgame').toLowerCase();
  const reqLevel = Number(parsedItem?.requirements?.level || 0);
  if (
    phase === 'leveling' &&
    reducedAnalysis?.mode !== 'upgrade' &&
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
  if (effectiveMaxPrice !== null && effectiveMaxPrice !== undefined && Number.isFinite(numericMax) && numericMax > 0) {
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

  const queryPayload = {
    query,
    sort: { price: 'asc' },
  };

  const directUrl = `https://www.pathofexile.com/trade2/search/poe2/${encodeURIComponent(league)}?q=${encodeURIComponent(JSON.stringify(queryPayload))}`;

  return { queryPayload, directUrl };
}
