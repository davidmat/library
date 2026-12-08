import { createFileRoute, redirect } from "@tanstack/react-router";

/** The Concept pages page is gone (decision 213): concept pages are in the Encyclopedia. */
export const Route = createFileRoute("/concepts/")({
  beforeLoad: () => {
    throw redirect({ href: "/encyclopedia?kind=concept", replace: true });
  },
});
