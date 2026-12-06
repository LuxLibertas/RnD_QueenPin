"use client";

import { useId, useState } from "react";
import { daysBetween, formatCalendarDate } from "@/domain/calendar-date";
import type { TrendPoint } from "@/domain/trend-metrics";
import styles from "./TrendChart.module.css";

const WIDTH = 320;
const HEIGHT = 130;
const PLOT = { left: 40, right: 44, top: 10, bottom: 22 };

export interface ChartPoint extends TrendPoint {
  /** The value in words, ready to show. */
  display: string;
}

function roundTick(value: number): number {
  return Number(value.toFixed(2));
}

/** Runs of neighbouring points with a value, so a snapshot with nothing to measure shows as a gap, not a zero. */
function runsOf(points: readonly ChartPoint[]): ChartPoint[][] {
  const runs: ChartPoint[][] = [[]];
  for (const point of points) {
    if (point.value === null) runs.push([]);
    else runs.at(-1)?.push(point);
  }
  return runs.filter((run) => run.length > 0);
}

/**
 * One figure over time, on a true date axis so gaps between snapshots look like gaps. Hover or arrow keys move a
 * crosshair; the table beneath the charts holds every value, so the tooltip never gates anything.
 */
export function TrendChart({
  title,
  note,
  points,
  yMax,
  unit,
  reference,
}: {
  title: string;
  note?: string;
  points: readonly ChartPoint[];
  yMax: number;
  unit: string;
  /** A level that gives the line meaning, such as full capacity. Drawn only when it falls on the scale. */
  reference?: { value: number; label: string };
}) {
  const [active, setActive] = useState<number | null>(null);
  const titleId = useId();

  const first = points[0];
  const last = points.at(-1);
  if (first === undefined || last === undefined) return null;

  const span = daysBetween(first.date, last.date);
  const plotWidth = WIDTH - PLOT.left - PLOT.right;
  const plotHeight = HEIGHT - PLOT.top - PLOT.bottom;
  // A lone point has no span, so it sits at the right, where the newest always is.
  const x = (date: string) => PLOT.left + (span === 0 ? plotWidth : (daysBetween(first.date, date) / span) * plotWidth);
  const y = (value: number) => PLOT.top + plotHeight - (value / yMax) * plotHeight;

  const nearestTo = (svgX: number) => points.reduce((best, point, index) => (Math.abs(x(point.date) - svgX) < Math.abs(x(points[best]?.date ?? point.date) - svgX) ? index : best), 0);
  const shown = active === null ? null : (points[active] ?? null);
  const lastWithValue = [...points].reverse().find((point) => point.value !== null);
  const shownReference = reference !== undefined && reference.value >= 0 && reference.value <= yMax ? reference : null;
  const summary = `${title}: ${first.display} on ${formatCalendarDate(first.date)}, ${last.display} on ${formatCalendarDate(last.date)}.${shownReference ? ` ${shownReference.label}.` : ""}`;

  return (
    <figure className={styles.card}>
      <figcaption id={titleId} className={styles.title}>
        {title}
        {note ? <span className={styles.note}> {note}</span> : null}
      </figcaption>
      <div className={styles.plot}>
        {/* Keyboard users step through the same points hover reaches. */}
        <svg
          viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
          className={styles.svg}
          role="img"
          aria-label={summary}
          tabIndex={0}
          onPointerMove={(event) => {
            const box = event.currentTarget.getBoundingClientRect();
            setActive(nearestTo(((event.clientX - box.left) / box.width) * WIDTH));
          }}
          onPointerLeave={() => setActive(null)}
          onBlur={() => setActive(null)}
          onFocus={() => setActive(points.length - 1)}
          onKeyDown={(event) => {
            if (event.key === "ArrowLeft") setActive((current) => Math.max(0, (current ?? points.length) - 1));
            if (event.key === "ArrowRight") setActive((current) => Math.min(points.length - 1, (current ?? -1) + 1));
          }}
        >
          {/* A halfway tick of 2.5 is no use on a count of gates, so it only appears when it's whole. */}
          {(Number.isInteger(yMax / 2) ? [0, yMax / 2, yMax] : [0, yMax]).map((tick) => (
            <g key={tick}>
              <line x1={PLOT.left} x2={WIDTH - PLOT.right} y1={y(tick)} y2={y(tick)} className={styles.grid} />
              <text x={PLOT.left - 6} y={y(tick) + 4} textAnchor="end" className={styles.tick}>
                {roundTick(tick)}
                {unit}
              </text>
            </g>
          ))}
          <text x={PLOT.left} y={HEIGHT - 6} className={styles.tick}>
            {formatCalendarDate(first.date)}
          </text>
          {span > 0 ? (
            <text x={WIDTH - PLOT.right} y={HEIGHT - 6} textAnchor="end" className={styles.tick}>
              {formatCalendarDate(last.date)}
            </text>
          ) : null}

          {/* A faint fill down to zero, so the size of a value reads as well as its shape. */}
          {runsOf(points).map((run) =>
            run.length > 1 ? (
              <polygon
                key={run[0]?.date}
                points={[...run.map((point) => `${x(point.date)},${y(point.value as number)}`), `${x(run.at(-1)?.date ?? first.date)},${y(0)}`, `${x(run[0]?.date ?? first.date)},${y(0)}`].join(" ")}
                className={styles.area}
              />
            ) : null,
          )}
          {shownReference ? <line x1={PLOT.left} x2={WIDTH - PLOT.right} y1={y(shownReference.value)} y2={y(shownReference.value)} className={styles.reference} /> : null}
          {runsOf(points).map((run) =>
            run.length > 1 ? <polyline key={run[0]?.date} points={run.map((point) => `${x(point.date)},${y(point.value as number)}`).join(" ")} className={styles.line} /> : null,
          )}
          {/* After the line, so the line never covers it. */}
          {shownReference ? (
            <text x={PLOT.left + 4} y={y(shownReference.value) + 12} className={styles.referenceLabel}>
              {shownReference.label}
            </text>
          ) : null}
          {/* Lone points have no line to show them, and the newest gets its value at the end. */}
          {runsOf(points)
            .filter((run) => run.length === 1)
            .flat()
            .filter((point) => point !== lastWithValue)
            .map((point) => (
              <circle key={point.date} cx={x(point.date)} cy={y(point.value as number)} r={4} className={styles.dot} />
            ))}
          {lastWithValue ? (
            <>
              <circle cx={x(lastWithValue.date)} cy={y(lastWithValue.value as number)} r={4} className={styles.dot} />
              <text x={x(lastWithValue.date) + 8} y={y(lastWithValue.value as number) + 4} className={styles.endLabel}>
                {lastWithValue.display}
              </text>
            </>
          ) : null}

          {shown !== null ? (
            <>
              <line x1={x(shown.date)} x2={x(shown.date)} y1={PLOT.top} y2={PLOT.top + plotHeight} className={styles.crosshair} />
              {shown.value !== null ? <circle cx={x(shown.date)} cy={y(shown.value)} r={4} className={styles.dot} /> : null}
            </>
          ) : null}
        </svg>
        {shown !== null ? (
          <div className={styles.tooltip} style={{ left: `${(x(shown.date) / WIDTH) * 100}%` }} data-side={x(shown.date) > WIDTH / 2 ? "left" : "right"}>
            <strong>{shown.display}</strong>
            <span>{formatCalendarDate(shown.date)}</span>
          </div>
        ) : null}
      </div>
    </figure>
  );
}
