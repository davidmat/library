import { type ReactNode, useEffect, useRef, useState } from "react";
import type { Api } from "./api";
import { canSave, describe, dropped, saveAll } from "./capture";

/**
 * Drag and drop onto a page (decision 209): dragging a link, a list of links or a file over it
 * shows a full-page overlay, and releasing saves. On a Collection, what is saved is also added to
 * it.
 */
export function DropZone({
  api,
  collection,
  onSaved,
  children,
}: {
  api: Api;
  /** Dropping here also adds to this Collection. */
  collection?: { id: string; name: string };
  onSaved?: () => void;
  children: ReactNode;
}) {
  const [over, setOver] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const depth = useRef(0);

  useEffect(() => {
    const enter = (e: DragEvent) => {
      if (!canSave(e.dataTransfer)) return;
      e.preventDefault();
      depth.current++;
      setOver(true);
    };
    const overPage = (e: DragEvent) => {
      if (!canSave(e.dataTransfer)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
    };
    const leave = () => {
      depth.current = Math.max(0, depth.current - 1);
      if (depth.current === 0) setOver(false);
    };
    const drop = async (e: DragEvent) => {
      if (!e.dataTransfer || !canSave(e.dataTransfer)) return;
      e.preventDefault();
      depth.current = 0;
      setOver(false);
      const what = dropped(e.dataTransfer);
      if (!what.links.length && !what.files.length) return;
      setMessage("Saving…");
      const outcome = await saveAll(api, what.links, what.files, collection?.id);
      setMessage(describe(outcome));
      onSaved?.();
    };
    window.addEventListener("dragenter", enter);
    window.addEventListener("dragover", overPage);
    window.addEventListener("dragleave", leave);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragenter", enter);
      window.removeEventListener("dragover", overPage);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("drop", drop);
    };
  }, [api, collection?.id, onSaved]);

  return (
    <>
      {children}
      {over ? (
        <div className="drop-overlay" data-testid="drop-overlay" aria-hidden="true">
          <p>
            {collection ? `Drop to save to “${collection.name}”` : "Drop to save to your Library"}
          </p>
        </div>
      ) : null}
      {message ? (
        <p className="undo-notice drop-result" role="status">
          <span>{message}</span>
          <button type="button" className="small" onClick={() => setMessage(null)}>
            Dismiss
          </button>
        </p>
      ) : null}
    </>
  );
}
