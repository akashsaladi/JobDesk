// The AI assistants career-ops knows, with what JobDesk adds about running them.
// Stands in front of career-ops' clis.ts (see loader.mjs).
import { KNOWN } from "jobdesk-real:clis";
import { agyArgs, parseAgy } from "./ai-antigravity.mjs";

export * from "jobdesk-real:clis";

const agy = KNOWN.find((c) => c.id === "antigravity");
if (agy && !agy.streamArgs) Object.assign(agy, { streamArgs: agyArgs, parseEvent: parseAgy });
