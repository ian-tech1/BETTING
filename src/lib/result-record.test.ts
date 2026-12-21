import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { isHistoricalKickoff, summariseRecordedResults } from "./result-record.ts";

describe("recorded prediction record", () => {
  it("counts only predictions recorded before kickoff, not score backfills", () => {
    const summary = summariseRecordedResults([
      { pick: "home", result: "home", predictionRecorded: true },
      { pick: "away", result: "home", predictionRecorded: true },
      // Retrospective/backfill rows must not inflate or deflate the record.
      { pick: "home", result: "home", predictionRecorded: false },
      { pick: "draw", result: "draw", predictionRecorded: false },
    ]);
    assert.equal(summary.recorded, 2);
    assert.equal(summary.landed, 1);
    assert.equal(summary.scoreOnly, 2);
    assert.deepEqual(summary.byOutcome[0], { outcome: "home", total: 2, landed: 1 });
  });

  it("reports an empty record honestly instead of a fabricated hit rate", () => {
    const summary = summariseRecordedResults([
      { pick: "home", result: "home", predictionRecorded: false },
    ]);
    assert.equal(summary.recorded, 0);
    assert.equal(summary.landed, 0);
  });

  it("treats past bundled kickoffs as historical", () => {
    const now = Date.parse("2026-12-21T09:00:00Z");
    assert.equal(isHistoricalKickoff(Date.parse("2026-11-07T12:30:00Z"), now), true);
    assert.equal(isHistoricalKickoff(Date.parse("2026-12-22T12:30:00Z"), now), false);
    assert.equal(isHistoricalKickoff(null, now), false);
  });
});
