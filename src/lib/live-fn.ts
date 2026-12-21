import { createServerFn } from "@tanstack/react-start";
import { env } from "./env.server";
import { ProviderFailure, providerGet } from "./data-providers.server";

export type VerifiedLiveGame = { id: string; league: string; code: string; home: string; away: string; kickoffAt: string; minute: number; half: string; homeScore: number; awayScore: number; sources: string[] };
export type LiveFeedReply = { games: VerifiedLiveGame[]; checkedAt: string; unavailable: string[] };
const SPORTS: [string, string, string][] = [["soccer_epl", "EPL", "Premier League"], ["soccer_efl_champ", "CHP", "Championship"], ["soccer_germany_bundesliga", "BUN", "Bundesliga"], ["soccer_spain_la_liga", "LAL", "La Liga"], ["soccer_italy_serie_a", "SEA", "Serie A"], ["soccer_france_ligue_one", "FRA", "Ligue 1"], ["soccer_netherlands_eredivisie", "ERE", "Eredivisie"], ["soccer_portugal_primeira_liga", "POR", "Primeira Liga"]];
const inPlayStatus = new Set(["1H", "HT", "2H", "ET", "BT", "P", "LIVE", "IN_PLAY"]);
const ESPN_LEAGUES: [string, string][] = [["eng.1", "English Premier League"], ["eng.2", "English Championship"], ["esp.1", "Spanish LALIGA"], ["ger.1", "German Bundesliga"], ["ita.1", "Italian Serie A"], ["fra.1", "French Ligue 1"], ["ned.1", "Dutch Eredivisie"], ["por.1", "Portuguese Primeira Liga"], ["uefa.champions", "UEFA Champions League"], ["usa.1", "MLS"], ["mex.1", "Liga MX"], ["bra.1", "Brazilian Serie A"], ["arg.1", "Argentine Primera División"], ["col.1", "Colombian Primera A"], ["tur.1", "Turkish Süper Lig"], ["bel.1", "Belgian Pro League"], ["sco.1", "Scottish Premiership"], ["sau.1", "Saudi Pro League"], ["jpn.1", "J.League"], ["kor.1", "K League 1"], ["aus.1", "A-League"]];
const normalize = (value: string) => value.toLowerCase().replace(/\b(fc|afc|cf|sc|the)\b/g, "").replace(/[^a-z0-9]/g, "");
const samePair = (a: string, b: string, c: string, d: string) => normalize(a) === normalize(c) && normalize(b) === normalize(d);
const minuteFromKickoff = (kickoffAt: string) => { const elapsed = Math.max(0, Math.floor((Date.now() - Date.parse(kickoffAt)) / 60000)); if (elapsed >= 45 && elapsed <= 46) return { minute: 45, half: "Half-time" }; if (elapsed > 45 && elapsed < 60) return { minute: elapsed, half: "2nd half" }; if (elapsed >= 90) return { minute: elapsed, half: "Added time" }; return { minute: elapsed, half: "1st half" }; };
const failureText = (provider: string, error: unknown) => {
  if (error instanceof ProviderFailure) {
    if (error.code === "quota") return `${provider}: usage quota exhausted — prices paused until the plan resets or is upgraded`;
    if (error.code === "unauthorized") return `${provider}: API key rejected — replace the key for this provider`;
    if (error.code === "forbidden") return `${provider}: account access denied (HTTP 403)`;
    if (error.code === "rate-limited") return `${provider}: rate limit reached; retry later`;
    if (error.code === "timeout") return `${provider}: request timed out`;
    return `${provider}: ${error.message.replace(`${provider}: `, "")}`;
  }
  return `${provider}: request failed`;
};

