/**
 * Print the documented columns of the synced Bromcom endpoints from Bromcom's public API
 * description, to refresh docs/bromcom-v2-columns.md. Needs network access to api.bromcomcloud.com.
 * Usage: node scripts/swagger-columns.mjs [Entity ...]
 */
const URL_ = "https://api.bromcomcloud.com/swagger/v2/swagger.json";
const j = await (await fetch(URL_)).json();
const comps = j.components?.schemas ?? {};
const deref = (s, d = 0) => (s && s.$ref && d < 10 ? deref(comps[s.$ref.split("/").pop()], d + 1) : s);
const want = process.argv.slice(2);
const gets = Object.entries(j.paths).filter(([, v]) => v.get).map(([p]) => p);
for (const p of gets) {
  const name = p.replace(/^\/v2\//, "");
  if (want.length && !want.includes(name)) continue;
  const content = j.paths[p].get.responses?.["200"]?.content ?? {};
  let s = deref((content["application/json"] ?? Object.values(content)[0])?.schema);
  if (s?.type === "array") s = deref(s.items);
  const cols = Object.entries(s?.properties ?? {}).map(([k, v]) => {
    v = deref(v) ?? {};
    return `${k}(${v.format ?? v.type ?? "?"}${v.nullable ? "?" : ""})`;
  });
  console.log(`- **${name}**: ${cols.join(", ")}`);
}
