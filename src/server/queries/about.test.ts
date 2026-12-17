import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { getAboutContent, headingSlug, LICENCE_ANCHOR, renderReadme } from "./about";

describe("headingSlug", () => {
  it.each([
    ["Genesis", "genesis"],
    ["Part 1: Using RnD QueenPin", "part-1-using-rnd-queenpin"],
    ["7. How do I...?", "7-how-do-i"],
    ["Milestones & Gates (`/milestones-gates`)", "milestones--gates-milestones-gates"],
    ["Executive Dashboard (`/`)", "executive-dashboard-"],
    ["Is it right for you?", "is-it-right-for-you"],
  ])("%s → %s, as GitHub makes it", (heading, slug) => {
    expect(headingSlug(heading)).toBe(slug);
  });
});

describe("renderReadme", () => {
  it("drops the title and moves every other heading down a level, so the page keeps one h1", () => {
    const html = renderReadme("# Title\n\nIntro\n\n# Part 1\n\n## Section\n\n### Detail");
    expect(html).not.toContain("<h1");
    expect(html).not.toContain("Title");
    expect(html).toContain('<h2 id="part-1">Part 1</h2>');
    expect(html).toContain('<h3 id="section">Section</h3>');
    expect(html).toContain('<h4 id="detail">Detail</h4>');
  });

  it("numbers repeated headings as GitHub does", () => {
    const html = renderReadme("# T\n\n## Notes\n\n## Notes\n\n## Notes");
    expect(html).toContain('id="notes"');
    expect(html).toContain('id="notes-1"');
    expect(html).toContain('id="notes-2"');
  });

  it("drops pictures, and paragraphs or details blocks that held only pictures", () => {
    const html = renderReadme(
      "# T\n\n[![Badge](https://example.test/b.svg)](LICENSE)\n![Shot](docs/images/a.png)\n\n" +
        "Text with ![inline](x.png) picture.\n\n<details>\n<summary>More screenshots</summary>\n\n![A](docs/images/b.png)\n\n</details>\n",
    );
    expect(html).not.toMatch(/<img|example\.test|docs\/images|More screenshots/);
    expect(html).toContain("<p>Text with  picture.</p>");
  });

  it("points LICENSE at the licence on the page, keeps web links and turns repo paths into text", () => {
    const html = renderReadme("# T\n\n[MIT](LICENSE), [Node](https://nodejs.org/), [Jost](src/fonts/OFL-jost.txt), [up](#t)");
    expect(html).toContain(`<a href="#${LICENCE_ANCHOR}">MIT</a>`);
    expect(html).toContain('<a href="https://nodejs.org/" rel="noreferrer">Node</a>');
    expect(html).toContain(", Jost, ");
    expect(html).not.toContain("src/fonts");
    expect(html).toContain('<a href="#t">up</a>');
  });

  it("keeps details blocks that have text, even when an empty one follows, and drops HTML comments", () => {
    const html = renderReadme(
      "# T\n\n<details>\n<summary>Contents</summary>\n\n- one\n\n</details>\n\nMiddle\n\n" +
        "<details>\n<summary>Shots</summary>\n\n![A](a.png)\n\n</details>\n\n<!--\nkeywords\n-->\n",
    );
    expect(html).toContain("<summary>Contents</summary>");
    expect(html).toContain("<li>one</li>");
    expect(html).toContain("<p>Middle</p>");
    expect(html).not.toContain("Shots");
    expect(html).not.toContain("keywords");
  });
});

describe("the shipped README", () => {
  const readme = readFileSync(path.join(process.cwd(), "README.md"), "utf8");
  const html = renderReadme(readme);

  it("has a heading for every in-page link it makes", () => {
    const ids = new Set([...html.matchAll(/ id="([^"]+)"/g)].map((match) => match[1] ?? ""));
    ids.add(LICENCE_ANCHOR);
    const targets = [...html.matchAll(/href="#([^"]+)"/g)].map((match) => match[1] ?? "");
    expect(targets.length).toBeGreaterThan(20);
    expect(targets.filter((target) => !ids.has(target))).toEqual([]);
  });

  it("links nowhere that would 404 in the app, and loads nothing remote", () => {
    const hrefs = [...html.matchAll(/href="([^"]+)"/g)].map((match) => match[1] ?? "");
    expect(hrefs.filter((href) => !href.startsWith("#") && !/^https?:\/\//.test(href))).toEqual([]);
    expect(html).not.toMatch(/<img|src="|shields\.io/);
  });
});

describe("getAboutContent", () => {
  it("reads the version and the MIT licence", () => {
    const content = getAboutContent();
    expect(content.version).toMatch(/^\d+\.\d+\.\d+/);
    expect(content.licence).toMatch(/^MIT License/);
    expect(content.readmeHtml).toContain('id="genesis"');
  });

  it("fails loudly when a file is missing", () => {
    expect(() => getAboutContent(path.join(process.cwd(), "no-such-folder"))).toThrow(/ENOENT/);
  });
});
