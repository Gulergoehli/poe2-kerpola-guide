import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const OWNER_EMAIL = "gulergoehli@gmail.com";
const GEMINI_MODEL = "gemini-helium";
const GEMINI_API_REVISION = "2026-05-20";
const GEMINI_INTERACTIONS_URL =
  "https://generativelanguage.googleapis.com/v1/interactions";
const USER_AGENT =
  "poe2-trade-companion/1.0 (personal-tool; https://gulergoehli.github.io)";

const FALLBACK_LEAGUES = [
  { id: "Conquerors of Wraeclast", text: "Conquerors of Wraeclast" },
  { id: "Standard", text: "Standard" },
  { id: "Hardcore", text: "Hardcore" },
];

const VALID_VERDICTS = new Set([
  "valuable",
  "situational",
  "craft_base",
  "vendor",
  "upgrade_target",
]);

type ActionName = "config" | "vault-key" | "analyze" | "market-scan" | "fetch-pob-url";

interface LeagueEntry {
  id: string;
  text: string;
  divinePrice?: number;
}

interface NormalizedListing {
  id: string;
  amount: number;
  currency: string;
  normalizedExalted: number;
  buyoutType: "securable" | "whisper" | "offer" | "unknown";
  indexedAt: string | null;
  itemName: string;
  baseType: string;
  corrupted: boolean;
  mods: string[];
  pseudoMods?: string[];
  weightedSum?: number | null;
  isOutlier: boolean;
  outlierReason?: string;
}

function getCorsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get("origin");
  let allowOrigin = "*";

  if (origin) {
    const isAllowed =
      origin === "https://gulergoehli.github.io" ||
      /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
    allowOrigin = isAllowed ? origin : "https://gulergoehli.github.io";
  }

  const headers: Record<string, string> = {
    "Access-Control-Allow-Origin": allowOrigin,
    "Access-Control-Allow-Headers":
      "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  };
  if (origin) {
    headers["Vary"] = "Origin";
  }
  return headers;
}

function jsonResponse(
  data: unknown,
  status: number,
  corsHeaders: Record<string, string>,
): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json",
    },
  });
}

function resolveAction(req: Request, body: Record<string, unknown>): ActionName | null {
  const bodyAction = typeof body.action === "string" ? body.action.trim() : "";
  if (
    bodyAction === "config" ||
    bodyAction === "vault-key" ||
    bodyAction === "analyze" ||
    bodyAction === "market-scan" ||
    bodyAction === "fetch-pob-url"
  ) {
    return bodyAction;
  }

  try {
    const url = new URL(req.url);
    const segments = url.pathname.split("/").filter(Boolean);
    const last = segments[segments.length - 1] ?? "";
    if (
      last === "config" ||
      last === "vault-key" ||
      last === "analyze" ||
      last === "market-scan" ||
      last === "fetch-pob-url"
    ) {
      return last;
    }
  } catch {
    // ignore malformed URL
  }
  return null;
}

async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function sanitizeCacheKeyPart(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9_-]+/g, "_").slice(0, 64);
}

async function cacheGet(
  // deno-lint-ignore no-explicit-any
  adminClient: any,
  key: string,
  // deno-lint-ignore no-explicit-any
): Promise<any | null> {
  try {
    const { data, error } = await adminClient.rpc("rpc_cache_get", {
      p_key: key,
    });
    if (error || data == null) return null;
    return data;
  } catch {
    return null;
  }
}

async function cacheSet(
  // deno-lint-ignore no-explicit-any
  adminClient: any,
  key: string,
  payload: unknown,
  ttlSeconds: number,
): Promise<void> {
  try {
    await adminClient.rpc("rpc_cache_set", {
      p_key: key,
      p_payload: payload,
      p_ttl_seconds: ttlSeconds,
    });
  } catch {
    // non-fatal cache write failure
  }
}

function normalizeLeagueList(raw: unknown): LeagueEntry[] {
  const out: LeagueEntry[] = [];
  const seen = new Set<string>();

  const list = Array.isArray(raw)
    ? raw
    : raw && typeof raw === "object" && Array.isArray((raw as { result?: unknown[] }).result)
    ? (raw as { result: unknown[] }).result
    : raw && typeof raw === "object" && Array.isArray((raw as { leagues?: unknown[] }).leagues)
    ? (raw as { leagues: unknown[] }).leagues
    : [];

  for (const entry of list) {
    if (typeof entry === "string" && entry.trim()) {
      const id = entry.trim();
      if (!seen.has(id)) {
        seen.add(id);
        out.push({ id, text: id });
      }
      continue;
    }
    if (!entry || typeof entry !== "object") continue;
    const obj = entry as Record<string, unknown>;
    const idRaw = obj.id ?? obj.value ?? obj.name ?? obj.text;
    const textRaw = obj.text ?? obj.name ?? obj.value ?? obj.id;
    if (typeof idRaw !== "string" || !idRaw.trim()) continue;
    const id = idRaw.trim();
    if (seen.has(id)) continue;
    seen.add(id);
    const item: LeagueEntry = {
      id,
      text: typeof textRaw === "string" && textRaw.trim() ? textRaw.trim() : id,
    };
    const divPrice = Number(obj.divinePrice);
    if (Number.isFinite(divPrice) && divPrice > 0) {
      item.divinePrice = divPrice;
    }
    out.push(item);
  }

  return out;
}

