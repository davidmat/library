import { createFileRoute } from "@tanstack/react-router";
import { api } from "../config";
import { DeletedPage } from "../Deleted";

export const Route = createFileRoute("/deleted")({
  component: () => <DeletedPage api={api} />,
});
