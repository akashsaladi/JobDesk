// Dates the way people write them. No React and no Tauri in here, so it can be tested in Node.

/** "2026-12-20" as "20 Dec 2026". Anything else is shown as it was written. */
export function niceDate(said: string | undefined | null): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec((said ?? "").trim());
  if (!m) return said ?? "";
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return d.getMonth() === Number(m[2]) - 1 ? d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : m[0];
}