async function fetchLeagues(
  // deno-lint-ignore no-explicit-any
  adminClient: any,
): Promise<LeagueEntry[]> {
  const cached = await cacheGet(adminClient, "leagues_v1");
  if (Array.isArray(cached) && cached.length > 0) {
    return cached as LeagueEntry[];
  }

  // 1) Try PoE2Scout
  try {
    const res = await fetch("https://api.poe2scout.com/api/leagues", {
      headers: { Accept: "application/json", "User-Agent": USER_AGENT },
      signal: AbortSignal.timeout(5000),
    });
    if (res.ok) {
      const json = await res.json();
      const normalized = normalizeLeagueList(json);
      if (normalized.length > 0) {
        await cacheSet(adminClient, "leagues_v1", normalized, 1800);
        return normalized;
      }
    }
  } catch {
    // try next source
  }

  // 2) Try GGG Trade2 leagues
  try {
    const res = await fetch("https://www.pathofexile.com/api/trade2/data/leagues", {
      headers: { Accept: "application/json", "User-Agent": USER_AGENT },
      signal: AbortSignal.timeout(5000),
    });
    if (res.ok) {
      const json = await res.json();
      const normalized = normalizeLeagueList(json);
      if (normalized.length > 0) {
        await cacheSet(adminClient, "leagues_v1", normalized, 1800);
        return normalized;
      }
    }
  } catch {
    // fall through to static fallback
  }

  return FALLBACK_LEAGUES;
}

async function fetchDivineToExaltedRate(
  // deno-lint-ignore no-explicit-any
  adminClient: any,
  league: string,
  knownLeagues?: LeagueEntry[],
): Promise<{ divineToExalted: number; updatedAt: string }> {
  const cacheKey = `rates_v1_${sanitizeCacheKeyPart(league || "default")}`;
  const cached = await cacheGet(adminClient, cacheKey);
  if (
    cached &&
    typeof cached.divineToExalted === "number" &&
    Number.isFinite(cached.divineToExalted) &&
    cached.divineToExalted > 0
  ) {
    return {
      divineToExalted: cached.divineToExalted,
      updatedAt:
        typeof cached.updatedAt === "string"
          ? cached.updatedAt
          : new Date().toISOString(),
    };
  }

  // Check if already provided on leagues payload
  const fromLeague = knownLeagues?.find(
    (l) => l.id.toLowerCase() === league.toLowerCase() && typeof l.divinePrice === "number" && l.divinePrice > 0,
  );
  if (fromLeague?.divinePrice) {
    const rate = {
      divineToExalted: Math.round(fromLeague.divinePrice * 10) / 10,
      updatedAt: new Date().toISOString(),
    };
    await cacheSet(adminClient, cacheKey, rate, 600);
    return rate;
  }

  // Try PoE2Scout currency endpoint
  try {
    const url = `https://api.poe2scout.com/api/items/currency/currency?league=${encodeURIComponent(league)}`;
    const res = await fetch(url, {
      headers: { Accept: "application/json", "User-Agent": USER_AGENT },
      signal: AbortSignal.timeout(5000),
    });
    if (res.ok) {
      const json = await res.json();
      const items = Array.isArray(json)
        ? json
        : Array.isArray(json?.items)
        ? json.items
        : [];
      const divineItem = items.find((item: Record<string, unknown>) => {
        const name = String(item?.text ?? item?.name ?? item?.apiId ?? "").toLowerCase();
        return name.includes("divine");
      });
      const rawPrice = Number(
        divineItem?.currentPrice ??
          divineItem?.price ??
          divineItem?.value ??
          divineItem?.exaltedValue,
      );
      if (Number.isFinite(rawPrice) && rawPrice >= 1) {
        const rate = {
          divineToExalted: Math.round(rawPrice * 10) / 10,
          updatedAt: new Date().toISOString(),
        };
        await cacheSet(adminClient, cacheKey, rate, 600);
        return rate;
      }
    }
  } catch {
    // fallback to default
  }

  return {
    divineToExalted: 100,
    updatedAt: new Date().toISOString(),
  };
}

function extractGeminiOutputText(respJson: Record<string, unknown>): string {
  if (typeof respJson.output_text === "string" && respJson.output_text.trim()) {
    return respJson.output_text.trim();
  }

  const steps = Array.isArray(respJson.steps) ? respJson.steps : [];
  const trailingParts: string[] = [];

  for (let i = steps.length - 1; i >= 0; i--) {
    const step = steps[i] as Record<string, unknown>;
    if (step?.type !== "model_output") {
      if (trailingParts.length > 0) break;
      continue;
    }
    const content = Array.isArray(step.content) ? step.content : [];
    const stepTexts: string[] = [];
    for (const part of content) {
      if (
        part &&
        typeof part === "object" &&
        (part as Record<string, unknown>).type === "text" &&
        typeof (part as Record<string, unknown>).text === "string"
      ) {
        stepTexts.push((part as { text: string }).text);
      }
    }
    if (stepTexts.length > 0) {
      trailingParts.unshift(stepTexts.join(""));
    }
  }

  return trailingParts.join("").trim();
}

