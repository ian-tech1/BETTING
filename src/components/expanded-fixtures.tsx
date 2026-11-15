import { Fragment, useCallback, useEffect, useState } from "react";
import { LEAGUE_CODES, type Side } from "@/data/weekend";
import { getExpandedFixtures, type ExpandedFixtureFeed } from "@/lib/global-fixtures";
import { useDesk } from "@/lib/desk-store";
import { MATCHES } from "@/lib/price";
import { buildAdvancedReport, predictorPickLabel } from "@/lib/advanced-predictors";
import { lookupBoardOdds, type BoardOddsComparison } from "@/lib/bookmaker-odds";
import { FormPills } from "@/components/bits";

const XBET_URL = "https://1xbet.com/en/line/football";
const PAGE_SIZE = 2000;

function normalizedTeam(value: string) {
  return value.toLowerCase().replace(/\b(fc|afc|cf|sc|the)\b/g, "").replace(/[^a-z0-9]/g, "");
}

function fixtureModel(home: string, away: string) {
  const normalize = normalizedTeam;
  return MATCHES.find((match) => {
    const homeName = normalize(match.home.name);
    const awayName = normalize(match.away.name);
    const wantedHome = normalize(home);
    const wantedAway = normalize(away);
    return (homeName === wantedHome || homeName.includes(wantedHome) || wantedHome.includes(homeName)) &&
      (awayName === wantedAway || awayName.includes(wantedAway) || wantedAway.includes(awayName));
  });
}

function limitedSide(name: string): Side {
  return { name, short: name, pos: 10, form: [], xgFor: 1.35, xgAgainst: 1.35, gf: 0, ga: 0, played: 0, out: [] };
}

function fairOdds(report: ReturnType<typeof buildAdvancedReport>) {
  return { home: (1 / Math.max(report.ensemble.home, 0.01)).toFixed(2), draw: (1 / Math.max(report.ensemble.draw, 0.01)).toFixed(2), away: (1 / Math.max(report.ensemble.away, 0.01)).toFixed(2) };
}

function ExpandedFixtureOdds({ matchId }: { matchId: string }) {
  const [quote, setQuote] = useState<BoardOddsComparison | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);

  async function checkOdds() {
    if (loading || quote) return;
    setLoading(true);
    setFailed(false);
    try {
      setQuote(await lookupBoardOdds({ data: matchId }));
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }

  const available = quote?.betika.odds ?? quote?.sportpesa.odds;
  const source = quote?.betika.odds ? "Betika" : quote?.sportpesa.odds ? "SportPesa reference" : null;
  return (
    <div className="mt-3 border-t border-line pt-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-medium text-fg">Verified 1X2 odds check</p>
        <button type="button" onClick={() => void checkOdds()} disabled={loading || !!quote} className="min-h-9 rounded-full border border-line px-3 text-xs disabled:opacity-60">
          {loading ? "Checking odds…" : quote ? "Odds checked" : "Check available odds"}
        </button>
      </div>
      {failed ? <p className="mt-2 text-xs text-muted">Odds check failed. No estimated or demo prices are substituted.</p> : null}
      {quote ? available ? (
        <>
          <div className="mt-2 grid grid-cols-3 gap-2 text-center text-xs">
            <span className="rounded bg-raised p-2">1 · {available.home.toFixed(2)}</span>
            <span className="rounded bg-raised p-2">X · {available.draw.toFixed(2)}</span>
            <span className="rounded bg-raised p-2">2 · {available.away.toFixed(2)}</span>
          </div>
          <p className="mt-1 text-[11px] text-muted">{source} · {quote.betika.odds ? quote.betika.freshness : quote.sportpesa.freshness}. Verify with bookmaker before use.</p>
        </>
      ) : <p className="mt-2 text-xs text-muted">No exact current 1X2 quote was returned. {quote.betika.detail} {quote.sportpesa.detail}</p> : null}
    </div>
  );
}

