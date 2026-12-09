import { createRootRoute, Outlet, useRouterState } from "@tanstack/react-router";
import { api, config } from "../config";
import { Shell } from "../Shell";

function Root() {
  const path = useRouterState({ select: (s) => s.location.pathname });
  return (
    <Shell api={api} path={path} commit={config.commit}>
      <Outlet />
    </Shell>
  );
}

export const Route = createRootRoute({ component: Root });
