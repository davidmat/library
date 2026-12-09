import { createRootRoute, Outlet, useNavigate, useRouterState } from "@tanstack/react-router";
import { api, config } from "../config";
import { Shell } from "../Shell";

function Root() {
  const path = useRouterState({ select: (s) => s.location.pathname });
  const navigate = useNavigate();
  return (
    <Shell api={api} path={path} commit={config.commit} navigate={(to) => void navigate({ to })}>
      <Outlet />
    </Shell>
  );
}

export const Route = createRootRoute({ component: Root });
