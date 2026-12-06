import { useRef } from "react";
import type { TurnAttachment } from "../transport/types";
import { formatBytes, readFilesAsAttachments } from "../engine/persistence";

export function AttachmentTray({
  attachments,
  onRemove
}: {
  attachments: TurnAttachment[];
  onRemove?: (id: string) => void;
}) {
  if (attachments.length === 0) return null;
  return (
    <div className="att-tray" aria-label="Attached files">
      {attachments.map((att) => (
        <div key={att.id} className="att-chip">
          {att.dataUrl ? (
            <img src={att.dataUrl} alt={att.name} className="att-thumb" />
          ) : (
            <span className="mono t-steel" style={{ fontSize: 10 }}>[file]</span>
          )}
          <span className="att-name" title={`${att.name} (${formatBytes(att.sizeBytes)})`}>
            {att.name}
          </span>
          <span className="mono mute" style={{ fontSize: 10 }}>{formatBytes(att.sizeBytes)}</span>
          {onRemove && (
            <button
              type="button"
              className="att-rm"
              aria-label={`Remove ${att.name}`}
              onClick={() => onRemove(att.id)}
            >
              x
            </button>
          )}
        </div>
      ))}
    </div>
  );
}

export function AttachButton({
  currentCount,
  onAdd,
  onToast
}: {
  currentCount: number;
  onAdd: (items: TurnAttachment[]) => void;
  onToast?: (msg: string) => void;
}) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  return (
    <>
      <input
        ref={inputRef}
        type="file"
        multiple
        accept="image/*,.txt,.md,.json,.ts,.tsx,.js,.rs,.py,.log,.diff,.patch"
        style={{ display: "none" }}
        onChange={async (e) => {
          const files = e.target.files;
          if (!files || files.length === 0) return;
          const { attachments, rejected } = await readFilesAsAttachments(files, currentCount);
          if (attachments.length > 0) onAdd(attachments);
          if (rejected.length > 0) onToast?.(`[!] skipped: ${rejected.join(", ")}`);
          e.target.value = "";
        }}
      />
      <button
        type="button"
        className="rfs-btn"
        style={{ padding: "3px 8px", fontSize: 11 }}
        title="Attach screenshot or file (or press Ctrl+V / drag-and-drop)"
        onClick={() => inputRef.current?.click()}
      >
        + Attach
      </button>
    </>
  );
}

export async function handleClipboardFiles(
  e: React.ClipboardEvent,
  currentCount: number,
  onAdd: (items: TurnAttachment[]) => void,
  onToast?: (msg: string) => void
) {
  const items = e.clipboardData?.items;
  if (!items) return;
  const files: File[] = [];
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (it.kind === "file") {
      const f = it.getAsFile();
      if (f) files.push(f);
    }
  }
  if (files.length === 0) return;
  e.preventDefault();
  const { attachments, rejected } = await readFilesAsAttachments(files, currentCount);
  if (attachments.length > 0) {
    onAdd(attachments);
    onToast?.(`[ok] pasted ${attachments.length} attachment${attachments.length > 1 ? "s" : ""}`);
  }
  if (rejected.length > 0) onToast?.(`[!] skipped: ${rejected.join(", ")}`);
}
