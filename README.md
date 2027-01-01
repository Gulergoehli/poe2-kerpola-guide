# PoE 2 Cloud Trade Companion

Cloud-gestützter **Path of Exile 2** Price-Checker, Mod-Reducer & Upgrade-Finder mit **Gemini Helium** (Stage 1) und **Live-Marktscan inklusive Price-Fixer-Filter** (Stage 2) – optimiert für **GeForce NOW Steam-Overlay Browser (Steam Deck 1280×800)**, **Mac Retina** und **Mobile**.

- **Live-App (GitHub Pages):** https://gulergoehli.github.io/poe2-trade-companion/
- **Backend:** Supabase (`eufnivhforlwhputpuon`) · Edge Function `poe2-trade-api` · Supabase Vault

## Features

- **Kein Build-Step nötig:** Reines Baseline HTML/CSS/ES Modules direkt über GitHub Pages auslieferbar.
- **Ein-Benutzer-Auth-Gate:** Supabase Auth (Passwort-Login / erstmaliges Sign-Up) mit serverseitiger Beschränkung auf den autorisierten Owner.
- **Cloud-Tresor (Supabase Vault):** Write-Only-Eingabe für den Gemini API-Key – der Key wird **niemals** in `localStorage` gespeichert oder im Browser erneut angezeigt.
- **GFN Steam-Overlay Input:** Großer `Aus Zwischenablage einfügen & prüfen`-Button, auto-fokussiertes Textfeld mit automatischer Analyse auf `paste` (`Ctrl+V`) und 4 Demo-Items für 1-Klick-Tests.
- **Interaktive Mod-Reduktion:**
  - Roll-Buffer-Pills (`-25%`, `-15%`, `-10%`, `Exakt`)
  - Wert-Treiber-Chips (aktiviert, direkt editierbarer `min`-Wert)
  - Noise-Chips (standardmäßig ausgeblendet, per 1-Klick zuschaltbar)
  - Live-Aktualisierung der offiziellen PoE-2-Trade-URL (`directUrl`)
- **Zwei Modi:** `Price-Check` (Marktwert prüfen) und `Upgrade finden` (Budget-Cap, Exalted/Divine-Umschalter, *Nur Uncorrupted*).
- **Stage 1 (Gemini Helium):** Kurze deutsche Meta-Einschätzung (1–2 Sätze) + Traffic-Light-Verdict (`Wertvoll`, `Situativ`, `Craft-Basis`, `Vendor`, `Upgrade-Ziel`) & Archetype-Tags.
- **Stage 2 (Live-Marktpreis & Ausreißer-Filter):** `quickSell` vs. `fairMedian`, `1 Div ≈ X Ex`-Badge, `Price-Fixer herausgefiltert`-Hinweis, aufklappbare Vergleichs-Listings, optionaler `shortTradeUrl`-Link und freundlicher Rate-Limit-Fallback.
- **Cloud-Historie & Favoriten:** Automatische Speicherung in `public.trade_checks` (letzte 50 Nicht-Favoriten + unbegrenzte Favoriten) mit Stern-Toggle, Löschen und 1-Klick-Reload.

## Verzeichnisstruktur

- `index.html`, `styles.css`, `manifest.json` – Dark PoE 2 UI (Obsidian `#0b0d12` & Bronze/Gold `#d4af37`, Touch-Targets `>= 44px`).
- `src/main.js` – App-State, Event-Handling, Auth-Flow & Koordination.
- `src/api/supabase.js` – Supabase-Client, Edge-Function-Wrapper (`config`, `vault-key`, `analyze`, `market-scan`), `user_settings` & `trade_checks`.
- `src/ui/render.js` – Reine Rendering-Funktionen für Header, Result-Card, Mod-Chips, Stage-2-Marktbox & Historie.
- `src/parser/` & `src/trade/` – Lokaler PoE-2-Item-Parser, Mod-Reducer, Query-Builder & Outlier-Filter.
- `data/poe2-trade-stats.json` – Kompaktes englisches PoE-2-Stat- & Base-Type-Bundle.
- `supabase/` – Datenbank-Migrationen & Edge Function `poe2-trade-api`.

## Lokale Prüfung

```bash
node --check src/main.js src/api/supabase.js src/ui/render.js
node --test tests/engine.test.mjs
```
