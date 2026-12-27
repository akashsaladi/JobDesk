// The engine's follow-up answer, sorted into what the page shows. `entries` holds every open
// application with its own follow-ups inside; it is never a list of what was sent.
// No React and no Tauri in here, so it can be tested in Node.

type Contact = { name?: string | null; email?: string | null };
type Sent = { date?: string; channel?: string; contact?: string };
export type Entry = {
  num: number; company: string; role: string; status: string; urgency: string;
  daysSinceApplication?: number; daysUntilNext?: number | null; followupCount: number;
  contacts?: Contact[] | string | null; followups?: Sent[];
};
const STATES = ["Applied", "Responded", "Assessment", "Interview", "Offer"];
/** The engine gives "interview" here and "Interview" everywhere else. */
export const statusOf = (s: string) => STATES.find((x) => x.toLowerCase() === s.toLowerCase()) ?? s;
export type Answer = { available?: boolean; entries?: Entry[]; upcoming?: Entry[] };

/** The person to write to, in words: a name and an address, or whichever is known. */
export function contactText(c: Entry["contacts"]): string {
  if (typeof c === "string") return c;
  const one = Array.isArray(c) ? c.find((x) => x?.name || x?.email) : null;
  return one ? [one.name, one.email && (one.name ? `(${one.email})` : one.email)].filter(Boolean).join(" ") : "";
}

/** The engine says "urgent" or "overdue" for what is due now. */
export const isDue = (e: Entry) => /^(?:urgent|overdue)$/i.test(e.urgency) || (e.daysUntilNext != null && e.daysUntilNext <= 0 && !/^cold$/i.test(e.urgency));

export function sortFollowups(a: Answer) {
  const all = [...(a.entries ?? []), ...(a.upcoming ?? [])].filter((e, i, l) => l.findIndex((x) => x.num === e.num) === i);
  const due = all.filter(isDue);
  const later = all.filter((e) => !isDue(e) && e.daysUntilNext != null && e.daysUntilNext > 0).sort((x, y) => x.daysUntilNext! - y.daysUntilNext!);
  const sent = all.flatMap((e) => (e.followups ?? []).map((f) => ({ num: e.num, company: e.company, date: f.date ?? "", channel: f.channel ?? "", contact: f.contact ?? "" })))
    .sort((x, y) => y.date.localeCompare(x.date));
  return { due, later, sent };
}
