// What the app's real pages offer on the awkward workspace, beside what the tools accept there. The tests that use this
// also replace the app's actions with noted ones that stop there, so nothing is ever saved and each check starts afresh.
import { expect } from "vitest";
import { createDependency } from "@/server/services/register";
import { revisionOf, type RecordKind } from "../src/revision.mts";
import { formsOn, screen, takeSent, type Form } from "./app-forms.mts";
import { bothSides, type Loose } from "./app-side.mts";
import { agentOn } from "./helpers.mts";

const PROJECT_TABS = ["overview", "timeline", "milestones-gates", "team", "risks", "evidence"];

export function setUp() {
  const sides = bothSides("awkward");
  const { sqlite, onPage, location, db } = sides;
  // Links the app's own screens could have made while both objectives were still under way, and an approach on archived work.
  const byName = (name: string) => sqlite.prepare<[string], string>("SELECT id FROM work_item WHERE name = ?").pluck().get(name) as string;
  const [live, ended, archived, archivedToo] = [sqlite.prepare<[], string>("SELECT id FROM work_item WHERE kind = 'objective' AND status = 'active' AND archived_at IS NULL LIMIT 1").pluck().get() as string, byName("Achieved objective"), byName("Archived objective"), byName("Archived project")];
  let ids = 0;
  const context = { db, now: () => new Date().toISOString(), newId: () => `offered-${++ids}`, origin: "person" as const };
  for (const [blocker, blocked] of [[ended, live], [archived, ended], [archived, archivedToo]] as const) createDependency(context, { type: "requires_completion", blocker: { workItemId: blocker }, blocked: { workItemId: blocked } });
  sqlite.prepare("INSERT INTO hypothesis (id, objective_id, statement, created_at) VALUES ('offered-approach', ?, 'On archived work', '2026-01-01T00:00:00.000Z')").run(archived);
  const agent = agentOn(location);
  const page = async (file: string, id: string | null, search: object = {}): Promise<Loose> => {
    const { default: Page } = await screen(`app/${file}/page.tsx`);
    return Page({ params: Promise.resolve({ id }), searchParams: Promise.resolve(search) });
  };
  /** Every form on a page. A project's are spread over its tabs, unless one is named. */
  const forms = (file: string, id: string | null, search: object = {}) =>
    onPage(async () => {
      const found: Form[] = [];
      for (const tab of file === "projects/[id]" && !("tab" in search) ? PROJECT_TABS : [undefined]) found.push(...(await formsOn(await page(file, id, tab === undefined ? search : { tab }))));
      return found;
    });
  /** Whether a call gets past the tool's own checks, to the action named. */
  const reaches = async (action: string, tool: string, input: Record<string, unknown>) => {
    takeSent();
    await agent.act(tool, input).catch(() => undefined);
    return takeSent().some((call) => call.action === `${action}Action`);
  };
  const rows = <T extends object = { id: string; name: string }>(sql: string) => sqlite.prepare<[], T>(sql).all();
  const revision = (kind: RecordKind, id: string) => revisionOf(sqlite, kind, id) as string;
  return { ...sides, page, forms, reaches, rows, revision };
}

/** The forms for one action that carry these values. */
export const having = (forms: readonly Form[], action: string, values: Record<string, string> = {}) => forms.filter((form) => form.action === `${action}Action` && Object.entries(values).every(([name, value]) => form.fields[name]?.starts === value));

/** Counts both answers, because a check that only ever saw one proves little. */
export function tally() {
  const seen = new Map<string, Set<boolean>>();
  return {
    agrees: (what: string, detail: string, tool: boolean, app: boolean) => {
      expect(tool, `${what}, ${detail}: the app ${app ? "offers" : "doesn't offer"} it`).toBe(app);
      seen.set(what, (seen.get(what) ?? new Set()).add(app));
    },
    sawBoth: (...except: string[]) => {
      for (const [what, answers] of seen) if (!except.includes(what)) expect([...answers].sort(), `${what} was never both offered and not`).toEqual([false, true]);
      expect(seen.size).toBeGreaterThan(0);
    },
  };
}
