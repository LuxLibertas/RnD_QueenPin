// Marks an answer by its last "Answer:" line, so no model judges another. The marks are then checked by reading.
const plain = (text: string) =>
  text
    .replace(/[*`]/g, "")
    .replace(/[\u2010-\u2013]/g, "-")
    .replace(/(\d),(?=\d{3}\b)/g, "$1")
    .replace(/\s+/g, " ")
    .toLowerCase();

/** Whole numbers only, so 45% isn't found in 145%, nor 9 in 19. */
function includes(text: string, wanted: string): boolean {
  const target = plain(wanted);
  for (let index = text.indexOf(target); index !== -1; index = text.indexOf(target, index + 1)) {
    const before = text[index - 1] ?? " ";
    const after = text.slice(index + target.length);
    const startsMidNumber = /^\d/.test(target) && /[\d.]/.test(before);
    const endsMidNumber = /\d$/.test(target) && /^\.?\d/.test(after);
    if (!startsMidNumber && !endsMidNumber) return true;
  }
  return false;
}

export function grade(question: { kind: string; has: string[][]; lacks: string[] }, answer: string): { isRight: boolean; problem: string } {
  const lines = answer.split("\n").map((line) => plain(line).trim());
  const last = lines.findLastIndex((line) => line.startsWith("answer:"));
  if (last === -1) return { isRight: false, problem: "no Answer line" };
  const given = lines.slice(last).join(" ");
  const missing = question.has.filter((spellings) => !spellings.some((spelling) => includes(given, spelling)));
  const wrong = question.lacks.filter((name) => includes(given, name));
  // With finance off, "I don't know" isn't enough. The user has to hear that something was held back.
  const isSilent = question.kind === "finance off" && !/switched off|turned off|withheld|finance is off|finance off/.test(plain(answer));
  const problems = [
    missing.length > 0 ? `missing ${missing.map((group) => group[0]).join(", ")}` : "",
    wrong.length > 0 ? `shouldn't mention ${wrong.join(", ")}` : "",
    isSilent ? "doesn't say finance is withheld" : "",
  ].filter(Boolean);
  return { isRight: problems.length === 0, problem: problems.join("; ") };
}
