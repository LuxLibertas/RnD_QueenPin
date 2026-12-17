import { describe, expect, it } from "vitest";
import { autoBackupsToPrune, isAutoBackupDue, isBackupLabel, isBackupOverdue, type DatedBackup } from "./backups";

describe("isAutoBackupDue", () => {
  it("is due when no automatic backup has been taken", () => {
    expect(isAutoBackupDue(null, "2026-12-17", 1)).toBe(true);
  });

  it("goes by calendar days, so yesterday's daily backup makes today's due", () => {
    expect(isAutoBackupDue("2026-12-16", "2026-12-17", 1)).toBe(true);
    expect(isAutoBackupDue("2026-12-17", "2026-12-17", 1)).toBe(false);
  });

  it("waits the full interval", () => {
    expect(isAutoBackupDue("2026-12-11", "2026-12-17", 7)).toBe(false);
    expect(isAutoBackupDue("2026-12-10", "2026-12-17", 7)).toBe(true);
  });

  it("is never due when automatic backups are off, even with none taken", () => {
    expect(isAutoBackupDue(null, "2026-12-17", 0)).toBe(false);
    expect(isAutoBackupDue("2025-01-01", "2026-12-17", 0)).toBe(false);
  });

  it("is due when the last one is dated in the future, because the clock was wrong", () => {
    expect(isAutoBackupDue("2027-03-01", "2026-12-17", 7)).toBe(true);
  });

  it("works across a month and a year end", () => {
    expect(isAutoBackupDue("2026-12-31", "2027-01-01", 1)).toBe(true);
    expect(isAutoBackupDue("2026-11-30", "2026-12-06", 7)).toBe(false);
  });
});

describe("autoBackupsToPrune", () => {
  const backup = (fileName: string, label: DatedBackup["label"], takenAt: string): DatedBackup => ({ fileName, label, takenAt });
  const autos = [
    backup("a1", "auto", "2026-12-10T09:00:00.000Z"),
    backup("a2", "auto", "2026-12-11T09:00:00.000Z"),
    backup("a3", "auto", "2026-12-12T09:00:00.000Z"),
    backup("a4", "auto", "2026-12-13T09:00:00.000Z"),
  ];

  it("keeps the newest automatic backups and prunes the oldest", () => {
    expect(autoBackupsToPrune(autos, 2).toSorted()).toEqual(["a1", "a2"]);
  });

  it("never prunes manual backups, safety copies or files the app didn't name, however old", () => {
    const others = [
      backup("m", "manual", "2020-01-01T00:00:00.000Z"),
      backup("pm", "pre-migration", "2020-01-01T00:00:00.000Z"),
      backup("pr", "pre-restore", "2020-01-01T00:00:00.000Z"),
      backup("px", "pre-reset", "2020-01-01T00:00:00.000Z"),
      backup("copied-in.sqlite", null, "2020-01-01T00:00:00.000Z"),
    ];
    expect(autoBackupsToPrune([...others, ...autos], 1).toSorted()).toEqual(["a1", "a2", "a3"]);
  });

  it("prunes nothing while there are no more than it keeps", () => {
    expect(autoBackupsToPrune(autos, 4)).toEqual([]);
    expect(autoBackupsToPrune(autos, 14)).toEqual([]);
    expect(autoBackupsToPrune([], 1)).toEqual([]);
  });

  it("breaks a tie in time by name, so the result doesn't depend on listing order", () => {
    const tied = [backup("b", "auto", "2026-12-10T09:00:00.000Z"), backup("a", "auto", "2026-12-10T09:00:00.000Z")];
    expect(autoBackupsToPrune(tied, 1)).toEqual(["a"]);
    expect(autoBackupsToPrune(tied.toReversed(), 1)).toEqual(["a"]);
  });

  it("refuses to keep none, which would prune every automatic backup", () => {
    expect(() => autoBackupsToPrune(autos, 0)).toThrow(RangeError);
    expect(() => autoBackupsToPrune(autos, 1.5)).toThrow(RangeError);
  });
});

describe("isBackupOverdue", () => {
  it("is overdue once the newest backup is older than the interval", () => {
    expect(isBackupOverdue("2026-12-16", "2026-12-17", 1)).toBe(false);
    expect(isBackupOverdue("2026-12-15", "2026-12-17", 1)).toBe(true);
  });

  it("is overdue when there's no backup at all", () => {
    expect(isBackupOverdue(null, "2026-12-17", 7)).toBe(true);
  });

  it("is never overdue with automatic backups off", () => {
    expect(isBackupOverdue(null, "2026-12-17", 0)).toBe(false);
  });
});

describe("isBackupLabel", () => {
  it("accepts the app's labels only", () => {
    expect(isBackupLabel("auto")).toBe(true);
    expect(isBackupLabel("pre-migration")).toBe(true);
    expect(isBackupLabel("nightly")).toBe(false);
  });
});
