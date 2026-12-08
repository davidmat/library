import { createRootRoute, Outlet } from "@tanstack/react-router";

const NAV = [
  ["/", "Library"],
  ["/search", "Search"],
  ["/periodicals", "Periodicals"],
  ["/collections", "Collections"],
  ["/topics", "Topics"],
  ["/concepts", "Concept pages"],
] as const;

export const Route = createRootRoute({
  component: () => (
    <main style={{ fontFamily: "system-ui, sans-serif", maxWidth: 640, margin: "2rem auto" }}>
      <nav aria-label="Sections" style={{ display: "flex", gap: "1rem", marginBottom: "2rem" }}>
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
