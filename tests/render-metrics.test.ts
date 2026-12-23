import test from "node:test";
import assert from "node:assert/strict";
import { RenderMetrics } from "../src/simulation/view/render-metrics";

/** A WebGL context whose timer queries finish at once, reporting `nanoseconds` in turn. */
function timedContext(nanoseconds: number[], timers = true) {
  let next = 0;
  const ext = { TIME_ELAPSED_EXT: 1, GPU_DISJOINT_EXT: 2 };
  return {
    QUERY_RESULT_AVAILABLE: 3,
    QUERY_RESULT: 4,
    getExtension: () => (timers ? ext : null),
    getParameter: () => false,
    getQueryParameter: (_query: object, name: number) =>
      name === 3 ? true : nanoseconds[next++ % nanoseconds.length],
    createQuery: () => ({}),
    beginQuery() {},
    endQuery() {},
    deleteQuery() {},
  } as unknown as WebGL2RenderingContext;
}

test("GPU time is reported in milliseconds, with the slow tail at the 95th percentile", () => {
  // Forty frames: mostly 5 ms, two at 12 ms and one 30 ms outlier that the 95th percentile ignores.
  const metrics = new RenderMetrics(
    // The slow frames arrive among the quick ones, so the statistics must sort.
    timedContext(
      Array.from({ length: 40 }, (_, i) =>
        i === 7 ? 30_000_000 : i === 19 || i === 31 ? 12_000_000 : 5_000_000,
      ),
    ),
  );
  // Each begin() collects the query the previous frame ended.
  for (let frame = 0; frame <= 40; frame++) {
    metrics.begin();
    metrics.end();
  }
  assert.deepEqual(metrics.gpu(), { medianMs: 5, p95Ms: 12 });
});

test("without timer queries there is no GPU time", () => {
  const metrics = new RenderMetrics(timedContext([6_500_000], false));
  metrics.begin();
  metrics.end();
  assert.equal(metrics.gpu(), null);
});
