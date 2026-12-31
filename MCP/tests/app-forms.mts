// The app's own screens as a set of forms: which actions a page offers, with which fields and values. The pages run as
// they are, on a test workspace, but nothing is drawn. Also a record of every form that reaches one of the app's actions.
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import type { Loose } from "./app-side.mts";
import { REPO } from "./helpers.mts";

/** Screens are loaded by path, because this folder's type-check doesn't cover React files. */
export const screen = (file: string): Promise<Loose> => import(pathToFileURL(path.join(REPO, "src", file)).href);

export interface Field {
  /** The component that draws it, such as SelectField. */
  type: string;
  /** What it holds before anyone touches it. A box that isn't ticked is null. */
  starts: unknown;
  /** The values on offer, where it's a choice. */
  options: string[] | null;
}

export interface Form {
  /** The app action it's sent to. */
  action: string;
  fields: Record<string, Field>;
}

const FIELDS = ["TextField", "TextArea", "DateField", "NumberField", "SelectField", "CheckboxField", "CheckboxGroup", "Hidden"];

/** Every component under a node, opening up those that can run on their own. The ones that need a browser are left whole. */
async function* componentsIn(node: Loose): AsyncGenerator<{ name: string; props: Loose }> {
  if (Array.isArray(node)) for (const child of node) yield* componentsIn(child);
  else if (node?.props !== undefined && node.type !== undefined) {
    const { type, props } = node;
    if (typeof type !== "function") {
      if (props.name !== undefined && ["input", "textarea", "select"].includes(type)) yield { name: type, props };
      return yield* componentsIn(props.children);
    }
    yield { name: type.name, props };
    if (type.name === "SidePanel" || type.name === "ActionButton" || FIELDS.includes(type.name)) return;
    let inside: Loose;
    const { error } = console;
    try {
      // React complains about one that needs a browser before throwing, and that is expected here.
      console.error = () => undefined;
      inside = await type(props);
    } catch {
      inside = Object.values(props).filter((value) => typeof value === "object");
    } finally {
      console.error = error;
    }
    yield* componentsIn(inside);
  }
}

/** This part of the objective forms keeps its rows as the user types, so its fields are read from its code. */
const criteriaFields = () => [...fs.readFileSync(path.join(REPO, "src", "ui", "forms", "CriteriaEditor.tsx"), "utf8").matchAll(/ name="(\w+)"/g)].map((match) => String(match[1]));

/** The cost line form changes with the user's choices, so React draws it as it first appears, and its fields are read from that. */
async function costLineFields(props: Loose): Promise<Record<string, Field>> {
  const [{ createElement }, { renderToStaticMarkup }, { CostLineFields }] = await Promise.all([import(pathToFileURL(path.join(REPO, "node_modules/react/index.js")).href), import(pathToFileURL(path.join(REPO, "node_modules/react-dom/server.node.js")).href), screen("ui/finance/CostLineFields.tsx")]);
  const html: string = renderToStaticMarkup(createElement(CostLineFields, props));
  const attribute = (tag: string, name: string) => new RegExp(` ${name}="([^"]*)"`).exec(tag)?.[1] ?? null;
  const fields: Record<string, Field> = {};
  for (const [tag, kind] of html.matchAll(/<(input|textarea|select)[^>]*>/g)) {
    const [name, value] = [attribute(tag, "name"), attribute(tag, "value")];
    if (name === null) continue;
    const from = html.indexOf(tag);
    if (kind === "select") {
      const options = [...html.slice(from, html.indexOf("</select>", from)).matchAll(/<option[^>]*>/g)].map(([option]) => ({ value: attribute(option, "value") ?? "", isSelected: option.includes("selected") }));
      fields[name] = { type: "select", starts: options.find((option) => option.isSelected)?.value ?? null, options: options.map((option) => option.value) };
    } else if (kind === "textarea") {
      fields[name] = { type: "textarea", starts: html.slice(from + tag.length, html.indexOf("</textarea>", from)), options: null };
    } else if (attribute(tag, "type") === "radio") {
      const before = fields[name];
      fields[name] = { type: "radio", starts: tag.includes("checked") ? value : (before?.starts ?? null), options: [...(before?.options ?? []), value ?? ""] };
    } else fields[name] = { type: "input", starts: value, options: null };
  }
  return fields;
}

export async function formsOn(tree: Loose): Promise<Form[]> {
  const forms: Form[] = [];
  for await (const { name, props } of componentsIn(tree)) {
    if (name === "ActionButton") {
      forms.push({ action: props.action.name, fields: Object.fromEntries(Object.entries(props.values).map(([field, value]) => [field, { type: "Hidden", starts: value, options: null }])) });
    }
    if (name !== "SidePanel") continue;
    const fields: Form["fields"] = {};
    for await (const { name: type, props: field } of componentsIn(props.children)) {
      if (type === "CriteriaEditor") for (const criterion of criteriaFields()) fields[criterion] = { type, starts: null, options: null };
      if (type === "CostLineFields") Object.assign(fields, await costLineFields(field));
      if (["input", "textarea", "select"].includes(type)) fields[field.name] = { type, starts: field.defaultValue ?? field.value ?? null, options: null };
      if (!FIELDS.includes(type)) continue;
      const starts = type === "Hidden" ? field.value : type === "CheckboxField" ? (field.defaultChecked ?? null) : (field.defaultValue ?? null);
      fields[field.name] = { type, starts, options: field.options?.map((option: { value: string }) => option.value) ?? null };
    }
    forms.push({ action: props.action.name, fields });
  }
  return forms;
}

/** Components that need a browser, whose properties say what they offer. */
export async function propsOf(tree: Loose, component: string): Promise<Loose> {
  for await (const { name, props } of componentsIn(tree)) if (name === component) return props;
  return undefined;
}

export interface Sent {
  action: string;
  form: Record<string, string[]>;
}

/** Every form sent to the app's actions since the last look. */
const sent: Sent[] = [];
export function takeSent(): Sent[] {
  return sent.splice(0);
}

/**
 * The app's actions, except that each call is noted first. For vi.mock. With `thenStop` the action isn't run, for tests
 * that ask only whether a call gets that far.
 */
export function noted<Module extends object>(actions: Module, { thenStop = false } = {}): Module {
  return Object.fromEntries(
    Object.entries(actions).map(([name, action]) => {
      if (typeof action !== "function") return [name, action];
      const run = action as (previous: unknown, form: FormData) => unknown;
      const wrapped = (previous: unknown, form: FormData) => {
        sent.push({ action: name, form: Object.fromEntries([...new Set(form.keys())].map((key) => [key, form.getAll(key).map(String)])) });
        if (thenStop) throw new Error("Got as far as the app's action");
        return run(previous, form);
      };
      return [name, Object.defineProperty(wrapped, "name", { value: name })];
    }),
  ) as Module;
}
