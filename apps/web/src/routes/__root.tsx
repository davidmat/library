import { createRootRoute, Outlet, useRouterState } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { api } from "../config";

/** The sidebar's sections, grouped the way the design system's SidebarNav shows them. */
const NAV: { group?: string; links: (readonly [string, string])[] }[] = [
  {
    links: [
      ["/", "Library"],
      ["/queue", "Queue"],
      ["/bulletin", "Bulletin"],
      ["/search", "Search"],
    ],
  },
  {
    group: "Reading",
    links: [
      ["/periodicals", "Periodicals"],
      ["/acquisitions", "Acquisitions"],
      ["/collections", "Collections"],
      ["/topics", "Topics"],
      ["/concepts", "Concept pages"],
      ["/stacks", "Stacks"],
    ],
  },
  {
    group: "Writing",
    links: [["/desk", "Writing desk"]],
  },
  {
    group: "You",
    links: [
      ["/activity", "Activity"],
      ["/membership", "Membership"],
    ],
  },
];

function isCurrent(path: string, href: string) {
  return href === "/" ? path === "/" : path === href || path.startsWith(`${href}/`);
}

/** The admin page's link, shown to admins only (decision 179). */
function AdminLink({ path }: { path: string }) {
  const [admin, setAdmin] = useState(false);
  useEffect(() => {
    api
      .me()
      .then((me) => setAdmin(me?.admin ?? false))
      .catch(() => setAdmin(false));
  }, []);
  return admin ? (
    <a className="nav" href="/admin" aria-current={isCurrent(path, "/admin") ? "page" : undefined}>
      Admin
    </a>
  ) : null;
}

function Shell() {
  const path = useRouterState({ select: (s) => s.location.pathname });
  // On phones the sections are a scrolling chip row: keep the current one in view.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs again when the page changes.
  useEffect(() => {
    document
      .querySelector('.sidebar a[aria-current="page"]')
      ?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, [path]);
  return (
    <div className="app">
      <nav className="sidebar" aria-label="Sections">
        <a className="wordmark" href="/">
          Library
        </a>
        {NAV.map(({ group, links }) => (
          <div className="nav-section" key={group ?? "main"}>
            {group ? <div className="nav-group">{group}</div> : null}
            {links.map(([href, label]) => (
              <a
                key={href}
                className="nav"
                href={href}
                aria-current={isCurrent(path, href) ? "page" : undefined}
              >
                {label}
              </a>
            ))}
          </div>
        ))}
        <AdminLink path={path} />
      </nav>
      <main className="content">
        <Outlet />
      </main>
    </div>
  );
}

export const Route = createRootRoute({ component: Shell });
