import { createFileRoute, redirect } from "@tanstack/react-router";

/** The Stacks page is gone (decision 205): its address opens the Library's Stacks view. */
export const Route = createFileRoute("/stacks")({
  beforeLoad: () => {
    throw redirect({ href: "/?shelf=stacks", replace: true });
  },
});
