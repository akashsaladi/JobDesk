#!/usr/bin/env node

/**
 * cv-to-latex.mjs — Turn a CV that career-ops made (HTML, or the PDF printed
 * from it) into a LaTeX file you can edit or open in Overleaf. No AI involved.
 *
 * Usage:
 *   node cv-to-latex.mjs <cv.html|cv.pdf> [out.tex] [--compile]
 *
 * The CV's HTML is read back by its class names (lib/cv-html-model.mjs), so
 * every section, heading, link and bullet comes over as it is, in the same
 * order. A PDF works when its HTML is beside it with the same name, which is
 * how career-ops saves them in output/.
 *
 * A PDF that career-ops did not make has no HTML to read. For that one, use the
 * `latex` mode: it takes the PDF's text out locally and needs one short AI pass
 * to sort it into sections.
 *
 * --compile also builds the .tex into a PDF with generate-latex.mjs, which runs
 * the CV fact check first (a LaTeX engine is needed). LaTeX sets text larger
 * than the HTML CV, so when 11pt runs past one page it writes and builds the
 * file again at 10pt, and keeps that one if it fits.
 *
 * Output: the .tex path, then one JSON line {tex, sections, skipped, pdf?}.
 */

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { isMainModule } from './lib/is-main-module.mjs';
import { validateFlags } from './lib/cli-flags.mjs';
import { readCvModel } from './lib/cv-html-model.mjs';
import { writeCvLatex } from './lib/cv-latex-writer.mjs';

const ROOT = dirname(fileURLToPath(import.meta.url));
const TEMPLATE = join(ROOT, 'templates', 'cv-template.tex');
const USAGE = 'Usage: node cv-to-latex.mjs <cv.html|cv.pdf> [out.tex] [--compile]';

/**
 * The HTML a CV was printed from: the input itself, or the .html beside a PDF.
 *
 * @param {string} input
 * @returns {string}
 */
export function sourceHtmlFor(input) {
  const ext = extname(input).toLowerCase();
  if (ext === '.html' || ext === '.htm') return input;
  if (ext === '.pdf') {
    const html = join(dirname(input), `${basename(input, extname(input))}.html`);
    if (existsSync(html)) return html;
    throw new Error(
      `No ${basename(html)} next to this PDF, so it was not made by career-ops (or its HTML was deleted). `
      + 'Convert it with the latex mode instead: it reads the PDF text on this computer and needs one short AI pass.',
    );
  }
  throw new Error(`Expected an .html or .pdf CV, got ${basename(input)}`);
}

/**
 * @param {string} pdfPath
 * @returns {Promise<number>}
 */
export async function pageCount(pdfPath) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const task = pdfjs.getDocument({ data: new Uint8Array(readFileSync(pdfPath)), verbosity: 0 });
  try {
    return (await task.promise).numPages;
  } finally {
    await task.destroy();
  }
}

/**
 * @param {string} input
 * @param {{ out?: string, fontSize?: 10|11|12 }} [opts]
 */
export async function convertCvToLatex(input, { out, fontSize = 11 } = {}) {
  const htmlPath = sourceHtmlFor(resolve(input));
  const model = await readCvModel(readFileSync(htmlPath, 'utf8'));
  if (!model.name || model.sections.length === 0) {
    throw new Error(`${basename(htmlPath)} does not look like a career-ops CV: no name or no sections found.`);
  }
  const result = writeCvLatex(model, { templatePath: TEMPLATE, fontSize });
  const texPath = resolve(out || join(dirname(htmlPath), `${basename(htmlPath, extname(htmlPath))}.tex`));
  writeFileSync(texPath, result.tex);
  return { tex: texPath, sections: result.sections, skipped: result.skipped, fontSize };
}

/**
 * Convert, then build the PDF; at 10pt again when 11pt takes more than a page.
 *
 * @param {string} input
 * @param {{ out?: string }} [opts]
 */
export async function convertAndCompile(input, { out } = {}) {
  let result;
  for (const fontSize of [11, 10]) {
    result = await convertCvToLatex(input, { out, fontSize });
    const pdf = result.tex.replace(/\.tex$/i, '.latex.pdf');
    execFileSync(process.execPath, [join(ROOT, 'generate-latex.mjs'), result.tex, pdf, '--compile-only'], { stdio: ['ignore', 'ignore', 'inherit'] });
    result.pdf = pdf;
    result.pages = await pageCount(pdf);
    if (result.pages <= 1) break;
  }
  return result;
}

async function main() {
  const args = process.argv.slice(2);
  validateFlags(args, ['--compile'], USAGE, { requireOperand: true });
  const positionals = args.filter((a) => !a.startsWith('--'));
  if (positionals.length < 1 || positionals.length > 2) {
    console.error(USAGE);
    process.exit(1);
  }
  const [input, out] = positionals;
  const result = args.includes('--compile')
    ? await convertAndCompile(input, { out })
    : await convertCvToLatex(input, { out });
  console.log(result.tex);
  if (result.pages > 1) console.error(`Note: the PDF is ${result.pages} pages even at 10pt. Shorten the CV, or edit the .tex.`);
  console.log(JSON.stringify(result));
}

if (isMainModule(import.meta.url)) {
  main().catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}
