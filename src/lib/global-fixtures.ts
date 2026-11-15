import { createServerFn } from "@tanstack/react-start";
import { KICKOFF_ISO } from "@/data/kickoffs";
import { MATCHES } from "@/lib/price";
import { env } from "@/lib/env.server";

const COMPETITIONS = [
  { file: "en.1", code: "EPL", label: "English Premier League" },
  { file: "en.2", code: "CHP", label: "English Championship" },
  { file: "de.1", code: "BUN", label: "German Bundesliga" },
  { file: "es.1", code: "LAL", label: "Spanish La Liga" },
  { file: "fr.1", code: "FRA", label: "French Ligue 1" },
  { file: "it.1", code: "SEA", label: "Italian Serie A" },
  { file: "nl.1", code: "ERE", label: "Dutch Eredivisie" },
  { file: "pt.1", code: "POR", label: "Portuguese Primeira Liga" },
] as const;

const ROOT = "https://raw.githubusercontent.com/openfootball/football.json/master";
const CACHE_MS = 3 * 60 * 60 * 1000;

type FeedMatch = {
  date?: string;
  team1?: string;
  team2?: string;
  round?: string;
  score?: { ft?: [number, number] };
};

export type ExpandedFixture = {
  id: string;
  code: string;
  competition: string;
  date: string;
  home: string;
  away: string;
  round: string | null;
  sourceUrl: string;
  sourceKind?: "api-football" | "openfootball";
  kickoffAt?: string | null;
  status?: string | null;
};

export type ExpandedFixtureFeed = {
  season: string;
  from: string;
  through: string;
  checkedAt: string;
  source: string;
  competitions: { code: string; label: string; count: number }[];
  fixtures: ExpandedFixture[];
  unavailable: string[];
  today: string;
  tomorrow: string;
  liveProvider: boolean;
};

let cache: { at: number; feed: ExpandedFixtureFeed } | undefined;

function norm(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\b(nott'?m forest|nottingham forest)\b/g, "nottinghamforest")
    .replace(/\b(man city|manchester city)\b/g, "manchestercity")
    .replace(/\b(bayern|bayern munich)\b/g, "bayernmunich")
    .replace(/\b(tottenham hotspur|tottenham)\b/g, "tottenham")
    .replace(/\b(fc|afc|cf|sc|the)\b/g, "")
    .replace(/[^a-z0-9]/g, "");
}

function dayAfter(isoDate: string, days: number) {
  const date = new Date(`${isoDate}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function seasonFor(date: Date) {
  const year = date.getUTCFullYear();
  const start = date.getUTCMonth() >= 6 ? year : year - 1;
  return `${start}-${String(start + 1).slice(-2)}`;
}

async function loadApiFootballFixtures(from: string, through: string) {
  const key = env("API_FOOTBALL_KEY");
  if (!key) return { fixtures: [] as ExpandedFixture[], unavailable: [] as string[] };
  try {
    const query = new URLSearchParams({ from, to: through, timezone: "UTC" });
    const response = await fetch(`https://v3.football.api-sports.io/fixtures?${query}`, {
      headers: { "x-apisports-key": key, Accept: "application/json" },
      signal: AbortSignal.timeout(12000),
    });
    if (!response.ok) return { fixtures: [], unavailable: [`API-Football: source returned HTTP ${response.status}`] };
    const body = (await response.json()) as { response?: Array<{ fixture?: { id?: number; date?: string; status?: { short?: string } }; league?: { id?: number; name?: string; country?: string }; teams?: { home?: { name?: string }; away?: { name?: string } } }> };
    const fixtures: ExpandedFixture[] = [];
    for (const row of body.response ?? []) {
      const fixture = row.fixture;
      const home = row.teams?.home?.name?.trim();
      const away = row.teams?.away?.name?.trim();
      const kickoffAt = fixture?.date;
      const status = fixture?.status?.short ?? null;
      if (!fixture?.id || !kickoffAt || !home || !away || !/^\d{4}-\d{2}-\d{2}/.test(kickoffAt)) continue;
      if (["FT", "AET", "PEN", "PST", "CANC", "ABD"].includes(status ?? "")) continue;
      fixtures.push({
        id: `af-${fixture.id}`,
        code: `AF-${row.league?.id ?? "OTHER"}`,
        competition: `${row.league?.name ?? "Football"}${row.league?.country ? ` · ${row.league.country}` : ""}`,
        date: kickoffAt.slice(0, 10),
        home,
        away,
        round: null,
        sourceUrl: `https://www.api-football.com/fixtures/${fixture.id}`,
        sourceKind: "api-football",
        kickoffAt,
        status,
      });
    }
    return { fixtures, unavailable: [] as string[] };
  } catch {
    return { fixtures: [], unavailable: ["API-Football: source could not be reached"] };
  }
}

