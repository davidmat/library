import { type DragEvent, type FormEvent, useEffect, useRef, useState } from "react";
import type { Api } from "./api";
import { describe, dropped, linksIn, saveAll } from "./capture";

/**
 * The Add dialog (decision 209): paste one or more links, or drop or choose PDF and EPUB files.
 * It replaces the sidebar's save field and the Library's upload control.
 */
export function AddDialog({ api, onClose }: { api: Api; onClose: () => void }) {
  const [text, setText] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const links = linksIn(text);

  useEffect(() => {
    field.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    const outcome = await saveAll(api, links, files);
    setBusy(false);
    setResult(describe(outcome));
    if (!outcome.failed.length) {
      setText("");
      setFiles([]);
    }
  }

  function onDrop(event: DragEvent) {
    event.preventDefault();
    event.stopPropagation();
    setOver(false);
    const what = dropped(event.dataTransfer);
    setFiles((current) => [...current, ...what.files]);
    if (what.links.length)
      setText((current) => [current.trim(), ...what.links].filter(Boolean).join("\n"));
  }

  const count = links.length + files.length;
  return (
    <div className="dialog-backdrop">
      <form
        className="card add-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="Add to your Library"
        onSubmit={submit}
        onDragEnter={(e) => e.stopPropagation()}
        onDragOver={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setOver(true);
        }}
        onDragLeave={(e) => {
          e.stopPropagation();
          setOver(false);
        }}
        onDrop={onDrop}
      >
        <h2>Add to your Library</h2>
        <label>
          Links, one or more
          <textarea
            ref={field}
            rows={4}
            placeholder="Paste links: one per line, or a whole list"
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setResult(null);
            }}
          />
        </label>
        <div className="drop-area" data-over={over ? "true" : undefined}>
          <span>Drop PDF or EPUB files here, or</span>{" "}
          <label className="upload">
            <span>choose files</span>
            <input
              type="file"
              accept=".pdf,.epub,application/pdf,application/epub+zip"
              multiple
              aria-label="Choose PDF or EPUB files"
              onChange={(e) => {
                const chosen = Array.from(e.target.files ?? []);
                setFiles((current) => [...current, ...chosen]);
                setResult(null);
                e.target.value = "";
              }}
            />
          </label>
          {files.length ? (
            <ul aria-label="Files to add" className="chips">
              {files.map((file, i) => (
                <li key={`${file.name}:${file.size}:${file.lastModified}`} className="chip">
                  {file.name}{" "}
                  <button
                    type="button"
                    className="small"
                    aria-label={`Remove ${file.name}`}
                    onClick={() => setFiles((current) => current.filter((_, j) => j !== i))}
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
        {result ? <p role="status">{result}</p> : null}
        <div className="page-actions">
          <button type="submit" className="primary" disabled={busy || count === 0}>
            {busy ? "Saving…" : count > 1 ? `Save ${count}` : "Save"}
          </button>
          <button type="button" onClick={onClose}>
            Close
          </button>
        </div>
      </form>
    </div>
  );
}
