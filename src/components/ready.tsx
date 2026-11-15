import { MatchCard } from "@/components/match-card";
import { groupMatchesByCompetition, isUpcomingMatch, passesFilters, sortMatches } from "@/lib/filter-matches";
import { BOOKS, LEAGUES, MATCHES } from "@/lib/price";
import { useDesk } from "@/lib/desk-store";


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
  const bookName = BOOKS.find((book) => book.id === bookId)?.name ?? "your site";
  const futureMatches = MATCHES.filter((match) => isUpcomingMatch(match));
  const catalogue = futureMatches.length ? futureMatches : MATCHES;

  const rows = sortMatches(
    catalogue.filter((match) =>
      passesFilters(match, {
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
        <h1 className="font-display text-4xl">Ready games</h1>
        <p className="mt-2 text-sm text-muted">All available analysed games at {bookName}. Every game uses the same full prediction card as Upcoming.</p>
      </div>
      {rows.length === 0 ? (
        <p className="rounded-card border border-line bg-surface px-4 py-8 text-center text-muted">
          No game matches those filters. Widen the edge or turn off value-only.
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
