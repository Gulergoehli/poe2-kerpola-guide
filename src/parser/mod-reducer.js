/**
 * Path of Exile 2 item mod reducer & heuristic scorer.
 * Converts parsed items into prioritized trade filter chips for both:
 *  - 'pricecheck' mode (what is my item worth?)
 *  - 'upgrade' mode (find a better item for my slot within budget)
 */

const CASTER_WEAPONS = new Set(['weapon.staff', 'weapon.wand', 'weapon.sceptre']);
const MARTIAL_WEAPONS = new Set([
  'weapon.bow',
  'weapon.crossbow',
  'weapon.warstaff',
  'weapon.spear',
  'weapon.flail',
  'weapon.dagger',
  'weapon.talisman',
  'weapon.onesword',
  'weapon.twosword',
  'weapon.oneaxe',
  'weapon.twoaxe',
  'weapon.onemace',
  'weapon.twomace',
  'weapon.claw',
]);

const PSEUDO_ELE_RES_ID = 'pseudo.pseudo_total_elemental_resistance';

function isLevelOfSkillsRef(ref) {
  return /to Level of all .*Skills/i.test(ref || '');
}

function isNoiseMod(mod, tradeCategory, pdpsActive) {
  const ref = String(mod.ref || '');
  const val = Number(mod.primaryValue ?? 0);

  if (mod.section === 'rune') {
    return { noise: true, reasonTag: 'rune_socketed' };
  }

  if (/Light Radius/i.test(ref)) {
    return { noise: true, reasonTag: 'noise_light_radius' };
  }
  if (/Thorns|Reflects .* damage to Melee/i.test(ref)) {
    return { noise: true, reasonTag: 'noise_thorns' };
  }
  if (/Stun Threshold/i.test(ref)) {
    return { noise: true, reasonTag: 'noise_stun_threshold' };
  }
  if (/Regenerate .* Life per second/i.test(ref) && val < 8) {
    return { noise: true, reasonTag: 'noise_low_regen' };
  }
  if (/# to (Strength|Dexterity|Intelligence|all Attributes)/i.test(ref) && val < 15) {
    return { noise: true, reasonTag: 'noise_low_attr' };
  }
  if (CASTER_WEAPONS.has(tradeCategory) && /Accuracy Rating/i.test(ref)) {
    return { noise: true, reasonTag: 'noise_accuracy_caster' };
  }
  if (pdpsActive && MARTIAL_WEAPONS.has(tradeCategory)) {
    if (
      /^#% increased Physical Damage$/i.test(ref) ||
      /^Adds # to # Physical Damage$/i.test(ref)
    ) {
      return { noise: true, reasonTag: 'covered_by_pdps' };
    }
    if (/^#% increased Attack Speed$/i.test(ref) && mod.isLocal) {
      return { noise: true, reasonTag: 'covered_by_pdps' };
    }
  }
  if (/^#% increased Physical Damage$/i.test(ref) && CASTER_WEAPONS.has(tradeCategory)) {
    return { noise: true, reasonTag: 'noise_phys_on_caster' };
  }
  if (/^Grants Skill:/i.test(ref) && !mod.statId) {
    return { noise: true, reasonTag: 'implicit_skill' };
  }
  return { noise: false, reasonTag: null };
}

