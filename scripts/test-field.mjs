#!/usr/bin/env node
// Checks which jobs count as someone's own field, by their titles (src/field.ts), and what is
// looked for when internships are wanted too. Run: node scripts/test-field.mjs
import assert from "node:assert/strict";
import { createServer } from "vite";

const vite = await createServer({ logLevel: "error", server: { middlewareMode: true, hmr: false, ws: false }, appType: "custom", optimizeDeps: { noDiscovery: true } });
const { fieldOf, internWords, isIntern } = await vite.ssrLoadModule("/src/field.ts");
const { wordsFor, wordsAfter } = await vite.ssrLoadModule("/src/roles.ts");

const student = { roles: ["AI/ML Engineer Intern", "Software Engineer Intern", "Quantum Computing Intern", "Software Engineer New Grad"], titleWords: ["Machine Learning", "AI", "Software Engineer", "New Grad", "New Graduate", "Research Intern", "Quantum"], jobTypes: ["internship"] };
const says = (who, title) => fieldOf(who)(title);
const cases = {
  "another field is kept out, though its title says New Graduate or Intern": () => {
    for (const t of ["Electrical Engineer 1 - New Graduate", "New Graduate Engineer Mechanical", "Mechanical or Electrical Engineer Estimator- New Graduate", "Safety Specialist 1 - New Graduate", "Seed Research Intern - 2027",
      "Junior Internal Auditor (Finance and Accounting) New Grads Welcome!", "Estimating Engineer 1- New Graduate", "Quality Specialist 1 - New Graduate", "Software Sales Intern", "Data Entry Clerk", "AI Sales Manager", "Nursing Intern"]) assert.equal(says(student, t), "field", t);
  },
  "their own field stays": () => {
    for (const t of ["Data, Analytics & AI Intern", "Analytics and AI Intern", "Machine Learning Engineer, Marketing", "AI Engineer - Finance", "Intern Quantum Computing, AI Agents and Circuit Design (f/m/x)", "Software Engineer 1", "Software Development Intern",
      "SDE Intern", "Data Science Intern", "Full-Stack Developer (Fresher)", "Summer Research Program Intern 2027, Advanced Quantum Technologies", "Member of Technical Staff, Machine Learning", "Computer Vision Intern", "Python Developer"]) assert.equal(says(student, t), "yes", t);
  },
  "a student isn't shown jobs that ask for years": () => {
    for (const t of ["CTO - Quantum Engineering - Architect", "Group Leader, Quantum HPC Group", "Research Fellow in Quantum Algorithms", "Senior Machine Learning Engineer", "Staff Software Engineer", "Postdoc Fabrication of Strain-Tunable 2D Quantum Devices"]) assert.equal(says(student, t), "level", t);
    assert.equal(says({ roles: ["AI/ML Engineer"], titleWords: [], jobTypes: ["full_time"] }, "Senior Machine Learning Engineer"), "yes", "only for someone who looks for a first job");
  },
  "a title that names no field at all is shown": () => {
    for (const t of ["Graduate Engineer Trainee", "Engineering Intern", "Summer Intern 2027", "Campus Hire - Graduate Trainee Program", "Associate Engineer (Fresher)", "Intern/Trainee & Graduate"]) assert.equal(says(student, t), "yes", t);
    for (const t of ["Graduate Engineer Trainee - Mechanical", "Graduate Trainee, Quality"]) assert.equal(says(student, t), "field", t);
  },
  "it goes by what the person wants, not by one field": () => {
    const core = { roles: ["Electrical Engineer"], titleWords: ["Electrical Engineer"], jobTypes: [] };
    assert.equal(says(core, "Electrical Engineer 1 - New Graduate"), "yes");
    assert.equal(says(core, "Machine Learning Engineer"), "field");
    assert.equal(says({ roles: ["Sales and Business Development"], titleWords: ["Sales"], jobTypes: [] }, "Sales Manager"), "yes");
    assert.equal(says({ roles: ["Product Manager"], titleWords: ["Product Manager"], jobTypes: ["internship"] }, "Product Manager"), "yes");
    assert.equal(says({ roles: ["Accountant"], titleWords: ["Accountant"], jobTypes: [] }, "Marketing Manager"), "field");
    assert.equal(says({ roles: [], titleWords: ["New Grad"], jobTypes: [] }, "Electrical Engineer"), "yes", "with no field to go by, nothing is held back");
  },
  "internships are looked for under the field's own name too": () => {
    assert.deepEqual(internWords(["AI/ML Engineer", "Software Engineer", "Full Stack Developer"]), ["AI + Intern", "ML + Intern", "Full Stack + Intern", "Software + Intern"]);
    assert.ok(isIntern("AI Intern") && isIntern("Summer Internship") && !isIntern("Internal Tools Engineer") && !isIntern("International Sales"));
  },
  "words follow the jobs and internships, and the person's own stay": () => {
    const had = wordsFor(["Data Analyst"]), now = [...wordsFor(["Data Analyst"]), ...internWords(["Data Analyst"])];
    assert.deepEqual(wordsAfter([...had, "My word"], had, now), [...had, "My word", "Data + Intern"]);
    assert.deepEqual(wordsAfter([...now, "My word"], now, had), [...had, "My word"]);
  },
};
let bad = 0;
for (const [name, f] of Object.entries(cases)) try { f(); console.log(`ok    ${name}`); } catch (e) { bad++; console.log(`FAIL  ${name}\n      ${e.message}`); }
await vite.close();
process.exit(bad ? 1 : 0);
