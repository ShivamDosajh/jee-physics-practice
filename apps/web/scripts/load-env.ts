// Loads apps/web/.env.local then apps/web/.env for CLI scripts (Next loads these itself).
import path from "node:path";
import { config } from "dotenv";

const webDir = path.resolve(__dirname, "..");
config({ path: path.join(webDir, ".env.local"), quiet: true });
config({ path: path.join(webDir, ".env"), quiet: true });
