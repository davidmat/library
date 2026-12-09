/** Stroke icons for navigation. Decorative: the link or button around one carries the label. */
const PATHS = {
  queue: "M4 6h16M4 12h16M4 18h10",
  library: "M5 4v16M10 4v16M15 5l4 15",
  book: "M4 5h6a2 2 0 0 1 2 2v13a2 2 0 0 0-2-2H4zM20 5h-6a2 2 0 0 0-2 2v13a2 2 0 0 1 2-2h6z",
  bulletin: "M6 8a6 6 0 0 1 12 0c0 7 3 8 3 8H3s3-1 3-8M10 20a2 2 0 0 0 4 0",
  pen: "M4 20l4-1 11-11-3-3L5 16z",
  chat: "M4 5h16v11H9l-5 4z",
  search: "M16 16l4.5 4.5M5 11a6 6 0 1 0 12 0a6 6 0 1 0 -12 0",
  plus: "M12 5v14M5 12h14",
  more: "M5 12h.01M12 12h.01M19 12h.01",
  close: "M6 6l12 12M18 6L6 18",
  down: "M6 9l6 6 6-6",
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={name === "more" ? 3.5 : 2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
