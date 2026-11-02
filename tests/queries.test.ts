import { describe, expect, it } from "vitest";
import { getDatabaseStatus, getPortfolioCounts } from "@/server/queries/overview";
import { getSettings } from "@/server/queries/settings";
import { DEFAULT_SETTINGS } from "@/domain/settings";
import { seedDatabase } from "@/server/seed/seed";
import { archiveWorkItem } from "@/server/services/work-items";
import { migrationTags } from "@/server/db/migrate";
import { createTestDatabase, MIGRATIONS_DIR } from "./helpers";

describe("getPortfolioCounts", () => {
  it("is all zeros on an empty database", () => {
    const { db } = createTestDatabase();
    expect(Object.values(getPortfolioCounts(db)).every((value) => value === 0)).toBe(true);
  });

  it("counts the seed", () => {
    const { db } = createTestDatabase();
    seedDatabase(db, "2026-11-02");
    expect(getPortfolioCounts(db)).toMatchObject({ objectives: 3, projects: 4, people: 7 });
  });

  it("leaves archived items out", () => {
    const { db, ctx } = createTestDatabase();
    const { projects } = seedDatabase(db, "2026-11-02");
    archiveWorkItem(ctx, projects.capping as string, "Stopped");
    expect(getPortfolioCounts(db).projects).toBe(3);
  });

  it("counts real-plan allocations, not what-if ones", () => {
    const { db, sqlite } = createTestDatabase();
    seedDatabase(db, "2026-11-02");
    const { real } = sqlite.prepare(`SELECT COUNT(*) AS real FROM allocation WHERE scenario_id IS NULL`).get() as { real: number };
    const { all } = sqlite.prepare(`SELECT COUNT(*) AS "all" FROM allocation`).get() as { all: number };
    expect(all).toBeGreaterThan(real);
    expect(getPortfolioCounts(db).allocations).toBe(real);
  });
});

describe("getDatabaseStatus", () => {
  it("reports empty, then not", () => {
    const { db, sqlite } = createTestDatabase();
    expect(getDatabaseStatus(sqlite, ":memory:").isEmpty).toBe(true);
    seedDatabase(db, "2026-11-02");
    const status = getDatabaseStatus(sqlite, ":memory:");
    expect(status.isEmpty).toBe(false);
    expect(status.totalRecords).toBeGreaterThan(100);
    expect(status.schemaVersion).toBe(migrationTags(MIGRATIONS_DIR).at(-1));
  });
});

describe("getSettings", () => {
  it("falls back to the defaults until settings are saved", () => {
    const { db } = createTestDatabase();
    expect(getSettings(db)).toEqual(DEFAULT_SETTINGS);
  });
});
