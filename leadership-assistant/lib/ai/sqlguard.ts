/**
 * First line of defence for run_query: accept exactly one SELECT (or WITH ... SELECT) statement.
 * The real protection is the database role and the scoped views (db/migrations/0004_scoped_views.sql);
 * this check gives clear errors and blocks the obvious misuse before anything reaches Postgres.
 */
export type GuardResult = { ok: true; sql: string } | { ok: false; reason: string };

const FORBIDDEN_WORDS =
  /\b(insert|update|delete|merge|upsert|drop|alter|create|grant|revoke|truncate|copy|call|do|execute|prepare|deallocate|listen|notify|unlisten|vacuum|analyze|cluster|reindex|lock|set|reset|refresh|comment|security|into|returning|checkpoint|discard|load|import)\b/i;
const FORBIDDEN_FUNCTIONS =
  /\b(pg_sleep\w*|set_config|pg_read\w*|pg_ls_\w+|pg_stat_file|lo_\w+|dblink\w*|pg_terminate_backend|pg_cancel_backend|pg_reload_conf|pg_advisory\w*|txid_\w+|pg_backend_pid|query_to_xml\w*|table_to_xml\w*|cursor_to_xml\w*|database_to_xml\w*|schema_to_xml\w*)\s*\(/i;
const FORBIDDEN_SCHEMAS = /\b(school|public|scope_ctl|pg_catalog|information_schema|drizzle)\s*\./i;

/** Replace string literals and comments with spaces so keywords inside them are ignored. */
export function stripLiteralsAndComments(q: string): string | null {
  let out = "";
  for (let i = 0; i < q.length; ) {
    const c = q[i];
    const n = q[i + 1];
    if (c === "-" && n === "-") {
      while (i < q.length && q[i] !== "\n") i++;
      out += " ";
    } else if (c === "/" && n === "*") {
      const end = q.indexOf("*/", i + 2);
      if (end < 0) return null;
      i = end + 2;
      out += " ";
    } else if (c === "'") {
      i++;
      while (i < q.length) {
        if (q[i] === "'" && q[i + 1] === "'") i += 2;
        else if (q[i] === "'") break;
        else i++;
      }
      if (i >= q.length) return null;
      i++;
      out += "''";
    } else if (c === "$") {
      // Dollar quoting is not needed for reading data and can hide anything.
      if (/^\$[A-Za-z_]*\$/.test(q.slice(i))) return null;
      out += c;
      i++;
    } else {
      out += c;
      i++;
    }
  }
  return out;
}

export function checkSelect(input: string): GuardResult {
  const raw = (input ?? "").trim().replace(/;\s*$/, "");
  if (!raw) return { ok: false, reason: "The query is empty." };
  if (raw.length > 8000) return { ok: false, reason: "The query is too long." };
  const bare = stripLiteralsAndComments(raw);
  if (bare === null) return { ok: false, reason: "Unclosed string or comment, or dollar quoting, in the query." };
  if (bare.includes(";")) return { ok: false, reason: "Only one statement is allowed." };
  if (!/^\s*(select|with)\b/i.test(bare)) return { ok: false, reason: "Only SELECT queries are allowed." };
  const word = bare.match(FORBIDDEN_WORDS);
  if (word) return { ok: false, reason: `"${word[1]}" is not allowed: run_query is read-only.` };
  const fn = bare.match(FORBIDDEN_FUNCTIONS);
  if (fn) return { ok: false, reason: `The function ${fn[1]} is not allowed.` };
  const schema = bare.match(FORBIDDEN_SCHEMAS);
  if (schema) return { ok: false, reason: `Use the scoped views by plain name (e.g. students), not ${schema[1]}.*` };
  return { ok: true, sql: raw };
}
