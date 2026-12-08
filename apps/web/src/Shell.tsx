/**
 * The app shell: the sidebar on desktop, a top bar with a tab bar on phones.
 * Hierarchy: the daily places first (Queue, Library, Bulletin, Writing desk), then the owner's
 * Collections, then what the Librarian keeps (Browse), and settings in the account menu.
 */
import type { Collection, Me } from "@library/schema";
import { type FormEvent, type ReactNode, useEffect, useState } from "react";
import type { Api } from "./api";
import { Icon, type IconName } from "./Icon";

const PRIMARY: [string, string, IconName][] = [
  ["/queue", "Queue", "queue"],
  ["/", "Library", "library"],
  ["/bulletin", "Bulletin", "bulletin"],
  ["/desk", "Writing desk", "pen"],
];

const BROWSE: [string, string][] = [
  ["/periodicals", "Periodicals"],
  ["/acquisitions", "Acquisitions"],
  ["/topics", "Topics"],
  ["/concepts", "Concept pages"],
  ["/stacks", "Stacks"],
];

export function isCurrent(path: string, href: string) {
  if (href === "/") return path === "/" || path.startsWith("/items/");
  return path === href || path.startsWith(`${href}/`);
}

const current = (path: string, href: string) => (isCurrent(path, href) ? "page" : undefined);

/** Save a link from anywhere: the sidebar's Save button opens this form. */
function QuickSave({ api, onDone }: { api: Api; onDone: () => void }) {
  const [url, setUrl] = useState("");
  const [state, setState] = useState<"idle" | "saving" | "saved" | string>("idle");
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!url.trim()) return;
    setState("saving");
    try {
      await api.save(url.trim());
      setUrl("");
      setState("saved");
      window.dispatchEvent(new Event("library:saved"));
    } catch (e) {
      setState((e as Error).message);
    }
  }
  return (
    <form className="quick-save" onSubmit={submit}>
      <input
        type="url"
        required
        // biome-ignore lint/a11y/noAutofocus: the form opens because the owner asked to save.
        autoFocus
        placeholder="Paste a link"
        aria-label="Link to save"
        value={url}
        onChange={(e) => {
          setUrl(e.target.value);
          if (state !== "saving") setState("idle");
        }}
        onKeyDown={(e) => e.key === "Escape" && onDone()}
      />
      <button type="submit" className="primary" disabled={state === "saving"}>
        {state === "saving" ? "Saving…" : "Save"}
      </button>
      {state === "saved" ? <small role="status">Saved to your Library.</small> : null}
      {state !== "idle" && state !== "saving" && state !== "saved" ? (
        <small role="alert">{state}</small>
      ) : null}
    </form>
  );
}

