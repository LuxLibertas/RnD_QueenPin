import type { IconName } from "./sections";

// Inline SVG, because the self-hosted fonts have no symbol glyphs such as arrows or diamonds.
const PATHS: Record<IconName, React.ReactNode> = {
  dashboard: <path d="M3 3h6v8H3zM11 3h6v4h-6zM11 9h6v8h-6zM3 13h6v4H3z" />,
  objectives: (
    <>
      <circle cx="10" cy="10" r="7" />
      <circle cx="10" cy="10" r="3" />
    </>
  ),
  projects: <path d="M3 6h14v10H3zM7 6V4h6v2" />,
  gates: <path d="M10 2.5 17.5 10 10 17.5 2.5 10z" />,
  people: (
    <>
      <circle cx="7" cy="7" r="3" />
      <path d="M2 17c0-3 2-5 5-5s5 2 5 5M13 4.5a3 3 0 0 1 0 5M15 12.5c2 .6 3 2.3 3 4.5" />
    </>
  ),
  timeline: <path d="M3 5h8M6 10h11M3 15h6M14 3v14" />,
  risks: <path d="M10 3 18 17H2zM10 8v4M10 14.5v.5" />,
  settings: (
    <>
      <path d="M3 6h8M15 6h2M3 14h2M9 14h8" />
      <circle cx="13" cy="6" r="2" />
      <circle cx="7" cy="14" r="2" />
    </>
  ),
  about: (
    <>
      <circle cx="10" cy="10" r="7.5" />
      <path d="M10 9v5M10 6.25v.01" />
    </>
  ),
};

export function Icon({ name }: { name: IconName }) {
  return (
    <svg
      viewBox="0 0 20 20"
      width="18"
      height="18"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {PATHS[name]}
    </svg>
  );
}
