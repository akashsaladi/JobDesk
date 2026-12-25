// Whether a job is in the person's own field, going by its title. A search also brings in jobs
// that only share a word like "New Grad" or "Intern", so someone in AI is shown "Electrical
// Engineer, New Graduate". Those are kept out of the inbox and of notifications, and the
// inbox says how many there are and shows them when asked.
import { ROLES, wordsFor } from "./roles";

// Words about the level or the kind of contract. They say nothing about the field.
const LEVEL = /\b(?:interns?|internships?|co-?ops?|trainees?|apprentices?(?:hip)?|new\s*-?grad(?:uate)?s?|graduates?|grads?|freshers?|entry[ -]level|early[ -]careers?|campus|university|students?|junior|jr|associate|senior|sr|summer|winter|spring|fall|20\d\d)\b\.?/gi;
// Words for the work itself, the same in every field.
const WORK = "engineers?|engineering|developers?|development|programmers?|scientists?|science|analysts?|analytics?|research(?:ers?)?|specialists?|designers?|design|managers?|management|consultants?|consulting|architects?|technicians?|administrators?|executives?|coordinators?|representatives?|officers?|assistants?|associates?|testers?|leads?|computing|roles?|jobs?|positions?|programs?|interns?|internships?|trainees?";
const WORKS = new RegExp(`\\b(?:${WORK})\\b`, "gi");
// Alone, these are in the titles of many fields: "Data Entry", "Product Demonstrator".
const WIDE = new Set(["software", "data", "product", "project", "business", "network", "system", "systems", "technical", "process", "web", "test", "site", "cloud", "platform", "support", "operations", "security", "hardware", "it", "site", "structural", "supply", "human", "customer", "content", "graphic", "visual", "financial", "language", "natural", "quality"]);
// Other fields, as they are written in titles.
const OTHER = [
  "electrical", "electronics?", "mechanical", "civil", "chemical", "structural", "construction", "manufacturing", "industrial", "automotive",
  "aerospace", "petroleum", "mining", "environmental", "estimat(?:or|ing)", "safety", "hvac", "plumbing", "weld(?:er|ing)", "maintenance",
  "nurs(?:e|ing)", "clinical", "medical", "pharmac(?:y|ist|eutical)", "dental", "patient", "seed", "crop", "agronomy", "food", "sales", "marketing",
  "account(?:ant|ing|s)", "audit(?:or|ing)?", "tax", "payroll", "finance", "financial", "banking", "insurance", "underwrit(?:er|ing)", "legal",
  "paralegal", "recruit(?:er|ing|ment)", "human resources", "hr", "teach(?:er|ing)", "tutor", "warehouse", "logistics", "procurement", "supply chain",
  "retail", "cashier", "driver", "chef", "hospitality", "real estate", "customer (?:service|support|success)", "copywrit(?:er|ing)",
];
const SENIOR = /\b(?:senior|sr\.?|principal|lead(?:er)?|head|director|vp|vice president|chief|architect|manager|post-?doc(?:toral)?|fellow|professor|expert|(?<!technical )staff|(?:engineer|developer|scientist|analyst|specialist) (?:iii|iv|v|[3-9]))\b/i;
const EARLY = /\b(?:interns?|internships?|co-?ops?|trainees?|apprentices?|new\s*-?grad(?:uate)?s?|graduates?|freshers?|entry[ -]level|early[ -]careers?|junior|jr)\b/i;

export const isIntern = (title: string) => /\b(?:interns?|internships?|co-?ops?|apprentices?(?:hips?)?|working student|werkstudent(?:in)?)\b/i.test(title);

// What is left of "Graduate Engineer Trainee" or "Summer Intern 2027": nothing that names a field.
const SMALL = /\b(?:and|the|a|for|of|in|at|to|with|m|f|x|d|w|i|ii|hires?|hiring|programs?|programme|batch|india|remote|hybrid|on-?site|full|part|time|\d+)\b/gi;