async function apiFootball(): Promise<{ games: VerifiedLiveGame[]; error?: string }> {
  const key = env("API_FOOTBALL_KEY");
  if (!key) return { games: [], error: "API-Football: key not configured" };
  try {
    const body = await providerGet<any>("API-Football", "https://v3.football.api-sports.io/fixtures?live=all", { "x-apisports-key": key, Accept: "application/json" });
    if (Object.keys(body.errors ?? {}).length) {
      const detail = Object.values(body.errors).join("; ");
      const rejected = /application key|token|key/i.test(detail);
      return { games: [], error: rejected ? "API-Football: API key rejected — replace API_FOOTBALL_KEY" : `API-Football: ${detail}` };
    }
    return { games: (body.response ?? []).flatMap((row: any) => { const status = row.fixture?.status?.short; const home = row.teams?.home?.name, away = row.teams?.away?.name, kickoffAt = row.fixture?.date; if (!home || !away || !kickoffAt || !inPlayStatus.has(status)) return []; return [{ id: `af-live-${row.fixture.id}`, league: row.league?.name ?? "Live football", code: String(row.league?.id ?? "LIVE"), home, away, kickoffAt: new Date(kickoffAt).toISOString(), minute: Number(row.fixture?.status?.elapsed ?? 0), half: status === "HT" ? "Half-time" : status === "2H" ? "2nd half" : status === "ET" ? "Extra time" : "1st half", homeScore: Number(row.goals?.home ?? 0), awayScore: Number(row.goals?.away ?? 0), sources: ["API-Football"] }]; }) };
  } catch (error) { return { games: [], error: failureText("API-Football", error) }; }
}

async function oddsApi(): Promise<{ games: VerifiedLiveGame[]; error?: string }> {
  const key = env("ODDS_API_KEY");
  if (!key) return { games: [], error: "The Odds API: key not configured" };
  const games: VerifiedLiveGame[] = [];
  let unreachable = 0;
  for (const [sport, code, league] of SPORTS) {
    try {
      const rows = await providerGet<any[]>("The Odds API", `https://api.the-odds-api.com/v4/sports/${sport}/scores/?apiKey=${encodeURIComponent(key)}&daysFrom=1`, { Accept: "application/json" });
      for (const row of rows) { if (row.completed || !row.commence_time || !row.home_team || !row.away_team) continue; const kickoffAt = new Date(row.commence_time).toISOString(); const elapsed = (Date.now() - Date.parse(kickoffAt)) / 60000; if (elapsed < 0 || elapsed > 150 || !Array.isArray(row.scores) || row.scores.length < 2) continue; const clock = minuteFromKickoff(kickoffAt); const scoreFor = (name: string) => Number(row.scores?.find((score: any) => score.name === name)?.score ?? 0); games.push({ id: `odds-live-${row.id}`, league: row.sport_title ?? league, code, home: row.home_team, away: row.away_team, kickoffAt, minute: clock.minute, half: clock.half, homeScore: scoreFor(row.home_team), awayScore: scoreFor(row.away_team), sources: ["The Odds API"] }); }
    } catch (error) {
      // Quota, a rejected key and an authorisation failure are identical for
      // every competition: report once instead of naming all eight.
      if (error instanceof ProviderFailure && ["quota", "unauthorized", "forbidden"].includes(error.code)) {
        return { games, error: failureText("The Odds API", error) };
      }
      unreachable += 1;
      if (unreachable === SPORTS.length) return { games, error: `${failureText("The Odds API", error)} (${league})` };
    }
  }
  return { games };
}

