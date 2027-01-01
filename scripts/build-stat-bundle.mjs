#!/usr/bin/env node
/**
 * Builds the compact PoE 2 trade stat & base-type bundle from Exiled-Exchange-2 raw ndjson files.
 *
 * Usage:
 *   node scripts/build-stat-bundle.mjs [rawDir] [outFile]
 *
 * Defaults:
 *   rawDir:  /tmp/poe2-raw
 *   outFile: data/poe2-trade-stats.json
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');

const rawDir = process.argv[2] || '/tmp/poe2-raw';
const outFile = process.argv[3] || path.join(repoRoot, 'data', 'poe2-trade-stats.json');

const statsPath = path.join(rawDir, 'stats.ndjson');
const itemsPath = path.join(rawDir, 'items.ndjson');

if (!fs.existsSync(statsPath) || !fs.existsSync(itemsPath)) {
  console.error(`Missing raw files in ${rawDir}. Expected stats.ndjson and items.ndjson.`);
  process.exit(1);
}

const NS_MAP = {
  e: 'explicit',
  i: 'implicit',
  f: 'fractured',
  u: 'rune',
  d: 'desecrated',
  n: 'enchant',
  c: 'crafted',
  p: 'pseudo',
};

const REVERSE_NS = Object.fromEntries(Object.entries(NS_MAP).map(([k, v]) => [v, k]));

const EE2_CATEGORY_TO_TRADE = {
  Bow: 'weapon.bow',
  Crossbow: 'weapon.crossbow',
  Wand: 'weapon.wand',
  Staff: 'weapon.staff',
  Warstaff: 'weapon.warstaff',
  Sceptre: 'weapon.sceptre',
  Spear: 'weapon.spear',
  Flail: 'weapon.flail',
  Dagger: 'weapon.dagger',
  Talisman: 'weapon.talisman',
  'One Hand Sword': 'weapon.onesword',
  'Two Hand Sword': 'weapon.twosword',
  'One Hand Axe': 'weapon.oneaxe',
  'Two Hand Axe': 'weapon.twoaxe',
  'One Hand Mace': 'weapon.onemace',
  'Two Hand Mace': 'weapon.twomace',
  Focus: 'armour.focus',
  Boots: 'armour.boots',
  'Body Armour': 'armour.chest',
  Helmet: 'armour.helmet',
  Gloves: 'armour.gloves',
  Buckler: 'armour.buckler',
  Shield: 'armour.shield',
  CrestShield: 'armour.shield',
  Targe: 'armour.shield',
  Quiver: 'armour.quiver',
  Ring: 'accessory.ring',
  Amulet: 'accessory.amulet',
  Belt: 'accessory.belt',
  Jewel: 'jewel',
  Flask: 'flask',
  Charm: 'flask.charm',
  Map: 'map.waystone',
  TowerAugment: 'map.tablet',
  Relic: 'sanctum.relic',
  ExpeditionLogbook: 'logbook',
};

const CLASS_TO_CATEGORY = {
  'Bows': 'weapon.bow',
  'Crossbows': 'weapon.crossbow',
  'Wands': 'weapon.wand',
  'Staves': 'weapon.staff',
  'Quarterstaves': 'weapon.warstaff',
  'Sceptres': 'weapon.sceptre',
  'Spears': 'weapon.spear',
  'Flails': 'weapon.flail',
  'Daggers': 'weapon.dagger',
  'Talismans': 'weapon.talisman',
  'One Hand Swords': 'weapon.onesword',
  'Two Hand Swords': 'weapon.twosword',
  'One Hand Axes': 'weapon.oneaxe',
  'Two Hand Axes': 'weapon.twoaxe',
  'One Hand Maces': 'weapon.onemace',
  'Two Hand Maces': 'weapon.twomace',
  'Claws': 'weapon.claw',
  'Foci': 'armour.focus',
  'Boots': 'armour.boots',
  'Body Armours': 'armour.chest',
  'Helmets': 'armour.helmet',
  'Gloves': 'armour.gloves',
  'Bucklers': 'armour.buckler',
  'Shields': 'armour.shield',
  'Quivers': 'armour.quiver',
  'Rings': 'accessory.ring',
  'Amulets': 'accessory.amulet',
  'Belts': 'accessory.belt',
  'Jewels': 'jewel',
  'Life Flasks': 'flask.life',
  'Mana Flasks': 'flask.mana',
  'Charms': 'flask.charm',
  'Waystones': 'map.waystone',
  'Tablets': 'map.tablet',
  'Relics': 'sanctum.relic',
  'Logbooks': 'logbook',
};

function readNdjson(filePath) {
  return fs
    .readFileSync(filePath, 'utf8')
    .split(/\r?\n/)
    .filter((line) => line.trim().length > 0)
    .map((line) => JSON.parse(line));
}

function normalizeMatcherString(str) {
  return String(str || '').replace(/\s+/g, ' ').trim();
}

function flattenRawStats(rawStats) {
  const flat = [];
  for (const s of rawStats) {
    if (s.ref) {
      const isLocal = Boolean(s.id && /^local_/.test(s.id));
      flat.push({ ...s, _scope: isLocal ? 'L' : '' });
      continue;
    }
    if (Array.isArray(s.stats) && s.resolve) {
      const tests = Array.isArray(s.resolve.test) ? s.resolve.test : [];
      for (let i = 0; i < s.stats.length; i++) {
        const sub = s.stats[i];
        if (!sub || !sub.ref) continue;
        // Skip sanctum-only duplicates
        const tradeKeys = Object.keys(sub.trade?.ids || {});
        if (tradeKeys.length === 1 && tradeKeys[0] === 'sanctum') continue;
        if (tradeKeys.length === 1 && tradeKeys[0] === 'skill') continue;

        const testVal = tests[i];
        let scope = '';
        if (sub.id && /^local_/.test(sub.id)) {
          scope = 'L';
        } else if (testVal === 'ARMOUR') {
          scope = 'A';
        } else if (testVal === 'WEAPON') {
          scope = 'W';
        } else if (testVal && typeof testVal === 'object' && testVal.rune) {
          scope = 'L';
        } else if (testVal === null) {
          scope = 'G';
        }
        flat.push({ ...sub, _scope: scope });
      }
    }
  }
  return flat;
}

function buildStats(rawStats) {
  const out = [];
  const pseudos = {};
  const flatStats = flattenRawStats(rawStats);

  for (const s of flatStats) {
    const tradeIds = s.trade?.ids || {};
    const nsChars = [];
    let hash = null;
    let pseudoId = null;

    for (const [ns, arr] of Object.entries(tradeIds)) {
      if (!Array.isArray(arr) || arr.length === 0) continue;
      if (ns === 'pseudo') {
        pseudoId = arr[0];
        nsChars.push('p');
        pseudos[pseudoId] = normalizeMatcherString(s.ref);
        continue;
      }
      const code = REVERSE_NS[ns];
      if (!code) continue;
      nsChars.push(code);
      if (!hash) {
        const firstId = arr[0];
        const dotIdx = firstId.indexOf('.');
        hash = dotIdx >= 0 ? firstId.slice(dotIdx + 1) : firstId;
      }
    }

    if (nsChars.length === 0) continue;

    // Preserve pseudo entries directly in `pseudos` map; still include in stats only if they also have non-pseudo IDs
    const isPseudoOnly = nsChars.length === 1 && nsChars[0] === 'p';
    if (isPseudoOnly) continue;

    const ref = normalizeMatcherString(s.ref);
    const better = s.better === -1 ? -1 : s.better === 0 ? 0 : 1;

    const matchers = [];
    const seen = new Set();
    for (const m of s.matchers || []) {
      const mStr = normalizeMatcherString(m.string);
      if (!mStr) continue;
      const hasVal = m.value !== undefined && m.value !== null;
      const isNeg = Boolean(m.negate);
      const key = `${mStr}|${hasVal ? m.value : ''}|${isNeg ? 1 : 0}`;
      if (seen.has(key)) continue;
      seen.add(key);

      if (hasVal && isNeg) {
        matchers.push([mStr, m.value, 1]);
      } else if (hasVal) {
        matchers.push([mStr, m.value]);
      } else if (isNeg) {
        matchers.push([mStr, null, 1]);
      } else if (mStr !== ref) {
        matchers.push(mStr);
      }
    }

    // Tuple: [ref, hash, nsFlags, better, pseudoIdOr0, matchersOr0, scopeOrOmitted]
    // scope: '' (unspecified), 'L' (local), 'A' (local on armour), 'W' (local on weapon), 'G' (global)
    const entry = [ref, hash, nsChars.join(''), better];
    const hasScope = Boolean(s._scope);
    if (pseudoId || matchers.length > 0 || hasScope) {
      entry.push(pseudoId || 0);
    }
    if (matchers.length > 0 || hasScope) {
      entry.push(matchers.length > 0 ? matchers : 0);
    }
    if (hasScope) {
      entry.push(s._scope);
    }
    out.push(entry);
  }

  return { stats: out, pseudos };
}

function buildBaseTypes(rawItems) {
  const baseTypes = {};
  for (const item of rawItems) {
    if (item.namespace !== 'ITEM') continue;
    const cat = item.craftable?.category;
    if (!cat) continue;
    const tradeCat = EE2_CATEGORY_TO_TRADE[cat];
    if (!tradeCat) continue;
    const name = normalizeMatcherString(item.name || item.refName);
    if (!name) continue;
    // Distinguish Tower Shield bases per PoE 2 Trade categories
    if (cat === 'Shield' && /tower shield/i.test(name)) {
      baseTypes[name] = 'armour.towershield';
    } else {
      baseTypes[name] = tradeCat;
    }
  }
  return baseTypes;
}

const rawStats = readNdjson(statsPath);
const rawItems = readNdjson(itemsPath);

const { stats, pseudos } = buildStats(rawStats);
const baseTypes = buildBaseTypes(rawItems);

const bundle = {
  version: 1,
  source: 'Kvan7/Exiled-Exchange-2',
  nsMap: NS_MAP,
  pseudos,
  classToCategory: CLASS_TO_CATEGORY,
  baseTypes,
  stats,
};

fs.mkdirSync(path.dirname(outFile), { recursive: true });
const json = JSON.stringify(bundle);
fs.writeFileSync(outFile, json, 'utf8');

const sizeKb = (Buffer.byteLength(json, 'utf8') / 1024).toFixed(1);
console.log(
  `Built ${outFile}: ${stats.length} stats, ${Object.keys(pseudos).length} pseudos, ${Object.keys(baseTypes).length} baseTypes (${sizeKb} KB)`
);
