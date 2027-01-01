-- Migration: init_poe2_trade_companion
-- Initializes schema, single-user lockdown, RLS policies, market cache,
-- auto-pruning trade check history, and service-role-only Vault/cache RPCs
-- for the PoE 2 Trade Companion.

-- 1. Drop legacy tables from the previous app
DROP TABLE IF EXISTS public.guide_progress, public.builds, public.user_preferences CASCADE;

-- 2. Create private (unexposed) schema
CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA private TO service_role;

-- 3. Single-user lockdown trigger on auth.users
CREATE OR REPLACE FUNCTION private.enforce_single_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF lower(COALESCE(NEW.email, '')) <> 'gulergoehli@gmail.com' THEN
    RAISE EXCEPTION 'Registration restricted to authorized owner only';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.enforce_single_user() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS enforce_single_user_trigger ON auth.users;
CREATE TRIGGER enforce_single_user_trigger
  BEFORE INSERT OR UPDATE OF email ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION private.enforce_single_user();

-- 4. Private market cache table
CREATE TABLE IF NOT EXISTS private.market_cache (
  cache_key text PRIMARY KEY,
  payload jsonb NOT NULL,
  expires_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS market_cache_expires_at_idx
  ON private.market_cache (expires_at);

ALTER TABLE private.market_cache ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE private.market_cache FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE private.market_cache TO service_role;

-- 5. User settings table (strictly owner-scoped via RLS)
CREATE TABLE IF NOT EXISTS public.user_settings (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  selected_league text NOT NULL DEFAULT 'Standard',
  default_buyout_mode text NOT NULL DEFAULT 'available'
    CHECK (default_buyout_mode IN ('available', 'securable', 'online')),
  roll_buffer_pct integer NOT NULL DEFAULT 15
    CHECK (roll_buffer_pct BETWEEN 0 AND 40),
  default_mode text NOT NULL DEFAULT 'pricecheck'
    CHECK (default_mode IN ('pricecheck', 'upgrade')),
  auto_market_scan boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.user_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_settings FORCE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.user_settings FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.user_settings TO authenticated, service_role;

DROP POLICY IF EXISTS user_settings_select_own ON public.user_settings;
CREATE POLICY user_settings_select_own
  ON public.user_settings
  FOR SELECT
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS user_settings_insert_own ON public.user_settings;
CREATE POLICY user_settings_insert_own
  ON public.user_settings
  FOR INSERT
  TO authenticated
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS user_settings_update_own ON public.user_settings;
CREATE POLICY user_settings_update_own
  ON public.user_settings
  FOR UPDATE
  TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS user_settings_delete_own ON public.user_settings;
CREATE POLICY user_settings_delete_own
  ON public.user_settings
  FOR DELETE
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);

-- 6. Trade checks history table (strictly owner-scoped via RLS + auto-prune)
CREATE TABLE IF NOT EXISTS public.trade_checks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  mode text NOT NULL DEFAULT 'pricecheck'
    CHECK (mode IN ('pricecheck', 'upgrade')),
  league text NOT NULL DEFAULT 'Standard',
  item_name text,
  base_type text NOT NULL,
  item_category text NOT NULL,
  rarity text NOT NULL,
  item_level integer,
  raw_item_text text NOT NULL,
  parsed_payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  ai_verdict text
    CHECK (ai_verdict IS NULL OR ai_verdict IN ('valuable', 'situational', 'craft_base', 'vendor', 'upgrade_target')),
  ai_explanation text,
  price_estimate jsonb,
  trade_query jsonb NOT NULL,
  trade_url text NOT NULL,
  is_favorite boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS trade_checks_user_fav_created_idx
  ON public.trade_checks (user_id, is_favorite, created_at DESC);

CREATE OR REPLACE FUNCTION private.prune_old_trade_checks()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.is_favorite = false THEN
    DELETE FROM public.trade_checks
    WHERE user_id = NEW.user_id
      AND is_favorite = false
      AND id NOT IN (
        SELECT id
        FROM public.trade_checks
        WHERE user_id = NEW.user_id
          AND is_favorite = false
        ORDER BY created_at DESC, id DESC
        LIMIT 50
      );
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.prune_old_trade_checks() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS prune_old_trade_checks_trigger ON public.trade_checks;
CREATE TRIGGER prune_old_trade_checks_trigger
  AFTER INSERT ON public.trade_checks
  FOR EACH ROW
  EXECUTE FUNCTION private.prune_old_trade_checks();

ALTER TABLE public.trade_checks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.trade_checks FORCE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.trade_checks FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.trade_checks TO authenticated, service_role;

DROP POLICY IF EXISTS trade_checks_select_own ON public.trade_checks;
CREATE POLICY trade_checks_select_own
  ON public.trade_checks
  FOR SELECT
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS trade_checks_insert_own ON public.trade_checks;
CREATE POLICY trade_checks_insert_own
  ON public.trade_checks
  FOR INSERT
  TO authenticated
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS trade_checks_update_own ON public.trade_checks;
CREATE POLICY trade_checks_update_own
  ON public.trade_checks
  FOR UPDATE
  TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS trade_checks_delete_own ON public.trade_checks;
CREATE POLICY trade_checks_delete_own
  ON public.trade_checks
  FOR DELETE
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);

