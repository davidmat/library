import { createFileRoute } from "@tanstack/react-router";
import { api } from "../config";
import { ShelfPage } from "../Librarian";

export const Route = createFileRoute("/stacks")({
  component: () => <ShelfPage api={api} view="stacks" />,
});