const clean = (s: string) => s.replace(/[()[\],:;|–—-]+/g, " ").replace(/\s+/g, " ").trim();
const without = (s: string, re: RegExp) => clean(s.replace(re, " "));
const lit = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "[\\s-]+");
const any = (words: string[]) => (words.length ? new RegExp(`(?<![\\p{L}\\p{N}])(?:${words.map(lit).join("|")})(?![\\p{L}\\p{N}])`, "iu") : null);

/** The jobs of a group stand in for each other here: someone in AI also wants to see data science. */
const CLOSE = ["Software", "AI and data"];
function near(roles: string[]) {
  const bare = roles.map((r) => without(r, LEVEL).toLowerCase());
  return ROLES.filter(([g]) => CLOSE.includes(g)).flatMap(([, list]) =>
    (Object.entries(list).some(([r, words]) => [r, ...words].some((w) => bare.includes(w.toLowerCase()))) ? wordsFor(Object.keys(list)) : []));
}

/** What names the field in these jobs and search words: `sure` by itself, `wide` only next to a word for the work. */
function fieldWords(phrases: string[]) {
  const sure = new Set<string>(), wide = new Set<string>();
  for (const phrase of phrases) for (const part of phrase.replace(/\b(?:word|stem):/g, "").split(" + ")) {
    const name = without(part, LEVEL), core = without(name, WORKS);
    if (!core) continue;
    for (const word of core.split("/").map((x) => x.trim().toLowerCase()).filter(Boolean)) (WIDE.has(word) ? wide : sure).add(word);
  }
  return { sure: [...sure], wide: [...wide] };
}

/** Search words that also find internships whose title doesn't name the job: "AI Intern", "Software Intern". */
export function internWords(roles: string[]) {
  const { sure, wide } = fieldWords(roles);
  return [...sure, ...wide].map((w) => `${w.length < 4 && w !== "web" ? w.toUpperCase() : w.replace(/\b\p{L}/gu, (c) => c.toUpperCase())} + Intern`);
}

/** Everything a search looks for in titles, for these jobs and kinds of work. */
export const soughtWords = (roles: string[], types: string[]) => [...wordsFor(roles), ...(types.includes("internship") ? internWords(roles) : [])];

export type Wants = { roles: string[]; titleWords: string[]; jobTypes: string[] };
export type Fits = (title: string) => "yes" | "field" | "level";
/** Says of a title: it suits them ("yes"), it is another field ("field"), or it asks for years they don't have ("level"). */
export function fieldOf({ roles, titleWords, jobTypes }: Wants): Fits {
  const { sure, wide } = fieldWords([...roles, ...titleWords, ...near(roles)]);
  // Nothing says what the field is: then nothing is held back.
  if (!sure.length && !wide.length) return () => "yes";
  const all = [...sure, ...wide], own = any(sure), some = any(wide);
  const other = OTHER.filter((w) => !all.some((x) => new RegExp(`^(?:${w})$`, "i").test(x)) && !roles.some((r) => new RegExp(`\\b(?:${w})\\b`, "i").test(r)));
  const foreign = new RegExp(`\\b(?:${other.join("|")})\\b`, "i"), theirJob = new RegExp(`\\b(?:${other.join("|")})\\s+(?:${WORK})\\b`, "i");
  const early = jobTypes.includes("internship") || roles.some((r) => EARLY.test(r));
  // "Product Manager" is a job someone can pick, so the word doesn't mean years there.
  const senior = roles.some((r) => /\b(?:manager|architect)\b/i.test(r)) ? new RegExp(SENIOR.source.replace("architect|manager|", ""), "i") : SENIOR;
  return (title) => {
    const t = title.replace(/\s+/g, " ");
    const mine = own?.test(t) ? !theirJob.test(t) : !!some?.test(t) && !foreign.test(t) && !!t.match(WORKS);
    if (!mine && /\p{L}/u.test(without(without(without(t, LEVEL), WORKS), SMALL))) return "field";
    return early && senior.test(t) && !EARLY.test(t) ? "level" : "yes";
  };
}
