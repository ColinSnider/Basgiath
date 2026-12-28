import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as schema from "../shared/schema";

import { accountDatabaseUrl } from "./v2/deployment";

const { Pool } = pg;
const connectionString = accountDatabaseUrl(process.env);

if (!connectionString) {
  throw new Error("The application account database must be configured.");
}

export const pool = new Pool({ connectionString });
// Without a listener, a dropped idle connection (e.g. a Postgres restart) exits the process.
// The pool discards the broken client and reconnects on the next query.
pool.on("error", (err) => console.error("Idle account database connection lost:", err.message));
export const db = drizzle(pool, { schema });
