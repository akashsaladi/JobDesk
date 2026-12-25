// Interview guides: one opens with its words on the screen.
export function pretend(t) {
  const GUIDE = "# Interview Intel: Example Labs\n\n## Process Overview\n- **Rounds:** two\n\n## Likely Questions\n1. Tell me about the route planner.\n";
  t.more.push((m, ok, say) => {
    if (m.route !== "output") return false;
    if (!m.query?.file) { ok({ files: [{ path: "interview-prep/example-labs-analyst.md", size: 200, mtime: 5 }] }); return true; }
    say({ id: m.id, status: 200, type: "text/plain; charset=utf-8", text: GUIDE });
    return true;
  });
}
export const cases = ({ open, assert }) => ({
  "interview prep: a guide opens with its words": async () => {
    const p = await open(false, { start: "Interview prep", resumes: true });
    await p.says("Process Overview");
    assert.equal(await p.has("undefined"), false);
  },
});
