import { MatchCard } from "@/components/match-card";
import { groupMatchesByCompetition, isUpcomingMatch, passesFilters, sortMatches } from "@/lib/filter-matches";
import { BOOKS, LEAGUES, MATCHES, modelRecord } from "@/lib/price";
import { useDesk } from "@/lib/desk-store";
import { ExpandedFixtures } from "@/components/expanded-fixtures";

const TOOLS = [
  "Preferred betting site",
  "League categories",
  "Ready-made predictions",
  "Upcoming games",
  "Recent results",
  "Expected goals",
  "Your site’s 1X2 odds",
  "Decimal, fractional, American",
  "Result, BTTS or goals",
  "Minimum edge",
  "Sort by edge, kickoff, competition then kickoff, chance, xG",
  "Watchlist",
  "Kickoff countdown",
  "Most likely score",
  "Double chance",
  "Short, mid or long price",
  "Model record on recent games",
  "Value-only at your site",
  "Stake from your bank",
  "Best price elsewhere",
  "Fair price against your price",
  "Demo price tape",
  "Search",
  "Absence notes",
];

const ADVANCED_LENSES = [
  "Weighted recent form",
  "Season xG attack",
  "Season xG defence",
  "Dixon–Coles low-score correction",
  "Home advantage adjustment",
  "Away scoring adjustment",
  "League-position gap",
  "Named-absence impact",
  "Finishing regression",
  "Save/defence regression",
  "Goal-difference rate",
  "Last-two momentum",
  "Win/loss streak context",
  "Close-table draw lift",
  "Open-match scenario",
  "Tight-match scenario",
  "Both-defences leak check",
  "Both-defences strength check",
  "Sample-size shrinkage",
  "Home/away class gap",
  "Consensus probability blend",
  "1X2 bookmaker margin removal",
  "Odds-to-model value comparison",
];

export function Ready() {
  const league = useDesk((s) => s.league);
  const query = useDesk((s) => s.query);
  const bookId = useDesk((s) => s.bookId);
  const marketFocus = useDesk((s) => s.marketFocus);
  const sortKey = useDesk((s) => s.sortKey);
  const minEdge = useDesk((s) => s.minEdge);
  const onlyValue = useDesk((s) => s.onlyValue);
  const watch = useDesk((s) => s.watch);
  const watchOnly = useDesk((s) => s.watchOnly);
  const record = modelRecord();
  const bookName = BOOKS.find((book) => book.id === bookId)?.name ?? "your site";
  const competitionCount = new Set(MATCHES.map((match) => match.code)).size;

  const rows = sortMatches(
    MATCHES.filter((match) =>
      isUpcomingMatch(match) && passesFilters(match, {
        league,
        query,
        bookId,
        marketFocus,
        minEdge,
        onlyValue,
        watchOnly,
        watch,
      }),
    ),
    sortKey,
    bookId,
    marketFocus,
  );

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="font-display text-4xl">Predictions, already read</h1>
        <p className="mt-2 max-w-2xl text-pretty text-muted">
          Every fixture currently in the board’s catalogue is available here; filters can narrow the
          view, but lower-probability games are not silently removed. The call is a probability at{" "}
          {bookName}, not a correct bet. Recent record: the model’s likely result landed{" "}
          {record.hit} of {record.n}. Open the AI-style prediction lab on a match card for 25 local
          model formulas, 17 additional diagnostics, agreement and stress tests, plus public odds
          references where an exact match is available.
        </p>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <CoverageStat value={String(MATCHES.length)} label="Bundled fixture cards" />
        <CoverageStat value={String(competitionCount)} label="Bundled competitions" />
        <CoverageStat value="19" label="Local prediction models" />
        <CoverageStat value="4" label="Odds source choices" />
      </div>
      <p className="text-xs text-muted">
        The bundled cards are the app’s verified local prediction set, not every bookmaker match.
        The expanded schedule below merges live API-Football, The Odds API, and Betika public
        schedule rows for today and tomorrow, then falls back to public league schedules. Exact
        team profiles receive the full prediction lab; unmatched rows are labeled as limited-data.
      </p>
      <ExpandedFixtures />
      <details className="rounded-card border border-line bg-surface p-4">
        <summary className="cursor-pointer text-sm font-medium">Desk tools on this board</summary>
        <ul className="mt-3 grid gap-1 text-sm text-muted sm:grid-cols-2">
          {TOOLS.map((tool) => (
            <li key={tool}>{tool}</li>
          ))}
        </ul>
      </details>
      <details className="rounded-card border border-line bg-surface p-4">
        <summary className="cursor-pointer text-sm font-medium">
          23 additional statistical lenses
        </summary>
        <p className="mt-2 text-sm text-muted">
          These are explainable statistical checks calculated from the fixture data in this app.
          They are not 23 separate AI services, and their agreement does not guarantee a result.
        </p>
        <ol className="mt-3 grid gap-2 text-sm text-muted sm:grid-cols-2">
          {ADVANCED_LENSES.map((lens, index) => (
            <li key={lens}>
              <span className="mr-2 text-signal">{String(index + 1).padStart(2, "0")}</span>
              {lens}
            </li>
          ))}
        </ol>
      </details>
      {rows.length === 0 ? (
        <p className="rounded-card border border-line bg-surface px-4 py-8 text-center text-muted">
          Nothing in this category clears the filters. Widen the edge or turn off value-only.
        </p>
      ) : sortKey === "competition" ? (
        groupMatchesByCompetition(rows).map(({ code, rows: group }) => (
          <section key={code} className="flex flex-col gap-3">
            <h2 className="font-display text-2xl">
              {LEAGUES.find((item) => item.code === code)?.label ?? code} · {group.length} games
            </h2>
            <div className="grid gap-3 md:grid-cols-2">
              {group.map((match) => (
                <MatchCard key={match.id} match={match} />
              ))}
            </div>
          </section>
        ))
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {rows.map((match) => (
            <MatchCard key={match.id} match={match} />
          ))}
        </div>
      )}
    </div>
  );
}

function CoverageStat({ value, label }: { value: string; label: string }) {
  return (
    <div className="rounded-card border border-line bg-raised p-3">
      <p className="font-display text-2xl tabular-nums text-signal">{value}</p>
      <p className="mt-1 text-xs text-muted">{label}</p>
    </div>
  );
}
