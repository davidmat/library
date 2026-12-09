import { createFileRoute, redirect } from "@tanstack/react-router";

/** The Acquisitions page is gone (decision 212): suggestions are cards on the Bulletin. */
export const Route = createFileRoute("/acquisitions")({
  beforeLoad: () => {
    throw redirect({ href: "/bulletin", replace: true });
  },
});