function AccountMenu({ api, me, path }: { api: Api; me: Me | null; path: string }) {
  const [open, setOpen] = useState(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: closes when the page changes.
  useEffect(() => setOpen(false), [path]);
  if (!me) return null;
  return (
    <div className="account">
      {open ? (
        <div className="account-menu">
          <a className="nav" href="/membership" aria-current={current(path, "/membership")}>
            Membership
          </a>
          <a className="nav" href="/activity" aria-current={current(path, "/activity")}>
            Activity
          </a>
          <a className="nav" href="/deleted" aria-current={current(path, "/deleted")}>
            Deleted
          </a>
          {me.admin ? (
            <a className="nav" href="/admin" aria-current={current(path, "/admin")}>
              Admin
            </a>
          ) : null}
          <button
            type="button"
            className="nav"
            onClick={async () => {
              await api.signOut();
              window.location.assign("/");
            }}
          >
            Sign out
          </button>
        </div>
      ) : null}
      <button
        type="button"
        className="account-button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <span className="avatar" aria-hidden="true">
          {me.name.slice(0, 1).toUpperCase()}
        </span>
        <span className="account-name">{me.name}</span>
        <Icon name="down" size={16} />
      </button>
    </div>
  );
}

export function Shell({ api, path, children }: { api: Api; path: string; children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const [collections, setCollections] = useState<Collection[]>([]);
  const [saving, setSaving] = useState(false);
  const [drawer, setDrawer] = useState(false);

  useEffect(() => {
    const load = () =>
      api
        .me()
        .then((m) => setMe(m ?? null))
        .catch(() => setMe(null));
    void load();
    window.addEventListener("library:signed-in", load);
    return () => window.removeEventListener("library:signed-in", load);
  }, [api]);

  // Collections are listed most recently used first; reload when the page changes.
  // biome-ignore lint/correctness/useExhaustiveDependencies: reloads when the page changes.
  useEffect(() => {
    if (!me) return;
    api
      .listCollections()
      .then((list) => setCollections(list.collections))
      .catch(() => setCollections([]));
  }, [api, me, path]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: closes when the page changes.
  useEffect(() => setDrawer(false), [path]);

  return (
    <div className="app" data-drawer={drawer ? "open" : undefined}>
      <header className="topbar">
        <a className="wordmark" href="/">
          Library
        </a>
        <a className="icon-button" href="/search" aria-label="Search">
          <Icon name="search" />
        </a>
        <button
          type="button"
          className="icon-button save-button"
          aria-label="Save a link"
          onClick={() => {
            setSaving(true);
            setDrawer(true);
          }}
        >
          <Icon name="plus" />
        </button>
      </header>

      <nav className="sidebar" aria-label="Sections">
        <div className="sidebar-head">
          <a className="wordmark" href="/">
            Library
          </a>
          <button
            type="button"
            className="icon-button drawer-close"
            aria-label="Close menu"
            onClick={() => setDrawer(false)}
          >
            <Icon name="close" />
          </button>
        </div>
        <div className="sidebar-actions">
          <button
            type="button"
            className="save-button"
            aria-expanded={saving}
            onClick={() => setSaving((s) => !s)}
          >
            <Icon name="plus" size={16} /> Save
          </button>
          <a
            className="icon-button"
            href="/search"
            aria-label="Search"
            aria-current={current(path, "/search")}
          >
            <Icon name="search" />
          </a>
        </div>
        {saving ? <QuickSave api={api} onDone={() => setSaving(false)} /> : null}

        <div className="nav-section">
          {PRIMARY.map(([href, label, icon]) => (
            <a key={href} className="nav" href={href} aria-current={current(path, href)}>
              <Icon name={icon} /> {label}
            </a>
          ))}
        </div>

        <div className="nav-section">
          <a className="nav-group" href="/collections">
            Collections
          </a>
          {collections.slice(0, 6).map((c) => (
            <a
              key={c.id}
              className="nav sub"
              href={`/collections/${encodeURIComponent(c.id)}`}
              aria-current={current(path, `/collections/${encodeURIComponent(c.id)}`)}
            >
              {c.name}
            </a>
          ))}
          <a
            className="nav sub quiet"
            href="/collections"
            aria-current={path === "/collections" ? "page" : undefined}
          >
            {collections.length ? "All Collections" : "Make a Collection"}
          </a>
        </div>

        <div className="nav-section">
          <div className="nav-group">Browse</div>
          {BROWSE.map(([href, label]) => (
            <a key={href} className="nav sub" href={href} aria-current={current(path, href)}>
              {label}
            </a>
          ))}
        </div>

        <AccountMenu api={api} me={me} path={path} />
      </nav>

      <button
        type="button"
        className="scrim"
        aria-label="Close menu"
        tabIndex={-1}
        onClick={() => setDrawer(false)}
      />

      <main className="content">{children}</main>

      <nav className="tabbar" aria-label="Main">
        {PRIMARY.map(([href, label, icon]) => (
          <a key={href} href={href} aria-current={current(path, href)}>
            <span className="tab-icon">
              <Icon name={icon} size={20} />
            </span>
            {label === "Writing desk" ? "Write" : label}
          </a>
        ))}
        <button type="button" aria-expanded={drawer} onClick={() => setDrawer(true)}>
          <span className="tab-icon">
            <Icon name="more" size={20} />
          </span>
          More
        </button>
      </nav>
    </div>
  );
}
