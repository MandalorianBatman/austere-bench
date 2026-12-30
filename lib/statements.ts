// Reads the program in an austere-axi page, statement by statement. Copied from
// austere-axi (src/shared/statements.ts, src/cli/artifact.ts), whose npm package
// does not export it.

const PROGRAM_RE =
  /(<script\b[^>]*\btype\s*=\s*["']text\/openui(?:-lang)?["'][^>]*>)([\s\S]*?)(<\/script\s*>)/i;

/** Map statement id -> 1-based line in the HTML file, and its source text. */
export function statementLines(html: string): Map<string, { line: number; text: string }> {
  const out = new Map<string, { line: number; text: string }>();
  const m = PROGRAM_RE.exec(html);
  if (!m) return out;
  const programLine = html.slice(0, m.index + m[1].length).split("\n").length;
  for (const s of splitStatements(m[2]))
    out.set(s.id, { line: programLine + s.line - 1, text: s.text });
  return out;
}

const IDENT_START = /[A-Za-z_$]/;

/** A top-level statement: its id, source text and first line (1-based). */
interface Statement {
  id: string;
  text: string;
  line: number;
}

function splitStatements(source: string): Statement[] {
  const out: Statement[] = [];
  const src = source;
  let i = 0;
  let line = 1;
  const n = src.length;

  while (i < n) {
    // Skip blank space between statements, and whole-line comments.
    const c = src[i];
    if (c === "\n") {
      line++;
      i++;
      continue;
    }
    if (c === " " || c === "\t" || c === "\r") {
      i++;
      continue;
    }
    if (c === "#" || (c === "/" && src[i + 1] === "/")) {
      while (i < n && src[i] !== "\n") i++;
      continue;
    }

    const start = i;
    const startLine = line;
    let depth = 0;
    let quote: string | null = null;
    let esc = false;
    while (i < n) {
      const ch = src[i];
      if (quote) {
        if (esc) esc = false;
        else if (ch === "\\") esc = true;
        else if (ch === quote) quote = null;
        if (ch === "\n") line++;
        i++;
        continue;
      }
      if (ch === '"' || ch === "'") {
        quote = ch;
        i++;
        continue;
      }
      if (ch === "#" || (ch === "/" && src[i + 1] === "/")) {
        while (i < n && src[i] !== "\n") i++;
        continue;
      }
      if (ch === "(" || ch === "[" || ch === "{") depth++;
      else if (ch === ")" || ch === "]" || ch === "}") depth = Math.max(0, depth - 1);
      else if (ch === "\n") {
        if (depth === 0 && !nextLineContinuesTernary(src, i + 1)) break;
        line++;
      }
      i++;
    }
    const text = src.slice(start, i).replace(/\s+$/, "");
    const m = /^\s*([A-Za-z_$][\w$]*)\s*=/.exec(text);
    if (m && IDENT_START.test(m[1][0])) {
      out.push({ id: m[1], text, line: startLine });
    }
  }
  return out;
}

function nextLineContinuesTernary(src: string, from: number): boolean {
  let j = from;
  while (j < src.length && (src[j] === " " || src[j] === "\t")) j++;
  return src[j] === "?" || src[j] === ":";
}
