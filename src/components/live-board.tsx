import { useState } from "react";
import { liveFixture, LIVE_RAW, type LiveGoal } from "@/data/live";
import { LiveStage } from "@/components/live-stage";
import { useNow } from "@/components/use-now";
import { predictionFeeds } from "@/lib/engines";
import { formatOdds, pct } from "@/lib/format";
import { inPlay, liveClock, liveDecimal, scoreAt } from "@/lib/inplay";
import { BOOKS, LIVE, quoteAt, type PricedMatch } from "@/lib/price";
import { useDesk } from "@/lib/desk-store";
import { useConsensus } from "@/lib/use-consensus";
import { liveConsensus } from "@/lib/consensus";
import { ConsensusBadge } from "@/components/consensus-badge";
import { FormPills } from "@/components/bits";

type LiveFilter = "all" | "level" | "home" | "away";

export function LiveBoard() {
  const league = useDesk((s) => s.league);
  const query = useDesk((s) => s.query);
  const bookId = useDesk((s) => s.bookId);
  const oddsFormat = useDesk((s) => s.oddsFormat);
  const setOpen = useDesk((s) => s.setOpen);
  const setPreview = useDesk((s) => s.setPreview);
  const toggleLeg = useDesk((s) => s.toggleLeg);
  const legs = useDesk((s) => s.legs);
  const { now } = useNow(1000);
  const [filter, setFilter] = useState<LiveFilter>("all");
  const [byMinute, setByMinute] = useState(false);
  const [watchId, setWatchId] = useState<string | null>(null);
  const book = BOOKS.find((row) => row.id === bookId);
  const q = query.trim().toLowerCase();

  const rows = LIVE.filter((match) => {
    if (league !== "ALL" && match.code !== league) return false;
    if (q && !`${match.home.name} ${match.away.name}`.toLowerCase().includes(q)) return false;
    const fixture = liveFixture(match.id);
    if (!fixture || filter === "all") return true;
    const score = scoreAt(fixture.goals, liveClock(fixture.offsetMin, now).minute);
    if (filter === "level") return score.home === score.away;
    if (filter === "home") return score.home > score.away;
    return score.away > score.home;
  }).sort((a, b) => {
    if (!byMinute) return 0;
    const am = liveClock(liveFixture(a.id)?.offsetMin ?? 0, now).minute;
    const bm = liveClock(liveFixture(b.id)?.offsetMin ?? 0, now).minute;
    return bm - am;
  });
  const playing = rows.find((match) => match.id === watchId) ?? rows[0];

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="font-display text-4xl">Live games</h1>
        <p className="mt-2 max-w-2xl text-pretty text-muted">
          {LIVE.length} matches on a running tape, {rows.length} showing. The picture is the live view. Watch
          switches the match and keeps a small window open. It is not a television broadcast.
        </p>
      </div>
      {playing ? <LiveStage id={playing.id} /> : null}
      <div className="flex flex-wrap gap-2">
        {(
          [
            ["all", "All"],
            ["level", "Level"],
            ["home", "Home leading"],
            ["away", "Away leading"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setFilter(id)}
            className={
              "h-11 rounded-full border px-4 text-sm " +
              (filter === id ? "border-signal bg-signal text-ink" : "border-line bg-surface")
            }
          >
            {label}
          </button>
        ))}
        <button
          type="button"
          onClick={() => setByMinute((on) => !on)}
          className={
            "h-11 rounded-full border px-4 text-sm " +
            (byMinute ? "border-signal bg-signal text-ink" : "border-line bg-surface")
          }
        >
          {byMinute ? "Latest minute" : "Sort by minute"}
        </button>
      </div>
      {rows.length === 0 ? (
        <p className="rounded-card border border-line bg-surface px-4 py-8 text-center text-muted">
          No live game in this category.
        </p>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {rows.map((match) => (
            <LiveCard
              key={match.id}
              match={match}
              now={now}
              bookId={bookId}
              sharp={Boolean(book?.sharp)}
              bookName={book?.name ?? ""}
              oddsFormat={oddsFormat}
              onSlip={legs.some((leg) => leg.matchId === match.id)}
              watching={playing?.id === match.id}
              onOpen={() => setOpen(match.id)}
              onPreview={() => {
                setWatchId(match.id);
                setPreview(match.id);
                document.getElementById("live-view")?.scrollIntoView({ block: "nearest" });
              }}
              onAdd={(market) => toggleLeg(match.id, market)}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function LiveCard({
  match,
  now,
  bookId,
  sharp,
  bookName,
  oddsFormat,
  onSlip,
  watching,
  onOpen,
  onPreview,
  onAdd,
}: {
  match: PricedMatch;
  now: number | null;
  bookId: ReturnType<typeof useDesk.getState>["bookId"];
  sharp: boolean;
  bookName: string;
  oddsFormat: ReturnType<typeof useDesk.getState>["oddsFormat"];
  onSlip: boolean;
  watching: boolean;
  onOpen: () => void;
  onPreview: () => void;
  onAdd: (market: "home" | "draw" | "away") => void;
}) {
  const fixture = liveFixture(match.id) ?? LIVE_RAW[0];
  const clock = liveClock(fixture.offsetMin, now);
  const score = scoreAt(fixture.goals, clock.minute);
  const play = inPlay(match.lambdaHome, match.lambdaAway, clock.minute, score.home, score.away);
  const lean = play.home >= play.away && play.home >= play.draw ? "home" : play.away >= play.draw ? "away" : "draw";
  const leanP = lean === "home" ? play.home : lean === "away" ? play.away : play.draw;
  const leanName = lean === "home" ? match.home.short : lean === "away" ? match.away.short : "Draw";
  const pre = quoteAt(match, bookId, lean);
  const shown = formatOdds(liveDecimal(leanP, sharp), oddsFormat);
  const both = bothStill(score.home, score.away, play.remH, play.remA);
  const last = lastGoal(fixture.goals, clock.minute);
  const split = play.liveXgH + play.liveXgA || 1;
  const pack = predictionFeeds(match.home, match.away);
  const preTip = useConsensus(match.id, match.home, match.away, { live: true, league: match.league });
  const liveTip = liveConsensus(preTip, play, clock.minute);
  const agreeName = pack.pick === "home" ? match.home.short : pack.pick === "away" ? match.away.short : "Draw";

  return (
    <article className={"flex flex-col gap-3 rounded-card border bg-surface p-4 " + (watching ? "border-signal" : "border-line")}>
      <div className="flex items-center justify-between gap-3 text-sm">
        <p className="text-muted">
          {match.code} · {clock.half}
        </p>
        <p className="flex items-center gap-2 font-medium text-signal">
          <span className="size-2 rounded-full bg-signal" aria-hidden="true" />
          {clock.label}
        </p>
      </div>
      <div className="grid grid-cols-[1fr_auto_1fr] items-start gap-3">
        <div className="min-w-0"><p className="font-medium">{match.home.name}</p><FormPills form={match.home.form} /></div>
        <p className="font-display text-4xl tabular-nums">{clock.minute < 0 ? "–" : `${score.home}–${score.away}`}</p>
        <div className="min-w-0 text-right"><p className="font-medium">{match.away.name}</p><div className="flex justify-end"><FormPills form={match.away.form} /></div></div>
      </div>
      <div className="flex h-1.5 overflow-hidden rounded-full bg-raised" aria-hidden="true">
        <div className="bg-signal" style={{ width: `${((play.liveXgH / split) * 100).toFixed(1)}%` }} />
        <div className="bg-fg" style={{ width: `${((play.liveXgA / split) * 100).toFixed(1)}%` }} />
      </div>
      <p className="text-sm tabular-nums text-muted">
        Live xG {play.liveXgH.toFixed(2)}–{play.liveXgA.toFixed(2)} · left {play.remH.toFixed(2)}–{play.remA.toFixed(2)}
      </p>
      <div className="grid grid-cols-3 gap-2 text-center text-sm">
        <p className="rounded-card bg-raised px-2 py-2">
          1<span className="mt-1 block font-display text-xl tabular-nums">{pct(play.home)}</span>
        </p>
        <p className="rounded-card bg-raised px-2 py-2">
          X<span className="mt-1 block font-display text-xl tabular-nums">{pct(play.draw)}</span>
        </p>
        <p className="rounded-card bg-raised px-2 py-2">
          2<span className="mt-1 block font-display text-xl tabular-nums">{pct(play.away)}</span>
        </p>
      </div>
      <ConsensusBadge c={liveTip} home={match.home.short} away={match.away.short} signalsUsed={preTip.signalsUsed} />
      <p className="text-sm text-fg">
        In-play lean {leanName} {pct(leanP)} · {bookName} {shown}
      </p>
      <p className="text-sm text-muted">
        Next goal {match.home.short} {pct(play.nextHome)} · both to score {pct(both)} · was {formatOdds(pre.odds, oddsFormat)}
      </p>
      <p className="text-sm text-muted">
        {pack.agree} of {pack.core} core reads say {agreeName}. {pack.extraAgree} of {pack.extras.length} extra reads agree. Last goal {last}.
        {fixture.flag ? ` ${fixture.flag}.` : ""}
      </p>
      <div className="flex gap-2">
        <button type="button" onClick={onPreview} className="h-11 flex-1 rounded-full bg-signal text-sm font-medium text-ink">
          {watching ? "Watching" : "Watch"}
        </button>
        <button type="button" onClick={onOpen} className="h-11 flex-1 rounded-full border border-line text-sm">
          Sheet
        </button>
        <button type="button" onClick={() => onAdd(lean)} className="h-11 flex-1 rounded-full border border-line text-sm">
          {onSlip ? "On slip" : "Add lean"}
        </button>
      </div>
    </article>
  );
}

function lastGoal(goals: LiveGoal[], minute: number): string {
  if (minute < 0) return "not shown yet";
  const hit = [...goals].reverse().find((goal) => goal.minute <= minute);
  if (!hit) return "none yet";
  return `${hit.side === "home" ? "home" : "away"} ${hit.minute}'`;
}

function bothStill(home: number, away: number, remH: number, remA: number): number {
  if (home > 0 && away > 0) return 1;
  const ph = 1 - Math.exp(-remH);
  const pa = 1 - Math.exp(-remA);
  if (home > 0) return pa;
  if (away > 0) return ph;
  return ph * pa;
}
