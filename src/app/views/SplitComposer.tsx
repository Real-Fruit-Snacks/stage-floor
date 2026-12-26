/* The composer at the bottom of the split layout. */

import { ActionLabel } from "../../components/ActionLabel";
import { AttachButton, AttachmentTray } from "../../components/AttachmentStrip";
import { ComposerAssistPopover } from "../../components/ComposerAssist";
import { UiIcon } from "../../components/NavIcon";
import { QuickPromptBar } from "../../components/QuickPromptBar";
import type { SuiteVisualTheme } from "../../engine/suites";
import { useComposer } from "../composer";
import type { ViewProps } from "./types";

export function SplitComposer({ studio, actions, theme, floorName }: ViewProps & { theme: SuiteVisualTheme; floorName: string }) {
  const { selectedId } = studio.nav;
  const { showToast } = studio.notices;
  const { selectedAgent, promptTemplates } = studio.model;
  const { handleAddPromptTemplate, handleRemovePromptTemplate } = actions;
  const composer = useComposer();
  const { attachments, dragging, voice } = composer;

  return (
    <form
      className={`t3-assist-wrap ${dragging ? "is-drop-active" : ""}`}
      style={{ padding: 10, borderTop: "1px solid var(--rfs-line)", display: "grid", gap: 7 }}
      {...composer.dropTarget}
      onSubmit={(e) => {
        e.preventDefault();
        void composer.send({ stayOnPage: true });
      }}
    >
      <ComposerAssistPopover {...composer.assistPopover} />
      <div className="row" style={{ justifyContent: "space-between", gap: 6, fontSize: 11 }}>
        <div className="row" style={{ gap: 5, minWidth: 0 }}>
          <span className="mono mute" style={{ fontSize: 11 }}>Target</span>
          <span className="rfs-badge" style={{ borderColor: theme.inkVar, fontSize: 11, padding: "0 5px" }}>
            <span className="k" style={{ color: theme.inkVar }}>[{theme.floorLabel}]</span> {floorName}
          </span>
          <strong style={{ fontSize: 11 }}>
            {selectedAgent.name}
            {selectedId === null ? " (default)" : ""}
          </strong>
        </div>
        <span className="mono mute" style={{ fontSize: 11 }}>{selectedAgent.worktree}</span>
      </div>
      <QuickPromptBar
        compact
        templates={promptTemplates}
        onPick={composer.addPrompt}
        onAddTemplate={handleAddPromptTemplate}
        onRemoveTemplate={handleRemovePromptTemplate}
      />
      <AttachmentTray
        attachments={attachments}
        onRemove={composer.removeAttachment}
      />
      <textarea
        ref={composer.inputRef} aria-label={`Message ${selectedAgent.name}`}
        className="rfs-input"
        rows={2}
        {...composer.inputProps}
        placeholder="Message · Enter sends"
        title="Enter sends. Shift+Enter adds a line. Type / for skills or @ for files."
      />
      <div className="row" style={{ justifyContent: "space-between" }}>
        <span className="mono mute" style={{ fontSize: 11 }}>ctx {selectedAgent.ctxPct}%</span>
        <div className="row" style={{ gap: 6 }}>
          {voice.supported && (
            <button
              className={`rfs-btn ${voice.listening ? "rfs-btn-fault" : "rfs-btn-outline"}`}
              type="button"
              aria-pressed={voice.listening}
              title={voice.listening ? "Stop voice dictation" : "Dictate prompt with microphone"}
              onClick={voice.toggle}
            >
              <ActionLabel labels={["Mic", "[rec]"]} current={voice.listening} />
            </button>
          )}
          <AttachButton
            currentCount={attachments.length}
            onAdd={composer.addAttachments}
            onToast={showToast}
          />
          <button className="rfs-btn rfs-btn-beacon" type="submit">
            <span>Send</span>
            <UiIcon name="arrow-right" size={12} />
          </button>
        </div>
      </div>
    </form>
  );
}
