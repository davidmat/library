import { createFileRoute } from "@tanstack/react-router";
import { api } from "../config";
import { AcquisitionsPage } from "../Librarian";

export const Route = createFileRoute("/acquisitions")({
  component: () => <AcquisitionsPage api={api} />,
});
