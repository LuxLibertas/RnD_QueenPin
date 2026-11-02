import type { CalendarDate } from "./calendar-date";
import type { RiskStatus } from "./vocabulary";

export interface RiskFacts {
  id: string;
  workItemId: string;
  description: string;
  probability: number;
  impact: number;
  ownerId: string | null;
  status: RiskStatus;
  reviewDate: CalendarDate | null;
}

export function riskScore(risk: Pick<RiskFacts, "probability" | "impact">): number {
  return risk.probability * risk.impact;
}

/** Still needing management. An accepted risk has been dealt with, by a decision to live with it. */
export function isUnresolved(risk: Pick<RiskFacts, "status">): boolean {
  return risk.status === "open" || risk.status === "mitigating";
}

export function isCriticalRisk(risk: Pick<RiskFacts, "status" | "probability" | "impact">, criticalScore: number): boolean {
  return isUnresolved(risk) && riskScore(risk) >= criticalScore;
}

export function isPastReview(risk: Pick<RiskFacts, "status" | "reviewDate">, today: CalendarDate): boolean {
  return risk.status !== "closed" && risk.reviewDate !== null && risk.reviewDate < today;
}

/** Highest score first; a date to review breaks a tie, soonest first. */
export function compareRisks(a: RiskFacts, b: RiskFacts): number {
  return riskScore(b) - riskScore(a) || (a.reviewDate ?? "9999").localeCompare(b.reviewDate ?? "9999") || a.description.localeCompare(b.description);
}

export interface RiskCell {
  probability: number;
  impact: number;
}

/** A cell from the URL, or null when it isn't one. Both parts must be whole numbers from 1 to 5. */
export function parseRiskCell(probability: string | undefined, impact: string | undefined): RiskCell | null {
  const isRating = (value: string | undefined) => value !== undefined && /^[1-5]$/.test(value);
  return isRating(probability) && isRating(impact) ? { probability: Number(probability), impact: Number(impact) } : null;
}

export interface RiskMatrixCell {
  probability: number;
  impact: number;
  count: number;
  score: number;
  isCritical: boolean;
}

/** A 5 × 5 grid of risks still on the register, with the highest probability first. */
export function buildRiskMatrix(risks: readonly Pick<RiskFacts, "status" | "probability" | "impact">[], criticalScore: number): RiskMatrixCell[][] {
  const live = risks.filter((risk) => risk.status !== "closed");
  const rows: RiskMatrixCell[][] = [];
  for (let probability = 5; probability >= 1; probability -= 1) {
    const row: RiskMatrixCell[] = [];
    for (let impact = 1; impact <= 5; impact += 1) {
      const score = probability * impact;
      row.push({
        probability,
        impact,
        score,
        count: live.filter((risk) => risk.probability === probability && risk.impact === impact).length,
        isCritical: score >= criticalScore,
      });
    }
    rows.push(row);
  }
  return rows;
}