function stripJsonFences(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith("```")) {
    return trimmed
      .replace(/^```(?:json)?\s*/i, "")
      .replace(/\s*```$/, "")
      .trim();
  }
  return trimmed;
}

function normalizeCurrencyToExalted(
  amount: number,
  currency: string,
  divineToExalted: number,
  chaosToExalted = 5,
): number {
  const c = currency.toLowerCase();
  if (c === "divine" || c === "div") return amount * divineToExalted;
  if (c === "chaos") return amount * chaosToExalted;
  if (c === "mirror") return amount * divineToExalted * 500;
  if (c === "exalted" || c === "exalt" || c === "ex") return amount;
  if (c === "regal") return amount * 0.25;
  if (c === "alch" || c === "alchemy") return amount * 0.2;
  if (c === "aug" || c === "transmute") return amount * 0.05;
  return amount;
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[mid - 1] + sorted[mid]) / 2
    : sorted[mid];
}

function roundPrice(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return val < 10 ? Math.round(val * 10) / 10 : Math.round(val);
}

function isCloudflareOrRateLimit(res: Response, bodyText: string): boolean {
  if (res.status === 429 || res.status === 403 || res.status === 503) {
    return true;
  }
  const cfMitigated = res.headers.get("cf-mitigated");
  if (cfMitigated) return true;
  const contentType = res.headers.get("content-type") ?? "";
  if (contentType.includes("text/html")) {
    const lower = bodyText.toLowerCase();
    if (
      lower.includes("cloudflare") ||
      lower.includes("just a moment") ||
      lower.includes("challenge")
    ) {
      return true;
    }
  }
  return false;
}

function parseTrade2Listing(
  raw: Record<string, unknown>,
  divineToExalted: number,
): NormalizedListing | null {
  const listing = raw?.listing as Record<string, unknown> | undefined;
  const item = raw?.item as Record<string, unknown> | undefined;
  const price = listing?.price as Record<string, unknown> | undefined;
  const amount = Number(price?.amount);
  const currency = typeof price?.currency === "string" ? price.currency : "exalted";
  if (!Number.isFinite(amount) || amount <= 0) return null;

  const priceType = String(price?.type ?? "").toLowerCase();
  const buyoutType: NormalizedListing["buyoutType"] =
    listing?.method === "instant" || priceType.includes("instant") || priceType === "securable"
      ? "securable"
      : priceType.includes("b/o") || priceType.includes("price")
      ? "whisper"
      : priceType.includes("offer")
      ? "offer"
      : "unknown";

  const mods: string[] = [];
  for (const field of ["implicitMods", "explicitMods", "runeMods", "fracturedMods", "desecratedMods"]) {
    const arr = item?.[field];
    if (Array.isArray(arr)) {
      for (const m of arr) {
        if (typeof m === "string" && m.trim()) mods.push(m.trim());
      }
    }
  }

  const pseudoMods: string[] = [];
  let weightedSum: number | null = null;
  const rawPseudo = item?.pseudoMods;
  if (Array.isArray(rawPseudo)) {
    for (const pm of rawPseudo) {
      const desc = typeof pm === "string"
        ? pm.trim()
        : pm && typeof pm === "object" && typeof (pm as Record<string, unknown>).description === "string"
        ? String((pm as Record<string, unknown>).description).trim()
        : "";
      if (desc) {
        pseudoMods.push(desc);
        const sumMatch = desc.match(/Sum:\s*([0-9]+(?:\.[0-9]+)?)/i);
        if (sumMatch) {
          weightedSum = Math.round(Number(sumMatch[1]) * 10) / 10;
        }
      }
    }
  }
  if (weightedSum === null && typeof listing?.weight === "number" && Number.isFinite(listing.weight)) {
    weightedSum = Math.round(listing.weight * 10) / 10;
  }

  return {
    id: typeof raw.id === "string" ? raw.id : "",
    amount,
    currency,
    normalizedExalted: roundPrice(
      normalizeCurrencyToExalted(amount, currency, divineToExalted),
    ),
    buyoutType,
    indexedAt: typeof listing?.indexed === "string" ? listing.indexed : null,
    itemName: typeof item?.name === "string" ? item.name : "",
    baseType: typeof item?.typeLine === "string"
      ? item.typeLine
      : typeof item?.baseType === "string"
      ? item.baseType
      : "",
    corrupted: Boolean(item?.corrupted),
    mods: mods.slice(0, 8),
    pseudoMods: pseudoMods.slice(0, 4),
    weightedSum,
    isOutlier: false,
  };
}

