/**
 * Path of Building 2 (PoB2) client-side decoder & normalizer.
 * Works in both browsers (DOMParser) and Node.js 22 (regex XML fallback).
 * Zero external dependencies.
 */

import { parseItemText } from './item-parser.js';

export const CANONICAL_SLOTS = [
  { key: 'Weapon 1', labelDe: 'Waffe 1', itemClass: 'Staves' },
  { key: 'Weapon 2', labelDe: 'Offhand / Set 2', itemClass: 'Foci' },
  { key: 'Helmet', labelDe: 'Helm', itemClass: 'Helmets' },
  { key: 'Body Armour', labelDe: 'Brustrüstung', itemClass: 'Body Armours' },
  { key: 'Gloves', labelDe: 'Armschützer', itemClass: 'Gloves' },
  { key: 'Boots', labelDe: 'Stiefel', itemClass: 'Boots' },
  { key: 'Amulet', labelDe: 'Amulett', itemClass: 'Amulets' },
  { key: 'Ring 1', labelDe: 'Ring 1', itemClass: 'Rings' },
  { key: 'Ring 2', labelDe: 'Ring 2', itemClass: 'Rings' },
  { key: 'Belt', labelDe: 'Gürtel', itemClass: 'Belts' },
];

const SLOT_KEY_MAP = new Map(CANONICAL_SLOTS.map((s) => [s.key.toLowerCase(), s]));

/**
 * Detect whether a pasted string looks like a pobb.in/pastebin URL.
 */
export function isPobShareUrl(text) {
  const trimmed = String(text || '').trim();
  return /^https:\/\/(?:pobb\.in|pastebin\.com)\/[A-Za-z0-9_-]+/i.test(trimmed);
}

/**
 * Parse a poe.ninja PoE 2 profile or character URL.
 * Supports:
 * - https://poe.ninja/poe2/profile/<account>/<league>/character/<name>
 * - https://poe.ninja/poe2/builds/<league>/character/<account>/<name>
 * - https://poe.ninja/poe2/profile/<account>
 */
export function parsePoeNinjaUrl(rawUrl) {
  const trimmed = String(rawUrl || '').trim();
  const empty = { isPoeNinjaUrl: false, account: null, leagueSlug: null, characterName: null, cleanUrl: null };
  if (!trimmed) return empty;

  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return empty;
  }

  const host = parsed.hostname.toLowerCase();
  if (host !== 'poe.ninja' && host !== 'www.poe.ninja') return empty;

  const segments = parsed.pathname.split('/').filter(Boolean);
  if (segments[0]?.toLowerCase() !== 'poe2') return empty;

  const cleanUrl = `${parsed.origin}${parsed.pathname.replace(/\/+$/, '')}`;
  const safeDecode = (s) => {
    try {
      return decodeURIComponent(s);
    } catch {
      return s;
    }
  };

  // /poe2/profile/<account>/<league>/character/<name>
  if (segments[1]?.toLowerCase() === 'profile' && segments.length >= 6 && segments[4]?.toLowerCase() === 'character') {
    return {
      isPoeNinjaUrl: true,
      account: safeDecode(segments[2]),
      leagueSlug: safeDecode(segments[3]),
      characterName: safeDecode(segments[5]),
      cleanUrl,
    };
  }

  // /poe2/builds/<league>/character/<account>/<name>
  if (segments[1]?.toLowerCase() === 'builds' && segments.length >= 6 && segments[3]?.toLowerCase() === 'character') {
    return {
      isPoeNinjaUrl: true,
      account: safeDecode(segments[4]),
      leagueSlug: safeDecode(segments[2]),
      characterName: safeDecode(segments[5]),
      cleanUrl,
    };
  }

  // /poe2/profile/<account>
  if (segments[1]?.toLowerCase() === 'profile' && segments.length >= 3) {
    return {
      isPoeNinjaUrl: true,
      account: safeDecode(segments[2]),
      leagueSlug: null,
      characterName: null,
      cleanUrl,
    };
  }

  return { isPoeNinjaUrl: true, account: null, leagueSlug: null, characterName: null, cleanUrl };
}

export function isPoeNinjaUrl(text) {
  return parsePoeNinjaUrl(text).isPoeNinjaUrl;
}

/**
 * Detect whether a pasted string is likely a PoB2 export code, XML, or share URL.
 */
