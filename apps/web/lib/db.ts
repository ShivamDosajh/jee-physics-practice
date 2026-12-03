import "server-only";
import postgres from "postgres";

/**
 * Server-only Postgres client. numeric and bigint columns are parsed to JS numbers:
 * every value this app stores in them (ms durations, scores, tolerances) fits safely.
 */
function createClient() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  return postgres(url, {
    max: 10,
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

type Sql = ReturnType<typeof createClient>;
const globalForDb = globalThis as unknown as { __sql?: Sql };

export const sql: Sql = globalForDb.__sql ?? createClient();
if (process.env.NODE_ENV !== "production") globalForDb.__sql = sql;

export type TxSql = postgres.TransactionSql<Record<string, postgres.PostgresType>>;
