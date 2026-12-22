"use client";

import { useEffect, useState } from "react";
import { UserRound } from "lucide-react";
import { useT } from "@/components/i18n-provider";

type Profile = { id: string; name: string };
type ProfilesState = { profiles: Profile[]; active: string | null; lockedBy: string | null };

// Whose job search the app is showing. Renders nothing until there is a people/
// folder with at least one person in it, so a single-person setup looks as before.
export function ProfileSwitcher() {
  const t = useT();
  const [data, setData] = useState<ProfilesState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    let retry: ReturnType<typeof setTimeout> | undefined;
    // One retry: on a cold dev server the first call can land mid-compile.
    const load = (attempt: number) => {
      fetch("/api/profiles")
        .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
        .then((d: ProfilesState) => {
          if (alive) setData(d);
        })
        .catch(() => {
          if (alive && attempt === 0) retry = setTimeout(() => load(1), 2000);
        });
    };
    load(0);
    return () => {
      alive = false;
      clearTimeout(retry);
    };
  }, []);

  if (!data || data.profiles.length === 0) return null;

  const onChange = async (id: string) => {
    if (!id || id === data.active) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/profiles", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id }),
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(typeof out.error === "string" ? out.error : t("Could not switch person."));
        setBusy(false);
        return;
      }
      // Every page and store holds the previous person's data: start clean.
      window.location.reload();
    } catch {
      setError(t("Could not switch person."));
      setBusy(false);
    }
  };

  const locked = Boolean(data.lockedBy);
  return (
    <div className="mb-4 px-1">
      <label htmlFor="profile-switcher" className="mb-1 flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wide text-muted">
        <UserRound className="size-3.5" />
        {t("Person")}
      </label>
      <select
        id="profile-switcher"
        value={data.active ?? ""}
        disabled={busy || locked}
        onChange={(e) => onChange(e.target.value)}
        title={locked ? t("Fixed by {name} for this server", { name: data.lockedBy ?? "" }) : t("Switch whose job search you see")}
        className="w-full rounded-md border border-border bg-surface px-2 py-1.5 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/50 disabled:opacity-60"
      >
        {data.active === null && <option value="">{t("Not one of people/")}</option>}
        {data.profiles.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </select>
      {error && <p role="alert" className="mt-1 text-xs text-red-500">{error}</p>}
    </div>
  );
}
