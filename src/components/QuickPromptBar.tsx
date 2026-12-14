import { useState } from "react";

interface Props {
  templates: string[];
  onPick: (text: string) => void;
  onAddTemplate?: (text: string) => void;
  onRemoveTemplate?: (index: number) => void;
  compact?: boolean;
}

export function QuickPromptBar({
  templates,
  onPick,
  onAddTemplate,
  onRemoveTemplate,
  compact = false
}: Props) {
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState("");
  const [editing, setEditing] = useState(false);

  if (templates.length === 0 && !onAddTemplate) return null;

  return (
    <div className={`rfs-prompt-bar ${compact ? "is-compact" : ""}`} aria-label="Quick prompt templates">
      <div className="rfs-prompt-chips">
        {templates.map((tpl, idx) => (
          <span key={`${idx}-${tpl}`} className="rfs-prompt-chip-wrap">
            <button
              type="button"
              className="rfs-prompt-chip"
              title={`Insert template: ${tpl}`}
              onClick={() => onPick(tpl)}
            >
              {tpl}
            </button>
            {editing && onRemoveTemplate && (
              <button
                type="button"
                className="rfs-prompt-chip-del"
                aria-label={`Remove template ${tpl}`}
                onClick={() => onRemoveTemplate(idx)}
              >
                ×
              </button>
            )}
          </span>
        ))}
        {onAddTemplate && !adding && (
          <button
            type="button"
            className="rfs-prompt-chip is-meta"
            title="Save a custom quick prompt template"
            onClick={() => setAdding(true)}
          >
            + Template
          </button>
        )}
        {onRemoveTemplate && templates.length > 0 && !adding && (
          <button
            type="button"
            className="rfs-prompt-chip is-meta"
            aria-pressed={editing}
            title="Manage saved prompt templates"
            onClick={() => setEditing((v) => !v)}
          >
            {editing ? "Done" : "Edit"}
          </button>
        )}
      </div>

      {adding && onAddTemplate && (
        <div className="row" style={{ gap: 5, marginTop: 4 }}>
          <input
            className="rfs-input"
            style={{ flex: 1, minWidth: 120, height: 26, fontSize: 11 }}
            value={draft}
            aria-label="New quick prompt" placeholder="New quick prompt..."
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                setAdding(false);
                setDraft("");
              } else if (e.key === "Enter") {
                e.preventDefault();
                const clean = draft.trim();
                if (clean) {
                  onAddTemplate(clean);
                  setDraft("");
                  setAdding(false);
                }
              }
            }}
            autoFocus
          />
          <button
            type="button"
            className="rfs-btn rfs-btn-steel"
            style={{ padding: "2px 8px", fontSize: 11, height: 26 }}
            onClick={() => {
              const clean = draft.trim();
              if (clean) {
                onAddTemplate(clean);
                setDraft("");
                setAdding(false);
              }
            }}
          >
            Save
          </button>
          <button
            type="button"
            className="rfs-btn rfs-btn-outline"
            style={{ padding: "2px 7px", fontSize: 11, height: 26 }}
            onClick={() => {
              setAdding(false);
              setDraft("");
            }}
          >
            Cancel
          </button>
        </div>
      )}
    </div>
  );
}
