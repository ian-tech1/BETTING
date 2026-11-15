import { formatOdds, pct } from "@/lib/format";
import { actualSide, quoteAt, RECENT, selectionName, shortMarket, type SettledMatch } from "@/lib/price";
import { useDesk } from "@/lib/desk-store";

export function Recent() {
  const league = useDesk((s) => s.league);
  const query = useDesk((s) => s.query);
  const bookId = useDesk((s) => s.bookId);
  const oddsFormat = useDesk((s) => s.oddsFormat);
  const setOpen = useDesk((s) => s.setOpen);
  const q = query.trim().toLowerCase();
  const rows = RECENT.filter((match) => {
    if (league !== "ALL" && match.code !== league) return false;
    if (!q) return true;
    return `${match.home.name} ${match.away.name}`.toLowerCase().includes(q);
  });
  const hit = rows.filter((match) => actualSide(match) === match.likely.market).length;

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="font-display text-4xl">Recent games</h1>
          <p className="mt-2 max-w-2xl text-pretty text-muted">
            Finished matches from 1–4 November. The score is the outcome. The line under it is what the model
            thought was most likely, and whether that call landed. These are historical baseline calls,
            not the live reconciled Final tip used on Ready/Upcoming. {hit} of {rows.length} in this filter.
        </p>
      </div>
      {rows.length === 0 ? (
        <p className="rounded-card border border-line bg-surface px-4 py-8 text-center text-muted">
          No result in this category.
        </p>
      ) : (
      <div className="flex flex-col gap-3">
        {rows.map((match) => (
          <ResultRow key={match.id} match={match} bookId={bookId} oddsFormat={oddsFormat} onOpen={() => setOpen(match.id)} />
        ))}
      </div>
      )}
    </div>
  );
}

function ResultRow({
  match,
  bookId,
  oddsFormat,
  onOpen,
}: {
  match: SettledMatch;
  bookId: ReturnType<typeof useDesk.getState>["bookId"];
  oddsFormat: ReturnType<typeof useDesk.getState>["oddsFormat"];
  onOpen: () => void;
}) {
  const actual = actualSide(match);
  const landed = actual === match.likely.market;
  const quote = quoteAt(match, bookId, match.likely.market);
  return (
    <button
      type="button"
      onClick={onOpen}
      className="grid w-full gap-3 rounded-card border border-line bg-surface p-4 text-left md:grid-cols-[auto_1fr_auto] md:items-center"
    >
      <p className="font-display text-3xl tabular-nums">
        {match.homeGoals}–{match.awayGoals}
      </p>
      <div>
        <p className="text-sm text-muted">
          {match.code} · {match.playedLabel} · xG {match.lambdaHome.toFixed(2)}–{match.lambdaAway.toFixed(2)}
        </p>
        <p className="font-medium">
          {match.home.name} v {match.away.name}
        </p>
        <p className="text-sm text-muted">
          Historical baseline called {selectionName(match, match.likely.market)} ({pct(match.likely.model)}) · result{" "}
          {shortMarket(match, actual)}
        </p>
      </div>
      <p className={"text-sm " + (landed ? "text-signal" : "text-muted")}>
        {landed ? "Call landed" : "Call missed"}
        <span className="mt-1 block tabular-nums text-fg">
          {quote.book} {formatOdds(quote.odds, oddsFormat)}
        </span>
      </p>
    </button>
  );
}
