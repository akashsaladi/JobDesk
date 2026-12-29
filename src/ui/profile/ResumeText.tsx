// The resume as it reads. Comments left in the file are shown as notes above it, not as code.
import { useMemo } from "react";
import { Icon } from "../../icons";
import { splitNotes } from "../../resume-notes";
import { Markdown } from "../Markdown";
import "../trust.css";

export function ResumeText({ text, onEdit }: { text: string; onEdit: () => void }) {
  const { body, notes } = useMemo(() => splitNotes(text), [text]);
  return (
    <>
      {notes.length > 0 && (
        <section className="card resume-notes" aria-label="Notes left in your resume file">
          <div className="row between" style={{ gap: 12, alignItems: "flex-start" }}>
            <div style={{ minWidth: 0 }}>
              <h2>Notes left in your resume file</h2>
              <p className="small">These lines are kept in the file and are not part of the resume you send. Check that anything assumed here is right.</p>
            </div>
            <button className="btn" onClick={onEdit}><Icon name="pen" size="sm" />Edit</button>
          </div>
          <ul>{notes.map((n, i) => <li key={i}>{n}</li>)}</ul>
        </section>
      )}
      <div className="card md">{body.trim() ? <Markdown text={body} /> : <p className="small">There is no resume text yet, only the notes above.</p>}</div>
    </>
  );
}
