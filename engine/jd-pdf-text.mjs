// Reads the text of a job description PDF in a process of its own, for find.mjs.
// career-ops' jd-extract.mjs starts it with a capped heap and kills it past a time
// limit. The PDF arrives on stdin; one JSON line goes out: { ok, text } or { ok, error }.
import path from "node:path";
import { pathToFileURL } from "node:url";

const { readPdf } = await import(pathToFileURL(path.join(process.env.CAREER_OPS_CODE_ROOT, "web", "src", "lib", "jd-extract.mjs")).href);
const chunks = [];
for await (const chunk of process.stdin) chunks.push(chunk);
const result = await readPdf(new Uint8Array(Buffer.concat(chunks)));
process.stdout.write(JSON.stringify(result), () => process.exit(0));
