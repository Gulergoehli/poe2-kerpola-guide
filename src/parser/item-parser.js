/**
 * Path of Exile 2 English Ctrl+C clipboard item parser.
 * Zero external dependencies — works in both Node.js 22 and browsers.
 */

const BUILTIN_CLASS_TO_CATEGORY = {
  Bows: 'weapon.bow',
  Crossbows: 'weapon.crossbow',
  Wands: 'weapon.wand',
  Staves: 'weapon.staff',
  Quarterstaves: 'weapon.warstaff',
  Sceptres: 'weapon.sceptre',
  Spears: 'weapon.spear',
  Flails: 'weapon.flail',
  Daggers: 'weapon.dagger',
  Talismans: 'weapon.talisman',
  'One Hand Swords': 'weapon.onesword',
  'Two Hand Swords': 'weapon.twosword',
  'One Hand Axes': 'weapon.oneaxe',
  'Two Hand Axes': 'weapon.twoaxe',
  'One Hand Maces': 'weapon.onemace',
  'Two Hand Maces': 'weapon.twomace',
  Claws: 'weapon.claw',
  Foci: 'armour.focus',
  Boots: 'armour.boots',
  'Body Armours': 'armour.chest',
  Helmets: 'armour.helmet',
  Gloves: 'armour.gloves',
  Bucklers: 'armour.buckler',
  Shields: 'armour.shield',
  Quivers: 'armour.quiver',
  Rings: 'accessory.ring',
  Amulets: 'accessory.amulet',
  Belts: 'accessory.belt',
  Jewels: 'jewel',
  'Life Flasks': 'flask.life',
  'Mana Flasks': 'flask.mana',
  Charms: 'flask.charm',
  Waystones: 'map.waystone',
  Tablets: 'map.tablet',
  Relics: 'sanctum.relic',
  Logbooks: 'logbook',
};

const SECTION_TAG_RE = /\s*\((implicit|rune|enchant|fractured|desecrated|crafted)\)\s*$/i;
const AUGMENTED_RE = /\s*\((?:augmented|unmet|fractured|rune|enchant|desecrated|crafted)\)\s*/gi;

const SECTION_TO_NS_CODE = {
  explicit: 'e',
  implicit: 'i',
  fractured: 'f',
  rune: 'u',
  desecrated: 'd',
  enchant: 'n',
  crafted: 'c',
};

const NS_CODE_TO_NAME = {
  e: 'explicit',
  i: 'implicit',
  f: 'fractured',
  u: 'rune',
  d: 'desecrated',
  n: 'enchant',
  c: 'crafted',
};

const NON_MOD_PREFIXES = [
  'Item Class:',
  'Rarity:',
  'Quality:',
  'Armour:',
  'Evasion Rating:',
  'Energy Shield:',
  'Block chance:',
  'Spirit:',
  'Physical Damage:',
  'Elemental Damage:',
  'Chaos Damage:',
  'Critical Hit Chance:',
  'Attacks per Second:',
  'Weapon Range:',
  'Reload Time:',
  'Requirements:',
  'Level:',
  'Str:',
  'Strength:',
  'Dex:',
  'Dexterity:',
  'Int:',
  'Intelligence:',
  'Sockets:',
  'Item Level:',
  'Waystone Tier:',
  'Area Level:',
  'Note:',
  'Place into',
  'Right click',
  'Hold Ctrl',
];

const FLAG_LINES = new Set([
  'corrupted',
  'mirrored',
  'sanctified',
  'unidentified',
  'fractured item',
  'fractured',
  'split',
]);

// Cache compiled matcher index per statBundle object identity
const bundleIndexCache = new WeakMap();

function round2(n) {
  return Math.round(n * 100) / 100;
}

/**
 * Strip PoE 2 bracket markup like `[Resistances|Resistance]` -> `Resistance` or `[Spell]` -> `Spell`.
 */
export function stripBrackets(line) {
  return String(line || '')
    .replace(/\[([^\]]+)\]/g, (_, inner) => {
      const pipe = inner.indexOf('|');
      return pipe >= 0 ? inner.slice(pipe + 1) : inner;
    })
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Normalize a line or pattern into a skeleton string for fast O(1) lookup:
 * replaces all numeric values (and leading +/-) with `#`.
 */
