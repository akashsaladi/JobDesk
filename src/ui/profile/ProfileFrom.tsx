// Puts what a resume on the shelf says into My profile, which scores are worked out from.
// The AI lays it out, and the person sees every change before it is saved.
import { useEffect, useState } from "react";
import { useApp } from "../../state";
import { resumeWords } from "../../resume-work";
import { fail } from "../notify";
import { readCv, type CvBase } from "./api";
import { ImportResumeDialog } from "./ImportResume";
import "./profile.css";

export function ProfileFrom({ name, onClose }: { name: string | null; onClose: () => void }) {
  const { person } = useApp();
  const [r, setR] = useState<{ given: { name: string; text: string }; cv: string; base: CvBase } | null>(null);
  useEffect(() => {
    setR(null);
    if (!name) return;
    let on = true;
    Promise.all([resumeWords(person, name), readCv(person)]).then(([w, cv]) => { if (on) setR({ given: { name: w.name, text: w.text }, cv: cv.content, base: cv.base }); },
      (e) => { if (on) { fail("Could not read that resume", e); onClose(); } });
    return () => { on = false; };
  }, [name, person]); // eslint-disable-line react-hooks/exhaustive-deps
  return <ImportResumeDialog open={!!r} onClose={onClose} person={person} cv={r?.cv ?? ""} base={r?.base ?? { exists: true, hash: "" }} given={r?.given} onSaved={() => {}} />;
}
