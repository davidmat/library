import { createFileRoute } from "@tanstack/react-router";
import { api } from "../config";
import { BulletinPage } from "../Librarian";

export const Route = createFileRoute("/bulletin")({
  component: () => <BulletinPage api={api} />,
});
