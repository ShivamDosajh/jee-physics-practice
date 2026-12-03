import postgres from "postgres";

/**
 * Creates a Postgres client. numeric and bigint columns are parsed to JS numbers:
 * every value this app stores in them (ms durations, scores, tolerances) fits safely.
 * Used by lib/db.ts (server) and by CLI scripts.
 */
export function createSqlClient(url = process.env.DATABASE_URL, max = 10) {
  if (!url) throw new Error("DATABASE_URL is not set");
  return postgres(url, {
    max,
    idle_timeout: 20,
    onnotice: () => {},
    types: {
      numeric: {
        to: 1700,
        from: [1700],
        serialize: (x: number) => String(x),
        parse: (x: string) => Number(x),
      },
      bigint: {
        to: 20,
        from: [20],
        serialize: (x: number) => String(x),
        parse: (x: string) => Number(x),
      },
    },
  });
}

export type Sql = ReturnType<typeof createSqlClient>;
