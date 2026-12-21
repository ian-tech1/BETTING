export type RecordedResult = {
  pick: "home" | "draw" | "away";
  result: "home" | "draw" | "away";
  predictionRecorded: boolean;
};

/**
 * Accuracy may only be counted from predictions that were actually recorded
 * before kickoff. Score-only backfills and the bundled historical catalogue
 * are retrospective checks, never part of the published prediction record.
 */
export function summariseRecordedResults<T extends RecordedResult>(rows: T[]) {
  const recorded = rows.filter((row) => row.predictionRecorded);
  const landed = recorded.filter((row) => row.pick === row.result).length;
  const byOutcome = (["home", "draw", "away"] as const).map((outcome) => ({
    outcome,
    total: recorded.filter((row) => row.result === outcome).length,
    landed: recorded.filter((row) => row.result === outcome && row.pick === outcome).length,
  }));
  return { recorded: recorded.length, landed, scoreOnly: rows.length - recorded.length, byOutcome };
}

/** A bundled fixture is historical once its kickoff has passed; never present it as upcoming. */
export function isHistoricalKickoff(kickoffMs: number | null, nowMs: number): boolean {
  return kickoffMs !== null && Number.isFinite(kickoffMs) && kickoffMs <= nowMs;
}
