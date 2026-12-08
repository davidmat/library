/** Page structure shared by every section: a header with the title, a line on what the page is, and actions. */
import type { ReactNode } from "react";

export function PageHeader({
  title,
  lede,
  children,
}: {
  title: ReactNode;
  lede?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <header className="page-header">
      <h1>{title}</h1>
      {lede ? <p className="lede">{lede}</p> : null}
      {children ? <div className="page-actions">{children}</div> : null}
    </header>
  );
}

/** What an empty page says, and what to do about it. */
export function Empty({ children }: { children: ReactNode }) {
  return <p className="empty">{children}</p>;
}
