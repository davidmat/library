import { createFileRoute, useRouter, useRouterState } from "@tanstack/react-router";
import { api } from "../config";
import { BulletinPage } from "../Librarian";

export const Route = createFileRoute("/bulletin")({
  component: Bulletin,
});

function Bulletin() {
  const router = useRouter();
  const search = useRouterState({ select: (s) => s.location.searchStr });
  return <BulletinPage api={api} search={search} go={(href) => void router.navigate({ href })} />;
}
