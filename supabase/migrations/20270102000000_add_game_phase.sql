-- Migration: add_game_phase
-- Adds user-selectable game phase ('leveling' | 'endgame') to user_settings.

ALTER TABLE public.user_settings
  ADD COLUMN IF NOT EXISTS game_phase text NOT NULL DEFAULT 'leveling'
  CHECK (game_phase IN ('leveling', 'endgame'));