-- 7. Service-role-only RPC functions for Vault and market cache
CREATE OR REPLACE FUNCTION public.rpc_vault_set_gemini_key(p_secret text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_secret_id uuid;
  v_trimmed text;
BEGIN
  v_trimmed := btrim(COALESCE(p_secret, ''));
  IF v_trimmed = '' THEN
    RAISE EXCEPTION 'API key cannot be empty';
  END IF;

  SELECT id INTO v_secret_id
  FROM vault.secrets
  WHERE name = 'poe2_trade_gemini_api_key'
  LIMIT 1;

  IF v_secret_id IS NOT NULL THEN
    PERFORM vault.update_secret(
      v_secret_id,
      v_trimmed,
      'poe2_trade_gemini_api_key',
      'Gemini API key for PoE 2 Trade Companion'
    );
  ELSE
    PERFORM vault.create_secret(
      v_trimmed,
      'poe2_trade_gemini_api_key',
      'Gemini API key for PoE 2 Trade Companion'
    );
  END IF;

  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_vault_set_gemini_key(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_vault_set_gemini_key(text) TO service_role;

CREATE OR REPLACE FUNCTION public.rpc_vault_has_gemini_key()
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  RETURN EXISTS (
    SELECT 1
    FROM vault.secrets
    WHERE name = 'poe2_trade_gemini_api_key'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_vault_has_gemini_key() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_vault_has_gemini_key() TO service_role;

CREATE OR REPLACE FUNCTION public.rpc_vault_get_gemini_key()
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_secret text;
BEGIN
  SELECT decrypted_secret INTO v_secret
  FROM vault.decrypted_secrets
  WHERE name = 'poe2_trade_gemini_api_key'
  LIMIT 1;

  RETURN v_secret;
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_vault_get_gemini_key() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_vault_get_gemini_key() TO service_role;

CREATE OR REPLACE FUNCTION public.rpc_cache_get(p_key text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_payload jsonb;
BEGIN
  SELECT payload INTO v_payload
  FROM private.market_cache
  WHERE cache_key = p_key
    AND expires_at > now();

  RETURN v_payload;
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_cache_get(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_cache_get(text) TO service_role;

CREATE OR REPLACE FUNCTION public.rpc_cache_set(
  p_key text,
  p_payload jsonb,
  p_ttl_seconds integer DEFAULT 600
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO private.market_cache (cache_key, payload, expires_at, updated_at)
  VALUES (
    p_key,
    p_payload,
    now() + make_interval(secs => GREATEST(COALESCE(p_ttl_seconds, 600), 10)),
    now()
  )
  ON CONFLICT (cache_key) DO UPDATE
  SET payload = EXCLUDED.payload,
      expires_at = EXCLUDED.expires_at,
      updated_at = EXCLUDED.updated_at;

  DELETE FROM private.market_cache
  WHERE expires_at <= now();
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_cache_set(text, jsonb, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_cache_set(text, jsonb, integer) TO service_role;
