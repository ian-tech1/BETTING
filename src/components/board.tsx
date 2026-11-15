import { useMemo, useState } from "react";
import { MatchCard } from "@/components/match-card";
import { groupMatchesByCompetition, isUpcomingMatch, matchDateKey, passesFilters, sortMatches } from "@/lib/filter-matches";
import { LEAGUES, MATCHES } from "@/lib/price";
import { useDesk } from "@/lib/desk-store";
import { ExpandedFixtures } from "@/components/expanded-fixtures";

export function Board() {
  const [selectedDate, setSelectedDate] = useState("ALL");
  const league = useDesk((s) => s.league);
  const query = useDesk((s) => s.query);
  const bookId = useDesk((s) => s.bookId);
  const marketFocus = useDesk((s) => s.marketFocus);
  const sortKey = useDesk((s) => s.sortKey);
  const minEdge = useDesk((s) => s.minEdge);
  const onlyValue = useDesk((s) => s.onlyValue);
  const watch = useDesk((s) => s.watch);
  const watchOnly = useDesk((s) => s.watchOnly);
  const onlyDesk = useDesk((s) => s.onlyDesk);
  const day = useDesk((s) => s.day);
  const rows = sortMatches(
    MATCHES.filter((match) => {
      if (day !== "ALL" && match.day !== day) return false;
      if (!isUpcomingMatch(match)) return false;
      if (selectedDate !== "ALL" && matchDateKey(match) !== selectedDate) return false;
      if (onlyDesk && !match.desk) return false;
      return passesFilters(match, {
        league,
        query,
        bookId,
        marketFocus,
        minEdge,
        onlyValue,
        watchOnly,
        watch,
      });
    }),
    sortKey,
    bookId,
    marketFocus,
  );
  const competitionCount = new Set(MATCHES.map((match) => match.code)).size;
  const days = ["Midweek", "Saturday", "Sunday"] as const;
  const availableDates = useMemo(
    () => Array.from(new Set(MATCHES.filter((match) => isUpcomingMatch(match)).map(matchDateKey).filter((date): date is string => Boolean(date)))).sort(),
    [],
  );

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="font-display text-4xl">Upcoming games</h1>
        <p className="mt-2 max-w-2xl text-pretty text-muted">
          {rows.length} of {MATCHES.length} bundled fixture cards in this view across{" "}
          {competitionCount} competitions. {MATCHES.filter((match) => match.desk).length} have an
          illustrative demo price in the 1.70–3.75 band. The expanded schedule below merges live
          API-Football, The Odds API, and Betika public schedule rows for current today/tomorrow
          coverage; it is not a complete 1xBet event feed.
        </p>
      </div>
      <DatePicker selectedDate={selectedDate} setSelectedDate={setSelectedDate} availableDates={availableDates} />
      <ExpandedFixtures />
      {rows.length === 0 ? (
        <p className="rounded-card border border-line bg-surface px-4 py-8 text-center text-muted">
          No upcoming game matches those filters.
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
      ) : sortKey === "kickoff" ? (
        days.map((day) => {
          const group = rows.filter((match) => match.day === day);
          if (group.length === 0) return null;
          return (
            <section key={day} className="flex flex-col gap-3">
              <h2 className="font-display text-2xl">{day}</h2>
              <div className="grid gap-3 md:grid-cols-2">
                {group.map((match) => (
                  <MatchCard key={match.id} match={match} />
                ))}
              </div>
            </section>
          );
        })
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

function DatePicker({ selectedDate, setSelectedDate, availableDates }: { selectedDate: string; setSelectedDate: (value: string) => void; availableDates: string[] }) {
  const today = new Date().toISOString().slice(0, 10);
  const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  const options = [["ALL", "All upcoming"], [today, "Today"], [tomorrow, "Tomorrow"]];
  return (
    <section className="rounded-card border border-line bg-surface p-4" aria-label="Choose fixture date">
      <div className="flex flex-wrap items-center gap-2">
        <p className="mr-2 text-sm font-medium">Browse games by date</p>
        {options.map(([value, label]) => (
          <button key={value} type="button" onClick={() => setSelectedDate(value)} className={`h-10 rounded-full px-3 text-xs ${selectedDate === value ? "bg-signal text-ink" : "border border-line text-fg"}`}>{label}</button>
        ))}
        <label className="flex h-10 items-center gap-2 rounded-full border border-line px-3 text-xs text-muted">Specific date
          <input type="date" value={selectedDate === "ALL" ? "" : selectedDate} min={today} onChange={(event) => setSelectedDate(event.target.value || "ALL")} className="bg-transparent text-fg outline-none" />
        </label>
      </div>
      <p className="mt-2 text-xs text-muted">{availableDates.length ? `${availableDates.length} future dates are available in the bundled catalogue.` : "No future bundled cards remain; use the live expanded schedule below to load current fixtures."}</p>
    </section>
  );
}
