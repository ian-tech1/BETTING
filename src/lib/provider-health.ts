/**
 * Provider health: classify upstream failures once, and stop hammering a
 * provider that has already refused this request.
 *
 * The live board used to surface one message per competition, so a single
 * exhausted Odds API key produced a wall of "HTTP 401" lines for every league
 * while each of those calls still burned a request. Classification here keeps
 * the reason ("quota", "invalid key", "rate limited") and the circuit lets the
 * caller skip the remaining leagues after the first definitive refusal.
 */

export type ProviderFailureKind =
  | "not-configured"
  | "invalid-key"
  | "quota"
  | "rate-limit"
  | "forbidden"
  | "network"
  | "upstream";

export type ProviderRefusal = {
  provider: string;
  kind: ProviderFailureKind;
  status?: number;
  /** Provider-supplied error code, e.g. OUT_OF_USAGE_CREDITS. */
  code?: string;
};

/** A refusal that will not improve by retrying another competition. */
export function isTerminalRefusal(refusal: ProviderRefusal) {
  return refusal.kind === "invalid-key" || refusal.kind === "quota" || refusal.kind === "forbidden";
}

/** Extract the provider's machine-readable error code from an error body. */
export function providerErrorCode(body: unknown): string | undefined {
  if (!body || typeof body !== "object") return undefined;
  const record = body as Record<string, unknown>;
  for (const key of ["error_code", "code", "status"]) {
    const value = record[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  // API-Football reports `{ errors: { token: "..." } }` with HTTP 200.
  const errors = record.errors;
  if (errors && typeof errors === "object" && Object.keys(errors as object).length > 0) return "API_FOOTBALL_ERROR";
  return undefined;
}

/** Human-readable reason, short enough for the live-board status line. */
export function describeRefusal(refusal: ProviderRefusal): string {
  const { provider } = refusal;
  switch (refusal.kind) {
    case "not-configured":
      return `${provider}: no API key configured`;
    case "invalid-key":
      return `${provider}: API key rejected — replace ${keyName(provider)}`;
    case "quota":
      return `${provider}: usage quota exhausted — prices paused until the plan resets or is upgraded`;
    case "rate-limit":
      return `${provider}: rate limited — retrying on the next refresh`;
    case "forbidden":
      return `${provider}: account not authorised for this endpoint`;
    case "network":
      return `${provider}: could not be reached`;
    default:
      return `${provider}: upstream error${refusal.status ? ` (HTTP ${refusal.status})` : ""}`;
  }
}

function keyName(provider: string) {
  if (/odds/i.test(provider)) return "ODDS_API_KEY";
  if (/api-football/i.test(provider)) return "API_FOOTBALL_KEY";
  if (/football-data/i.test(provider)) return "FOOTBALL_DATA_KEY";
  if (/sportmonks/i.test(provider)) return "SPORTMONKS_API_KEY";
  return "the provider key";
}

/** Map an HTTP response plus body to a refusal kind. */
export function classifyResponse(provider: string, status: number, body: unknown): ProviderRefusal {
  const code = providerErrorCode(body);
  if (code === "OUT_OF_USAGE_CREDITS" || code === "OUT_OF_USAGE") {
    return { provider, kind: "quota", status, code };
  }
  if (status === 401) {
    // The Odds API answers an exhausted free plan with 401, not 429.
    return { provider, kind: code && /credit|quota|usage/i.test(code) ? "quota" : "invalid-key", status, code };
  }
  if (status === 403) return { provider, kind: "forbidden", status, code };
  if (status === 429) return { provider, kind: "rate-limit", status, code };
  if (status >= 500) return { provider, kind: "upstream", status, code };
  return { provider, kind: "upstream", status, code };
}

/** Map a thrown network error to a refusal kind. */
export function classifyError(provider: string, error: unknown): ProviderRefusal {
  const candidate = error as { name?: string; message?: string } | null;
  if (candidate?.name === "TimeoutError" || /timeout|aborted/i.test(candidate?.message ?? "")) {
    return { provider, kind: "network" };
  }
  return { provider, kind: "network" };
}

/**
 * Per-request circuit breaker. One instance lives for a single server call, so
 * a refusal in this render stops the remaining competitions but the next
 * refresh tries the provider again.
 */
export class ProviderCircuit {
  private readonly tripped = new Map<string, ProviderRefusal>();

  /** Record a refusal; returns true when it is terminal for this request. */
  trip(refusal: ProviderRefusal): boolean {
    if (!isTerminalRefusal(refusal)) return false;
    if (!this.tripped.has(refusal.provider)) this.tripped.set(refusal.provider, refusal);
    return true;
  }

  isTripped(provider: string) {
    return this.tripped.has(provider);
  }

  refusalFor(provider: string) {
    return this.tripped.get(provider);
  }

  /** One message per provider, in the order they failed. */
  messages(): string[] {
    return [...this.tripped.values()].map(describeRefusal);
  }

  /** Merge into a caller's own `unavailable` list without duplicating. */
  mergeInto(target: string[]) {
    for (const message of this.messages()) if (!target.includes(message)) target.push(message);
  }
}

/** Friendly competition label for a The Odds API sport key. */
export function sportLabel(sport: string) {
  return sport.replace(/^soccer_/, "").replace(/_/g, " ");
}
