import fs from "node:fs";
import path from "node:path";
import { careerOpsRoot } from "@/lib/career-ops";
import { resolveCodeRoot } from "@/lib/core/code-root.mjs";
import { atomicWrite } from "@/lib/core/safe-write";
import { isTrackerWriting } from "@/lib/core/run-registry";
import { readJsonObject } from "@/lib/json-body";
import { MARKER_FILE, activeProfileId, isProfileId, listProfiles, markerContent, pinnedBy } from "@/lib/core/profiles.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// People folders under people/, and which one the app is reading. A switch
// rewrites the `.career-ops-data` marker, the same file the CLI reads, so the
// terminal and the web stay on the same person.

const profileFs = {
  listDirs(dir: string): string[] {
    try {
      return fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
    } catch {
      return [];
    }
  },
  exists: (file: string) => fs.existsSync(file),
  readText(file: string): string | null {
    try {
      return fs.readFileSync(file, "utf8");
    } catch {
      return null;
    }
  },
};

function state() {
  const codeRoot = resolveCodeRoot(process.cwd(), process.env);
  const profiles = listProfiles(codeRoot, profileFs);
  let active: string | null = null;
  try {
    active = activeProfileId(careerOpsRoot(), profiles, process.platform);
  } catch {
    // An unsafe data root is reported by the proxy gate; here it just means "none".
  }
  return {
    codeRoot,
    profiles: profiles.map(({ id, name }) => ({ id, name })),
    active,
    lockedBy: pinnedBy(process.env),
  };
}

export async function GET() {
  const { profiles, active, lockedBy } = state();
  return Response.json({ profiles, active, lockedBy });
}

export async function POST(req: Request) {
  const body = await readJsonObject(req);
  if (!body) return Response.json({ error: "bad json" }, { status: 400 });
  const id = body.id;
  if (!isProfileId(id)) return Response.json({ error: "id must be a folder name under people/" }, { status: 400 });

  const { codeRoot, profiles, active, lockedBy } = state();
  if (lockedBy) {
    return Response.json(
      { error: `${lockedBy} is set for this server, so the active person is fixed. Unset it and restart to switch here.` },
      { status: 409 },
    );
  }
  if (!profiles.some((p) => p.id === id)) {
    return Response.json({ error: `people/${id} has no cv.md or config/profile.yml` }, { status: 404 });
  }
  if (id === active) return Response.json({ ok: true, active, profiles });
  // An evaluation or PDF run writes into the current person's folder until it ends.
  if (isTrackerWriting()) {
    return Response.json({ error: "An evaluation is still running. Switch once it finishes." }, { status: 409 });
  }

  atomicWrite(path.join(codeRoot, MARKER_FILE), markerContent(id as string));
  return Response.json({ ok: true, active: id, profiles });
}
