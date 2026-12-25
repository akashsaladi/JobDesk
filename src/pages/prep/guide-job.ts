// Which job a prep guide belongs to. The file's name is made from the company and the role
// by the rule in engine/prep.mjs, so the same rule finds the way back.
type Named = { company: string; role: string };

export const slug = (s: string) => s.normalize("NFKD").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "x";
export const guideFile = (j: Named) => `interview-prep/${slug(j.company)}-${slug(j.role)}.md`;
export const jobOf = <T extends Named>(jobs: T[], file: string): T | undefined => jobs.find((j) => guideFile(j) === file);
/** The folder also holds the stories, the question bank and copies of older guides. */
export const isGuide = (path: string) => /^interview-prep\/[^/]+\.md$/.test(path) && !/\.bak\.md$/.test(path) && !/\/(?:story-bank|question-bank|retracted-claims|readme)\.md$/i.test(path);