export function isLikelyPobCode(text) {
  const trimmed = String(text || '').trim();
  if (!trimmed) return false;
  if (isPobShareUrl(trimmed)) return true;
  if (/^<\?xml|^<PathOfBuilding/i.test(trimmed)) return true;
  // Base64url zlib deflate codes (usually start with eN...)
  const compact = trimmed.replace(/\s+/g, '');
  if (compact.length >= 60 && !compact.includes('Item Class:') && /^[A-Za-z0-9+/_-]+={0,2}$/.test(compact)) {
    return compact.startsWith('eN') || compact.length >= 120;
  }
  return false;
}

function base64UrlToBytes(input) {
  const cleaned = String(input || '').trim().replace(/\s+/g, '');
  let b64 = cleaned.replace(/-/g, '+').replace(/_/g, '/');
  while (b64.length % 4 !== 0) b64 += '=';
  const binStr = atob(b64);
  const bytes = new Uint8Array(binStr.length);
  for (let i = 0; i < binStr.length; i++) {
    bytes[i] = binStr.charCodeAt(i);
  }
  return bytes;
}

async function decompressBytes(bytes, format) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream(format));
  return await new Response(stream).text();
}

/**
 * Decode a PoB2 base64url export code (or return raw XML directly).
 * Supports both zlib-wrapped ('deflate') and raw deflate ('deflate-raw').
 */
export async function decodePobCode(rawCode) {
  const trimmed = String(rawCode || '').trim();
  if (!trimmed) {
    throw new Error('Bitte einen PoB2-Export-Code, pobb.in-Link oder PoB2-XML einfügen.');
  }
  if (/^<\?xml|^<PathOfBuilding/i.test(trimmed)) {
    return trimmed;
  }

  const bytes = base64UrlToBytes(trimmed);
  try {
    return await decompressBytes(bytes, 'deflate');
  } catch {
    try {
      return await decompressBytes(bytes, 'deflate-raw');
    } catch {
      throw new Error('PoB2-Code konnte nicht dekomprimiert werden (ungültiges Format).');
    }
  }
}

function decodeXmlEntities(str) {
  return String(str || '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function parseAttributes(attrString) {
  const attrs = {};
  const re = /([A-Za-z_][\w:-]*)\s*=\s*"([^"]*)"/g;
  let m;
  while ((m = re.exec(attrString || '')) !== null) {
    attrs[m[1]] = decodeXmlEntities(m[2]);
  }
  return attrs;
}

