import assert from "node:assert/strict";
import test from "node:test";
import {
  createPasswordAttemptLimiter,
  MAX_PASSWORD_ATTEMPTS,
  PASSWORD_ATTEMPT_WINDOW_MS,
} from "./password-attempts.ts";

const wrong = async () => false;
const right = async () => true;

function setup() {
  let time = 1_000;
  const limiter = createPasswordAttemptLimiter(() => time);
  return {
    limiter,
    advance: (ms: number) => (time += ms),
    fail: async (key: string, times: number) => {
      for (let i = 0; i < times; i++) assert.equal(await limiter.check(key, wrong), false);
    },
  };
}

test("the limit blocks even a correct password, without checking it, until the window ends", async () => {
  const { limiter, advance, fail } = setup();
  await fail("reader", MAX_PASSWORD_ATTEMPTS);
  let checked = false;
  const verify = async () => (checked = true);
  await assert.rejects(limiter.check("reader", verify), /Too many incorrect/);
  advance(PASSWORD_ATTEMPT_WINDOW_MS - 1);
  await assert.rejects(limiter.check("reader", verify), /Too many incorrect/);
  assert.equal(checked, false);
  advance(1);
  assert.equal(await limiter.check("reader", verify), true);
});

test("one locked account does not affect another", async () => {
  const { limiter, fail } = setup();
  await fail("reader", MAX_PASSWORD_ATTEMPTS);
  assert.equal(await limiter.check("other", right), true);
});

test("a correct password clears earlier mistakes", async () => {
  const { limiter, fail } = setup();
  await fail("reader", MAX_PASSWORD_ATTEMPTS - 1);
  assert.equal(await limiter.check("reader", right), true);
  await fail("reader", MAX_PASSWORD_ATTEMPTS);
});

test("parallel guesses cannot exceed the limit", async () => {
  const { limiter } = setup();
  let checks = 0;
  const results = await Promise.allSettled(
    Array.from({ length: MAX_PASSWORD_ATTEMPTS * 3 }, () =>
      limiter.check("reader", async () => {
        checks += 1;
        await new Promise((resolve) => setImmediate(resolve));
        return false;
      }),
    ),
  );
  assert.equal(checks, MAX_PASSWORD_ATTEMPTS);
  assert.equal(results.filter((r) => r.status === "rejected").length, MAX_PASSWORD_ATTEMPTS * 2);
});

test("database failures do not count as wrong passwords", async () => {
  const { limiter } = setup();
  const broken = async () => {
    throw new Error("database down");
  };
  for (let i = 0; i < MAX_PASSWORD_ATTEMPTS * 2; i++)
    await assert.rejects(limiter.check("reader", broken), /database down/);
  assert.equal(await limiter.check("reader", right), true);
});
