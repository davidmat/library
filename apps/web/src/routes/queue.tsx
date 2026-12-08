import { createFileRoute, redirect } from "@tanstack/react-router";

/** The Queue page is gone (decision 208): its address opens the Library's Reading view. */
export const Route = createFileRoute("/queue")({
  beforeLoad: () => {
    throw redirect({ href: "/", replace: true });
  },
});