function extractXmlData(xmlText) {
  if (typeof DOMParser !== 'undefined') {
    const doc = new DOMParser().parseFromString(xmlText, 'application/xml');
    if (doc.querySelector('parsererror')) {
      throw new Error('Der Code konnte nicht als gültiges PoB2-XML gelesen werden.');
    }
    const build = doc.querySelector('Build');
    if (!build) {
      throw new Error('Kein <Build>-Bereich im PoB2-Code gefunden.');
    }

    const buildAttrs = {
      level: build.getAttribute('level') || '1',
      className: build.getAttribute('className') || '',
      ascendClassName: build.getAttribute('ascendClassName') || '',
      mainSocketGroup: build.getAttribute('mainSocketGroup') || '1',
    };

    const playerStats = {};
    for (const ps of build.querySelectorAll('PlayerStat')) {
      const stat = ps.getAttribute('stat');
      if (stat) {
        playerStats[stat] = Number(ps.getAttribute('value') || 0);
      }
    }

    const itemsMap = {};
    for (const it of doc.querySelectorAll('Items > Item')) {
      const id = it.getAttribute('id');
      if (id) itemsMap[id] = (it.textContent || '').trim();
    }

    const slots = {};
    // Prefer active ItemSet if present, otherwise query direct ItemSet > Slot
    const itemSets = doc.querySelectorAll('Items > ItemSet');
    const itemsEl = doc.querySelector('Items');
    const activeSetId = itemsEl?.getAttribute('activeItemSet');
    let targetSet = null;
    if (activeSetId) {
      for (const s of itemSets) {
        if (s.getAttribute('id') === activeSetId) {
          targetSet = s;
          break;
        }
      }
    }
    if (!targetSet && itemSets.length > 0) targetSet = itemSets[0];

    const slotNodes = targetSet
      ? targetSet.querySelectorAll('Slot')
      : doc.querySelectorAll('Items > Slot');
    for (const s of slotNodes) {
      const name = s.getAttribute('name');
      const iid = s.getAttribute('itemId');
      if (name && iid && iid !== '0' && itemsMap[iid]) {
        slots[name] = itemsMap[iid];
      }
    }

    const skills = [];
    for (const sk of doc.querySelectorAll('SkillSet > Skill, Skills > Skill')) {
      if (sk.getAttribute('enabled') === 'false') continue;
      for (const g of sk.querySelectorAll('Gem')) {
        if (g.getAttribute('enabled') === 'false') continue;
        const nameSpec = (g.getAttribute('nameSpec') || g.getAttribute('skillId') || '').trim();
        if (nameSpec && !skills.includes(nameSpec)) {
          skills.push(nameSpec);
        }
      }
    }

    return { buildAttrs, playerStats, slots, skills };
  }

  // Regex fallback for Node.js environments without DOMParser
  const buildMatch = xmlText.match(/<Build\b([^>]*)>/i);
  if (!buildMatch) {
    throw new Error('Kein <Build>-Bereich im PoB2-Code gefunden.');
  }
  const buildAttrs = parseAttributes(buildMatch[1]);

  const playerStats = {};
  const psRe = /<PlayerStat\b([^>]*?)\/?>/gi;
  let m;
  while ((m = psRe.exec(xmlText)) !== null) {
    const attrs = parseAttributes(m[1]);
    if (attrs.stat) {
      playerStats[attrs.stat] = Number(attrs.value || 0);
    }
  }

  const itemsMap = {};
  const itemRe = /<Item\b([^>]*)>([\s\S]*?)<\/Item>/gi;
  while ((m = itemRe.exec(xmlText)) !== null) {
    const attrs = parseAttributes(m[1]);
    if (attrs.id) {
      itemsMap[attrs.id] = decodeXmlEntities(m[2]).trim();
    }
  }

  const slots = {};
  const itemsBlockMatch = xmlText.match(/<Items\b([^>]*)>([\s\S]*?)<\/Items>/i);
  const itemsBlock = itemsBlockMatch ? itemsBlockMatch[2] : xmlText;
  const activeSetId = itemsBlockMatch ? parseAttributes(itemsBlockMatch[1]).activeItemSet : null;

  let slotSearchRegion = itemsBlock;
  const itemSetMatches = [...itemsBlock.matchAll(/<ItemSet\b([^>]*)>([\s\S]*?)<\/ItemSet>/gi)];
  if (itemSetMatches.length > 0) {
    const chosen =
      (activeSetId && itemSetMatches.find((s) => parseAttributes(s[1]).id === activeSetId)) ||
      itemSetMatches[0];
    slotSearchRegion = chosen[2];
  }

  const slotRe = /<Slot\b([^>]*?)\/?>/gi;
  while ((m = slotRe.exec(slotSearchRegion)) !== null) {
    const attrs = parseAttributes(m[1]);
    if (attrs.name && attrs.itemId && attrs.itemId !== '0' && itemsMap[attrs.itemId]) {
      slots[attrs.name] = itemsMap[attrs.itemId];
    }
  }

  const skills = [];
  const skillRe = /<Skill\b([^>]*)>([\s\S]*?)<\/Skill>/gi;
  while ((m = skillRe.exec(xmlText)) !== null) {
    const skAttrs = parseAttributes(m[1]);
    if (skAttrs.enabled === 'false') continue;
    const gemRe = /<Gem\b([^>]*?)\/?>/gi;
    let gm;
    while ((gm = gemRe.exec(m[2])) !== null) {
      const gAttrs = parseAttributes(gm[1]);
      if (gAttrs.enabled === 'false') continue;
      const nameSpec = (gAttrs.nameSpec || gAttrs.skillId || '').trim();
      if (nameSpec && !skills.includes(nameSpec)) {
        skills.push(nameSpec);
      }
    }
  }

  return { buildAttrs, playerStats, slots, skills };
}

function titleCaseRarity(raw) {
  const lower = String(raw || '').trim().toLowerCase();
  if (lower === 'unique') return 'Unique';
  if (lower === 'rare') return 'Rare';
  if (lower === 'magic') return 'Magic';
  return 'Normal';
}

