// Starts an AI assistant with the model and effort chosen in Settings (ai-models.mjs).
// Stands in front of career-ops' spawn-cli.mjs (see loader.mjs), the one place that starts them.
// The limits on what an assistant may do are added after this, by career-ops, as always.
import { spawnHeadlessCli as start } from "jobdesk-real:spawn-cli";
import { withChoice } from "./ai-models.mjs";

export * from "jobdesk-real:spawn-cli";
export function spawnHeadlessCli(binPath, args, options, fencing) {
  return start(binPath, withChoice(fencing?.cliId, args), options, fencing);
}
