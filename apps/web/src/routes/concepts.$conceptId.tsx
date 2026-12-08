import { createFileRoute, redirect } from "@tanstack/react-router";

/** A concept page kept its id when it moved into the Encyclopedia (migration 0016). */
export const Route = createFileRoute("/concepts/$conceptId")({
  beforeLoad: ({ params }) => {
    throw redirect({
      href: `/encyclopedia/${encodeURIComponent(params.conceptId)}`,
      replace: true,
    });
  },
});