export function ExpandedFixtures({ window = "today-tomorrow" }: { window?: "today-tomorrow" | "future" }) {
  const league = useDesk((state) => state.league);
  const sortKey = useDesk((state) => state.sortKey);
  const setLeague = useDesk((state) => state.setLeague);
  const query = useDesk((state) => state.query);
  const [feed, setFeed] = useState<ExpandedFixtureFeed | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [visible, setVisible] = useState(PAGE_SIZE);
  const [selectedDate, setSelectedDate] = useState("ALL");
  const [selectedMonth, setSelectedMonth] = useState("ALL");

  const active = league === "ALL" ? "ALL" : league;
  const selectedCompetition = feed?.competitions.find((item) => item.code === active);
  const rows = (feed?.fixtures ?? [])
    .filter((fixture) => {
      if (feed && window === "today-tomorrow" && fixture.date !== feed.today && fixture.date !== feed.tomorrow) return false;
      if (feed && window === "future" && fixture.date <= feed.tomorrow) return false;
      if (active !== "ALL" && fixture.code !== active) return false;
      if (selectedDate !== "ALL" && fixture.date !== selectedDate) return false;
      if (selectedMonth !== "ALL" && !fixture.date.startsWith(selectedMonth)) return false;
      if (!query.trim()) return true;
      const haystack =
        `${fixture.home} ${fixture.away} ${fixture.competition} ${fixture.code}`.toLowerCase();
      return haystack.includes(query.trim().toLowerCase());
    })
    .sort((a, b) => {
      if (sortKey === "competition") {
        const indexA = LEAGUE_CODES.indexOf(a.code as (typeof LEAGUE_CODES)[number]);
        const indexB = LEAGUE_CODES.indexOf(b.code as (typeof LEAGUE_CODES)[number]);
        if (indexA !== indexB) return indexA - indexB;
      }
      return (
        a.date.localeCompare(b.date) ||
        a.competition.localeCompare(b.competition) ||
        a.home.localeCompare(b.home)
      );
    });

  const loadFixtures = useCallback(async () => {
    if (loading || feed) return;
    setLoading(true);
    setError(false);
    try {
      setFeed(await getExpandedFixtures());
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }, [feed, loading]);

  useEffect(() => {
    if (feed || loading) return;
    void loadFixtures();
  }, [feed, loading, loadFixtures]);

  return (
    <section className="overflow-hidden rounded-card border border-line bg-surface">
      <div className="border-b border-line bg-raised p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="max-w-2xl">
            <p className="text-xs font-semibold uppercase tracking-[0.12em] text-signal">
              {window === "today-tomorrow" ? "Ready games · today and tomorrow" : "Upcoming games · after tomorrow"}
            </p>
            <h2 className="mt-1 font-display text-2xl">{window === "today-tomorrow" ? "Today and tomorrow by competition" : "Future games by competition"}</h2>
            <p className="mt-2 text-sm text-muted">{window === "today-tomorrow" ? "Only games scheduled today or tomorrow are shown." : "Only games after tomorrow are shown."} Open a game for its prediction details.</p>
          </div>
          {feed ? (
            <span className="rounded-full border border-line bg-surface px-3 py-2 text-sm tabular-nums text-fg">
              {feed.fixtures.length} games
            </span>
          ) : null}
        </div>

        {!feed ? (
          <button
            type="button"
            onClick={() => void loadFixtures()}
            disabled={loading}
            className="mt-4 h-11 rounded-full bg-signal px-5 text-sm font-semibold text-ink disabled:opacity-60"
          >
            {loading ? "Loading games…" : "Refresh games"}
          </button>
        ) : (
          <div className="mt-4 flex flex-col gap-3">
            <p className="text-xs text-muted">
              {rows.length} games available in this window across{" "}
              {feed.competitions.filter((item) => item.count > 0).length} supported competitions,{" "}
              {feed.from}–{feed.through}. {feed.liveProvider ? "Live provider rows are merged here first, with source labels and kickoff times." : "Configured live providers returned no rows; the public schedule fallback is shown."}
            </p>
            <div className="flex flex-wrap items-center gap-2" aria-label="Game date selector">
              <span className="text-xs font-medium text-fg">Browse games:</span>
              <button type="button" onClick={() => { setSelectedDate("ALL"); setSelectedMonth("ALL"); setVisible(PAGE_SIZE); }} className="h-9 rounded-full border border-line px-3 text-xs">{window === "today-tomorrow" ? "Today + tomorrow" : "All future"}</button>
              <button type="button" onClick={() => { setSelectedDate(new Date().toISOString().slice(0, 10)); setSelectedMonth("ALL"); setVisible(PAGE_SIZE); }} className="h-9 rounded-full border border-line px-3 text-xs">Today</button>
              <button type="button" onClick={() => { const date = new Date(); date.setUTCDate(date.getUTCDate() + 1); setSelectedDate(date.toISOString().slice(0, 10)); setSelectedMonth("ALL"); setVisible(PAGE_SIZE); }} className="h-9 rounded-full border border-line px-3 text-xs">Tomorrow</button>
              <label className="flex h-9 items-center gap-2 rounded-full border border-line px-3 text-xs text-muted">Date <input type="date" value={selectedDate === "ALL" ? "" : selectedDate} min={feed.from} max={feed.through} onChange={(event) => { setSelectedDate(event.target.value || "ALL"); setSelectedMonth("ALL"); setVisible(PAGE_SIZE); }} className="bg-transparent text-fg outline-none" /></label>
              <label className="flex h-9 items-center gap-2 rounded-full border border-line px-3 text-xs text-muted">Month <input type="month" value={selectedMonth === "ALL" ? "" : selectedMonth} onChange={(event) => { setSelectedMonth(event.target.value || "ALL"); setSelectedDate("ALL"); setVisible(PAGE_SIZE); }} className="bg-transparent text-fg outline-none" /></label>
            </div>
            <div
              className="flex gap-2 overflow-x-auto pb-1"
              aria-label="Game competitions"
            >
              <button
                type="button"
                aria-pressed={active === "ALL"}
                onClick={() => {
                  setLeague("ALL");
                  setVisible(PAGE_SIZE);
                }}
                className={
                  "h-10 shrink-0 rounded-full px-4 text-sm font-medium " +
                  (active === "ALL" ? "bg-signal text-ink" : "border border-line text-fg")
                }
              >
                All competitions · {feed.fixtures.length}
              </button>
              {feed.competitions
                .filter((item) => item.count > 0)
                .map((item) => (
                  <button
                    key={item.code}
                    type="button"
                    aria-pressed={active === item.code}
                    onClick={() => {
                      setLeague(item.code as typeof league);
                      setVisible(PAGE_SIZE);
                    }}
                    className={
                      "h-10 shrink-0 rounded-full px-4 text-sm font-medium " +
                      (active === item.code ? "bg-signal text-ink" : "border border-line text-fg")
                    }
                  >
                    {item.label} · {item.count}
                  </button>
                ))}
            </div>
          </div>
        )}
        {error ? (
          <p role="status" className="mt-3 text-sm text-muted">
            The live schedule source could not be reached. No live rows are being invented.
          </p>
        ) : null}
        {feed?.unavailable.length && rows.length === 0 ? (
          <p role="status" className="mt-3 text-xs text-muted">
            Live provider feeds are unavailable. No games were returned for this filter.
          </p>
        ) : null}
      </div>

      {feed ? (
        <div className="p-4 sm:p-5">
          {rows.length === 0 ? (
            <p className="rounded-card border border-line p-4 text-sm text-muted">
              {selectedCompetition
                ? `No ${selectedCompetition.label} games match this filter.`
                : "No games match this filter. Try All, Today, or Tomorrow."}
            </p>
          ) : (
            <>
              <div className="flex flex-col gap-4">
                {rows.slice(0, visible).map((fixture, index, visibleRows) => (
                  <Fragment key={fixture.id}>
                    {index === 0 || visibleRows[index - 1].date !== fixture.date ? (
                      <h3 className="font-display text-xl text-fg">
                        {fixture.date === feed.today ? "Today" : fixture.date === feed.tomorrow ? "Tomorrow" : new Date(`${fixture.date}T12:00:00Z`).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "short", timeZone: "UTC" })}
                      </h3>
                    ) : null}
                    {index === 0 || visibleRows[index - 1].date !== fixture.date || visibleRows[index - 1].competition !== fixture.competition ? (
                      <h4 className="-mb-1 mt-1 text-sm font-semibold uppercase tracking-wide text-signal">
                        {fixture.competition} · {visibleRows.filter((row) => row.date === fixture.date && row.competition === fixture.competition).length} games
                      </h4>
                    ) : null}
                    <article
                    className="grid gap-3 rounded-card border border-line bg-raised p-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="max-w-[70%] truncate rounded-full border border-line px-3 py-1 text-xs font-medium text-signal">
                        {fixture.competition}
                      </span>
                      <time
                        className="shrink-0 text-xs tabular-nums text-muted"
                        dateTime={fixture.date}
                      >
                        {new Date(`${fixture.date}T12:00:00Z`).toLocaleDateString(undefined, {
                          day: "numeric",
                          month: "short",
                          timeZone: "UTC",
                        })}
                      </time>
                    </div>
                    <div className="grid grid-cols-[1fr_auto_1fr] items-start gap-2">
                      <div>
                        <p className="break-words font-semibold leading-snug text-fg">{fixture.home}</p>
                        <FormPills form={fixtureModel(fixture.home, fixture.away)?.home.form ?? []} />
                      </div>
                      <span className="rounded-full bg-surface px-2 py-1 text-xs text-muted">
                        vs
                      </span>
                      <div className="text-right">
                        <p className="break-words font-semibold leading-snug text-fg">{fixture.away}</p>
                        <div className="flex justify-end"><FormPills form={fixtureModel(fixture.home, fixture.away)?.away.form ?? []} /></div>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2 text-xs text-muted">
                      {fixture.round ? <span>{fixture.round}</span> : null}
                      <span>{fixture.kickoffAt ? `Kickoff ${new Date(fixture.kickoffAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}` : "Kickoff time unavailable"}</span>
                      {fixture.sourceKind === "api-football" ? <span className="text-emerald-300">API-Football</span> : null}
                      {fixture.sourceKind === "odds-api" ? <span className="text-emerald-300">Odds API</span> : null}
                      {fixture.sourceKind === "betika-public" ? <span className="text-emerald-300">Betika public schedule</span> : null}
                    </div>
                    <div className="mt-auto flex flex-wrap gap-2 border-t border-line pt-3">
                      <a
                        href={fixture.sourceUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex min-h-10 items-center rounded-full border border-line px-3 text-xs text-fg"
                      >
                        Game source
                      </a>
                      <a
                        href={XBET_URL}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex min-h-10 items-center rounded-full bg-signal px-3 text-xs font-medium text-ink"
                      >
                        Check 1xBet Global
                      </a>
                    </div>
                    {(() => {
                      const modeled = fixtureModel(fixture.home, fixture.away);
                      const report = buildAdvancedReport(modeled?.home ?? limitedSide(fixture.home), modeled?.away ?? limitedSide(fixture.away));
                      const odds = fairOdds(report);
                      const limited = !modeled;
                      return (
                        <div className={`rounded-card border p-3 ${limited ? "border-amber-400/60 bg-amber-950/20" : "border-line bg-surface"}`}>
                          <p className="text-xs font-semibold uppercase tracking-wide text-signal">Game analysis · 25-model ensemble</p>
                          {limited ? <p className="mt-1 text-xs text-amber-100">Limited-data proxy: no exact bundled team record matched this schedule row.</p> : null}
                          <p className="mt-1 text-sm font-medium text-fg">Lean: {predictorPickLabel(report.pick, fixture.home, fixture.away)} · {Math.round(report.ensemble[report.pick] * 100)}%</p>
                          <p className="mt-1 text-xs text-muted">Home / draw / away: {Math.round(report.ensemble.home * 100)}% / {Math.round(report.ensemble.draw * 100)}% / {Math.round(report.ensemble.away * 100)}% · {report.agreement}/{report.models.length} formulas agree.</p>
                          <p className="mt-1 text-xs text-muted">Recent form: {modeled ? `${fixture.home} ${modeled.home.form.join(" · ")} · ${fixture.away} ${modeled.away.form.join(" · ")}` : "Unavailable from the bundled team record; verify current form before using this row."}</p>
                          <div className="mt-3 grid grid-cols-3 gap-2 text-center text-xs"><span className="rounded bg-raised p-2">1 · {odds.home}</span><span className="rounded bg-raised p-2">X · {odds.draw}</span><span className="rounded bg-raised p-2">2 · {odds.away}</span></div>
                          <p className="mt-1 text-[11px] text-muted">Model-fair odds only · not bookmaker odds. {modeled ? "Check the game source below for live prices." : "Limited-data proxy; do not treat as a verified market quote."}</p>
                          {modeled ? <ExpandedFixtureOdds matchId={modeled.id} /> : null}
                          <div className="mt-2 flex flex-wrap gap-3 text-xs">
                            <a href="https://www.betika.com/en-ke/" target="_blank" rel="noreferrer" className="text-signal underline">Open Betika</a>
                            <a href="https://www.ke.sportpesa.com/" target="_blank" rel="noreferrer" className="text-signal underline">Open SportPesa</a>
                            <a href={XBET_URL} target="_blank" rel="noreferrer" className="text-signal underline">Open 1xBet</a>
                          </div>
                          <p className="mt-2 text-[11px] text-muted">Model probabilities are estimates, not guaranteed accuracy. Verified bookmaker odds remain separate from model-fair odds.</p>
                        </div>
                      );
                    })()}
                    </article>
                  </Fragment>
                ))}
              </div>
              {rows.length > visible ? (
                <button
                  type="button"
                  onClick={() => setVisible((current) => current + PAGE_SIZE)}
                  className="mt-4 h-11 w-full rounded-full border border-line text-sm font-medium text-fg"
                >
                  Show {Math.min(PAGE_SIZE, rows.length - visible)} more · {rows.length - visible}{" "}
                  remaining
                </button>
              ) : null}
            </>
          )}
        </div>
      ) : null}
    </section>
  );
}
