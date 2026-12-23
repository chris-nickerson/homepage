import test from "node:test";
import assert from "node:assert/strict";
import { flightSeed } from "../src/simulation/startup";

test("a review seed survives reload, including zero, and ordinary visits draw a fresh day", () => {
  assert.equal(
    flightSeed("?seed=0", () => 0.9),
    0,
  );
  assert.equal(
    flightSeed("?seed=42", () => 0.1),
    42,
  );
  assert.equal(
    flightSeed("?seed=bogus", () => 0.5),
    2 ** 31,
  );
  assert.notEqual(
    flightSeed("", () => 0.1),
    flightSeed("", () => 0.5),
  );
});
