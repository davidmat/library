/**
 * Page structure and states shared by every section (milestone 15, decisions 294 and 295): a page
 * header, the loading, error and empty states, and the menu behind a row's or a page's More button.
 */
import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { Icon } from "./Icon";

export function PageHeader({
  title,
  lede,
  children,
}: {
  title: ReactNode;
  /** One short line under the title; what a page is for belongs in its empty state. */
  lede?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <header className="page-header">
      <div className="page-title">
        <h1>{title}</h1>
        {children ? <div className="page-actions">{children}</div> : null}
      </div>
      {lede ? <p className="lede">{lede}</p> : null}
    </header>
  );
}

/** What an empty page says, and what to do about it. */
export function Empty({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty">
      <p>{children}</p>
      {action ? <div className="empty-action">{action}</div> : null}
    </div>
  );
}

/** Rows drawn as halftone bars while a list loads; screen readers hear "Loading…". */
export function Loading({ rows = 5, label = "Loading…" }: { rows?: number; label?: string }) {
  return (
    <div className="loading" role="status">
      <span className="visually-hidden">{label}</span>
      {Array.from({ length: rows }, (_, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: placeholders have no identity.
        <div key={i} className="skeleton-row" aria-hidden="true">
          <span className="skeleton-line" style={{ width: `${70 - ((i * 13) % 30)}%` }} />
          <span className="skeleton-line short" />
        </div>
      ))}
    </div>
  );
}

/** A failed load: what went wrong and, when it can be retried, Try again. */
export function Failure({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="failure">
      <p role="alert">{message}</p>
      {onRetry ? (
        <button type="button" onClick={onRetry}>
          Try again
        </button>
      ) : null}
    </div>
  );
}

/**
 * A menu behind a button: opens below it, closes on Escape, on a click outside and after a choice,
 * and gives focus back to the button. `label` names the button for screen readers.
 */
export function Menu({
  label,
  children,
  button,
  align = "end",
}: {
  label: string;
  /** The menu's items; each is closed over by a click. */
  children: ReactNode;
  /** What the button shows; three dots by default. */
  button?: ReactNode;
  align?: "start" | "end";
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const first = root.current?.querySelector<HTMLElement>(".menu-items button, .menu-items a");
    first?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        trigger.current?.focus();
      }
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        const items = [
          ...(root.current?.querySelectorAll<HTMLElement>(".menu-items button, .menu-items a") ??
            []),
        ];
        const at = items.indexOf(document.activeElement as HTMLElement);
        const next = event.key === "ArrowDown" ? at + 1 : at - 1;
        items[(next + items.length) % items.length]?.focus();
        event.preventDefault();
      }
    };
    const onClick = (event: MouseEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onClick);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onClick);
    };
  }, [open]);

  return (
    <div className="menu" ref={root}>
      <button
        ref={trigger}
        type="button"
        className={button ? "menu-button" : "icon-button menu-button"}
        aria-label={button ? undefined : label}
        aria-haspopup="true"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((o) => !o)}
      >
        {button ?? <Icon name="more" size={18} />}
      </button>
      {open ? (
        // A click on an item runs it, then the menu closes.
        // biome-ignore lint/a11y/useKeyWithClickEvents: keys reach the items themselves.
        // biome-ignore lint/a11y/noStaticElementInteractions: the items are buttons and links.
        <div id={id} className={`menu-items ${align}`} onClick={() => setOpen(false)}>
          {children}
        </div>
      ) : null}
    </div>
  );
}
