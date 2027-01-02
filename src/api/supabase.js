import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

export const SUPABASE_URL = 'https://eufnivhforlwhputpuon.supabase.co';
export const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_sAiL0rK68rg-Axk6gea4dw_skM1FUj4';
export const OWNER_EMAIL = 'gulergoehli@gmail.com';
export const EDGE_FUNCTION_NAME = 'poe2-trade-api';

// Supabase Auth keeps only the session JWT in its default storage for login persistence.
// Gemini API keys, trade checks, and user settings are NEVER stored in browser storage.
export const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
});

export async function getSession() {
  const { data, error } = await supabase.auth.getSession();
  if (error) throw error;
  return data.session;
}

export function onAuthStateChange(callback) {
  return supabase.auth.onAuthStateChange((event, session) => {
    callback(event, session);
  });
}

export async function signInWithPassword(email, password) {
  const { data, error } = await supabase.auth.signInWithPassword({
    email: String(email || '').trim().toLowerCase(),
    password: String(password || ''),
  });
  if (error) throw error;
  return data;
}

export async function signUpWithPassword(email, password) {
  const { data, error } = await supabase.auth.signUp({
    email: String(email || '').trim().toLowerCase(),
    password: String(password || ''),
  });
  if (error) throw error;
  return data;
}

export async function signOut() {
  const { error } = await supabase.auth.signOut();
  if (error) throw error;
}

async function invokeTradeApi(body) {
  const { data, error } = await supabase.functions.invoke(EDGE_FUNCTION_NAME, {
    body,
  });

  if (error) {
    let message = error.message || 'Edge-Function-Fehler';
    try {
      const ctx = error.context;
      if (ctx && typeof ctx.json === 'function') {
        const errBody = await ctx.json();
        if (errBody?.error) message = errBody.error;
        else if (errBody?.message) message = errBody.message;
        else if (errBody?.messageDe) message = errBody.messageDe;
      }
    } catch {
      // ignore json parse failure on error body
    }
    throw new Error(message);
  }

  return data;
}

export async function fetchApiConfig() {
  return invokeTradeApi({ action: 'config' });
}

export async function saveGeminiKeyToVault(apiKey) {
  const cleaned = String(apiKey || '').trim();
  if (cleaned.length < 20) {
    throw new Error('Der Gemini API-Key scheint zu kurz zu sein (mindestens 20 Zeichen).');
  }
  return invokeTradeApi({ action: 'vault-key', apiKey: cleaned });
}

export async function analyzeItemWithAi({ parsedItem, reducedAnalysis, mode, phase, league, characterContext }) {
  return invokeTradeApi({
    action: 'analyze',
    parsedItem,
    reducedAnalysis,
    mode,
    phase,
    league,
    ...(characterContext ? { characterContext } : {}),
  });
}

export async function fetchPobFromUrl(url) {
  return invokeTradeApi({
    action: 'fetch-pob-url',
    url: String(url || '').trim(),
  });
}

export async function runMarketScan({ league, queryPayload, rarity, itemName, baseType }) {
  return invokeTradeApi({
    action: 'market-scan',
    league,
    queryPayload,
    rarity,
    itemName,
    baseType,
  });
}

export async function loadUserSettings(userId) {
  const { data, error } = await supabase
    .from('user_settings')
    .select('user_id, selected_league, default_buyout_mode, roll_buffer_pct, default_mode, game_phase, default_upgrade_budget, auto_market_scan, updated_at')
    .eq('user_id', userId)
    .maybeSingle();

  if (error) throw error;
  return data;
}

export async function saveUserSettings(userId, partialSettings) {
  const payload = {
    user_id: userId,
    updated_at: new Date().toISOString(),
    ...partialSettings,
  };
  const { data, error } = await supabase
    .from('user_settings')
    .upsert(payload, { onConflict: 'user_id' })
    .select('user_id, selected_league, default_buyout_mode, roll_buffer_pct, default_mode, game_phase, default_upgrade_budget, auto_market_scan, updated_at')
    .single();

  if (error) throw error;
  return data;
}

export async function loadCharacterProfile(userId) {
  const { data, error } = await supabase
    .from('character_profiles')
    .select('user_id, character_name, league, class_name, ascendancy_name, level, stats, skills, equipment, poe_ninja_url, updated_at')
    .eq('user_id', userId)
    .maybeSingle();

  if (error) throw error;
  return data;
}

export async function saveCharacterProfile(userId, profile) {
  const payload = {
    user_id: userId,
    character_name: String(profile.character_name || 'Mein Charakter').trim() || 'Mein Charakter',
    league: String(profile.league || 'Conquerors of Wraeclast').trim() || 'Standard',
    class_name: profile.class_name || null,
    ascendancy_name: profile.ascendancy_name || null,
    level: Math.max(1, Math.min(100, Math.round(Number(profile.level) || 1))),
    stats: profile.stats && typeof profile.stats === 'object' ? profile.stats : {},
    skills: Array.isArray(profile.skills) ? profile.skills : [],
    equipment: profile.equipment && typeof profile.equipment === 'object' ? profile.equipment : {},
    poe_ninja_url: profile.poe_ninja_url || null,
    updated_at: new Date().toISOString(),
  };

  const { data, error } = await supabase
    .from('character_profiles')
    .upsert(payload, { onConflict: 'user_id' })
    .select('user_id, character_name, league, class_name, ascendancy_name, level, stats, skills, equipment, poe_ninja_url, updated_at')
    .single();

  if (error) throw error;
  return data;
}

export async function listTradeChecks({ favoritesOnly = false, limit = 50 } = {}) {
  let query = supabase
    .from('trade_checks')
    .select(
      'id, user_id, mode, league, item_name, base_type, item_category, rarity, item_level, raw_item_text, parsed_payload, ai_verdict, ai_explanation, price_estimate, trade_query, trade_url, is_favorite, created_at',
    )
    .order('created_at', { ascending: false })
    .limit(limit);

  if (favoritesOnly) {
    query = query.eq('is_favorite', true);
  }

  const { data, error } = await query;
  if (error) throw error;
  return data || [];
}

export async function insertTradeCheck(record) {
  const { data, error } = await supabase
    .from('trade_checks')
    .insert(record)
    .select(
      'id, user_id, mode, league, item_name, base_type, item_category, rarity, item_level, raw_item_text, parsed_payload, ai_verdict, ai_explanation, price_estimate, trade_query, trade_url, is_favorite, created_at',
    )
    .single();

  if (error) throw error;
  return data;
}

export async function updateTradeCheck(id, patch) {
  const { data, error } = await supabase
    .from('trade_checks')
    .update(patch)
    .eq('id', id)
    .select(
      'id, user_id, mode, league, item_name, base_type, item_category, rarity, item_level, raw_item_text, parsed_payload, ai_verdict, ai_explanation, price_estimate, trade_query, trade_url, is_favorite, created_at',
    )
    .single();

  if (error) throw error;
  return data;
}

export async function deleteTradeCheck(id) {
  const { error } = await supabase
    .from('trade_checks')
    .delete()
    .eq('id', id);

  if (error) throw error;
}
