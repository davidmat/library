import { createFileRoute } from "@tanstack/react-router";
import { api } from "../config";
import { ShelfPage } from "../Librarian";

export const Route = createFileRoute("/queue")({
  component: () => <ShelfPage api={api} view="queue" />,
});