function existingKeys(year: number) {
  const entries = new Map<string, { home: string; away: string }[]>();
  for (const match of MATCHES) {
    const start = KICKOFF_ISO[match.id];
    const labelDate = match.dateLabel.match(
      /^(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)\s+(\d{1,2})\s+([A-Za-z]{3})$/i,
    );
    const month = labelDate
      ? [
          "Jan",
          "Feb",
          "Mar",
          "Apr",
          "May",
          "Jun",
          "Jul",
          "Aug",
          "Sep",
          "Oct",
          "Nov",
          "Dec",
        ].findIndex((name) => name.toLowerCase() === labelDate[2].toLowerCase())
      : -1;
    const date =
      start?.slice(0, 10) ??
      (labelDate && month >= 0
        ? `${year}-${String(month + 1).padStart(2, "0")}-${labelDate[1].padStart(2, "0")}`
        : null);
    if (!date) continue;
    const key = `${match.code}:${date}`;
    const matches = entries.get(key) ?? [];
    matches.push({ home: norm(match.home.name), away: norm(match.away.name) });
    entries.set(key, matches);
  }
  return entries;
}

function sameTeam(left: string, right: string) {
  return (
    left === right ||
    (Math.min(left.length, right.length) >= 5 && (left.includes(right) || right.includes(left)))
  );
}

async function loadFeed(): Promise<ExpandedFixtureFeed> {
  const now = new Date();
  const season = seasonFor(now);
  const from = now.toISOString().slice(0, 10);
  const tomorrow = dayAfter(from, 1);
  const through = dayAfter(from, 30);
  const api = await loadApiFootballFixtures(from, tomorrow);
  const existing = existingKeys(now.getUTCFullYear());
  const sourceByFile = new Map<string, ExpandedFixture[]>();
  const unavailable: string[] = [];
  let nextIndex = 0;

  const worker = async () => {
    while (nextIndex < COMPETITIONS.length) {
      const index = nextIndex++;
      const competition = COMPETITIONS[index];
      const sourceUrl = `${ROOT}/${season}/${competition.file}.json`;
      try {
        const response = await fetch(sourceUrl, {
          headers: { Accept: "application/json" },
          signal: AbortSignal.timeout(9000),
        });
        if (!response.ok) {
          unavailable.push(`${competition.code}: source returned HTTP ${response.status}`);
          continue;
        }
        const data = (await response.json()) as { matches?: FeedMatch[] };
        const rows = Array.isArray(data.matches) ? data.matches : [];
        const fixtures: ExpandedFixture[] = [];
        for (const row of rows) {
          if (
            !row.date ||
            row.date < from ||
            row.date > through ||
            row.score?.ft ||
            !row.team1?.trim() ||
            !row.team2?.trim()
          ) {
            continue;
          }
          const localMatches = existing.get(`${competition.code}:${row.date}`) ?? [];
          if (
            localMatches.some(
              (match) =>
                sameTeam(match.home, norm(row.team1!)) && sameTeam(match.away, norm(row.team2!)),
            )
          ) {
            continue;
          }
          fixtures.push({
            id: `of-${competition.file}-${row.date}-${norm(row.team1)}-${norm(row.team2)}`,
            code: competition.code,
            competition: competition.label,
            date: row.date,
            home: row.team1.trim(),
            away: row.team2.trim(),
            round: row.round?.trim() || null,
            sourceUrl,
            sourceKind: "openfootball",
            kickoffAt: null,
            status: null,
          });
        }
        sourceByFile.set(competition.file, fixtures);
      } catch {
        unavailable.push(`${competition.code}: source could not be reached`);
      }
    }
  };
  await Promise.all(Array.from({ length: 4 }, () => worker()));

  const allFixtures = [...api.fixtures, ...sourceByFile.values()].flat();
  const seen = new Set<string>();
  const fixtures = allFixtures.filter((fixture) => {
    const key = `${fixture.date}:${norm(fixture.home)}:${norm(fixture.away)}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).sort((a, b) => {
    const dateOrder = a.date.localeCompare(b.date);
    return dateOrder || a.competition.localeCompare(b.competition) || a.home.localeCompare(b.home);
  });
  const counts = new Map<string, number>();
  for (const fixture of fixtures) counts.set(fixture.code, (counts.get(fixture.code) ?? 0) + 1);
  const competitions = [
    ...COMPETITIONS.map((competition) => ({ code: competition.code, label: competition.label })),
    ...api.fixtures.map((fixture) => ({ code: fixture.code, label: fixture.competition })),
  ].filter((competition, index, list) => list.findIndex((item) => item.code === competition.code) === index);

  return {
    season,
    from,
    through,
    checkedAt: new Date().toISOString(),
    source: "https://github.com/openfootball/football.json",
    competitions: competitions.map((competition) => ({
      code: competition.code,
      label: competition.label,
      count: counts.get(competition.code) ?? 0,
    })),
    fixtures,
    unavailable: [...unavailable, ...api.unavailable],
    today: from,
    tomorrow,
    liveProvider: api.fixtures.length > 0,
  };
}

export const getExpandedFixtures = createServerFn({ method: "GET" }).handler(async () => {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.feed;
  const feed = await loadFeed();
  if (feed.fixtures.length) cache = { at: Date.now(), feed };
  return feed;
});
