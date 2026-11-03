export type IconName = "dashboard" | "objectives" | "projects" | "gates" | "people" | "timeline" | "risks" | "settings";

export interface Section {
  href: string;
  label: string;
  icon: IconName;
  /** The letter after "g". */
  shortcut: string;
}

// Order and wording come from the brief (6.1).
export const SECTIONS: readonly Section[] = [
  { href: "/", label: "Executive Dashboard", icon: "dashboard", shortcut: "d" },
  { href: "/objectives", label: "Objectives", icon: "objectives", shortcut: "o" },
  { href: "/projects", label: "Projects", icon: "projects", shortcut: "p" },
  { href: "/milestones-gates", label: "Milestones & Gates", icon: "gates", shortcut: "m" },
  { href: "/people", label: "People & Resources", icon: "people", shortcut: "e" },
  { href: "/timeline", label: "Portfolio Timeline", icon: "timeline", shortcut: "t" },
  { href: "/risks-decisions", label: "Risks & Decisions", icon: "risks", shortcut: "r" },
  { href: "/settings", label: "Settings", icon: "settings", shortcut: "s" },
];
