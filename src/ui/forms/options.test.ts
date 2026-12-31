import { describe, expect, it } from "vitest";
import { optionsWithSaved } from "./options";

const people = [
  { id: "a", name: "Anika" },
  { id: "b", name: "Bram" },
];

describe("optionsWithSaved", () => {
  it("adds a saved choice that has since been archived, so saving the form can't lose it", () => {
    expect(optionsWithSaved(people, { id: "f", name: "Farid" })).toEqual([
      { value: "a", label: "Anika" },
      { value: "b", label: "Bram" },
      { value: "f", label: "Farid (archived)" },
    ]);
  });

  it("offers only the current choices when the saved one is among them, or there is none", () => {
    const current = [
      { value: "a", label: "Anika" },
      { value: "b", label: "Bram" },
    ];
    expect(optionsWithSaved(people, { id: "a", name: "Anika" })).toEqual(current);
    expect(optionsWithSaved(people, { id: null, name: null })).toEqual(current);
    expect(optionsWithSaved(people, null)).toEqual(current);
  });
});
