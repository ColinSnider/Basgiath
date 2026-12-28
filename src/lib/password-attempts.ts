export const MAX_PASSWORD_ATTEMPTS = 10;
export const PASSWORD_ATTEMPT_WINDOW_MS = 15 * 60 * 1000;
export const TOO_MANY_ATTEMPTS_MESSAGE =
  "Too many incorrect password attempts. Try again in 15 minutes.";

// Bounds memory when someone submits a stream of made-up usernames.
const MAX_TRACKED_KEYS = 10_000;

type Attempts = { count: number; expiresAt: number };

/**
 * Counts wrong passwords per account in this process. Counts reset on restart and are not
 * shared between replicas, so move them to the database before running more than one.
 */
export function createPasswordAttemptLimiter(now: () => number = Date.now) {
  const attempts = new Map<string, Attempts>();

  function makeRoom() {
    if (attempts.size < MAX_TRACKED_KEYS) return;
    for (const [key, entry] of attempts) if (entry.expiresAt <= now()) attempts.delete(key);
    // Map iterates in insertion order, so the first key left is the oldest.
    if (attempts.size >= MAX_TRACKED_KEYS) attempts.delete(attempts.keys().next().value!);
  }

  return {
    /** Runs `verify` unless `key` is locked. Returns its result; a correct password clears the count. */
    async check(key: string, verify: () => Promise<boolean>) {
      let entry = attempts.get(key);
      if (!entry || entry.expiresAt <= now()) {
        attempts.delete(key);
        makeRoom();
        entry = { count: 0, expiresAt: now() + PASSWORD_ATTEMPT_WINDOW_MS };
        attempts.set(key, entry);
      }
      if (entry.count >= MAX_PASSWORD_ATTEMPTS) throw new Error(TOO_MANY_ATTEMPTS_MESSAGE);
      // Count before verifying so parallel requests cannot all slip under the limit.
      entry.count += 1;
      let valid: boolean;
      try {
        valid = await verify();
      } catch (error) {
        // A database failure is not a wrong password.
        entry.count -= 1;
        throw error;
      }
      if (valid) attempts.delete(key);
      return valid;
    },
  };
}

export const passwordAttempts = createPasswordAttemptLimiter();
