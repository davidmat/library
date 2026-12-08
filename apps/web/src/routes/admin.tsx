import { createFileRoute } from "@tanstack/react-router";
import { AdminPage } from "../Admin";
import { api } from "../config";

export const Route = createFileRoute("/admin")({
  component: () => <AdminPage api={api} />,
});
