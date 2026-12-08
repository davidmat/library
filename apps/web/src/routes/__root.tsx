import { createRootRoute, Outlet } from "@tanstack/react-router";

const NAV = [
  ["/", "Library"],
  ["/queue", "Queue"],
  ["/bulletin", "Bulletin"],
  ["/acquisitions", "Acquisitions"],
  ["/desk", "Writing desk"],
  ["/search", "Search"],
  ["/periodicals", "Periodicals"],
  ["/collections", "Collections"],
  ["/topics", "Topics"],
  ["/concepts", "Concept pages"],
  ["/stacks", "Stacks"],
  ["/activity", "Activity"],
  ["/membership", "Membership"],
] as const;

export const Route = createRootRoute({
  component: () => (
    <main style={{ fontFamily: "system-ui, sans-serif", maxWidth: 640, margin: "2rem auto" }}>
      <nav
        aria-label="Sections"
        style={{ display: "flex", flexWrap: "wrap", gap: "1rem", marginBottom: "2rem" }}
      >
        {NAV.map(([href, label]) => (
          <a key={href} href={href}>
            {label}
          </a>
        ))}
      </nav>
      <Outlet />
    </main>
  ),
});
