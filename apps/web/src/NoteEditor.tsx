import type { Note } from "@library/schema";
import { type FormEvent, useEffect, useState } from "react";

/** Adds, edits and removes one note. */
export function NoteEditor({
  note,
  label,
  onSave,
  onRemove,
}: {
  note: Note | null;
  label: string;
  onSave: (body: string) => Promise<void>;
  onRemove?: (() => Promise<void>) | undefined;
}) {
  const [editing, setEditing] = useState(false);
  const [body, setBody] = useState(note?.body ?? "");

  useEffect(() => setBody(note?.body ?? ""), [note]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!body.trim()) return;
    await onSave(body.trim());
    setEditing(false);
  }

  if (!editing)
    return (
      <div>
        {note && <p className="note-body">{note.body}</p>}
        <button type="button" onClick={() => setEditing(true)}>
          {note ? "Edit note" : label}
        </button>
        {note && onRemove && (
          <button type="button" onClick={() => void onRemove()}>
            Remove note
          </button>
        )}
      </div>
    );
  return (
    <form onSubmit={submit}>
      <textarea
        aria-label="Note"
        value={body}
        rows={3}
        onChange={(e) => setBody(e.target.value)}
        style={{ width: "100%", font: "inherit" }}
      />
      <button type="submit">Save note</button>
      <button
        type="button"
        onClick={() => {
          setBody(note?.body ?? "");
          setEditing(false);
        }}
      >
        Cancel
      </button>
    </form>
  );
}
