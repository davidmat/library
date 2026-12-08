import { createFileRoute } from "@tanstack/react-router";
import { api } from "../config";
import { PeriodicalsPage } from "../Periodicals";

export const Route = createFileRoute("/periodicals/")({
  component: () => <PeriodicalsPage api={api} />,
});
