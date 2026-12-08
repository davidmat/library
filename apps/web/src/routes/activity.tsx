import { createFileRoute } from "@tanstack/react-router";
import { api } from "../config";
import { ActivityPage } from "../Librarian";

export const Route = createFileRoute("/activity")({
  component: () => <ActivityPage api={api} />,
});
