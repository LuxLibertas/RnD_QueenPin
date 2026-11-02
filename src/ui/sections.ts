export type IconName = "dashboard" | "objectives" | "projects" | "gates" | "people" | "timeline" | "risks" | "settings";

export interface Section {
  href: string;
  label: string;
  icon: IconName;
}

// Order and wording come from the brief (6.1).
export const SECTIONS: readonly Section[] = [
  { href: "/", label: "Executive Dashboard", icon: "dashboard" },
  { href: "/objectives", label: "Objectives", icon: "objectives" },
  { href: "/projects", label: "Projects", icon: "projects" },
  { href: "/milestones-gates", label: "Milestones & Gates", icon: "gates" },
  { href: "/people", label: "People & Resources", icon: "people" },
  { href: "/timeline", label: "Portfolio Timeline", icon: "timeline" },
  { href: "/risks-decisions", label: "Risks & Decisions", icon: "risks" },
  { href: "/settings", label: "Settings", icon: "settings" },
];
