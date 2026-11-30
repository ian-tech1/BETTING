import { env } from "./env.server";

export type ProviderFailureCode = "not-configured" | "unauthorized" | "quota" | "forbidden" | "rate-limited" | "upstream" | "timeout" | "empty";
export class ProviderFailure extends Error {
  constructor(public readonly provider: string, public readonly code: ProviderFailureCode, public readonly status?: number, detail?: string) {
    super(`${provider}: ${detail ?? code}`);
    this.name = "ProviderFailure";
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const safeDetail = (value: unknown) => String(value ?? "").replace(/https?:\/\/\S+/g, "provider").slice(0, 180);

/** Server-only JSON request helper. Retries only transient failures; auth failures fail fast. */
export async function providerGet<T = unknown>(provider: string, url: string, headers: Record<string, string> = {}, attempts = 2): Promise<T> {
  let last: unknown;
  for (let attempt = 0; attempt <= attempts; attempt += 1) {
    try {
      const response = await fetch(url, { headers, signal: AbortSignal.timeout(8000) });
      const body = await response.json().catch(() => null) as any;
      if (response.ok) {
        if (body == null) throw new ProviderFailure(provider, "empty", response.status, "empty response");
        return body as T;
      }
      // An exhausted plan is not a bad key: The Odds API answers it with 401
      // plus error_code OUT_OF_USAGE_CREDITS, and retrying only burns requests.
      if (typeof body?.error_code === "string" && /credit|quota|usage/i.test(body.error_code)) {
        throw new ProviderFailure(provider, "quota", response.status, "usage quota exhausted");
      }
      if (response.status === 401) throw new ProviderFailure(provider, "unauthorized", 401, "invalid or rejected API key");
      if (response.status === 403) throw new ProviderFailure(provider, "forbidden", 403, "access denied for this account or endpoint");
      if (response.status === 429) throw new ProviderFailure(provider, "rate-limited", 429, "rate limit reached");
      last = new ProviderFailure(provider, "upstream", response.status, safeDetail(body?.message ?? `HTTP ${response.status}`));
      if (response.status < 500 || attempt === attempts) throw last;
    } catch (error) {
      if (error instanceof ProviderFailure && ["unauthorized", "quota", "forbidden", "rate-limited", "empty"].includes(error.code)) throw error;
      last = error;
      if (attempt === attempts) break;
    }
    await sleep(250 * 2 ** attempt);
  }
  if (last instanceof DOMException && last.name === "TimeoutError") throw new ProviderFailure(provider, "timeout", undefined, "request timed out");
  if (last instanceof Error && /timeout|aborted/i.test(last.message)) throw new ProviderFailure(provider, "timeout", undefined, "request timed out");
  throw new ProviderFailure(provider, "upstream", undefined, "request failed after retry");
}

export async function fetchMarketOdds(sportKey = "soccer_epl") {
  const key = env("ODDS_API_KEY");
  if (!key) return null;
  return providerGet(`The Odds API`, `https://api.the-odds-api.com/v4/sports/${sportKey}/odds/?apiKey=${encodeURIComponent(key)}&regions=eu,uk&markets=h2h&oddsFormat=decimal`);
}

export async function fetchApiFootball(path: "injuries" | "standings" | "fixtures", params: Record<string, string | number>) {
  const key = env("API_FOOTBALL_KEY");
  if (!key) return null;
  const qs = new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)])).toString();
  return providerGet("API-Football", `https://v3.football.api-sports.io/${path}?${qs}`, { "x-apisports-key": key, Accept: "application/json" });
}

export async function fetchResults(competition = "PL", dateFrom?: string, dateTo?: string) {
  const key = env("FOOTBALL_DATA_KEY");
  if (!key) return null;
  const q = new URLSearchParams({ status: "FINISHED", ...(dateFrom && { dateFrom }), ...(dateTo && { dateTo }) });
  return providerGet("football-data.org", `https://api.football-data.org/v4/competitions/${competition}/matches?${q}`, { "X-Auth-Token": key, Accept: "application/json" });
}

export const providerStatus = () => ({
  odds: !!env("ODDS_API_KEY"),
  apiFootball: !!env("API_FOOTBALL_KEY"),
  footballData: !!env("FOOTBALL_DATA_KEY"),
  sportMonks: !!env("SPORTMONKS_API_KEY"),
});
