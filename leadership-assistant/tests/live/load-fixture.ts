import { config } from "dotenv";
config({ path: ".env.test" });
const { fixtureDb } = await import("../helpers/fixtureDb");
const db = await fixtureDb();
console.log("fixture loaded");
await db.$client.end();