async function footballData(): Promise<{ games: VerifiedLiveGame[]; error?: string }> {
  const key = env("FOOTBALL_DATA_KEY");
  if (!key) return { games: [], error: "football-data.org: key not configured" };
  const games: VerifiedLiveGame[] = [];
  try {
    for (const [competition, code, league] of [["PL", "EPL", "Premier League"], ["BL1", "BUN", "Bundesliga"], ["PD", "LAL", "La Liga"], ["SA", "SEA", "Serie A"]] as const) {
      const body = await providerGet<any>("football-data.org", `https://api.football-data.org/v4/competitions/${competition}/matches?status=IN_PLAY`, { "X-Auth-Token": key, Accept: "application/json" });
      for (const row of body.matches ?? []) { if (!row.utcDate || !row.homeTeam?.name || !row.awayTeam?.name) continue; const clock = minuteFromKickoff(row.utcDate); games.push({ id: `fd-live-${row.id}`, league: row.competition?.name ?? league, code, home: row.homeTeam.name, away: row.awayTeam.name, kickoffAt: new Date(row.utcDate).toISOString(), minute: clock.minute, half: "Live · clock estimated from kickoff", homeScore: Number(row.score?.fullTime?.home ?? 0), awayScore: Number(row.score?.fullTime?.away ?? 0), sources: ["football-data.org"] }); }
    }
    return { games };
  } catch (error) { return { games: [], error: failureText("football-data.org", error) }; }
}
type EspnEvent = { id?: string; date?: string; status?: { displayClock?: string; period?: number; type?: { state?: string; description?: string; shortDetail?: string; name?: string } }; competitions?: Array<{ competitors?: Array<{ homeAway?: string; score?: string; team?: { displayName?: string } }> }> };
const espnClock = (event: EspnEvent) => {
  const raw = event.status?.displayClock?.trim() ?? "";
  const match = raw.match(/^(\d{1,3})(?::\d{2})?/);
  if (match) return Number(match[1]);
  return event.status?.period === 2 ? 46 : 1;
};
async function espnPublic(): Promise<{ games: VerifiedLiveGame[]; error?: string }> {
  const games: VerifiedLiveGame[] = [];
  const failures: string[] = [];
  await Promise.all(ESPN_LEAGUES.map(async ([leagueCode, leagueName]) => {
    try {
      const body = await providerGet<{ events?: EspnEvent[] }>("ESPN public scoreboard", `https://site.api.espn.com/apis/site/v2/sports/soccer/${leagueCode}/scoreboard`, { Accept: "application/json" });
      for (const event of body.events ?? []) {
        const status = event.status?.type;
        if (!status || !["in", "live"].includes(status.state ?? "") || status.name === "STATUS_HALFTIME" && !status.description) continue;
        const competition = event.competitions?.[0];
        const home = competition?.competitors?.find((team) => team.homeAway === "home");
        const away = competition?.competitors?.find((team) => team.homeAway === "away");
        if (!event.id || !event.date || !home?.team?.displayName || !away?.team?.displayName) continue;
        games.push({ id: `espn-live-${event.id}`, league: leagueName, code: `ESPN-${leagueCode}`, home: home.team.displayName, away: away.team.displayName, kickoffAt: new Date(event.date).toISOString(), minute: espnClock(event), half: status.description ?? status.shortDetail ?? "Live", homeScore: Number(home.score ?? 0), awayScore: Number(away.score ?? 0), sources: ["ESPN public scoreboard"] });
      }
    } catch (error) { failures.push(failureText(`ESPN ${leagueName}`, error)); }
  }));
  return { games, error: failures.length === ESPN_LEAGUES.length ? "ESPN public scoreboard: all league feeds were unavailable" : undefined };
}

export const getVerifiedLiveGames = createServerFn({ method: "GET" }).handler(async (): Promise<LiveFeedReply> => {
  const [api, odds, football, espn] = await Promise.all([apiFootball(), oddsApi(), footballData(), espnPublic()]);
  const merged: VerifiedLiveGame[] = [];
  for (const game of [...api.games, ...odds.games, ...football.games, ...espn.games]) { const existing = merged.find((item) => samePair(item.home, item.away, game.home, game.away)); if (!existing) merged.push(game); else { const sources = [...new Set([...existing.sources, ...game.sources])]; if (game.sources.includes("API-Football")) Object.assign(existing, game); existing.sources = sources; } }
  return { games: merged, checkedAt: new Date().toISOString(), unavailable: [...new Set([api.error, odds.error, football.error, espn.error].filter((value): value is string => Boolean(value)))] };
});
