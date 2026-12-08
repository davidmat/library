import { createFileRoute } from "@tanstack/react-router";
import { api } from "../config";
import { WritingDeskPage } from "../WritingDesk";

export const Route = createFileRoute("/desk/")({
  component: () => <WritingDeskPage api={api} />,
});