function summarizeListingsWithOutlierFilter(
  listings: NormalizedListing[],
  isWeightedSort = false,
) {
  if (listings.length === 0) {
    return {
      priceEstimate: null,
      listings: [] as NormalizedListing[],
    };
  }

  const refSlice = listings.length >= 4 ? listings.slice(2, 10) : listings;
  const refMedian = median(refSlice.map((l) => l.normalizedExalted));

  let filteredOutliers = 0;
  const flagged = listings.map((entry, idx) => {
    let isOutlier = false;
    let outlierReason: string | undefined;
    // Never flag top weighted-sum upgrade matches as price-fixer outliers
    if (!isWeightedSort && listings.length >= 4 && idx < 3 && refMedian > 0) {
      if (entry.normalizedExalted < refMedian * 0.3) {
        isOutlier = true;
        outlierReason = "Extrem unter Median (< 30%)";
      } else if (
        entry.buyoutType !== "securable" &&
        entry.normalizedExalted < refMedian * 0.45
      ) {
        isOutlier = true;
        outlierReason = "Wahrscheinlicher Price-Fixer (< 45%, kein Instant-Buyout)";
      }
    }
    if (isOutlier) filteredOutliers++;
    return { ...entry, isOutlier, outlierReason };
  });

  const clean = flagged.filter((l) => !l.isOutlier);
  const pool = clean.length > 0 ? clean : flagged;
  const sortedPrices = pool.map((l) => l.normalizedExalted).sort((a, b) => a - b);

  const quickSell = roundPrice(sortedPrices[0]);
  const fairMedian = roundPrice(median(sortedPrices));
  const highEndIdx = Math.min(
    sortedPrices.length - 1,
    Math.floor(sortedPrices.length * 0.75),
  );
  const highEnd = roundPrice(sortedPrices[highEndIdx]);

  return {
    priceEstimate: {
      currency: "exalted",
      quickSell,
      fairMedian,
      highEnd,
      sampleSize: pool.length,
      filteredOutliers,
    },
    listings: flagged,
  };
}