function inferItemClassFromSlot(slotName, baseLine) {
  const lowerBase = String(baseLine || '').toLowerCase();
  if (slotName === 'Weapon 1' || slotName === 'Weapon 2' || slotName === 'Weapon 1 Swap' || slotName === 'Weapon 2 Swap') {
    if (/wand/.test(lowerBase)) return 'Wands';
    if (/sceptre/.test(lowerBase)) return 'Sceptres';
    if (/quarterstaff|warstaff/.test(lowerBase)) return 'Quarterstaves';
    if (/staff/.test(lowerBase)) return 'Staves';
    if (/crossbow/.test(lowerBase)) return 'Crossbows';
    if (/bow/.test(lowerBase)) return 'Bows';
    if (/shield|buckler|targe/.test(lowerBase)) return 'Shields';
    if (/focus|codex|talisman/.test(lowerBase)) return 'Foci';
    if (/quiver/.test(lowerBase)) return 'Quivers';
    if (/spear/.test(lowerBase)) return 'Spears';
    if (/flail/.test(lowerBase)) return 'Flails';
    if (/dagger/.test(lowerBase)) return 'Daggers';
    if (/claw/.test(lowerBase)) return 'Claws';
  }
  const slotInfo = SLOT_KEY_MAP.get(String(slotName || '').toLowerCase());
  return slotInfo?.itemClass || '';
}

function stripPobModLine(line) {
  let out = String(line || '').trim();
  const isCrafted = /\{crafted\}/i.test(out);
  const isFractured = /\{fractured\}/i.test(out);
  const isRune = /\{rune\}/i.test(out);
  const isEnchant = /\{enchant\}/i.test(out);

  // Strip leading PoB metadata tags like {tags:...}, {range:...}, {variant:...}, {custom}, {crafted}
  out = out.replace(/\{[^}]*\}/g, '').replace(/\s+/g, ' ').trim();
  if (!out) return null;

  if (isRune && !/\(rune\)$/i.test(out)) out += ' (rune)';
  else if (isFractured && !/\(fractured\)$/i.test(out)) out += ' (fractured)';
  else if (isCrafted && !/\(crafted\)$/i.test(out)) out += ' (crafted)';
  else if (isEnchant && !/\(enchant\)$/i.test(out)) out += ' (enchant)';
  return out;
}

/**
 * Convert a raw PoB2 XML <Item> text block into PoE 2 Ctrl+C clipboard text
 * so parseItemText() can parse it identically to an in-game copied item.
 */
