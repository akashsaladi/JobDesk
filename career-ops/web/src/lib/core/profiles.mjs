// Several people's job searches in one checkout. Each person's user layer lives
// in its own folder under `people/` (people/alex, people/sam, ...), and the
// `.career-ops-data` marker names the active one, so the CLI and this web app
// read the same person. Switching writes the marker; nothing is copied or moved.
//
// Plain .mjs so `node --test` can load it. Filesystem access is injected.
import path from "node:path";
import { loadYaml } from "./yaml-document.mjs";

export const PROFILES_DIR = "people";
export const MARKER_FILE = ".career-ops-data";

// Folder names only: no separators, no dot-names, nothing a marker could turn
// into a path outside people/.
const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

/** @param {unknown} id */
export function isProfileId(id) {
  return typeof id === "string" && ID_RE.test(id);
}

/**
 * The environment variable that fixes the data root for this process, if any.
 * While one is set the marker is ignored, so switching from the web would do nothing.
 *
 * @param {NodeJS.ProcessEnv} env
 * @returns {"CAREER_OPS_ROOT" | "CAREER_OPS_DATA_DIR" | null}
 */
export function pinnedBy(env) {
  if (env.CAREER_OPS_ROOT?.trim()) return "CAREER_OPS_ROOT";
  if (env.CAREER_OPS_DATA_DIR?.trim()) return "CAREER_OPS_DATA_DIR";
  return null;
}

/**
 * @typedef {object} ProfileFs
 * @property {(dir: string) => string[]} listDirs names of the subdirectories of dir ([] when absent)
 * @property {(file: string) => boolean} exists
 * @property {(file: string) => string | null} readText null when absent or unreadable
 */

/**
 * @typedef {object} Profile
 * @property {string} id folder name under people/
 * @property {string} name display name: candidate.full_name, else the folder name
 * @property {string} root absolute data root
 */

/**
 * Folders under people/ that hold a career-ops user layer (a cv.md or a
 * config/profile.yml), sorted by display name.
 *
 * @param {string} coreRoot absolute checkout path
 * @param {ProfileFs} fsApi
 * @returns {Profile[]}
 */
export function listProfiles(coreRoot, fsApi) {
  const base = path.join(coreRoot, PROFILES_DIR);
  /** @type {Profile[]} */
  const out = [];
  for (const id of fsApi.listDirs(base)) {
    if (!isProfileId(id)) continue;
    const root = path.join(base, id);
    const profileFile = path.join(root, "config", "profile.yml");
    if (!fsApi.exists(path.join(root, "cv.md")) && !fsApi.exists(profileFile)) continue;
    out.push({ id, name: displayName(fsApi.readText(profileFile)) || id, root });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

/** candidate.full_name from profile.yml text, or "" when it has none. */
export function displayName(profileText) {
  if (!profileText) return "";
  try {
    const doc = loadYaml(profileText);
    const name = doc?.candidate?.full_name;
    return typeof name === "string" ? name.trim() : "";
  } catch {
    return "";
  }
}

/**
 * Which profile the data root belongs to, or null when it is not one of them
 * (the checkout itself, or a folder set some other way).
 *
 * @param {string} dataRoot
 * @param {Profile[]} profiles
 * @param {string} platform process.platform
 */
export function activeProfileId(dataRoot, profiles, platform) {
  const norm = (p) => {
    const r = path.resolve(p);
    return platform === "win32" ? r.toLowerCase() : r;
  };
  const current = norm(dataRoot);
  return profiles.find((p) => norm(p.root) === current)?.id ?? null;
}

/** Marker contents for a profile: relative, so the checkout can move. */
export function markerContent(id) {
  if (!isProfileId(id)) throw new Error(`not a profile id: ${String(id)}`);
  return `${PROFILES_DIR}/${id}\n`;
}
