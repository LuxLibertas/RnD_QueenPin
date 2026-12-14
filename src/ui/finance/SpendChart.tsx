"use client";

import { useId, useState } from "react";
import { formatMoney } from "@/domain/finance";
import type { Currency } from "@/domain/vocabulary";
import styles from "./finance.module.css";

const WIDTH = 640;
const HEIGHT = 200;
const PLOT = { left: 56, right: 72, top: 12, bottom: 24 };

/** A round top for the scale: 1, 2 or 5 times a power of ten, at or above the largest value. */
export function niceCeiling(value: number): number {
  if (value <= 0) return 1;
  const power = 10 ** Math.floor(Math.log10(value));
  return ([1, 2, 5, 10].map((step) => step * power).find((step) => step >= value) ?? 10 * power) as number;
}

function compact(amount: number, currency: Currency): string {
  return new Intl.NumberFormat("en-GB", { style: "currency", currency, notation: "compact", maximumFractionDigits: 1 }).format(amount);
}

/**
 * Money spent by the end of each month: the forecast as a solid line, the budget as a dashed one to stay under.
 * One axis, one unit. Hover or the arrow keys move a crosshair; the table beside it holds every figure.
 */
export function SpendChart({
  title,
  labels,
  forecast,
  budget,
  todayIndex,
  currency,
}: {
  title: string;
  /** One per period, such as "Mar 2027". */
  labels: readonly string[];
  forecast: readonly number[];
  budget: readonly number[] | null;
  /** The period that holds today, if shown. */
  todayIndex: number | null;
  currency: Currency;
}) {
  const [active, setActive] = useState<number | null>(null);
  const titleId = useId();
  const count = labels.length;
  if (count === 0) return null;

  const yMax = niceCeiling(Math.max(...forecast, ...(budget ?? [])));
  const plotWidth = WIDTH - PLOT.left - PLOT.right;
  const plotHeight = HEIGHT - PLOT.top - PLOT.bottom;
  const x = (index: number) => PLOT.left + (count === 1 ? plotWidth : (index / (count - 1)) * plotWidth);
  const y = (value: number) => PLOT.top + plotHeight - (value / yMax) * plotHeight;
  const path = (values: readonly number[]) => values.map((value, index) => `${x(index)},${y(value)}`).join(" ");
  const nearest = (svgX: number) => Math.max(0, Math.min(count - 1, Math.round(((svgX - PLOT.left) / plotWidth) * (count - 1))));

  const lastForecast = forecast.at(-1) ?? 0;
  const lastBudget = budget?.at(-1) ?? null;
  // End labels move apart when the two totals would overlap.
  const forecastLabelY = y(lastForecast) + 4;
  const budgetLabelY = lastBudget === null ? 0 : Math.abs(y(lastBudget) - y(lastForecast)) < 14 ? forecastLabelY + (lastBudget > lastForecast ? -14 : 14) : y(lastBudget) + 4;
  const summary = `${title}: ${formatMoney(lastForecast, currency)} forecast by ${labels.at(-1)}${lastBudget === null ? ", with no budget set" : ` against a budget of ${formatMoney(lastBudget, currency)}`}.`;
  const shown = active === null ? null : active;

  return (
    <figure className={styles.chart}>
      <figcaption id={titleId} className={styles.chartTitle}>
        {title}
      </figcaption>
      {budget !== null ? (
        <ul className={styles.legend} aria-hidden="true">
          <li>
            <span className={styles.swatch} /> Forecast
          </li>
          <li>
            <span className={`${styles.swatch} ${styles.swatchBudget}`} /> Budget
          </li>
        </ul>
      ) : null}
      <div className={styles.plot}>
        <svg
          viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
          className={styles.svg}
          role="img"
          aria-label={summary}
          tabIndex={0}
          onPointerMove={(event) => {
            const box = event.currentTarget.getBoundingClientRect();
            setActive(nearest(((event.clientX - box.left) / box.width) * WIDTH));
          }}
          onPointerLeave={() => setActive(null)}
          onBlur={() => setActive(null)}
          onFocus={() => setActive(todayIndex ?? count - 1)}
          onKeyDown={(event) => {
            if (event.key === "ArrowLeft") setActive((current) => Math.max(0, (current ?? count) - 1));
            if (event.key === "ArrowRight") setActive((current) => Math.min(count - 1, (current ?? -1) + 1));
          }}
        >
          {[0, yMax / 2, yMax].map((tick) => (
            <g key={tick}>
              <line x1={PLOT.left} x2={WIDTH - PLOT.right} y1={y(tick)} y2={y(tick)} className={styles.grid} />
              <text x={PLOT.left - 6} y={y(tick) + 4} textAnchor="end" className={styles.tick}>
                {compact(tick, currency)}
              </text>
            </g>
          ))}
          <text x={x(0)} y={HEIGHT - 6} className={styles.tick}>
            {labels[0]}
          </text>
          {count > 1 ? (
            <text x={x(count - 1)} y={HEIGHT - 6} textAnchor="end" className={styles.tick}>
              {labels.at(-1)}
            </text>
          ) : null}
          {todayIndex !== null ? (
            <>
              <line x1={x(todayIndex)} x2={x(todayIndex)} y1={PLOT.top} y2={PLOT.top + plotHeight} className={styles.today} />
              <text x={x(todayIndex) + 4} y={PLOT.top + 10} className={styles.tick}>
                Now
              </text>
            </>
          ) : null}

          {count > 1 ? <polygon points={`${path(forecast)} ${x(count - 1)},${y(0)} ${x(0)},${y(0)}`} className={styles.forecastArea} /> : null}
          {budget !== null && count > 1 ? <polyline points={path(budget)} className={styles.budgetLine} /> : null}
          {count > 1 ? <polyline points={path(forecast)} className={styles.forecastLine} /> : null}

          <circle cx={x(count - 1)} cy={y(lastForecast)} r={4} className={styles.dot} />
          <text x={x(count - 1) + 8} y={forecastLabelY} className={styles.endLabel}>
            {compact(lastForecast, currency)}
          </text>
          {lastBudget !== null ? (
            <text x={x(count - 1) + 8} y={budgetLabelY} className={styles.endLabel}>
              {compact(lastBudget, currency)}
            </text>
          ) : null}

          {shown !== null ? (
            <>
              <line x1={x(shown)} x2={x(shown)} y1={PLOT.top} y2={PLOT.top + plotHeight} className={styles.crosshair} />
              {budget !== null ? <circle cx={x(shown)} cy={y(budget[shown] ?? 0)} r={4} className={styles.budgetDot} /> : null}
              <circle cx={x(shown)} cy={y(forecast[shown] ?? 0)} r={4} className={styles.dot} />
            </>
          ) : null}
        </svg>
        {shown !== null ? (
          <div className={styles.tooltip} style={{ left: `${(x(shown) / WIDTH) * 100}%` }} data-side={x(shown) > WIDTH / 2 ? "left" : "right"}>
            <strong>By the end of {labels[shown]}</strong>
            <span>Forecast {formatMoney(forecast[shown] ?? 0, currency)}</span>
            {budget !== null ? <span>Budget {formatMoney(budget[shown] ?? 0, currency)}</span> : null}
          </div>
        ) : null}
      </div>
    </figure>
  );
}
