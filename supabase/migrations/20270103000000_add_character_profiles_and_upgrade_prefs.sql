-- Migration: add_character_profiles_and_upgrade_prefs
-- Adds default_upgrade_budget to public.user_settings and creates
-- strictly owner-scoped public.character_profiles table with RLS.

ALTER TABLE public.user_settings
  ADD COLUMN IF NOT EXISTS default_upgrade_budget integer NOT NULL DEFAULT 5
  CHECK (default_upgrade_budget BETWEEN 1 AND 100000);

CREATE TABLE IF NOT EXISTS public.character_profiles (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  character_name text NOT NULL DEFAULT 'Charakter',
  league text NOT NULL DEFAULT 'Conquerors of Wraeclast',
  class_name text,
  ascendancy_name text,
  level integer NOT NULL DEFAULT 1
    CHECK (level BETWEEN 1 AND 100),
  stats jsonb NOT NULL DEFAULT '{}'::jsonb,
  skills jsonb NOT NULL DEFAULT '[]'::jsonb,
  equipment jsonb NOT NULL DEFAULT '{}'::jsonb,
  poe_ninja_url text,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.character_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.character_profiles FORCE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.character_profiles FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.character_profiles TO authenticated, service_role;

DROP POLICY IF EXISTS character_profiles_select_own ON public.character_profiles;
CREATE POLICY character_profiles_select_own
  ON public.character_profiles
  FOR SELECT
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS character_profiles_insert_own ON public.character_profiles;
CREATE POLICY character_profiles_insert_own
  ON public.character_profiles
  FOR INSERT
  TO authenticated
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS character_profiles_update_own ON public.character_profiles;
CREATE POLICY character_profiles_update_own
  ON public.character_profiles
  FOR UPDATE
  TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS character_profiles_delete_own ON public.character_profiles;
CREATE POLICY character_profiles_delete_own
  ON public.character_profiles
  FOR DELETE
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);
