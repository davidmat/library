import { createFileRoute } from "@tanstack/react-router";
import { CollectionsPage } from "../Collections";
import { api } from "../config";

export const Route = createFileRoute("/collections/")({
  component: () => <CollectionsPage api={api} />,
});
