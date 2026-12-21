// Writes a CvModel (lib/cv-html-model.mjs) as a LaTeX document.
//
// The layout is the bundled LaTeX template's (templates/cv-template.tex, the
// sb2nov / Jake's Resume style): its preamble and \resume* commands are read
// from that file, so the two stay the same. The body is written here, one
// \section per section of the CV in the CV's own order and with its own
// headings, because the template's fixed five sections have no place for a
// summary or certifications.

import { readFileSync } from 'node:fs';
import { escapeLatex, sanitizeUrl } from './latex-escape.mjs';

const BOLD_RE = /\*\*([^*]+?)\*\*/g;

/** Escape text for LaTeX and turn **bold** into \textbf{}. */
export function tex(text) {
  return escapeLatex(String(text ?? '')).replace(BOLD_RE, (_, inner) => `\\textbf{${inner}}`);
}

/** \href{url}{label} when the url is safe, else the label alone. */
function linked(url, label) {
  // A phone link is digits only; sanitizeUrl() knows web and mail links and
  // would turn tel:+91... into https://tel:+91...
  const tel = /^tel:(\+?[\d\s().-]+)$/i.exec(String(url || '').trim());
  if (tel) return `\\href{tel:${tel[1].replace(/[^\d+]/g, '')}}{${label}}`;
  const safe = sanitizeUrl(url || '');
  return safe ? `\\href{${escapeLatex(safe, 'url')}}{${label}}` : label;
}

/**
 * The template's preamble and commands, up to \begin{document}, with the paper
 * size filled in. The fontawesome package is dropped: this body draws no icons,
 * and it is the package most often missing from a small TeX install.
 *
 * @param {string} templateText
 * @param {'a4'|'letter'} paper
 * @param {10|11|12} [fontSize]
 */
export function preambleFrom(templateText, paper, fontSize = 11) {
  const end = templateText.indexOf('\\begin{document}');
  if (end === -1) throw new Error('LaTeX template has no \\begin{document}');
  return templateText.slice(0, end)
    .replace('{{PAPER}}', paper === 'a4' ? 'a4paper' : 'letterpaper')
    .replace(/(\\documentclass\[[^\]]*?)\b1[012]pt\b/, `$1${fontSize}pt`)
    .replace(/^\\usepackage\{fontawesome\}\s*$/m, '')
    .replace(/%+\s+Heading\s+%+\s*$/, '')
    .trimEnd();
}

function header(model) {
  const lines = ['\\begin{center}', `    {\\Huge\\scshape ${tex(model.name)}}`];
  if (model.headline) lines.push(`    \\\\ \\vspace{1pt} {\\small ${tex(model.headline)}}`);
  const contact = model.contact.map((c) => {
    const label = tex(c.text);
    return c.href ? linked(c.href, `\\underline{${label}}`) : label;
  });
  if (contact.length) lines.push(`    \\\\ \\vspace{1pt} \\small ${contact.join(' $|$ ')}`);
  lines.push('\\end{center}');
  return lines.join('\n');
}

// Items arrive already written as LaTeX.
const itemList = (items) => (items.length
  ? `      \\resumeItemListStart\n${items.map((i) => `        \\resumeItem{${i}}`).join('\n')}\n      \\resumeItemListEnd`
  : '');

const list = (blocks) => `  \\resumeSubHeadingListStart\n${blocks.filter(Boolean).join('\n\n')}\n  \\resumeSubHeadingListEnd\n\\smallskip`;

const writers = {
  summary: (s) => `\\small{${tex(s.text)}}`,
  other: (s) => `\\small{${tex(s.text)}}`,
  competencies: (s) => `\\small{${s.tags.map(tex).join(' $\\cdot$ ')}}`,
  experience: (s) => list(s.entries.map((e) => {
    const head = `    \\resumeSubheading\n      {${tex(e.company)}}{${tex(e.dates)}}\n      {${tex(e.role)}}{${tex(e.location)}}`;
    const items = [...(e.context ? [`\\textit{${tex(e.context)}}`] : []), ...e.bullets.map(tex)];
    return [head, itemList(items)].filter(Boolean).join('\n');
  })),
  projects: (s) => list(s.entries.map((p) => {
    const name = linked(p.url, `\\textbf{${tex(p.name)}}`);
    const tech = p.tech ? ` $|$ \\emph{${tex(p.tech)}}` : '';
    const items = [...(p.description ? [p.description] : []), ...p.bullets].map(tex);
    return [`    \\resumeProjectHeading\n      {${name}${tech}}{${tex(p.badge)}}`, itemList(items)].filter(Boolean).join('\n');
  })),
  // Degree and years on the first line; school, place and grade under them.
  education: (s) => list(s.entries.map((e) => {
    const second = [e.org, e.location].filter(Boolean).map(tex).join(', ');
    return e.org || e.location || e.description
      ? `    \\resumeSubheading\n      {${tex(e.title)}}{${tex(e.year)}}\n      {${second}}{${tex(e.description)}}`
      : `    \\resumeProjectHeading\n      {\\textbf{${tex(e.title)}}}{${tex(e.year)}}`;
  })),
  certifications: (s) => list(s.entries.map(titledRow)),
  awards: (s) => list(s.entries.map(titledRow)),
  skills: (s) => [
    '\\begin{itemize}[leftmargin=0.15in, label={}]',
    '  \\small{\\item{',
    s.entries.map((c) => `    ${c.category ? `\\textbf{${tex(c.category)}}{: }` : ''}{${tex(c.items)}} \\\\`).join('\n'),
    '  }}',
    '\\end{itemize}',
  ].join('\n'),
};

function titledRow(e) {
  const title = linked(e.url, `\\textbf{${tex(e.title)}}`);
  const org = e.org ? ` $|$ \\emph{${tex(e.org)}}` : '';
  return `    \\resumeProjectHeading\n      {${title}${org}}{${tex(e.year)}}`;
}

function isEmpty(s) {
  if (s.entries) return s.entries.length === 0;
  if (s.tags) return s.tags.length === 0;
  return !String(s.text || '').trim();
}

/**
 * @param {import('./cv-html-model.mjs').CvModel} model
 * @param {{ templatePath: string, fontSize?: 10|11|12 }} opts
 * @returns {{ tex: string, sections: string[], skipped: string[] }}
 */
export function writeCvLatex(model, { templatePath, fontSize = 11 }) {
  const preamble = preambleFrom(readFileSync(templatePath, 'utf8'), model.paper, fontSize);
  const written = [];
  const skipped = [];
  const body = [];
  for (const s of model.sections) {
    if (isEmpty(s)) { skipped.push(s.title); continue; }
    written.push(s.title);
    body.push(`%%%%  ${s.title.replace(/[^A-Za-z0-9 &]/g, '').toUpperCase()}  %%%%\n\\section{${tex(s.title)}}\n${writers[s.key](s)}`);
  }
  const doc = [
    '% Converted from a career-ops HTML CV by cv-to-latex.mjs.',
    preamble,
    '',
    '\\begin{document}',
    header(model),
    '',
    body.join('\n\n'),
    '',
    '\\end{document}',
    '',
  ].join('\n');
  return { tex: doc, sections: written, skipped };
}
