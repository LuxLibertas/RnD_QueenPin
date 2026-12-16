"use client";

import { useId, useState } from "react";
import { formatMonth } from "@/domain/calendar-date";
import { formatMoney, MAX_LINE_MONTHS, monthsFrom, placeLine, type WorkSpan } from "@/domain/finance";
import { COST_CATEGORIES, COST_PROFILES, type CostCategory, type CostProfile, type CostTiming, type Currency } from "@/domain/vocabulary";
import { COST_CATEGORY_LABELS, COST_PROFILE_LABELS, COST_TIMING_LABELS, UNPLACED_REASON_LABELS } from "@/ui/labels";
import { MONTH_FORMAT_HINT, MONTH_PATTERN, MONTH_PLACEHOLDER } from "@/ui/forms/Fields";
import forms from "@/ui/forms/forms.module.css";
import styles from "./finance.module.css";

export interface CostLineDraft {
  name: string;
  category: CostCategory;
  profile: CostProfile;
  timing: CostTiming;
  amount: number | null;
  fromMonth: string | null;
  toMonth: string | null;
  monthAmounts: readonly { month: string; amount: number }[];
  note: string;
}

const BLANK: CostLineDraft = { name: "", category: "materials", profile: "monthly", timing: "follows_work", amount: null, fromMonth: null, toMonth: null, monthAmounts: [], note: "" };

/** "2027-03-01" to the "2027-03" a month picker wants, and back. */
const toPicker = (month: string | null) => (month ? month.slice(0, 7) : "");
const fromPicker = (value: string) => (/^\d{4}-\d{2}$/.test(value) ? `${value}-01` : null);
const wholeNumber = (value: string): number | null => {
  const raw = value.replace(/[,\s]/g, "");
  return /^\d+$/.test(raw) ? Number(raw) : null;
};

/**
 * The fields of a cost line, with a preview of the money month by month. The preview runs the same function the
 * forecast does, so what it shows is what will be counted.
 */