function classifyEleRes(ref) {
  if (/^#% to all Elemental Resistances$/i.test(ref)) return 'all';
  if (/^#% to Fire Resistance$/i.test(ref)) return 'fire';
  if (/^#% to Cold Resistance$/i.test(ref)) return 'cold';
  if (/^#% to Lightning Resistance$/i.test(ref)) return 'lightning';
  return null;
}

function scoreMod(mod, tradeCategory) {
  const ref = String(mod.ref || '');
  const val = Number(mod.primaryValue ?? 0);

  if (isLevelOfSkillsRef(ref)) {
    const bonus = Math.max(0, val) * 18;
    return { score: 85 + bonus, tierHint: val >= 4 ? 'T1' : val >= 3 ? 'T2' : 'T3', reasonTag: 'skill_levels' };
  }
  if (/^#% increased Movement Speed$/i.test(ref)) {
    const bonus = Math.min(35, val) * 1.1;
    const isBoots = tradeCategory === 'armour.boots';
    return {
      score: (isBoots ? 78 : 55) + bonus,
      tierHint: val >= 30 ? 'T1' : val >= 25 ? 'T2' : val >= 20 ? 'T3' : 'low',
      reasonTag: 'movement_speed',
    };
  }
  if (/^# to Spirit$/i.test(ref)) {
    return {
      score: 70 + Math.min(60, val) * 0.6,
      tierHint: val >= 45 ? 'T1' : val >= 30 ? 'T2' : 'T3',
      reasonTag: 'spirit',
    };
  }
  if (/^#% increased (Spell|Chaos|Elemental|Fire|Cold|Lightning) Damage$/i.test(ref)) {
    return {
      score: 52 + Math.min(120, val) * 0.3,
      tierHint: val >= 80 ? 'T1' : val >= 55 ? 'T2' : 'T3',
      reasonTag: 'damage_scaling',
    };
  }
  if (/^#% increased Cast Speed$/i.test(ref)) {
    return {
      score: 58 + Math.min(40, val) * 0.7,
      tierHint: val >= 25 ? 'T1' : val >= 18 ? 'T2' : 'T3',
      reasonTag: 'cast_speed',
    };
  }
  if (/^#% increased Attack Speed$/i.test(ref)) {
    return {
      score: 50 + Math.min(35, val) * 0.7,
      tierHint: val >= 22 ? 'T1' : val >= 15 ? 'T2' : 'T3',
      reasonTag: 'attack_speed',
    };
  }
  if (/Critical (Hit Chance|Damage Bonus|Strike)/i.test(ref)) {
    return {
      score: 48 + Math.min(60, val) * 0.4,
      tierHint: val >= 40 ? 'T1' : val >= 25 ? 'T2' : 'T3',
      reasonTag: 'crit',
    };
  }
  if (/^# to maximum Life$/i.test(ref)) {
    return {
      score: 45 + Math.min(140, val) * 0.25,
      tierHint: val >= 100 ? 'T1' : val >= 70 ? 'T2' : 'T3',
      reasonTag: 'life',
    };
  }
  if (/^# to maximum Energy Shield$/i.test(ref)) {
    return {
      score: 42 + Math.min(120, val) * 0.25,
      tierHint: val >= 80 ? 'T1' : val >= 50 ? 'T2' : 'T3',
      reasonTag: 'energy_shield',
    };
  }
  if (/^#% increased Energy Shield$/i.test(ref)) {
    return {
      score: 40 + Math.min(100, val) * 0.25,
      tierHint: val >= 75 ? 'T1' : val >= 50 ? 'T2' : 'T3',
      reasonTag: 'energy_shield_pct',
    };
  }
  if (/^#% to Chaos Resistance$/i.test(ref)) {
    return {
      score: 54 + Math.min(40, val) * 0.6,
      tierHint: val >= 27 ? 'T1' : val >= 18 ? 'T2' : 'T3',
      reasonTag: 'chaos_res',
    };
  }
  if (classifyEleRes(ref)) {
    return {
      score: 36 + Math.min(45, val) * 0.4,
      tierHint: val >= 35 ? 'T1' : val >= 25 ? 'T2' : 'T3',
      reasonTag: 'elemental_res',
    };
  }
  if (/^# to (Strength|Dexterity|Intelligence|all Attributes)$/i.test(ref)) {
    return {
      score: 32 + Math.min(50, val) * 0.4,
      tierHint: val >= 30 ? 'T1' : val >= 20 ? 'T2' : 'T3',
      reasonTag: 'attributes',
    };
  }
  if (/^#% increased Rarity of Items found$/i.test(ref)) {
    return {
      score: 46 + Math.min(40, val) * 0.5,
      tierHint: val >= 25 ? 'T1' : val >= 15 ? 'T2' : 'T3',
      reasonTag: 'rarity',
    };
  }
  if (/^Adds # to # (Fire|Cold|Lightning|Chaos) Damage/i.test(ref)) {
    return {
      score: 30 + Math.min(80, val) * 0.3,
      tierHint: val >= 40 ? 'T1' : 'T2',
      reasonTag: 'flat_damage',
    };
  }
  if (/^# to maximum Mana$/i.test(ref)) {
    return {
      score: 26 + Math.min(120, val) * 0.15,
      tierHint: val >= 90 ? 'T1' : val >= 55 ? 'T2' : 'T3',
      reasonTag: 'mana',
    };
  }

  return { score: 15, tierHint: 'other', reasonTag: 'other' };
}

function applyMinValue(rollValue, ref, mode, rollBufferPct) {
  if (rollValue === null || rollValue === undefined || Number.isNaN(Number(rollValue))) {
    return null;
  }
  const val = Number(rollValue);
  if (val <= 0) return val;

  if (mode === 'upgrade') {
    if (isLevelOfSkillsRef(ref)) return Math.ceil(val * 1.0);
    return Math.ceil(val * 1.05);
  }

  // pricecheck mode
  if (isLevelOfSkillsRef(ref)) {
    return Math.floor(val);
  }
  return Math.floor(val * (1 - rollBufferPct / 100));
}

function buildEquipmentFilters(parsedItem, mode, rollBufferPct, phase = 'leveling') {
  const filters = [];
  const cat = parsedItem.tradeCategory || '';
  const isLeveling = phase === 'leveling';

  const applyEqMin = (val) => {
    if (mode === 'upgrade') return Math.ceil(val * 1.05);
    return Math.floor(val * (1 - rollBufferPct / 100));
  };

  if (parsedItem.weapon) {
    const { pdps, edps } = parsedItem.weapon;
    const isMartial = MARTIAL_WEAPONS.has(cat);
    const nonMartialPdpsMin = isLeveling ? 90 : 150;
    const edpsMin = isLeveling ? 90 : 100;
    if (pdps > 0 && (isMartial || pdps >= nonMartialPdpsMin)) {
      filters.push({
        key: 'pdps',
        label: 'Physical DPS',
        value: Math.round(pdps),
        min: applyEqMin(pdps),
        enabled: true,
      });
    }
    if (edps > 0 && (edps >= edpsMin || (isMartial && edps >= pdps * 0.6))) {
      filters.push({
        key: 'edps',
        label: 'Elemental DPS',
        value: Math.round(edps),
        min: applyEqMin(edps),
        enabled: edps >= pdps,
      });
    }
  }

  if (parsedItem.defense) {
    const { es, armour, evasion } = parsedItem.defense;
    const isChest = cat === 'armour.chest';
    const isFocusOrHelm = cat === 'armour.focus' || cat === 'armour.helmet';
    const esThreshold = isLeveling
      ? (isChest ? 160 : isFocusOrHelm ? 90 : 55)
      : (isChest ? 250 : isFocusOrHelm ? 150 : 90);
    const armThreshold = isLeveling
      ? (isChest ? 350 : 150)
      : (isChest ? 600 : 250);

    if (es >= esThreshold) {
      filters.push({
        key: 'es',
        label: 'Energy Shield',
        value: Math.round(es),
        min: applyEqMin(es),
        enabled: mode === 'upgrade' || es >= esThreshold * 1.3,
      });
    }
    if (armour >= armThreshold) {
      filters.push({
        key: 'ar',
        label: 'Armour',
        value: Math.round(armour),
        min: applyEqMin(armour),
        enabled: mode === 'upgrade',
      });
    }
    if (evasion >= armThreshold) {
      filters.push({
        key: 'ev',
        label: 'Evasion',
        value: Math.round(evasion),
        min: applyEqMin(evasion),
        enabled: mode === 'upgrade',
      });
    }
  }

  return filters;
}

function deriveHeuristicVerdict(parsedItem, statFilters, equipmentFilters, mode, phase = 'leveling') {
  if (mode === 'upgrade') {
    return {
      heuristicVerdict: 'upgrade_target',
      heuristicExplanationDe:
        'Upgrade-Suche aktiv: Basiswerte wurden leicht angehoben (+5% für DPS/Life/ES/Res, exakte +Level) und auf unkorrumpierte Items begrenzt.',
    };
  }

  if (parsedItem.rarity === 'Unique') {
    return {
      heuristicVerdict: 'situational',
      heuristicExplanationDe: `Unique "${parsedItem.name || parsedItem.baseType}": Marktpreis wird über exakten Namen + Base Type ermittelt (Roll-Filter standardmäßig aus für Floor-Preis).`,
    };
  }

  const enabledStats = statFilters.filter((f) => f.enabled);
  const enabledEq = equipmentFilters.filter((f) => f.enabled);
  const maxScore = enabledStats.reduce((m, f) => Math.max(m, f.weightScore), 0);
  const hasSkillLevel = enabledStats.some((f) => f.reasonTag === 'skill_levels');
  const isLeveling = phase === 'leveling';

  if (isLeveling) {
    const hasLevelingMs = enabledStats.some((f) => f.reasonTag === 'movement_speed' && f.rollValue >= 20);
    const hasLevelingDps = enabledEq.some((f) => (f.key === 'pdps' || f.key === 'edps') && f.value >= 120);
    const hasLevelingEleRes = enabledStats.some((f) => f.reasonTag === 'pseudo_ele_res' && f.rollValue >= 55);
    const hasLevelingSpirit = enabledStats.some((f) => /spirit/i.test(f.label || '') && f.rollValue >= 25);

    if (
      hasSkillLevel ||
      hasLevelingMs ||
      hasLevelingDps ||
      hasLevelingEleRes ||
      hasLevelingSpirit ||
      (enabledStats.length >= 2 && maxScore >= 60)
    ) {
      const driverLabels = enabledStats.slice(0, 3).map((f) => f.label).join(', ');
      return {
        heuristicVerdict: 'valuable',
        heuristicExplanationDe: `Starkes Leveling-Item (${driverLabels || 'solide Basis-DPS'}) — im Leveling-Bereich oft für 1–5 Exalted verkaufbar.`,
      };
    }

    if ((enabledStats.length >= 2 && maxScore >= 38) || (enabledStats.length >= 1 && maxScore >= 52)) {
      return {
        heuristicVerdict: 'situational',
        heuristicExplanationDe: 'Brauchbare Leveling-Stats für Kampagnen-Chars. Kurz auf den Marktpreis für dieses Level-Limit prüfen (oft 1–2 Exalted).',
      };
    }

    return {
      heuristicVerdict: 'vendor',
      heuristicExplanationDe: 'Auch für die Leveling-Phase zu schwach oder ohne klare Synergie — kannst du bedenkenlos zerlegen/verkaufen.',
    };
  }

  const hasHighMs = enabledStats.some((f) => f.reasonTag === 'movement_speed' && f.rollValue >= 25);
  const hasPdps = enabledEq.some((f) => f.key === 'pdps' && f.value >= 250);

  if (hasSkillLevel || hasHighMs || hasPdps || (enabledStats.length >= 3 && maxScore >= 70)) {
    const driverLabels = enabledStats.slice(0, 3).map((f) => f.label).join(', ');
    return {
      heuristicVerdict: 'valuable',
      heuristicExplanationDe: `Starke Werttreiber erkannt (${driverLabels || 'hohe Basis-DPS'}). Nur die wichtigsten Mods sind aktiv, um Überfilterung zu vermeiden.`,
    };
  }

  if (enabledStats.length >= 2 && maxScore >= 45) {
    return {
      heuristicVerdict: 'situational',
      heuristicExplanationDe: 'Solide Kombination von Stats. Prüfe die Live-Listings für einen realistischen Verkaufspreis.',
    };
  }

  if (parsedItem.itemLevel && parsedItem.itemLevel >= 81) {
    return {
      heuristicVerdict: 'craft_base',
      heuristicExplanationDe: `Wenige starke Rolls, aber hohes Item Level (${parsedItem.itemLevel}) — potenziell als Crafting-Base nutzbar.`,
    };
  }

  return {
    heuristicVerdict: 'vendor',
    heuristicExplanationDe: 'Keine herausragenden Werttreiber erkannt. Vermutlich wenig Nachfrage auf dem Markt.',
  };
}

/**
 * Reduce parsed item mods into prioritized trade filter chips.
 *
 * @param {object} parsedItem - Output of parseItemText()
 * @param {object} options
 * @param {'pricecheck'|'upgrade'} [options.mode='pricecheck']
 * @param {'leveling'|'endgame'} [options.phase='leveling']
 * @param {number} [options.rollBufferPct=15]
 * @param {number|null} [options.maxBudget=null]
 * @param {'exalted'|'divine'|'chaos'} [options.budgetCurrency='exalted']
 * @returns {object}
 */
export function reduceItemMods(parsedItem, options = {}) {
  const mode = options.mode === 'upgrade' ? 'upgrade' : 'pricecheck';
  const phase = options.phase === 'endgame' ? 'endgame' : 'leveling';
  const rollBufferPct = Number.isFinite(Number(options.rollBufferPct))
    ? Math.max(0, Math.min(40, Number(options.rollBufferPct)))
    : 15;
  const maxBudget = options.maxBudget !== undefined && options.maxBudget !== null ? Number(options.maxBudget) : null;
  const budgetCurrency = options.budgetCurrency || 'exalted';
  const uncorruptedOnly = mode === 'upgrade';

  const tradeCategory = parsedItem?.tradeCategory || 'unknown';
  const mods = Array.isArray(parsedItem?.mods) ? parsedItem.mods : [];

  // Unique items in pricecheck mode: match by exact name + baseType, roll chips unchecked by default
  if (parsedItem?.rarity === 'Unique' && mode === 'pricecheck') {
    const statFilters = mods
      .filter((m) => m.section !== 'rune')
      .map((m) => {
        const { score, tierHint, reasonTag } = scoreMod(m, tradeCategory);
        return {
          key: `mod_${m.index}`,
          id: m.statId,
          label: m.ref,
          rawLine: m.rawLine,
          section: m.section,
          rollValue: m.primaryValue,
          min: applyMinValue(m.primaryValue, m.ref, mode, rollBufferPct),
          weightScore: score,
          tierHint,
          reasonTag,
          enabled: false,
          isPseudo: false,
        };
      });

    const verdict = deriveHeuristicVerdict(parsedItem, statFilters, [], mode, phase);
    return {
      mode,
      phase,
      rollBufferPct,
      maxBudget,
      budgetCurrency,
      uncorruptedOnly,
      equipmentFilters: [],
      statFilters,
      ...verdict,
    };
  }

  const equipmentFilters = buildEquipmentFilters(parsedItem, mode, rollBufferPct, phase);
  const pdpsActive = equipmentFilters.some((f) => f.key === 'pdps' && f.enabled);

  // Sum elemental resistances to decide if pseudo_total_elemental_resistance should be created
  let totalEleRes = 0;
  let eleResCount = 0;
  for (const m of mods) {
    if (m.section === 'rune') continue;
    const eleType = classifyEleRes(m.ref);
    if (!eleType) continue;
    const val = Number(m.primaryValue ?? 0);
    if (val > 0) {
      totalEleRes += eleType === 'all' ? val * 3 : val;
      eleResCount += 1;
    }
  }
  const usePseudoEleRes = totalEleRes >= 25 && eleResCount >= 1;

  const statFilters = [];
  if (usePseudoEleRes) {
    statFilters.push({
      key: 'pseudo_ele_res',
      id: PSEUDO_ELE_RES_ID,
      label: '+#% total Elemental Resistance',
      rawLine: `+${totalEleRes}% total Elemental Resistance (combined)`,
      section: 'pseudo',
      rollValue: totalEleRes,
      min: applyMinValue(totalEleRes, 'total Elemental Resistance', mode, rollBufferPct),
      weightScore: 56 + Math.min(120, totalEleRes) * 0.35,
      tierHint: totalEleRes >= 90 ? 'T1' : totalEleRes >= 60 ? 'T2' : 'T3',
      reasonTag: 'pseudo_ele_res',
      enabled: false,
      isPseudo: true,
    });
  }

  for (const m of mods) {
    const noiseCheck = isNoiseMod(m, tradeCategory, pdpsActive);
    const eleType = classifyEleRes(m.ref);

    if (noiseCheck.noise) {
      statFilters.push({
        key: `mod_${m.index}`,
        id: m.statId,
        label: m.ref,
        rawLine: m.rawLine,
        section: m.section,
        rollValue: m.primaryValue,
        min: applyMinValue(m.primaryValue, m.ref, mode, rollBufferPct),
        weightScore: 0,
        tierHint: 'noise',
        reasonTag: noiseCheck.reasonTag,
        enabled: false,
        isPseudo: false,
      });
      continue;
    }

    const { score, tierHint, reasonTag } = scoreMod(m, tradeCategory);

    // When combined into pseudo_total_elemental_resistance, keep individual ele res as unchecked chips
    const demotedForPseudo = usePseudoEleRes && eleType !== null;
    statFilters.push({
      key: `mod_${m.index}`,
      id: m.statId,
      label: m.ref,
      rawLine: m.rawLine,
      section: m.section,
      rollValue: m.primaryValue,
      min: applyMinValue(m.primaryValue, m.ref, mode, rollBufferPct),
      weightScore: demotedForPseudo ? Math.min(score, 20) : score,
      tierHint,
      reasonTag: demotedForPseudo ? 'included_in_pseudo' : reasonTag,
      enabled: false,
      isPseudo: false,
    });
  }

  // Sort by weightScore descending for clean selection & display
  statFilters.sort((a, b) => b.weightScore - a.weightScore);

  // Enable top value drivers
  const maxEnabled = mode === 'upgrade' ? 5 : 4;
  const minScoreThreshold = mode === 'upgrade' ? 25 : 30;
  let enabledCount = 0;

  for (const f of statFilters) {
    if (enabledCount >= maxEnabled) break;
    if (!f.id) continue;
    if (f.weightScore < minScoreThreshold) continue;
    if (f.reasonTag === 'included_in_pseudo') continue;
    f.enabled = true;
    enabledCount += 1;
  }

  const verdict = deriveHeuristicVerdict(parsedItem, statFilters, equipmentFilters, mode, phase);

  return {
    mode,
    phase,
    rollBufferPct,
    maxBudget,
    budgetCurrency,
    uncorruptedOnly,
    equipmentFilters,
    statFilters,
    ...verdict,
  };
}
