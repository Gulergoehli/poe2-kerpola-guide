/**
 * Market listing price normalizer & price-fixer outlier detector for PoE 2 Trade.
 */

function round2(n) {
  return Math.round(n * 100) / 100;
}

function normalizeToExalted(amount, currency, divineToExaltedRate, chaosToExaltedRate) {
  const num = Number(amount);
  if (!Number.isFinite(num) || num <= 0) return null;
  const cur = String(currency || 'exalted').toLowerCase();

  if (cur === 'exalted' || cur === 'ex' || cur === 'exa') return num;
  if (cur === 'divine' || cur === 'div') return num * divineToExaltedRate;
  if (cur === 'chaos' || cur === 'c') return num * chaosToExaltedRate;
  if (cur === 'alchemy' || cur === 'alch') return num * 0.25;
  if (cur === 'regal') return num * 0.5;
  if (cur === 'mirror') return num * divineToExaltedRate * 1000;

  return num;
}

function extractListingInfo(listing, divineToExaltedRate, chaosToExaltedRate) {
  if (typeof listing === 'number') {
    return {
      original: listing,
      amount: listing,
      currency: 'exalted',
      priceExalted: listing > 0 ? listing : null,
      isSecurable: false,
    };
  }

  const priceObj = listing?.price || listing?.listing?.price || null;
  const amount = priceObj?.amount ?? listing?.amount ?? null;
  const currency = priceObj?.currency ?? listing?.currency ?? 'exalted';
  const isSecurable = Boolean(
    listing?.isSecurable ??
      listing?.securable ??
      listing?.instantBuyout ??
      listing?.listing?.fee !== undefined
  );

  const priceExalted = normalizeToExalted(amount, currency, divineToExaltedRate, chaosToExaltedRate);
  return {
    original: listing,
    amount: amount !== null ? Number(amount) : null,
    currency: String(currency || 'exalted').toLowerCase(),
    priceExalted: priceExalted !== null ? round2(priceExalted) : null,
    isSecurable,
  };
}

function percentile(sortedAsc, p) {
  if (sortedAsc.length === 0) return null;
  if (sortedAsc.length === 1) return round2(sortedAsc[0]);
  const pos = (sortedAsc.length - 1) * p;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi) return round2(sortedAsc[lo]);
  const frac = pos - lo;
  return round2(sortedAsc[lo] * (1 - frac) + sortedAsc[hi] * frac);
}

function median(values) {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return percentile(sorted, 0.5);
}

/**
 * Normalize trade listings to Exalted, flag bottom price-fixer outliers, and summarize market range.
 *
 * @param {Array<object|number>} listings
 * @param {number} [divineToExaltedRate=100]
 * @param {number} [chaosToExaltedRate=5]
 * @returns {{
 *   currency: string,
 *   quickSell: number|null,
 *   fairMedian: number|null,
 *   highEnd: number|null,
 *   sampleSize: number,
 *   filteredOutliers: number,
 *   cleanListings: Array<object>,
 *   allListingsWithFlags: Array<object>
 * }}
 */
export function summarizeMarketListings(listings, divineToExaltedRate = 100, chaosToExaltedRate = 5) {
  const input = Array.isArray(listings) ? listings : [];
  const extracted = input
    .map((item) => extractListingInfo(item, divineToExaltedRate, chaosToExaltedRate))
    .filter((entry) => entry.priceExalted !== null && entry.priceExalted > 0);

  // Sort ascending by normalized Exalted price to detect bottom price-fixers reliably
  extracted.sort((a, b) => a.priceExalted - b.priceExalted);

  let refMedian = null;
  if (extracted.length >= 4) {
    const refSlice = extracted.slice(2, 10).map((e) => e.priceExalted);
    refMedian = median(refSlice);
  }

  const allListingsWithFlags = extracted.map((entry, idx) => {
    let isOutlier = false;
    let outlierReason = null;

    if (refMedian !== null && refMedian > 0 && idx < 3) {
      if (entry.priceExalted < 0.3 * refMedian) {
        isOutlier = true;
        outlierReason = 'extreme_low_outlier';
      } else if (!entry.isSecurable && entry.priceExalted < 0.45 * refMedian) {
        isOutlier = true;
        outlierReason = 'suspected_price_fixer';
      }
    }

    return {
      ...(typeof entry.original === 'object' && entry.original !== null
        ? entry.original
        : { rawPrice: entry.original }),
      priceExalted: entry.priceExalted,
      isSecurable: entry.isSecurable,
      isOutlier,
      outlierReason,
    };
  });

  const cleanListings = allListingsWithFlags.filter((item) => !item.isOutlier);
  const filteredOutliers = allListingsWithFlags.length - cleanListings.length;
  const cleanPrices = cleanListings.map((item) => item.priceExalted).sort((a, b) => a - b);

  return {
    currency: 'exalted',
    quickSell: percentile(cleanPrices, 0.25),
    fairMedian: percentile(cleanPrices, 0.5),
    highEnd: percentile(cleanPrices, 0.75),
    sampleSize: cleanListings.length,
    filteredOutliers,
    cleanListings,
    allListingsWithFlags,
  };
}
