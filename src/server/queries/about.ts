import { readFileSync } from "node:fs";
import path from "node:path";
import { Marked, type Token, type Tokens } from "marked";
import { z } from "zod";

export const DEVELOPER = "Michal Legiewicz";

/** Where the README's links to LICENSE land on the About page. */
export const LICENCE_ANCHOR = "licence-text";

export interface AboutContent {
  version: string;
  readmeHtml: string;
  licence: string;
}

const packageJson = z.object({ version: z.string().min(1) });

/** The README and licence that ship with the app, read on each visit so the page always matches the files. */
export function getAboutContent(root: string = process.cwd()): AboutContent {
  // The app runs from its own folder and is never packaged with traced output, so Turbopack needn't trace these.
  const read = (file: string) => readFileSync(/*turbopackIgnore: true*/ path.join(/*turbopackIgnore: true*/ root, file), "utf8");
  return {
    version: packageJson.parse(JSON.parse(read("package.json"))).version,
    readmeHtml: renderReadme(read("README.md")),
    licence: read("LICENSE").trim(),
  };
}

/** GitHub's heading anchors, so the README's own "#section" links work in the app too. */
export function headingSlug(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, "")
    .replace(/\s/g, "-");
}

const isPicture = (token: Token): boolean =>
  token.type === "image" ||
  ((token.type === "text" || token.type === "br" || token.type === "space") && token.raw.trim() === "") ||
  (token.type === "link" && token.tokens !== undefined && token.tokens.every(isPicture));

/**
 * The README as HTML for the About page. The README is the repo's own, trusted file. In the app:
 * - its title goes (the page has one) and every heading drops a level, so the page keeps a single h1;
 * - pictures go: screenshots aren't served, and badges are remote, which the app never loads;
 * - links to LICENSE land on the licence below, and other repo paths become plain text, as they'd 404 here.
 */
export function renderReadme(markdown: string): string {
  const used = new Map<string, number>();
  let titleDropped = false;

  const marked = new Marked({
    gfm: true,
    renderer: {
      heading({ tokens, depth, text }: Tokens.Heading) {
        if (depth === 1 && !titleDropped) {
          titleDropped = true;
          return "";
        }
        const base = headingSlug(text);
        const count = used.get(base) ?? 0;
        used.set(base, count + 1);
        const id = count === 0 ? base : `${base}-${count}`;
        const level = Math.min(depth + 1, 6);
        return `<h${level} id="${id}">${this.parser.parseInline(tokens)}</h${level}>\n`;
      },
      paragraph({ tokens }: Tokens.Paragraph) {
        return tokens.every(isPicture) ? "" : `<p>${this.parser.parseInline(tokens)}</p>\n`;
      },
      image() {
        return "";
      },
      link({ href, title, tokens }: Tokens.Link) {
        const inner = this.parser.parseInline(tokens);
        const titleAttr = title ? ` title="${escapeAttribute(title)}"` : "";
        if (href.startsWith("#")) return `<a href="${escapeAttribute(href)}"${titleAttr}>${inner}</a>`;
        if (href === "LICENSE") return `<a href="#${LICENCE_ANCHOR}"${titleAttr}>${inner}</a>`;
        if (/^https?:\/\//.test(href)) return `<a href="${escapeAttribute(href)}" rel="noreferrer"${titleAttr}>${inner}</a>`;
        return inner;
      },
      html({ text }: Tokens.HTML | Tokens.Tag) {
        return text.replace(/<!--[\s\S]*?-->/g, "");
      },
    },
  });

  const html = marked.parse(markdown, { async: false });
  // A <details> that held only screenshots is now empty, so it goes too. The summary can't span a
  // </summary>, or one block's summary would run on and swallow everything up to the next empty one.
  return html.replace(/<details>\s*<summary>(?:(?!<\/summary>)[\s\S])*<\/summary>\s*<\/details>\s*/g, "");
}

function escapeAttribute(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
}
