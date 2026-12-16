import { useId } from "react";
import styles from "./forms.module.css";

interface FieldProps {
  label: string;
  name: string;
  required?: boolean;
  hint?: string;
}

/**
 * `type="month"` falls back to a plain text box in browsers with no month picker (Firefox, desktop Safari).
 * These make that box say, and check, the YYYY-MM the server reads. Browsers with a picker ignore them.
 */
export const MONTH_PATTERN = "\\d{4}-(0[1-9]|1[0-2])";
export const MONTH_PLACEHOLDER = "YYYY-MM";
export const MONTH_FORMAT_HINT = "With no month picker, type it as YYYY-MM, for example 2027-01.";

function Label({ id, label, required }: { id: string; label: string; required?: boolean }) {
  return (
    <label htmlFor={id} className={styles.label}>
      {label}
      {required ? null : <span className={styles.optional}> (optional)</span>}
    </label>
  );
}

export function TextField({ label, name, required, hint, defaultValue }: FieldProps & { defaultValue?: string | null }) {
  const id = useId();
  return (
    <div className={styles.field}>
      <Label id={id} label={label} required={required} />
      <input id={id} name={name} type="text" required={required} defaultValue={defaultValue ?? ""} className={styles.input} autoComplete="off" />
      {hint ? <p className={styles.hint}>{hint}</p> : null}
    </div>
  );
}

export function TextArea({ label, name, required, hint, defaultValue, rows = 3 }: FieldProps & { defaultValue?: string | null; rows?: number }) {
  const id = useId();
  return (
    <div className={styles.field}>
      <Label id={id} label={label} required={required} />
      <textarea id={id} name={name} required={required} defaultValue={defaultValue ?? ""} rows={rows} className={styles.input} />
      {hint ? <p className={styles.hint}>{hint}</p> : null}
    </div>
  );
}

export function DateField({ label, name, required, hint, defaultValue }: FieldProps & { defaultValue?: string | null }) {
  const id = useId();
  return (
    <div className={styles.field}>
      <Label id={id} label={label} required={required} />
      <input id={id} name={name} type="date" required={required} defaultValue={defaultValue ?? ""} className={styles.input} />
      {hint ? <p className={styles.hint}>{hint}</p> : null}
    </div>
  );
}

export function NumberField({ label, name, required, hint, defaultValue, min, max, step = "any" }: FieldProps & { defaultValue?: number | null; min?: number; max?: number; step?: number | "any" }) {
  const id = useId();
  return (
    <div className={styles.field}>
      <Label id={id} label={label} required={required} />
      <input id={id} name={name} type="number" required={required} defaultValue={defaultValue ?? ""} min={min} max={max} step={step} className={styles.input} />
      {hint ? <p className={styles.hint}>{hint}</p> : null}
    </div>
  );
}

export interface SelectOption {
  value: string;
  label: string;
}

export function SelectField({ label, name, required, hint, defaultValue, options, noneLabel }: FieldProps & { defaultValue?: string | null; options: readonly SelectOption[]; noneLabel?: string }) {
  const id = useId();
  return (
    <div className={styles.field}>
      <Label id={id} label={label} required={required} />
      <select id={id} name={name} required={required} defaultValue={defaultValue ?? ""} className={styles.input}>
        {noneLabel ? <option value="">{noneLabel}</option> : null}
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      {hint ? <p className={styles.hint}>{hint}</p> : null}
    </div>
  );
}

export function CheckboxField({ label, name, defaultChecked, hint }: { label: string; name: string; defaultChecked?: boolean; hint?: string }) {
  const id = useId();
  return (
    <div className={styles.checkField}>
      <input id={id} name={name} type="checkbox" defaultChecked={defaultChecked} />
      <label htmlFor={id}>{label}</label>
      {hint ? <p className={styles.hint}>{hint}</p> : null}
    </div>
  );
}

/** A group of checkboxes sending one repeated value. */
export function CheckboxGroup({ legend, name, options, selected = [], hint }: { legend: string; name: string; options: readonly SelectOption[]; selected?: readonly string[]; hint?: string }) {
  return (
    <fieldset className={styles.group}>
      <legend className={styles.label}>
        {legend} <span className={styles.optional}>(optional)</span>
      </legend>
      {options.length === 0 ? <p className={styles.hint}>None to choose from yet.</p> : null}
      {options.map((option) => (
        <label key={option.value} className={styles.groupOption}>
          <input type="checkbox" name={name} value={option.value} defaultChecked={selected.includes(option.value)} />
          {option.label}
        </label>
      ))}
      {hint ? <p className={styles.hint}>{hint}</p> : null}
    </fieldset>
  );
}

export function Hidden({ name, value }: { name: string; value: string }) {
  return <input type="hidden" name={name} value={value} />;
}