async function fetchScoutUniquePrice(
  league: string,
  itemName: string,
): Promise<{ name: string; currentPrice: number; currency: string } | null> {
  if (!itemName.trim()) return null;
  try {
    const url = `https://api.poe2scout.com/api/items/unique?league=${encodeURIComponent(league)}&search=${encodeURIComponent(itemName.trim())}`;
    const res = await fetch(url, {
      headers: { Accept: "application/json", "User-Agent": USER_AGENT },
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) return null;
    const json = await res.json();
    const items = Array.isArray(json)
      ? json
      : Array.isArray(json?.items)
      ? json.items
      : [];
    const target = itemName.trim().toLowerCase();
    const match = items.find((it: Record<string, unknown>) =>
      String(it?.name ?? it?.text ?? "").trim().toLowerCase() === target
    );
    const price = Number(match?.currentPrice ?? match?.price ?? match?.exaltedValue);
    if (!match || !Number.isFinite(price) || price <= 0) return null;
    return {
      name: String(match.name ?? match.text ?? itemName),
      currentPrice: roundPrice(price),
      currency: "exalted",
    };
  } catch {
    return null;
  }
}

Deno.serve(async (req: Request) => {
  const corsHeaders = getCorsHeaders(req);

  // 1. CORS Preflight
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  // 2. Strict Auth Guard (single authorized owner)
  const authHeader = req.headers.get("authorization") ?? "";
  const bearerMatch = authHeader.match(/^Bearer\s+(.+)$/i);
  const token = bearerMatch?.[1]?.trim();

  if (!token) {
    return jsonResponse(
      { ok: false, error: "Authorization Bearer token required." },
      401,
      corsHeaders,
    );
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const supabaseAnonKey =
    Deno.env.get("SUPABASE_ANON_KEY") ??
    Deno.env.get("SUPABASE_PUBLISHABLE_KEY") ??
    "";
  const supabaseServiceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

  if (!supabaseUrl || !supabaseAnonKey || !supabaseServiceRoleKey) {
    return jsonResponse(
      { ok: false, error: "Server configuration incomplete." },
      500,
      corsHeaders,
    );
  }

  const authClient = createClient(supabaseUrl, supabaseAnonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: userData, error: userError } = await authClient.auth.getUser(token);
  if (userError || !userData?.user) {
    return jsonResponse(
      { ok: false, error: "Invalid or expired authentication token." },
      401,
      corsHeaders,
    );
  }

  if (userData.user.email?.toLowerCase() !== OWNER_EMAIL) {
    return jsonResponse(
      { ok: false, error: "Forbidden: unauthorized account." },
      403,
      corsHeaders,
    );
  }

  // 3. Only AFTER auth succeeds, create adminClient with service_role
  const adminClient = createClient(supabaseUrl, supabaseServiceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // 4. Parse body & route action
  let body: Record<string, unknown> = {};
  if (req.method !== "GET" && req.method !== "HEAD") {
    try {
      const parsed = await req.json();
      if (parsed && typeof parsed === "object") {
        body = parsed as Record<string, unknown>;
      }
    } catch {
      body = {};
    }
  }

  const action = resolveAction(req, body);
  if (!action) {
    return jsonResponse(
      { ok: false, error: "Missing or unsupported action." },
      400,
      corsHeaders,
    );
  }

  // ── ACTION: config ────────────────────────────────────────────────
  if (action === "config") {
    const envKey = Deno.env.get("GEMINI_API_KEY")?.trim();
    const { data: vaultHasKey } = await adminClient.rpc(
      "rpc_vault_has_gemini_key",
    );
    const hasGeminiKey = Boolean(envKey) || Boolean(vaultHasKey);

    const leagues = await fetchLeagues(adminClient);
    const requestedLeague =
      typeof body.league === "string" && body.league.trim()
        ? body.league.trim()
        : leagues[0]?.id ?? "Standard";
    const currencyRates = await fetchDivineToExaltedRate(
      adminClient,
      requestedLeague,
      leagues,
    );

    return jsonResponse(
      {
        ok: true,
        hasGeminiKey,
        model: GEMINI_MODEL,
        leagues,
        currencyRates,
      },
      200,
      corsHeaders,
    );
  }

  // ── ACTION: vault-key ─────────────────────────────────────────────
  if (action === "vault-key") {
    const apiKey = body.apiKey;
    if (typeof apiKey !== "string" || apiKey.trim().length < 20) {
      return jsonResponse(
        {
          ok: false,
          error:
            "Ungültiger Gemini API-Key (mindestens 20 Zeichen erforderlich).",
        },
        400,
        corsHeaders,
      );
    }

    const { error: vaultErr } = await adminClient.rpc(
      "rpc_vault_set_gemini_key",
      { p_secret: apiKey.trim() },
    );
    if (vaultErr) {
      return jsonResponse(
        { ok: false, error: "Fehler beim Speichern im Supabase Vault." },
        500,
        corsHeaders,
      );
    }

    return jsonResponse(
      { ok: true, hasGeminiKey: true },
      200,
      corsHeaders,
    );
  }

  // ── ACTION: fetch-pob-url (safe pobb.in / pastebin raw proxy) ─────
  if (action === "fetch-pob-url") {
    const rawUrl = typeof body.url === "string" ? body.url.trim() : "";
    let parsedUrl: URL;
    try {
      parsedUrl = new URL(rawUrl);
    } catch {
      return jsonResponse({ ok: false, error: "Ungültige URL." }, 400, corsHeaders);
    }

    const host = parsedUrl.hostname.toLowerCase();
    if (
      parsedUrl.protocol !== "https:" ||
      (host !== "pobb.in" && host !== "www.pobb.in" && host !== "pastebin.com" && host !== "www.pastebin.com")
    ) {
      return jsonResponse(
        { ok: false, error: "Es werden nur https://pobb.in/ oder https://pastebin.com/ Links unterstützt." },
        400,
        corsHeaders,
      );
    }

    const cleanPath = parsedUrl.pathname.replace(/\/+$/, "");
    let fetchTarget = "";
    if (host.includes("pobb.in")) {
      fetchTarget = cleanPath.endsWith("/raw")
        ? `https://pobb.in${cleanPath}`
        : `https://pobb.in${cleanPath}/raw`;
    } else {
      const pasteId = cleanPath.replace(/^\/raw\//, "").replace(/^\//, "");
      if (!pasteId || !/^[A-Za-z0-9]+$/.test(pasteId)) {
        return jsonResponse({ ok: false, error: "Ungültiger pastebin.com-Link." }, 400, corsHeaders);
      }
      fetchTarget = `https://pastebin.com/raw/${pasteId}`;
    }

    try {
      const res = await fetch(fetchTarget, {
        headers: { Accept: "text/plain", "User-Agent": USER_AGENT },
        signal: AbortSignal.timeout(6000),
      });
      if (!res.ok) {
        return jsonResponse(
          { ok: false, error: `PoB-Link konnte nicht geladen werden (HTTP ${res.status}).` },
          502,
          corsHeaders,
        );
      }
      const pobCode = (await res.text()).trim();
      if (!pobCode) {
        return jsonResponse({ ok: false, error: "Der PoB-Link lieferte keinen Inhalt." }, 502, corsHeaders);
      }
      return jsonResponse({ ok: true, pobCode }, 200, corsHeaders);
    } catch {
      return jsonResponse(
        { ok: false, error: "Zeitüberschreitung beim Laden des PoB-Links." },
        504,
        corsHeaders,
      );
    }
  }

  // ── ACTION: analyze (Stage 1 — Gemini Helium Interactions API v1) ─
  if (action === "analyze") {
    const parsedItem = (body.parsedItem ?? null) as Record<string, unknown> | null;
    const reducedAnalysis = (body.reducedAnalysis ?? null) as Record<string, unknown> | null;
    const characterContext = (body.characterContext ?? null) as Record<string, unknown> | null;
    const mode = body.mode === "upgrade" ? "upgrade" : "pricecheck";
    const phase = body.phase === "endgame" ? "endgame" : "leveling";

    const heuristicVerdict =
      typeof reducedAnalysis?.heuristicVerdict === "string" &&
      VALID_VERDICTS.has(reducedAnalysis.heuristicVerdict)
        ? reducedAnalysis.heuristicVerdict
        : mode === "upgrade"
        ? "upgrade_target"
        : "situational";
    const heuristicExplanationDe =
      typeof reducedAnalysis?.heuristicExplanationDe === "string" &&
      reducedAnalysis.heuristicExplanationDe.trim()
        ? reducedAnalysis.heuristicExplanationDe.trim()
        : "Kein Gemini-Key im Cloud-Tresor hinterlegt – regelbasierte Bewertung aktiv.";

    let geminiKey = "";
    try {
      const { data: vaultKey } = await adminClient.rpc(
        "rpc_vault_get_gemini_key",
      );
      if (typeof vaultKey === "string" && vaultKey.trim()) {
        geminiKey = vaultKey.trim();
      }
    } catch {
      // fall back to env
    }
    if (!geminiKey) {
      geminiKey = Deno.env.get("GEMINI_API_KEY")?.trim() ?? "";
    }

    if (!geminiKey) {
      return jsonResponse(
        {
          ok: true,
          source: "heuristic-fallback",
          verdict: heuristicVerdict,
          explanationDe: heuristicExplanationDe,
          archetypes: [],
        },
        200,
        corsHeaders,
      );
    }

    const compactSummary = {
      mode,
      phase,
      ...(characterContext ? { characterContext } : {}),
      item: parsedItem
        ? {
            rarity: parsedItem.rarity,
            itemClass: parsedItem.itemClass,
            tradeCategory: parsedItem.tradeCategory,
            name: parsedItem.name,
            baseType: parsedItem.baseType,
            itemLevel: parsedItem.itemLevel,
            requirements: parsedItem.requirements,
            weapon: parsedItem.weapon,
            defense: parsedItem.defense,
            flags: parsedItem.flags,
            mods: Array.isArray(parsedItem.mods)
              ? parsedItem.mods.slice(0, 14).map((m: Record<string, unknown>) => ({
                  section: m.section,
                  statId: m.statId,
                  rawLine: m.rawLine,
                  primaryValue: m.primaryValue,
                }))
              : [],
          }
        : null,
      reducedAnalysis: reducedAnalysis
        ? {
            rollBufferPct: reducedAnalysis.rollBufferPct,
            heuristicVerdict,
            minWeightScore: reducedAnalysis.minWeightScore,
            maxLevel: reducedAnalysis.maxLevel,
            upgradeFocus: reducedAnalysis.upgradeFocus,
            equipmentFilters: reducedAnalysis.equipmentFilters,
            statFilters: Array.isArray(reducedAnalysis.statFilters)
              ? reducedAnalysis.statFilters.slice(0, 14).map((s: Record<string, unknown>) => ({
                  id: s.id,
                  label: s.label,
                  rollValue: s.rollValue,
                  min: s.min,
                  enabled: s.enabled,
                  reasonTag: s.reasonTag,
                }))
              : [],
          }
        : null,
    };

    const systemInstruction =
      mode === "upgrade"
        ? "Du bist ein Path of Exile 2 (Patch 1.0) Upgrade-Berater. " +
          "Der Spieler sucht ein spürbares Upgrade für genau diesen Item-Slot im gegebenen Level-/Budget-Rahmen. " +
          "Nutze characterContext (Level, Klasse, Resistenzen, Skills), falls vorhanden, und nenne konkret die 2–3 wichtigsten Ziel-Stats für diesen Slot (z. B. fehlende Resistenzen, Life/ES, Movement Speed bei Boots, +Skill-Levels bei Caster-Waffen). " +
          "Verwende als verdict bevorzugt upgrade_target. Antworte auf Deutsch in maximal 2 kurzen, klaren Sätzen."
        : phase === "leveling"
        ? "Du bist ein Path of Exile 2 (Patch 1.0) Trade-Experte. " +
          "Der Spieler befindet sich in der Kampagne / Leveling-Phase (Akt 1–6) und möchte lernen, gute Leveling-Items realistisch für 1–5 Exalted zu handeln. " +
          "Bewerte das Item RELATIV zu seinem Level-Requirement / Item-Level (nicht nach Endgame-T15-Maßstab!). " +
          "Starke Leveling-Kombis (z. B. 20–25% Movement Speed + Leben/Resis, +1/+2/+3 Caster-Skills, Spirit, solide DPS fürs Level) sind valuable oder situational. " +
          "Echter Müll ohne klare Synergie oder mit sehr schwachen Rolls bleibt ehrlich vendor. " +
          "Antworte auf Deutsch in maximal 2 kurzen, klaren Sätzen und behalte englische Mod-Namen bei."
        : "Du bist ein strenger Path of Exile 2 (Patch 1.0) Endgame-Trade-Experte (Atlas/Maps). " +
          "Bewerte strikt nach Endgame-Maßstab (hohes iLvl, starke Tiers, echte Markt-Nachfrage ab mehreren Exalted/Divine); schwache oder Low-Level-Items sind konsequent vendor. " +
          "Prüfe klassenübergreifende Meta-Synergien. " +
          "Antworte auf Deutsch in maximal 2 kurzen, klaren Sätzen und behalte englische Mod-Namen bei.";

    try {
      const geminiRes = await fetch(GEMINI_INTERACTIONS_URL, {
        method: "POST",
        headers: {
          "x-goog-api-key": geminiKey,
          "Api-Revision": GEMINI_API_REVISION,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: GEMINI_MODEL,
          store: false,
          system_instruction: systemInstruction,
          input: JSON.stringify(compactSummary),
          generation_config: { thinking_level: "low" },
          response_format: {
            type: "text",
            mime_type: "application/json",
            schema: {
              type: "object",
              properties: {
                verdict: {
                  type: "string",
                  enum: [
                    "valuable",
                    "situational",
                    "craft_base",
                    "vendor",
                    "upgrade_target",
                  ],
                },
                explanationDe: { type: "string" },
                archetypes: { type: "array", items: { type: "string" } },
                recommendedStatIds: {
                  type: "array",
                  items: { type: "string" },
                },
              },
              required: ["verdict", "explanationDe", "archetypes"],
            },
          },
        }),
        signal: AbortSignal.timeout(15000),
      });

      if (!geminiRes.ok) {
        return jsonResponse(
          {
            ok: true,
            source: "heuristic-fallback",
            verdict: heuristicVerdict,
            explanationDe: heuristicExplanationDe,
            archetypes: [],
            upstreamStatus: geminiRes.status,
          },
          200,
          corsHeaders,
        );
      }

      const respJson = (await geminiRes.json()) as Record<string, unknown>;
      const rawText = extractGeminiOutputText(respJson);
      if (!rawText) {
        throw new Error("Empty model output");
      }

      const parsed = JSON.parse(stripJsonFences(rawText)) as Record<string, unknown>;
      const verdict =
        typeof parsed.verdict === "string" && VALID_VERDICTS.has(parsed.verdict)
          ? parsed.verdict
          : heuristicVerdict;
      const explanationDe =
        typeof parsed.explanationDe === "string" && parsed.explanationDe.trim()
          ? parsed.explanationDe.trim()
          : heuristicExplanationDe;
      const archetypes = Array.isArray(parsed.archetypes)
        ? parsed.archetypes.filter((a): a is string => typeof a === "string").slice(0, 6)
        : [];
      const recommendedStatIds = Array.isArray(parsed.recommendedStatIds)
        ? parsed.recommendedStatIds
            .filter((s): s is string => typeof s === "string")
            .slice(0, 6)
        : [];

      return jsonResponse(
        {
          ok: true,
          source: GEMINI_MODEL,
          verdict,
          explanationDe,
          archetypes,
          recommendedStatIds,
        },
        200,
        corsHeaders,
      );
    } catch {
      return jsonResponse(
        {
          ok: true,
          source: "heuristic-fallback",
          verdict: heuristicVerdict,
          explanationDe: heuristicExplanationDe,
          archetypes: [],
        },
        200,
        corsHeaders,
      );
    }
  }

  // ── ACTION: market-scan (Stage 2 — Trade2 API + Outlier Filter) ───
  if (action === "market-scan") {
    const league =
      typeof body.league === "string" && body.league.trim()
        ? body.league.trim()
        : "Standard";
    const queryPayload = body.queryPayload;
    const rarity = typeof body.rarity === "string" ? body.rarity : "";
    const itemName = typeof body.itemName === "string" ? body.itemName : "";

    if (!queryPayload || typeof queryPayload !== "object") {
      return jsonResponse(
        { ok: false, error: "queryPayload object is required." },
        400,
        corsHeaders,
      );
    }

    const hash = await sha256Hex(JSON.stringify({ league, queryPayload }));
    const cacheKey = `scan_${hash}`;
    const cached = await cacheGet(adminClient, cacheKey);
    if (cached && cached.ok === true) {
      return jsonResponse({ ...cached, cached: true }, 200, corsHeaders);
    }

    const { divineToExalted } = await fetchDivineToExaltedRate(adminClient, league);
    const scoutUniqueEstimate =
      rarity.toLowerCase() === "unique" && itemName
        ? await fetchScoutUniquePrice(league, itemName)
        : null;

    const searchUrl = `https://www.pathofexile.com/api/trade2/search/poe2/${encodeURIComponent(league)}`;
    let searchRes: Response;
    let searchBodyText = "";
    try {
      searchRes = await fetch(searchUrl, {
        method: "POST",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
          "User-Agent": USER_AGENT,
        },
        body: JSON.stringify(queryPayload),
        signal: AbortSignal.timeout(10000),
      });
      searchBodyText = await searchRes.text();
    } catch {
      return jsonResponse(
        {
          ok: true,
          source: "fallback",
          rateLimited: true,
          divineToExalted,
          messageDe:
            "GGG Trade-API drosselt gerade Server-Anfragen (Cloudflare/Rate-Limit). Nutze direkt den 1-Klick-Trade-Link – der funktioniert ohne Limit!",
          priceEstimate: null,
          listings: [],
          ...(scoutUniqueEstimate ? { scoutUniqueEstimate } : {}),
        },
        200,
        corsHeaders,
      );
    }

    if (isCloudflareOrRateLimit(searchRes, searchBodyText)) {
      return jsonResponse(
        {
          ok: true,
          source: "fallback",
          rateLimited: true,
          divineToExalted,
          messageDe:
            "GGG Trade-API drosselt gerade Server-Anfragen (Cloudflare/Rate-Limit). Nutze direkt den 1-Klick-Trade-Link – der funktioniert ohne Limit!",
          priceEstimate: null,
          listings: [],
          ...(scoutUniqueEstimate ? { scoutUniqueEstimate } : {}),
        },
        200,
        corsHeaders,
      );
    }

    if (!searchRes.ok) {
      return jsonResponse(
        {
          ok: true,
          source: "fallback",
          rateLimited: false,
          divineToExalted,
          upstreamStatus: searchRes.status,
          messageDe:
            "GGG Trade-Suche konnte nicht ausgeführt werden. Öffne die Suche direkt über den 1-Klick-Trade-Link.",
          priceEstimate: null,
          listings: [],
          ...(scoutUniqueEstimate ? { scoutUniqueEstimate } : {}),
        },
        200,
        corsHeaders,
      );
    }

    let searchJson: Record<string, unknown>;
    try {
      searchJson = JSON.parse(searchBodyText) as Record<string, unknown>;
    } catch {
      return jsonResponse(
        {
          ok: true,
          source: "fallback",
          rateLimited: true,
          divineToExalted,
          messageDe:
            "GGG Trade-API drosselt gerade Server-Anfragen (Cloudflare/Rate-Limit). Nutze direkt den 1-Klick-Trade-Link – der funktioniert ohne Limit!",
          priceEstimate: null,
          listings: [],
          ...(scoutUniqueEstimate ? { scoutUniqueEstimate } : {}),
        },
        200,
        corsHeaders,
      );
    }

    const searchId = typeof searchJson.id === "string" ? searchJson.id : "";
    const resultIds = Array.isArray(searchJson.result)
      ? searchJson.result.filter((id): id is string => typeof id === "string")
      : [];
    const totalMatches =
      typeof searchJson.total === "number" ? searchJson.total : resultIds.length;
    const shortTradeUrl = searchId
      ? `https://www.pathofexile.com/trade2/search/poe2/${encodeURIComponent(league)}/${encodeURIComponent(searchId)}`
      : null;

    if (!searchId || resultIds.length === 0) {
      const emptyPayload = {
        ok: true,
        source: "trade2",
        searchId,
        shortTradeUrl,
        divineToExalted,
        totalMatches,
        priceEstimate: null,
        listings: [],
        ...(scoutUniqueEstimate ? { scoutUniqueEstimate } : {}),
      };
      await cacheSet(adminClient, cacheKey, emptyPayload, 600);
      return jsonResponse(emptyPayload, 200, corsHeaders);
    }

    const fetchIds = resultIds.slice(0, 10);
    const fetchUrl = `https://www.pathofexile.com/api/trade2/fetch/${fetchIds.join(",")}?query=${encodeURIComponent(searchId)}&realm=poe2`;

    let fetchRes: Response;
    let fetchBodyText = "";
    try {
      fetchRes = await fetch(fetchUrl, {
        headers: { Accept: "application/json", "User-Agent": USER_AGENT },
        signal: AbortSignal.timeout(10000),
      });
      fetchBodyText = await fetchRes.text();
    } catch {
      return jsonResponse(
        {
          ok: true,
          source: "fallback",
          rateLimited: true,
          searchId,
          shortTradeUrl,
          divineToExalted,
          totalMatches,
          messageDe:
            "GGG Trade-API drosselt gerade Server-Anfragen (Cloudflare/Rate-Limit). Nutze direkt den 1-Klick-Trade-Link – der funktioniert ohne Limit!",
          priceEstimate: null,
          listings: [],
          ...(scoutUniqueEstimate ? { scoutUniqueEstimate } : {}),
        },
        200,
        corsHeaders,
      );
    }

    if (isCloudflareOrRateLimit(fetchRes, fetchBodyText) || !fetchRes.ok) {
      return jsonResponse(
        {
          ok: true,
          source: "fallback",
          rateLimited: true,
          searchId,
          shortTradeUrl,
          divineToExalted,
          totalMatches,
          messageDe:
            "GGG Trade-API drosselt gerade Server-Anfragen (Cloudflare/Rate-Limit). Nutze direkt den 1-Klick-Trade-Link – der funktioniert ohne Limit!",
          priceEstimate: null,
          listings: [],
          ...(scoutUniqueEstimate ? { scoutUniqueEstimate } : {}),
        },
        200,
        corsHeaders,
      );
    }

    let normalizedListings: NormalizedListing[] = [];
    try {
      const fetchJson = JSON.parse(fetchBodyText) as { result?: unknown[] };
      const rawResults = Array.isArray(fetchJson?.result) ? fetchJson.result : [];
      for (const rawEntry of rawResults) {
        if (!rawEntry || typeof rawEntry !== "object") continue;
        const parsed = parseTrade2Listing(
          rawEntry as Record<string, unknown>,
          divineToExalted,
        );
        if (parsed) normalizedListings.push(parsed);
      }
    } catch {
      normalizedListings = [];
    }

    const qp = queryPayload as { sort?: Record<string, unknown> };
    const isWeightedSort = Boolean(qp?.sort && Object.prototype.hasOwnProperty.call(qp.sort, "statgroup.0"));
    const { priceEstimate, listings } =
      summarizeListingsWithOutlierFilter(normalizedListings, isWeightedSort);

    const payload = {
      ok: true,
      source: "trade2",
      searchId,
      shortTradeUrl,
      divineToExalted,
      totalMatches,
      isWeightedSort,
      priceEstimate,
      listings,
      ...(scoutUniqueEstimate ? { scoutUniqueEstimate } : {}),
    };
    await cacheSet(adminClient, cacheKey, payload, 600);
    return jsonResponse(payload, 200, corsHeaders);
  }

  return jsonResponse({ ok: false, error: "Unhandled action." }, 400, corsHeaders);
});
