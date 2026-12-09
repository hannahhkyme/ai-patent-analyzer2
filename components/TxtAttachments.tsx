"use client";

import { useRef, useState } from "react";
import { formatBytes, readTxtFile, type TxtAttachment } from "@/lib/uploads/txt";

type Props = {
  attachments: readonly TxtAttachment[];
  onChange: (next: TxtAttachment[]) => void;
};

export function TxtAttachments({ attachments, onChange }: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [dragging, setDragging] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);

  async function addFiles(files: FileList | null) {
    if (!files || files.length === 0) return;
    const results = await Promise.all(Array.from(files).map(readTxtFile));
    const added = results.flatMap((r) => (r.ok ? [r.attachment] : []));
    setErrors(results.flatMap((r) => (r.ok ? [] : [r.error])));
    if (added.length > 0) {
      const addedIds = new Set(added.map((a) => a.id));
      onChange([...attachments.filter((a) => !addedIds.has(a.id)), ...added]);
      setOpenId(added[added.length - 1].id);
    }
    if (inputRef.current) inputRef.current.value = "";
  }

  return (
    <div className="attachments">
      <label
        className={`dropzone${dragging ? " dropzone-active" : ""}`}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          void addFiles(e.dataTransfer.files);
        }}
      >
        <input
          ref={inputRef}
          type="file"
          accept=".txt,text/plain"
          multiple
          className="visually-hidden"
          aria-label="Upload TXT files"
          onChange={(e) => void addFiles(e.target.files)}
        />
        <strong>Upload .txt</strong>
        <span className="muted">Click or drop plain-text files (max 1 MB each)</span>
      </label>

      {errors.length > 0 && (
        <ul className="upload-errors" role="alert">
          {errors.map((err) => (
            <li key={err}>{err}</li>
          ))}
        </ul>
      )}

      {attachments.length === 0 ? (
        <p className="muted">No text files attached.</p>
      ) : (
        <ul className="attachment-list">
          {attachments.map((a) => {
            const open = openId === a.id;
            const lines = a.text.split(/\r\n|\r|\n/).length;
            return (
              <li key={a.id} className="attachment">
                <div className="attachment-head">
                  <button
                    type="button"
                    className="link-button"
                    aria-expanded={open}
                    onClick={() => setOpenId(open ? null : a.id)}
                  >
                    {a.name}
                  </button>
                  <span className="muted">
                    {formatBytes(a.size)} · {lines} {lines === 1 ? "line" : "lines"}
                  </span>
                  <button
                    type="button"
                    className="remove-button"
                    aria-label={`Remove ${a.name}`}
                    onClick={() => onChange(attachments.filter((x) => x.id !== a.id))}
                  >
                    Remove
                  </button>
                </div>
                {open && <pre className="attachment-preview">{a.text}</pre>}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
