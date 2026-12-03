import "server-only";
import type postgres from "postgres";
import { createSqlClient, type Sql } from "./sql-client";

const globalForDb = globalThis as unknown as { __sql?: Sql };

/** Server-only Postgres client (one pool per server process). */
export const sql: Sql = globalForDb.__sql ?? createSqlClient();
if (process.env.NODE_ENV !== "production") globalForDb.__sql = sql;

export type TxSql = postgres.TransactionSql<Record<string, postgres.PostgresType>>;