export function normalizePobItemText(rawPobItem, slotName = '', statBundle = null) {
  const lines = String(rawPobItem || '')
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length === 0) return '';

  let rarity = 'Normal';
  const nameLines = [];
  const propertyLines = [];
  let reqLevel = null;
  let itemLevel = null;
  let sockets = '';
  let quality = null;
  let implicitsCount = 0;
  let modIndex = -1;
  let corrupted = false;
  let mirrored = false;
  const implicitMods = [];
  const explicitMods = [];

  let i = 0;
  if (/^Rarity:\s*/i.test(lines[i])) {
    rarity = titleCaseRarity(lines[i].replace(/^Rarity:\s*/i, ''));
    i += 1;
  }

  // Name / base type lines before first metadata line
  const META_STOP_RE =
    /^(Unique ID:|Item Level:|LevelReq:|Quality:|Sockets:|Implicits:|Armour:|Evasion|Energy Shield:|Block chance:|Spirit:|Physical Damage:|Elemental Damage:|Chaos Damage:|Attacks per Second:|Critical Hit Chance:|Radius:|Crafted:|Prefix:|Suffix:|League:|Variant:|Selected Variant:|Has Alt Variant:|Corrupted|Mirrored|Note:|------)/i;

  while (i < lines.length && !META_STOP_RE.test(lines[i]) && nameLines.length < 2) {
    nameLines.push(lines[i]);
    i += 1;
  }

  let seenImplicits = false;
  for (; i < lines.length; i++) {
    const line = lines[i];
    if (/^(Unique ID:|Crafted:|Prefix:|Suffix:|League:|Variant:|Selected Variant:|Has Alt Variant:|Limited to:|Radius:|Note:)/i.test(line)) {
      continue;
    }
    if (/^-{3,}$/.test(line)) continue;

    if (/^Item Level:\s*/i.test(line)) {
      const m = line.match(/(\d+)/);
      if (m) itemLevel = Number(m[1]);
      continue;
    }
    if (/^LevelReq:\s*/i.test(line)) {
      const m = line.match(/(\d+)/);
      if (m) reqLevel = Number(m[1]);
      continue;
    }
    if (/^Quality:\s*/i.test(line)) {
      const m = line.match(/(\d+)/);
      if (m) quality = Number(m[1]);
      continue;
    }
    if (/^Sockets:\s*/i.test(line)) {
      sockets = line;
      continue;
    }
    if (/^Implicits:\s*/i.test(line)) {
      const m = line.match(/(\d+)/);
      implicitsCount = m ? Number(m[1]) : 0;
      seenImplicits = true;
      modIndex = 0;
      continue;
    }
    if (/^Corrupted$/i.test(line)) {
      corrupted = true;
      continue;
    }
    if (/^Mirrored$/i.test(line)) {
      mirrored = true;
      continue;
    }
    if (
      /^(Armour:|Evasion Rating:|Evasion:|Energy Shield:|Block chance:|Spirit:|Physical Damage:|Elemental Damage:|Chaos Damage:|Attacks per Second:|Critical Hit Chance:)/i.test(
        line,
      )
    ) {
      propertyLines.push(line.replace(/^Evasion:\s*/i, 'Evasion Rating: '));
      continue;
    }

    if (seenImplicits) {
      const cleanedMod = stripPobModLine(line);
      if (!cleanedMod) continue;
      if (modIndex < implicitsCount) {
        if (!/\((?:implicit|enchant|rune)\)$/i.test(cleanedMod)) {
          implicitMods.push(`${cleanedMod} (implicit)`);
        } else {
          implicitMods.push(cleanedMod);
        }
      } else {
        explicitMods.push(cleanedMod);
      }
      modIndex += 1;
    }
  }

  const baseCandidate = nameLines[nameLines.length - 1] || '';
  const itemClass = inferItemClassFromSlot(slotName, baseCandidate);

  const blocks = [];
  const headerBlock = [];
  if (itemClass) headerBlock.push(`Item Class: ${itemClass}`);
  headerBlock.push(`Rarity: ${rarity}`);
  for (const n of nameLines) headerBlock.push(n);
  blocks.push(headerBlock.join('\n'));

  const propBlock = [...propertyLines];
  if (quality !== null && quality > 0) propBlock.push(`Quality: +${quality}%`);
  if (propBlock.length > 0) blocks.push(propBlock.join('\n'));

  if (reqLevel !== null && reqLevel > 0) {
    blocks.push(`Requires: Level ${reqLevel}`);
  }
  if (sockets) blocks.push(sockets);
  if (itemLevel !== null && itemLevel > 0) blocks.push(`Item Level: ${itemLevel}`);
  if (implicitMods.length > 0) blocks.push(implicitMods.join('\n'));
  if (explicitMods.length > 0) blocks.push(explicitMods.join('\n'));

  const flags = [];
  if (corrupted) flags.push('Corrupted');
  if (mirrored) flags.push('Mirrored');
  if (flags.length > 0) blocks.push(flags.join('\n'));

  const text = blocks.join('\n--------\n');
  // Optionally verify parseability with statBundle (unused return kept pure)
  if (statBundle) {
    parseItemText(text, statBundle);
  }
  return text;
}