export function CostLineFields({ initial = BLANK, span, currency }: { initial?: CostLineDraft; span: WorkSpan; currency: Currency }) {
  const id = useId();
  const [profile, setProfile] = useState<CostProfile>(initial.profile);
  const [timing, setTiming] = useState<CostTiming>(initial.timing);
  const [amount, setAmount] = useState(initial.amount === null ? "" : String(initial.amount));
  const [fromMonth, setFromMonth] = useState(toPicker(initial.fromMonth));
  const [toMonth, setToMonth] = useState(toPicker(initial.toMonth));
  const [custom, setCustom] = useState<Record<string, string>>(() => Object.fromEntries(initial.monthAmounts.map((row) => [row.month, String(row.amount)])));

  const symbol = formatMoney(0, currency).replace("0", "");
  const isCustom = profile === "custom";
  const effectiveTiming: CostTiming = isCustom ? "set_months" : timing;
  const from = fromPicker(fromMonth);
  const to = fromPicker(toMonth);
  const customMonths = isCustom && from !== null && to !== null && from <= to ? monthsFrom(from, to).slice(0, MAX_LINE_MONTHS) : [];

  let preview: { months: string[]; amounts: number[] } | { problem: string };
  if (effectiveTiming === "set_months" && (from === null || to === null)) preview = { problem: "Choose the first and last months." };
  else if (effectiveTiming === "set_months" && from !== null && to !== null && to < from) preview = { problem: "The last month comes before the first." };
  else if (!isCustom && wholeNumber(amount) === null) preview = { problem: "Enter an amount in whole units." };
  else {
    const placed = placeLine(
      {
        profile,
        timing: effectiveTiming,
        amount: isCustom ? null : wholeNumber(amount),
        fromMonth: from,
        toMonth: to,
        monthAmounts: customMonths.map((month) => ({ month, amount: wholeNumber(custom[month] ?? "") ?? 0 })),
      },
      span,
    );
    preview = placed.kind === "placed" ? placed : { problem: UNPLACED_REASON_LABELS[placed.reason] };
  }

  return (
    <>
      <div className={forms.field}>
        <label htmlFor={`${id}-name`} className={forms.label}>
          What it&apos;s for
        </label>
        <input id={`${id}-name`} name="name" required defaultValue={initial.name} className={forms.input} autoComplete="off" />
        <p className={forms.hint}>Such as &quot;Cell culture media&quot; or &quot;Enzymes&quot;.</p>
      </div>

      <div className={forms.field}>
        <label htmlFor={`${id}-category`} className={forms.label}>
          Category
        </label>
        <select id={`${id}-category`} name="category" defaultValue={initial.category} className={forms.input}>
          {COST_CATEGORIES.map((category) => (
            <option key={category} value={category}>
              {COST_CATEGORY_LABELS[category]}
            </option>
          ))}
        </select>
        <p className={forms.hint}>People aren&apos;t a cost line: their cost comes from their allocations and monthly cost.</p>
      </div>

      <fieldset className={forms.group}>
        <legend className={forms.label}>How it&apos;s spent</legend>
        {COST_PROFILES.map((value) => (
          <label key={value} className={forms.groupOption}>
            <input type="radio" name="profile" value={value} checked={profile === value} onChange={() => setProfile(value)} />
            {COST_PROFILE_LABELS[value]}
          </label>
        ))}
      </fieldset>

      {isCustom ? (
        <input type="hidden" name="timing" value="set_months" />
      ) : (
        <fieldset className={forms.group}>
          <legend className={forms.label}>When</legend>
          {(["follows_work", "set_months"] as const).map((value) => (
            <label key={value} className={forms.groupOption}>
              <input type="radio" name="timing" value={value} checked={timing === value} onChange={() => setTiming(value)} />
              {COST_TIMING_LABELS[value]}
            </label>
          ))}
          <p className={forms.hint}>Following the work&apos;s dates, the line moves and stretches when they change.</p>
        </fieldset>
      )}

      {effectiveTiming === "set_months" ? (
        <>
          <div className={styles.monthPair}>
            <div className={forms.field}>
              <label htmlFor={`${id}-from`} className={forms.label}>
                First month
              </label>
              <input id={`${id}-from`} name="fromMonth" type="month" required placeholder={MONTH_PLACEHOLDER} pattern={MONTH_PATTERN} title={MONTH_FORMAT_HINT} aria-describedby={`${id}-month-hint`} value={fromMonth} onChange={(event) => setFromMonth(event.target.value)} className={forms.input} />
            </div>
            <div className={forms.field}>
              <label htmlFor={`${id}-to`} className={forms.label}>
                Last month
              </label>
              <input id={`${id}-to`} name="toMonth" type="month" required placeholder={MONTH_PLACEHOLDER} pattern={MONTH_PATTERN} title={MONTH_FORMAT_HINT} aria-describedby={`${id}-month-hint`} value={toMonth} onChange={(event) => setToMonth(event.target.value)} className={forms.input} />
            </div>
          </div>
          <p id={`${id}-month-hint`} className={forms.hint}>
            {MONTH_FORMAT_HINT}
          </p>
        </>
      ) : null}

      {isCustom ? (
        <fieldset className={forms.group}>
          <legend className={forms.label}>Amount each month ({symbol})</legend>
          {customMonths.length === 0 ? <p className={forms.hint}>Choose the months first.</p> : null}
          <div className={styles.customGrid}>
            {customMonths.map((month) => (
              <label key={month} className={styles.customCell}>
                <span>{formatMonth(month)}</span>
                <input type="hidden" name="monthKey" value={month} />
                <input name="monthAmount" inputMode="numeric" value={custom[month] ?? ""} onChange={(event) => setCustom((current) => ({ ...current, [month]: event.target.value }))} className={forms.input} />
              </label>
            ))}
          </div>
        </fieldset>
      ) : (
        <div className={forms.field}>
          <label htmlFor={`${id}-amount`} className={forms.label}>
            {profile === "monthly" ? `Amount each month (${symbol})` : `Total (${symbol})`}
          </label>
          <input id={`${id}-amount`} name="amount" inputMode="numeric" required value={amount} onChange={(event) => setAmount(event.target.value)} className={forms.input} autoComplete="off" />
          <p className={forms.hint}>Whole {currency === "GBP" ? "pounds" : "units"}.{profile === "spread" ? " A one-off cost is a total spread over one month, or over more to smooth it for finance." : ""}</p>
        </div>
      )}

      <div className={styles.preview}>
        <p className={forms.label}>Month by month</p>
        {/* Only the summary is announced: reading every month on each keystroke would drown the form. */}
        <p className={forms.hint} aria-live="polite">
          {"problem" in preview
            ? preview.problem
            : `${formatMoney(
                preview.amounts.reduce((a, b) => a + b, 0),
                currency,
              )} over ${preview.months.length === 1 ? "1 month" : `${preview.months.length} months`}${preview.months.length > 0 ? `, ${formatMonth(preview.months[0] as string)} to ${formatMonth(preview.months.at(-1) as string)}` : ""}.`}
        </p>
        {"problem" in preview ? null : (
          <ol className={styles.previewList}>
            {preview.months.map((month, index) => (
              <li key={month}>
                <span>{formatMonth(month)}</span> <span className={styles.money}>{formatMoney(preview.amounts[index] ?? 0, currency)}</span>
              </li>
            ))}
          </ol>
        )}
      </div>

      <div className={forms.field}>
        <label htmlFor={`${id}-note`} className={forms.label}>
          Note <span className={forms.optional}>(optional)</span>
        </label>
        <textarea id={`${id}-note`} name="note" rows={2} defaultValue={initial.note} className={forms.input} />
      </div>
    </>
  );
}
