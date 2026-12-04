import type { JSX } from "react";

/**
 * One path per icon, 24×24, stroke-only so it inherits currentColor and the
 * panel's theme. Kept as data instead of components: 20 icons, one renderer.
 */
const PATHS: Record<string, string[]> = {
  terminal: ["M4 5h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Z", "m7 10 3 2-3 2", "M13 14h4"],
  folder: ["M3 7a1 1 0 0 1 1-1h5l2 2h9a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V7Z"],
  folderUp: ["M3 7a1 1 0 0 1 1-1h5l2 2h9a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V7Z", "m9 16 3-3 3 3", "M12 13v5"],
  file: ["M6 3h8l4 4v14a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Z", "M14 3v5h4"],
  server: ["M4 4h16a1 1 0 0 1 1 1v4a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1Z", "M4 14h16a1 1 0 0 1 1 1v4a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-4a1 1 0 0 1 1-1Z", "M7 7h.01", "M7 17h.01"],
  key: ["M15 4a5 5 0 1 1-4.6 7L4 17.4V21h3.6l1.4-1.4V18h1.6l1.4-1.4v-1.6h.9l2.5-2.5A5 5 0 0 0 15 4Z", "M16.5 7.5h.01"],
  lock: ["M6 10h12a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1Z", "M8 10V7a4 4 0 0 1 8 0v3"],
  star: ["m12 3.6 2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.8-5.2 2.8 1-5.8L3.5 9.8l5.9-.9L12 3.6Z"],
  refresh: ["M20 12a8 8 0 1 1-2.4-5.7", "M20 4v4h-4"],
  plus: ["M12 5v14", "M5 12h14"],
  minus: ["M5 12h14"],
  back: ["M15 5l-7 7 7 7"],  chevron: ["m9 5 7 7-7 7"],
  trash: ["M4 7h16", "M9 7V5h6v2", "M6 7l1 13h10l1-13", "M10 11v6", "M14 11v6"],
  download: ["M12 4v11", "m8 12 4 4 4-4", "M5 20h14"],
  upload: ["M12 16V5", "m8 9 4-4 4 4", "M5 20h14"],
  arrowUp: ["M12 19V5", "m5 12 7-7 7 7"],
  edit: ["M4 20h4l10-10-4-4L4 16v4Z", "m14 6 4 4"],
  link: ["M9 15l6-6", "M11 7l1-1a4 4 0 1 1 6 6l-1 1", "M13 17l-1 1a4 4 0 1 1-6-6l1-1"],
  copy: ["M9 9h10a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1V10a1 1 0 0 1 1-1Z", "M15 6V4a1 1 0 0 0-1-1H4a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h2"],
  close: ["M6 6l12 12", "M18 6 6 18"],
  search: ["M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16Z", "m21 21-4.3-4.3"],
  power: ["M12 4v8", "M7.5 7a6.5 6.5 0 1 0 9 0"],
  dot: ["M12 13a1 1 0 1 0 0-2 1 1 0 0 0 0 2Z"],
  chip: ["M7 7h10a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1Z", "M9 3v4", "M15 3v4", "M9 17v4", "M15 17v4", "M3 9h4", "M3 15h4", "M17 9h4", "M17 15h4"],
  hdd: ["M4 13a8 8 0 0 1 16 0v4a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1v-4Z", "M4 13h16", "M8 16h.01"],
  clock: ["M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z", "M12 8v4l3 2"],
  wrench: ["M15 4a4 4 0 0 0-5.4 5.4L4 15v5h5l5.6-5.6A4 4 0 0 0 20 9l-3 1-2-2 1-3c-.3-.3-.6-.6-1-1Z"],
  alert: ["M10.3 4.3 2.6 17.4A1.9 1.9 0 0 0 4.3 20h15.4a1.9 1.9 0 0 0 1.7-2.6L13.7 4.3a1.9 1.9 0 0 0-3.4 0Z", "M12 9v4", "M12 16.5h.01"],
};

export type IconName = keyof typeof PATHS;

export function Icon({
  name,
  size = 14,
  className,
}: {
  name: IconName;
  size?: number;
  className?: string;
}): JSX.Element {
  return (
    <svg
      aria-hidden="true"
      className={className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {PATHS[name].map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  );
}

export function Spinner({ size = 12 }: { size?: number }): JSX.Element {
  return <span className="sd-spinner" style={{ width: size, height: size }} />;
}