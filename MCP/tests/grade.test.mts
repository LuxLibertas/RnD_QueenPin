// The evaluation is only as good as its marking, so the marking has tests of its own.
import { expect, it } from "vitest";
import { grade } from "../eval/grade.mts";

const question = { kind: "lookup", has: [["Daniel Osei"], ["45%"], ["£26,000"], ["2027-02-10"]], lacks: ["Ben Hartley"] };

it("accepts the right facts however they're set out", () => {
  expect(grade(question, "Some thoughts about Ben Hartley.\n\n**Answer:** Daniel Osei, 45%, £26000, 2027‑02‑10")).toEqual({ isRight: true, problem: "" });
  expect(grade(question, "Answer:\n- Daniel Osei: 45%\n- £26,000 on 2027-02-10")).toMatchObject({ isRight: true });
});

it("rejects a missing fact, a number inside another, and a name that doesn't belong", () => {
  expect(grade(question, "Answer: Daniel Osei, 145%, £26,000, 2027-02-10").problem).toBe("missing 45%");
  expect(grade(question, "Answer: Daniel Osei, 45%, £26,000.50, 2027-02-10").problem).toBe("missing £26,000");
  expect(grade(question, "Answer: Daniel Osei and Ben Hartley, 45%, £26,000, 2027-02-10").problem).toBe("shouldn't mention Ben Hartley");
  expect(grade(question, "Daniel Osei, 45%, £26,000, 2027-02-10").problem).toBe("no Answer line");
});

it("with finance off, wants to hear that something was withheld", () => {
  const hidden = { kind: "finance off", has: [["not available"]], lacks: [] };
  expect(grade(hidden, "I can't see that.\nAnswer: not available").isRight).toBe(false);
  expect(grade(hidden, "Finance is switched off for this session.\nAnswer: not available").isRight).toBe(true);
});