function toSkeleton(text) {
  return stripBrackets(text)
    .toLowerCase()
    .replace(/[+-]?\d+(?:\.\d+)?/g, '#')
    .replace(/\s+/g, ' ')
    .trim();
}

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildPatternRegex(pattern) {
  const escaped = escapeRegex(stripBrackets(pattern));
  // Replace `#` with a numeric capture group allowing optional leading +/-
  const body = escaped.replace(/#/g, '([+-]?\\d+(?:\\.\\d+)?)');
  return new RegExp(`^${body}$`, 'i');
}

function getMatcherIndex(statBundle) {
  if (!statBundle || !Array.isArray(statBundle.stats)) return null;
  if (bundleIndexCache.has(statBundle)) {
    return bundleIndexCache.get(statBundle);
  }

  const bySkeleton = new Map();

  function addEntry(pattern, meta) {
    const cleanPattern = stripBrackets(pattern);
    if (!cleanPattern) return;
    const skel = cleanPattern.toLowerCase().replace(/[+-]?#/g, '#').replace(/\s+/g, ' ').trim();
    let list = bySkeleton.get(skel);
    if (!list) {
      list = [];
      bySkeleton.set(skel, list);
    }
    list.push({ ...meta, pattern: cleanPattern, regex: null });
  }

  for (const tuple of statBundle.stats) {
    // [ref, hash, nsFlags, better, pseudoIdOr0?, matchersOr0?, scope?]
    const [ref, hash, nsFlags, better, pseudoIdRaw, matchersRaw, scopeRaw] = tuple;
    const pseudoId = pseudoIdRaw && pseudoIdRaw !== 0 ? pseudoIdRaw : null;
    const scope = typeof scopeRaw === 'string' ? scopeRaw : '';
    const baseMeta = { ref, hash, nsFlags: nsFlags || 'e', better: better ?? 1, pseudoId, scope };

    // Always index ref itself
    addEntry(ref, { ...baseMeta, fixedValue: null, negate: false });

    if (Array.isArray(matchersRaw)) {
      for (const m of matchersRaw) {
        if (typeof m === 'string') {
          addEntry(m, { ...baseMeta, fixedValue: null, negate: false });
        } else if (Array.isArray(m)) {
          const [pat, fixedVal, negFlag] = m;
          addEntry(pat, {
            ...baseMeta,
            fixedValue: fixedVal !== undefined && fixedVal !== null ? Number(fixedVal) : null,
            negate: Boolean(negFlag),
          });
        }
      }
    }
  }

  const idx = { bySkeleton };
  bundleIndexCache.set(statBundle, idx);
  return idx;
}

function resolveScopeScore(candidate, tradeCategory) {
  const isWeapon = tradeCategory?.startsWith('weapon.');
  const isArmour = tradeCategory?.startsWith('armour.');
  const scope = candidate.scope || '';

  if (scope === 'W' && isWeapon) return 10;
  if (scope === 'A' && isArmour) return 10;
  if (scope === 'L' && (isWeapon || isArmour)) return 8;
  if (scope === 'G' && !isWeapon && !isArmour) return 10;
  if (scope === 'G' && (isWeapon || isArmour)) return 1;
  if (!scope) return 5;
  return 0;
}

function isLocalCandidate(candidate, tradeCategory) {
  const isWeapon = tradeCategory?.startsWith('weapon.');
  const isArmour = tradeCategory?.startsWith('armour.');
  if (candidate.scope === 'W' && isWeapon) return true;
  if (candidate.scope === 'A' && isArmour) return true;
  if (candidate.scope === 'L' && (isWeapon || isArmour)) return true;

  // Heuristic fallback for stats not inside resolve groups
  if (isWeapon) {
    if (/^#% increased Physical Damage$/i.test(candidate.ref)) return true;
    if (/^Adds # to # Physical Damage$/i.test(candidate.ref)) return true;
    if (/^#% increased Attack Speed$/i.test(candidate.ref) && candidate.scope !== 'G') return true;
    if (/^#% to Critical Hit Chance$/i.test(candidate.ref)) return true;
  }
  if (isArmour) {
    if (/^# to maximum Energy Shield$/i.test(candidate.ref) && candidate.scope !== 'G') return true;
    if (/^# to Armour$/i.test(candidate.ref) && candidate.scope !== 'G') return true;
    if (/^# to Evasion Rating$/i.test(candidate.ref) && candidate.scope !== 'G') return true;
    if (/^#% increased (Armour|Evasion Rating|Energy Shield|Armour and Evasion|Armour and Energy Shield|Evasion and Energy Shield)$/i.test(candidate.ref)) {
      return candidate.scope !== 'G';
    }
  }
  return false;
}

function matchStatLine(cleanedLine, section, tradeCategory, index) {
  if (!index) return null;

  // Normalize leading `+` for lookup
  const noLeadingPlus = cleanedLine.replace(/^\+/, '');
  const skel = toSkeleton(noLeadingPlus);
  const candidates = index.bySkeleton.get(skel) || index.bySkeleton.get(toSkeleton(cleanedLine));
  if (!candidates || candidates.length === 0) return null;

  const nsCode = SECTION_TO_NS_CODE[section] || 'e';

  // Pick best candidate matching namespace and item scope
  let best = null;
  let bestScore = -1;
  let bestValues = [];

  for (const cand of candidates) {
    if (!cand.regex) {
      cand.regex = buildPatternRegex(cand.pattern);
    }
    const m = noLeadingPlus.match(cand.regex) || cleanedLine.match(cand.regex);
    if (!m) continue;

    let score = resolveScopeScore(cand, tradeCategory);
    if (cand.nsFlags.includes(nsCode)) score += 20;
    else if (cand.nsFlags.includes('e')) score += 5;
    if (!cand.negate) score += 2;
    if (cand.fixedValue === null) score += 1;

    if (score > bestScore) {
      bestScore = score;
      best = cand;
      bestValues = m.slice(1).map((v) => Number(v));
    }
  }

  if (!best) return null;

  let values = bestValues;
  if (best.fixedValue !== null && values.length === 0) {
    values = [best.fixedValue];
  } else if (best.negate && values.length > 0) {
    values = values.map((v) => -Math.abs(v));
  }

  // Choose statId matching the line's section if available, else first supported namespace
  let chosenNs = NS_CODE_TO_NAME[nsCode];
  if (!best.nsFlags.includes(nsCode)) {
    const fallbackCode = best.nsFlags.includes('e') ? 'e' : best.nsFlags[0];
    chosenNs = NS_CODE_TO_NAME[fallbackCode] || 'explicit';
  }
  const statId = best.hash ? `${chosenNs}.${best.hash}` : null;

  // Compute primaryValue (average for ranges like Adds X to Y damage)
  let primaryValue = null;
  if (values.length === 1) {
    primaryValue = values[0];
  } else if (values.length >= 2) {
    primaryValue = round2((values[0] + values[1]) / 2);
  }

  return {
    statId,
    pseudoId: best.pseudoId || null,
    ref: best.ref,
    values,
    primaryValue,
    isLocal: isLocalCandidate(best, tradeCategory),
  };
}

function parseDamageRange(valueText) {
  const m = valueText.match(/(\d+(?:\.\d+)?)\s*-\s*(\d+(?:\.\d+)?)/);
  if (!m) return null;
  return [Number(m[1]), Number(m[2])];
}

function parseElementalDamageLine(valueText) {
  let eleMin = 0;
  let eleMax = 0;
  const regex = /(\d+(?:\.\d+)?)\s*-\s*(\d+(?:\.\d+)?)/g;
  let m;
  while ((m = regex.exec(valueText)) !== null) {
    eleMin += Number(m[1]);
    eleMax += Number(m[2]);
  }
  return { eleMin, eleMax };
}

/**
 * Parse raw English PoE 2 Ctrl+C clipboard text into a structured item object.
 *
 * @param {string} rawText
 * @param {object} statBundle - Bundle loaded from data/poe2-trade-stats.json
 * @returns {object} Parsed item object
 */
export function parseItemText(rawText, statBundle = null) {
  const text = String(rawText || '').replace(/\r\n/g, '\n').trim();
  const blocks = text
    .split(/\n-{4,}\n/)
    .map((b) =>
      b
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l.length > 0)
    )
    .filter((b) => b.length > 0);

  let itemClass = '';
  let rarity = 'Normal';
  let name = '';
  let baseType = '';
  let itemLevel = null;
  let quality = 0;

  const requirements = { level: null, str: null, dex: null, int: null };
  const weaponRaw = {
    physMin: 0,
    physMax: 0,
    eleMin: 0,
    eleMax: 0,
    chaosMin: 0,
    chaosMax: 0,
    aps: null,
    crit: null,
    hasAny: false,
  };
  const defenseRaw = {
    armour: 0,
    evasion: 0,
    es: 0,
    block: 0,
    spirit: 0,
    hasAny: false,
  };
  const sockets = { runeSockets: 0, filledRunes: 0 };
  const flags = {
    corrupted: false,
    mirrored: false,
    sanctified: false,
    unidentified: false,
    fractured: false,
  };

  // --- Parse header block (block 0) ---
  const headerLines = blocks[0] || [];
  const nameLines = [];
  for (const line of headerLines) {
    if (line.startsWith('Item Class:')) {
      itemClass = line.slice('Item Class:'.length).trim();
    } else if (line.startsWith('Rarity:')) {
      rarity = line.slice('Rarity:'.length).trim();
    } else {
      nameLines.push(line);
    }
  }

  if (nameLines.length >= 2) {
    name = nameLines[0];
    baseType = nameLines[1];
  } else if (nameLines.length === 1) {
    baseType = nameLines[0].replace(/^Superior\s+/i, '').trim();
    name = rarity === 'Unique' ? baseType : '';
  }

  const cleanBaseType = baseType.replace(/^Superior\s+/i, '').trim();
  let resolvedBaseType = cleanBaseType;
  let tradeCategory = statBundle?.baseTypes?.[cleanBaseType] || null;

  if (!tradeCategory && nameLines.length === 1 && statBundle?.baseTypes && cleanBaseType) {
    const lowerBase = cleanBaseType.toLowerCase();
    let bestMatch = null;
    for (const candidateBase of Object.keys(statBundle.baseTypes)) {
      if (candidateBase.length < 4) continue;
      if (bestMatch && candidateBase.length <= bestMatch.length) continue;
      const lowerCand = candidateBase.toLowerCase();
      const idx = lowerBase.indexOf(lowerCand);
      if (idx === -1) continue;
      const beforeOk = idx === 0 || !/[a-z0-9]/i.test(lowerBase[idx - 1]);
      const afterIdx = idx + lowerCand.length;
      const afterOk = afterIdx === lowerBase.length || !/[a-z0-9]/i.test(lowerBase[afterIdx]);
      if (beforeOk && afterOk) {
        bestMatch = candidateBase;
      }
    }
    if (bestMatch) {
      resolvedBaseType = bestMatch;
      tradeCategory = statBundle.baseTypes[bestMatch];
    }
  }

  if (!tradeCategory) {
    tradeCategory =
      statBundle?.classToCategory?.[itemClass] ||
      BUILTIN_CLASS_TO_CATEGORY[itemClass] ||
      'unknown';
  }

  const index = getMatcherIndex(statBundle);
  const rawModLines = [];

  // --- Parse remaining blocks ---
  for (let bi = 1; bi < blocks.length; bi++) {
    const block = blocks[bi];
    const isRequirementsBlock = block[0] === 'Requirements:' || block.some((l) => l === 'Requirements:');
    if (isRequirementsBlock) {
      for (const line of block) {
        const clean = line.replace(AUGMENTED_RE, '').trim();
        const lvl = clean.match(/^Level:\s*(\d+)/i);
        if (lvl) requirements.level = Number(lvl[1]);
        const str = clean.match(/^(?:Str|Strength):\s*(\d+)/i);
        if (str) requirements.str = Number(str[1]);
        const dex = clean.match(/^(?:Dex|Dexterity):\s*(\d+)/i);
        if (dex) requirements.dex = Number(dex[1]);
        const intel = clean.match(/^(?:Int|Intelligence):\s*(\d+)/i);
        if (intel) requirements.int = Number(intel[1]);
      }
      continue;
    }

    // Handle single-line PoE 2 format: "Requires: Level 42, 40 Dex, 40 Int"
    const singleReqLine = block.find((l) => /^Requires:\s*/i.test(l));
    if (singleReqLine) {
      const cleanReq = singleReqLine.replace(AUGMENTED_RE, '');
      const lvl = cleanReq.match(/Level\s+(\d+)/i);
      if (lvl) requirements.level = Number(lvl[1]);
      const str = cleanReq.match(/(\d+)\s*(?:Str|Strength)\b/i);
      if (str) requirements.str = Number(str[1]);
      const dex = cleanReq.match(/(\d+)\s*(?:Dex|Dexterity)\b/i);
      if (dex) requirements.dex = Number(dex[1]);
      const intel = cleanReq.match(/(\d+)\s*(?:Int|Intelligence)\b/i);
      if (intel) requirements.int = Number(intel[1]);
      if (block.length === 1) continue;
    }

    // Check if this is a flavour text block (Unique items put flavour text after mods)
    if (
      rarity === 'Unique' &&
      bi === blocks.length - 1 &&
      !block.some((l) => /\d|\(|^Corrupted$|^Mirrored$|^Sanctified$/i.test(l))
    ) {
      continue;
    }

    for (const line of block) {
      const lower = line.toLowerCase();
      if (FLAG_LINES.has(lower)) {
        if (lower === 'corrupted') flags.corrupted = true;
        if (lower === 'mirrored') flags.mirrored = true;
        if (lower === 'sanctified') flags.sanctified = true;
        if (lower === 'unidentified') flags.unidentified = true;
        if (lower.includes('fractured')) flags.fractured = true;
        continue;
      }

      if (line.startsWith('Item Level:')) {
        const m = line.match(/Item Level:\s*(\d+)/i);
        if (m) itemLevel = Number(m[1]);
        continue;
      }

      if (line.startsWith('Quality:')) {
        const m = line.match(/Quality:\s*\+?(\d+)%/i);
        if (m) quality = Number(m[1]);
        continue;
      }

      if (line.startsWith('Sockets:')) {
        const socketStr = line.slice('Sockets:'.length).trim();
        const tokens = socketStr.split(/\s+/).filter(Boolean);
        sockets.runeSockets += tokens.filter((t) => /^[SRGBWA]$/i.test(t)).length;
        continue;
      }

      if (line.startsWith('Physical Damage:')) {
        const rng = parseDamageRange(line);
        if (rng) {
          weaponRaw.physMin = rng[0];
          weaponRaw.physMax = rng[1];
          weaponRaw.hasAny = true;
        }
        continue;
      }

      if (line.startsWith('Elemental Damage:')) {
        const { eleMin, eleMax } = parseElementalDamageLine(line);
        if (eleMax > 0) {
          weaponRaw.eleMin += eleMin;
          weaponRaw.eleMax += eleMax;
          weaponRaw.hasAny = true;
        }
        continue;
      }

      if (line.startsWith('Chaos Damage:')) {
        const rng = parseDamageRange(line);
        if (rng) {
          weaponRaw.chaosMin = rng[0];
          weaponRaw.chaosMax = rng[1];
          weaponRaw.hasAny = true;
        }
        continue;
      }

      if (line.startsWith('Attacks per Second:')) {
        const m = line.match(/Attacks per Second:\s*(\d+(?:\.\d+)?)/i);
        if (m) {
          weaponRaw.aps = Number(m[1]);
          weaponRaw.hasAny = true;
        }
        continue;
      }

      if (line.startsWith('Critical Hit Chance:')) {
        const m = line.match(/Critical Hit Chance:\s*(\d+(?:\.\d+)?)%/i);
        if (m) {
          weaponRaw.crit = Number(m[1]);
          weaponRaw.hasAny = true;
        }
        continue;
      }

      if (line.startsWith('Armour:')) {
        const m = line.match(/Armour:\s*(\d+)/i);
        if (m) {
          defenseRaw.armour = Number(m[1]);
          defenseRaw.hasAny = true;
        }
        continue;
      }

      if (line.startsWith('Evasion Rating:')) {
        const m = line.match(/Evasion Rating:\s*(\d+)/i);
        if (m) {
          defenseRaw.evasion = Number(m[1]);
          defenseRaw.hasAny = true;
        }
        continue;
      }

      if (line.startsWith('Energy Shield:')) {
        const m = line.match(/Energy Shield:\s*(\d+)/i);
        if (m) {
          defenseRaw.es = Number(m[1]);
          defenseRaw.hasAny = true;
        }
        continue;
      }

      if (line.startsWith('Block chance:')) {
        const m = line.match(/Block chance:\s*(\d+(?:\.\d+)?)%/i);
        if (m) {
          defenseRaw.block = Number(m[1]);
          defenseRaw.hasAny = true;
        }
        continue;
      }

      if (line.startsWith('Spirit:')) {
        const m = line.match(/Spirit:\s*(\d+)/i);
        if (m) {
          defenseRaw.spirit = Number(m[1]);
          defenseRaw.hasAny = true;
        }
        continue;
      }

      // Skip known non-mod metadata / property lines
      if (NON_MOD_PREFIXES.some((p) => line.startsWith(p))) {
        continue;
      }

      // Parse mod section tag
      let section = 'explicit';
      let body = line;
      const tagMatch = line.match(SECTION_TAG_RE);
      if (tagMatch) {
        section = tagMatch[1].toLowerCase();
        body = line.slice(0, tagMatch.index).trim();
        if (section === 'fractured') flags.fractured = true;
        if (section === 'rune') sockets.filledRunes += 1;
      }

      // Also skip pure descriptor lines (like "Grants Skill: ...") when they have no numeric stat
      const cleanedBody = stripBrackets(body);
      if (!cleanedBody) continue;

      rawModLines.push({ rawLine: line, cleanedLine: cleanedBody, section });
    }
  }

  // Build final weapon object
  let weapon = null;
  if (weaponRaw.hasAny || tradeCategory.startsWith('weapon.')) {
    const aps = weaponRaw.aps || 0;
    const pdps = aps > 0 && weaponRaw.physMax > 0 ? round2(((weaponRaw.physMin + weaponRaw.physMax) / 2) * aps) : 0;
    const edps = aps > 0 && weaponRaw.eleMax > 0 ? round2(((weaponRaw.eleMin + weaponRaw.eleMax) / 2) * aps) : 0;
    const chaosDps =
      aps > 0 && weaponRaw.chaosMax > 0 ? round2(((weaponRaw.chaosMin + weaponRaw.chaosMax) / 2) * aps) : 0;
    const totalDps = round2(pdps + edps + chaosDps);

    weapon = {
      pdps,
      edps,
      chaosDps,
      totalDps,
      aps: weaponRaw.aps || 0,
      crit: weaponRaw.crit || 0,
      physMin: weaponRaw.physMin,
      physMax: weaponRaw.physMax,
      eleMin: weaponRaw.eleMin,
      eleMax: weaponRaw.eleMax,
    };
  }

  // Build final defense object
  const defense = defenseRaw.hasAny
    ? {
        armour: defenseRaw.armour,
        evasion: defenseRaw.evasion,
        es: defenseRaw.es,
        block: defenseRaw.block,
        spirit: defenseRaw.spirit,
      }
    : null;

  // Match all mod lines against stat bundle
  const mods = rawModLines.map((m, i) => {
    const matched = matchStatLine(m.cleanedLine, m.section, tradeCategory, index);
    if (matched) {
      return {
        index: i,
        rawLine: m.rawLine,
        section: m.section,
        statId: matched.statId,
        pseudoId: matched.pseudoId,
        ref: matched.ref,
        values: matched.values,
        primaryValue: matched.primaryValue,
        isLocal: matched.isLocal,
      };
    }

    // Fallback numeric extraction if stat wasn't in bundle (e.g., custom/skill line)
    const nums = [...m.cleanedLine.matchAll(/[+-]?(\d+(?:\.\d+)?)/g)].map((x) => Number(x[1]));
    const primaryValue = nums.length === 1 ? nums[0] : nums.length >= 2 ? round2((nums[0] + nums[1]) / 2) : null;

    return {
      index: i,
      rawLine: m.rawLine,
      section: m.section,
      statId: null,
      pseudoId: null,
      ref: m.cleanedLine,
      values: nums,
      primaryValue,
      isLocal: false,
    };
  });

  return {
    rawText: text,
    rarity,
    itemClass,
    tradeCategory,
    name: name || null,
    baseType: resolvedBaseType,
    itemLevel,
    quality,
    requirements,
    weapon,
    defense,
    sockets,
    flags,
    mods,
  };
}
