import { createFileRoute } from "@tanstack/react-router";
import { api } from "../config";
import { MembershipPage } from "../Membership";

export const Route = createFileRoute("/membership")({
  component: () => <MembershipPage api={api} />,
});
