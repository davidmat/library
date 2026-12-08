import { createFileRoute, redirect } from "@tanstack/react-router";

/** The Topics page is gone (decision 213): Topics are pages of the Encyclopedia. */
export const Route = createFileRoute("/topics/")({
  beforeLoad: () => {
    throw redirect({ href: "/encyclopedia?kind=topic", replace: true });
  },
});
