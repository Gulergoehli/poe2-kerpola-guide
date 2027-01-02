import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { parseItemText } from '../src/parser/item-parser.js';
import { reduceItemMods } from '../src/parser/mod-reducer.js';
import { buildTradeQuery } from '../src/trade/query-builder.js';
import { summarizeMarketListings } from '../src/trade/outlier-filter.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const bundlePath = path.resolve(__dirname, '../data/poe2-trade-stats.json');
const statBundle = JSON.parse(fs.readFileSync(bundlePath, 'utf8'));

test('stat bundle is compact (< 500 KB) and includes core categories', () => {
  const bytes = fs.statSync(bundlePath).size;
  assert.ok(bytes < 500 * 1024, `Expected bundle < 500 KB, got ${(bytes / 1024).toFixed(1)} KB`);
  assert.equal(statBundle.baseTypes['Rending Staff'], 'weapon.staff');
  assert.equal(statBundle.baseTypes['Gold Circlet'], 'armour.helmet');
  assert.ok(statBundle.stats.length >= 2500);
});

test('1. Caster Rending Staff (+3 Chaos Spell Skills, Spell Damage, Cast Speed, socketed Iron Runes)', () => {
  const text = `Item Class: Staves
Rarity: Rare
Blight Spire
Rending Staff
--------
Quality: +20% (augmented)
Sockets: S S
--------
Requirements:
Level: 65
Int: 145
--------
Item Level: 81
--------
20% increased Physical Damage (rune)
20% increased Physical Damage (rune)
--------
Grants Skill: Level 14 Chaos Bolt (implicit)
--------
+3 to Level of all [Chaos|Chaos] [Spell|Spell] Skills
88% increased Spell Damage
22% increased Cast Speed
+41 to Accuracy Rating
+12% to Light Radius`;

  const parsed = parseItemText(text, statBundle);
  assert.equal(parsed.rarity, 'Rare');
  assert.equal(parsed.tradeCategory, 'weapon.staff');
  assert.equal(parsed.name, 'Blight Spire');
  assert.equal(parsed.baseType, 'Rending Staff');
  assert.equal(parsed.itemLevel, 81);
  assert.equal(parsed.quality, 20);
  assert.equal(parsed.sockets.runeSockets, 2);
  assert.equal(parsed.sockets.filledRunes, 2);

  const reduced = reduceItemMods(parsed, { mode: 'pricecheck', rollBufferPct: 15 });
  const chaosLvl = reduced.statFilters.find((f) => /Chaos Spell Skills/i.test(f.label));
  assert.ok(chaosLvl, 'Should match +3 Chaos Spell Skills');
  assert.equal(chaosLvl.enabled, true);
  assert.equal(chaosLvl.min, 3, '+Level of Skills must stay exact integer (no buffer)');

  const spellDmg = reduced.statFilters.find((f) => /^#% increased Spell Damage$/i.test(f.label));
  assert.ok(spellDmg && spellDmg.enabled, 'Spell Damage should be enabled');
  assert.equal(spellDmg.min, Math.floor(88 * 0.85));

  const castSpd = reduced.statFilters.find((f) => /^#% increased Cast Speed$/i.test(f.label));
  assert.ok(castSpd && castSpd.enabled, 'Cast Speed should be enabled');

  const runes = reduced.statFilters.filter((f) => f.section === 'rune');
  assert.ok(runes.every((r) => !r.enabled), 'Rune mods must be unchecked by default');

  const lightRad = reduced.statFilters.find((f) => /Light Radius/i.test(f.label));
  assert.ok(lightRad && !lightRad.enabled, 'Light Radius noise must be disabled');

  const acc = reduced.statFilters.find((f) => /Accuracy/i.test(f.label));
  assert.ok(acc && !acc.enabled, 'Accuracy on caster weapon must be disabled');

  assert.equal(reduced.heuristicVerdict, 'valuable');

  const { queryPayload, directUrl } = buildTradeQuery(parsed, reduced, { league: 'Standard' });
  assert.equal(queryPayload.query.status.option, 'available');
  assert.equal(queryPayload.query.filters.type_filters.filters.category.option, 'weapon.staff');
  assert.equal(queryPayload.sort.price, 'asc');
  assert.ok(directUrl.startsWith('https://www.pathofexile.com/trade2/search/poe2/Standard?q='));
});

test('2. Martial Crossbow (flat + % Phys + Attack Speed -> pdps enabled, local phys not double-counted)', () => {
  const text = `Item Class: Crossbows
Rarity: Rare
Doom Bolt
Dyad Crossbow
--------
Quality: +20% (augmented)
Physical Damage: 120-220 (augmented)
Critical Hit Chance: 6.50%
Attacks per Second: 1.60 (augmented)
--------
Requirements:
Level: 68
Str: 70
Dex: 70
--------
Item Level: 80
--------
115% increased Physical Damage
Adds 24 to 42 Physical Damage
18% increased Attack Speed
+28% to Lightning Resistance`;

  const parsed = parseItemText(text, statBundle);
  assert.equal(parsed.tradeCategory, 'weapon.crossbow');
  assert.ok(parsed.weapon);
  // ((120 + 220) / 2) * 1.60 = 272
  assert.equal(parsed.weapon.pdps, 272);
  assert.equal(parsed.weapon.aps, 1.6);
  assert.equal(parsed.weapon.crit, 6.5);

  const reduced = reduceItemMods(parsed, { mode: 'pricecheck', rollBufferPct: 15 });
  const pdps = reduced.equipmentFilters.find((f) => f.key === 'pdps');
  assert.ok(pdps && pdps.enabled, 'pdps equipment filter should be enabled');
  assert.equal(pdps.min, Math.floor(272 * 0.85));

  const pctPhys = reduced.statFilters.find((f) => /^#% increased Physical Damage$/i.test(f.label));
  const flatPhys = reduced.statFilters.find((f) => /^Adds # to # Physical Damage$/i.test(f.label));
  assert.ok(pctPhys && !pctPhys.enabled, 'Local % phys must not be double-filtered when pdps is active');
  assert.ok(flatPhys && !flatPhys.enabled, 'Local flat phys must not be double-filtered when pdps is active');

  const { queryPayload } = buildTradeQuery(parsed, reduced, { league: 'Standard' });
  assert.equal(queryPayload.query.filters.equipment_filters.filters.pdps.min, Math.floor(272 * 0.85));
});

test('3. Rare Boots (25% MS, Life, Fire+Cold+Lightning Res, Light Radius -> pseudo ele res, -15% buffer, noise disabled)', () => {
  const text = `Item Class: Boots
Rarity: Rare
Gale Stride
Silk Slippers
--------
Energy Shield: 74 (augmented)
--------
Requirements:
Level: 60
Int: 85
--------
Item Level: 79
--------
25% increased Movement Speed
+92 to maximum Life
+34% to Fire Resistance
+29% to Cold Resistance
+31% to Lightning Resistance
+15% to Light Radius`;

  const parsed = parseItemText(text, statBundle);
  assert.equal(parsed.tradeCategory, 'armour.boots');
  assert.equal(parsed.defense.es, 74);

  const reduced = reduceItemMods(parsed, { mode: 'pricecheck', rollBufferPct: 15 });
  const pseudoRes = reduced.statFilters.find((f) => f.id === 'pseudo.pseudo_total_elemental_resistance');
  assert.ok(pseudoRes, 'Should generate pseudo_total_elemental_resistance');
  assert.equal(pseudoRes.isPseudo, true);
  assert.equal(pseudoRes.rollValue, 94);
  assert.equal(pseudoRes.min, Math.floor(94 * 0.85));
  assert.equal(pseudoRes.enabled, true);

  const ms = reduced.statFilters.find((f) => /^#% increased Movement Speed$/i.test(f.label));
  assert.ok(ms && ms.enabled, 'Movement Speed should be enabled');
  assert.equal(ms.min, Math.floor(25 * 0.85));

  const lightRad = reduced.statFilters.find((f) => /Light Radius/i.test(f.label));
  assert.ok(lightRad && !lightRad.enabled, 'Light Radius must be disabled');

  const indivFire = reduced.statFilters.find((f) => /^#% to Fire Resistance$/i.test(f.label));
  assert.ok(indivFire && !indivFire.enabled, 'Individual Fire Res should stay unchecked when pseudo is active');
});

test('4. Amulet (Spirit, +2 All Spell Skills, Chaos Res)', () => {
  const text = `Item Class: Amulets
Rarity: Rare
Viper Choker
Solar Amulet
--------
Requirements:
Level: 62
--------
Item Level: 82
--------
+12 to Spirit (implicit)
--------
+44 to Spirit
+2 to Level of all Spell Skills
+23% to Chaos Resistance
+68 to maximum Life`;

  const parsed = parseItemText(text, statBundle);
  assert.equal(parsed.tradeCategory, 'accessory.amulet');

  const reduced = reduceItemMods(parsed, { mode: 'pricecheck', rollBufferPct: 15 });
  const spellLvl = reduced.statFilters.find((f) => /^# to Level of all Spell Skills$/i.test(f.label));
  assert.ok(spellLvl && spellLvl.enabled && spellLvl.min === 2);

  const chaosRes = reduced.statFilters.find((f) => /^#% to Chaos Resistance$/i.test(f.label));
  assert.ok(chaosRes && chaosRes.enabled, 'Chaos Resistance must stay separate and enabled');

  const spiritExplicit = reduced.statFilters.find((f) => f.section === 'explicit' && /^# to Spirit$/i.test(f.label));
  assert.ok(spiritExplicit && spiritExplicit.enabled);
});

test("5. Unique item (Atziri's Disdain)", () => {
  const text = `Item Class: Helmets
Rarity: Unique
Atziri's Disdain
Gold Circlet
--------
Energy Shield: 112 (augmented)
--------
Requirements:
Level: 54
Int: 78
--------
Item Level: 75
--------
+28% to Lightning Resistance
10% of Damage taken bypasses Energy Shield
Gain 26% of Maximum Life as Extra Maximum Energy Shield`;

  const parsed = parseItemText(text, statBundle);
  assert.equal(parsed.rarity, 'Unique');
  assert.equal(parsed.name, "Atziri's Disdain");
  assert.equal(parsed.baseType, 'Gold Circlet');
  assert.equal(parsed.tradeCategory, 'armour.helmet');

  const reduced = reduceItemMods(parsed, { mode: 'pricecheck' });
  assert.ok(reduced.statFilters.every((f) => !f.enabled), 'Unique roll chips should be disabled by default');

  const { queryPayload } = buildTradeQuery(parsed, reduced, { league: 'Standard' });
  assert.equal(queryPayload.query.name, "Atziri's Disdain");
  assert.equal(queryPayload.query.type, 'Gold Circlet');
  assert.equal(queryPayload.query.filters.type_filters.filters.rarity.option, 'unique');
  assert.equal(queryPayload.query.stats[0].filters.length, 0);
});

test('6. Upgrade-Finder mode with budget cap', () => {
  const text = `Item Class: Boots
Rarity: Rare
Old Boots
Silk Slippers
--------
Energy Shield: 100
--------
Item Level: 74
--------
20% increased Movement Speed
+80 to maximum Life
+30% to Fire Resistance
+25% to Cold Resistance`;

  const parsed = parseItemText(text, statBundle);
  const reduced = reduceItemMods(parsed, {
    mode: 'upgrade',
    maxBudget: 15,
    budgetCurrency: 'divine',
  });

  assert.equal(reduced.mode, 'upgrade');
  assert.equal(reduced.heuristicVerdict, 'upgrade_target');
  assert.equal(reduced.uncorruptedOnly, true);

  const ms = reduced.statFilters.find((f) => /^#% increased Movement Speed$/i.test(f.label));
  assert.equal(ms.min, Math.ceil(20 * 1.05));

  const { queryPayload } = buildTradeQuery(parsed, reduced, {
    league: 'Dawn of the Hunt',
    maxPrice: 15,
    priceCurrency: 'divine',
    uncorruptedOnly: true,
  });

  assert.equal(queryPayload.query.filters.misc_filters.filters.corrupted.option, 'false');
  assert.deepEqual(queryPayload.query.filters.trade_filters.filters.price, {
    option: 'divine',
    max: 15,
  });
});

test('7. Outlier filter [1, 1, 10, 11, 12, 12, 14] Ex filters the two 1 Ex price-fixers', () => {
  const listings = [1, 1, 10, 11, 12, 12, 14].map((amount) => ({
    price: { amount, currency: 'exalted' },
    isSecurable: false,
  }));

  const summary = summarizeMarketListings(listings, 100, 5);
  assert.equal(summary.currency, 'exalted');
  assert.equal(summary.filteredOutliers, 2);
  assert.equal(summary.sampleSize, 5);
  assert.equal(summary.fairMedian, 12);
  assert.ok(summary.quickSell >= 10 && summary.quickSell <= 11.5);
  assert.ok(summary.highEnd >= 12 && summary.highEnd <= 14);
});

test('8. Leveling vs Endgame phase toggles verdict & max level requirement filter', () => {
  const text = `Item Class: Boots
Rarity: Rare
Strider Treads
Lace Boots
--------
Evasion Rating: 120
--------
Requires: Level 42, 40 Dex
--------
Item Level: 44
--------
20% increased Movement Speed
+58 to maximum Life
+24% to Fire Resistance
+22% to Cold Resistance`;

  const parsed = parseItemText(text, statBundle);

  const levelingReduced = reduceItemMods(parsed, { mode: 'pricecheck', phase: 'leveling' });
  assert.equal(levelingReduced.phase, 'leveling');
  assert.ok(
    levelingReduced.heuristicVerdict === 'valuable' || levelingReduced.heuristicVerdict === 'situational',
    `Expected leveling verdict valuable/situational, got ${levelingReduced.heuristicVerdict}`
  );
  const levelingQuery = buildTradeQuery(parsed, levelingReduced, { league: 'Standard', phase: 'leveling' });
  assert.equal(levelingQuery.queryPayload.query.filters.req_filters.filters.lvl.max, 48);

  const endgameReduced = reduceItemMods(parsed, { mode: 'pricecheck', phase: 'endgame' });
  assert.equal(endgameReduced.phase, 'endgame');
  const endgameQuery = buildTradeQuery(parsed, endgameReduced, { league: 'Standard', phase: 'endgame' });
  assert.equal(endgameQuery.queryPayload.query.filters.req_filters, undefined);
});