function buildSlotSummaryLine(parsed) {
  const parts = [];
  if (parsed.requirements?.level) parts.push(`Req ${parsed.requirements.level}`);
  if (parsed.defense?.es > 0) parts.push(`${Math.round(parsed.defense.es)} ES`);
  if (parsed.defense?.armour > 0) parts.push(`${Math.round(parsed.defense.armour)} AR`);
  if (parsed.defense?.evasion > 0) parts.push(`${Math.round(parsed.defense.evasion)} EV`);
  if (parsed.weapon?.totalDps > 0) parts.push(`${Math.round(parsed.weapon.totalDps)} DPS`);

  for (const m of parsed.mods || []) {
    if (parts.length >= 4) break;
    if (/maximum Life$/i.test(m.ref) && m.primaryValue > 0) parts.push(`+${m.primaryValue} Life`);
    else if (/Movement Speed$/i.test(m.ref) && m.primaryValue > 0) parts.push(`+${m.primaryValue}% MS`);
    else if (/to Level of all .*Skills/i.test(m.ref) && m.primaryValue > 0) parts.push(`+${m.primaryValue} Skills`);
    else if (/Fire Resistance$/i.test(m.ref) && m.primaryValue > 0) parts.push(`+${m.primaryValue}% Fire`);
    else if (/Cold Resistance$/i.test(m.ref) && m.primaryValue > 0) parts.push(`+${m.primaryValue}% Cold`);
    else if (/Lightning Resistance$/i.test(m.ref) && m.primaryValue > 0) parts.push(`+${m.primaryValue}% Light`);
    else if (/all Elemental Resistances$/i.test(m.ref) && m.primaryValue > 0) parts.push(`+${m.primaryValue}% AllRes`);
    else if (/Chaos Resistance$/i.test(m.ref) && m.primaryValue > 0) parts.push(`+${m.primaryValue}% Chaos`);
    else if (/to Spirit$/i.test(m.ref) && m.primaryValue > 0) parts.push(`+${m.primaryValue} Spirit`);
    else if (/Spell Damage$/i.test(m.ref) && m.primaryValue > 0) parts.push(`+${m.primaryValue}% Spell`);
    else if (/Cast Speed$/i.test(m.ref) && m.primaryValue > 0) parts.push(`+${m.primaryValue}% Cast`);
  }

  return parts.length > 0 ? parts.slice(0, 4).join(' · ') : 'Keine Kern-Mods erkannt';
}

/**
 * Parse decoded PoB2 XML into a normalized character profile object
 * ready to persist in Supabase `public.character_profiles`.
 */
export function parsePobCharacterXml(xmlText, statBundle = null, metaOverrides = {}) {
  const { buildAttrs, playerStats, slots, skills } = extractXmlData(xmlText);

  const equipment = {};
  for (const slotDef of CANONICAL_SLOTS) {
    const rawPob = slots[slotDef.key];
    if (!rawPob) continue;
    const rawText = normalizePobItemText(rawPob, slotDef.key);
    const parsed = parseItemText(rawText, statBundle);
    equipment[slotDef.key] = {
      slotKey: slotDef.key,
      labelDe: slotDef.labelDe,
      itemName: parsed.name || parsed.baseType || slotDef.labelDe,
      baseType: parsed.baseType || '',
      rarity: parsed.rarity || 'Normal',
      reqLevel: parsed.requirements?.level || null,
      rawText,
      summaryLine: buildSlotSummaryLine(parsed),
    };
  }

  const ninjaInfo = parsePoeNinjaUrl(metaOverrides.poeNinjaUrl);
  const classFallback = [
    buildAttrs.ascendClassName && buildAttrs.ascendClassName !== 'None' ? buildAttrs.ascendClassName : null,
    buildAttrs.className || null,
  ].filter(Boolean).join(' ');
  const resolvedName =
    String(metaOverrides.characterName || '').trim() ||
    ninjaInfo.characterName ||
    String(buildAttrs.characterName || '').trim() ||
    classFallback ||
    'Mein Charakter';

  const levelNum = Math.max(1, Math.min(100, Math.round(Number(buildAttrs.level) || 1)));
  return {
    character_name: resolvedName,
    league: String(metaOverrides.league || 'Conquerors of Wraeclast').trim() || 'Standard',
    class_name: buildAttrs.className || null,
    ascendancy_name: buildAttrs.ascendClassName && buildAttrs.ascendClassName !== 'None'
      ? buildAttrs.ascendClassName
      : null,
    level: levelNum,
    stats: {
      life: Math.round(playerStats.Life || 0),
      es: Math.round(playerStats.EnergyShield || 0),
      mana: Math.round(playerStats.Mana || 0),
      spirit: Math.round(playerStats.Spirit || 0),
      spiritFree: Math.round(playerStats.SpiritUnreserved || 0),
      combinedDps: Math.round(playerStats.CombinedDPS || playerStats.TotalDotDPS || 0),
      res: {
        fire: Math.round(playerStats.FireResist || 0),
        cold: Math.round(playerStats.ColdResist || 0),
        lightning: Math.round(playerStats.LightningResist || 0),
        chaos: Math.round(playerStats.ChaosResist || 0),
      },
    },
    skills: skills.slice(0, 24),
    equipment,
    poe_ninja_url: metaOverrides.poeNinjaUrl || null,
  };
}
