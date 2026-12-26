/* The composer under the floor. It shrinks to one line when no agent is selected and nothing is written. */

import { ActionLabel } from "../../components/ActionLabel";
import { AgentPortrait } from "../../components/AgentPortrait";
import { AttachButton, AttachmentTray } from "../../components/AttachmentStrip";
import { ComposerAssistPopover } from "../../components/ComposerAssist";
import { UiIcon } from "../../components/NavIcon";
import { QuickPromptBar } from "../../components/QuickPromptBar";
import { PERMISSION_MODE_OPTIONS, RfsSelect } from "../../components/RfsSelect";
import { formatShortAgentId } from "../../transport/t3code-adapter";
import { useComposer } from "../composer";
import type { ViewProps } from "./types";

export function FloorComposer({ studio, actions }: ViewProps) {
  const { setPage, selectedId, floorChatOpen, setFloorChatOpen } = studio.nav;
  const { isLight } = studio.theme;
  const { showToast } = studio.notices;
  const { composerWt, setComposerWt } = studio.workspace;
  const { selectedAgent, promptTemplates } = studio.model;
  const {
    handleSetInteractionMode, handleSetRuntimeMode, handleAddPromptTemplate, handleRemovePromptTemplate
  } = actions;
  const composer = useComposer();
  const { text, attachments, dragging, focused, voice } = composer;
  const composerExpanded = Boolean(
    selectedId || focused || text.trim() || attachments.length > 0 || dragging
  );

  return (
    <form
      className={`composer-card t3-assist-wrap ${composerExpanded ? "" : "is-compact"} ${dragging ? "is-drop-active" : ""} ${floorChatOpen ? "is-wide" : ""}`}
      onFocus={() => composer.setFocused(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          composer.setFocused(false);
        }
      }}
      {...composer.dropTarget}
      onSubmit={(e) => {
        e.preventDefault();
        void composer.send({ permissionMode: selectedAgent.permissionMode, worktree: composerWt });
      }}
    >
      <ComposerAssistPopover {...composer.assistPopover} />
      {composerExpanded && (
        <div className="row" style={{ fontSize: 12 }}>
          <span className="mute">Target</span>
          <AgentPortrait appearance={selectedAgent.appearance} size={28} isLight={isLight} />
          <strong title={selectedAgent.id}>
            {selectedId
              ? `${selectedAgent.name} (${formatShortAgentId(selectedAgent.id)})`
              : `${selectedAgent.name} (default)`}
          </strong>
          <span className="rfs-badge b-steel"><span className="k">[{selectedAgent.cli}]</span> {selectedAgent.model}</span>
          <div className="rfs-seg" role="group" aria-label="Floor interaction mode">
            <button
              type="button"
              className="rfs-seg-btn"
              aria-pressed={(selectedAgent.interactionMode ?? "default") === "default"}
              onClick={() => void handleSetInteractionMode(selectedAgent.id, "default")}
            >
              Build
            </button>
            <button
              type="button"
              className="rfs-seg-btn"
              aria-pressed={selectedAgent.interactionMode === "plan"}
              onClick={() => void handleSetInteractionMode(selectedAgent.id, "plan")}
            >
              Plan
            </button>
          </div>
          <RfsSelect
            compact
            value={selectedAgent.permissionMode}
            ariaLabel="Agent supervision mode"
            options={PERMISSION_MODE_OPTIONS}
            onChange={(mode) => {
              void handleSetRuntimeMode(selectedAgent.id, mode);
            }}
          />
          <button
            className="rfs-btn"
            type="button"
            aria-pressed={composerWt}
            style={{ padding: "3px 7px", fontSize: 11, fontFamily: "var(--rfs-font-mono)" }}
            onClick={() => setComposerWt((w) => !w)}
          >
            {composerWt ? "[wt] isolated" : "[wt] shared"}
          </button>
          <span className="spacer" />
          <AttachButton
            currentCount={attachments.length}
            onAdd={composer.addAttachments}
            onToast={showToast}
          />
          <button className="rfs-btn" type="button" style={{ padding: "3px 8px", fontSize: 11 }} onClick={() => setPage("thread")}>
            <span>Open Thread</span>
            <UiIcon name="arrow-right" size={11} />
          </button>
        </div>
      )}
      {composerExpanded && (
        <QuickPromptBar
          compact
          templates={promptTemplates}
          onPick={composer.addPrompt}
          onAddTemplate={handleAddPromptTemplate}
          onRemoveTemplate={handleRemovePromptTemplate}
        />
      )}
      <AttachmentTray
        attachments={attachments}
        onRemove={composer.removeAttachment}
      />
      <div className="row composer-input-row" style={{ alignItems: "flex-end", gap: 8, flexWrap: "nowrap" }}>
        <div className="composer-input-field">
          {!composerExpanded && (
            <span
              className="row"
              style={{ gap: 6, flexShrink: 0, alignSelf: "center" }}
              title="Routes to Studio Director unless a specific bay is selected"
            >
              <AgentPortrait appearance={selectedAgent.appearance} size={28} isLight={isLight} />
            </span>
          )}
          <textarea
            ref={composer.inputRef} aria-label={`Message ${selectedAgent.name}`}
            className="composer-input"
            style={{ flex: 1, minHeight: "var(--studio-control)" }}
            rows={1}
            {...composer.inputProps}
            placeholder={
              !selectedId
                ? "Message Director (/skills, @files)..."
                : selectedAgent.id === "ORCH-01"
                  ? "Ask Director (/skills, @files)..."
                  : `Message ${selectedAgent.name} (/skills, @files)...`
            }
          />
        </div>
        {voice.supported && (
          <button
            className={`rfs-btn ${voice.listening ? "rfs-btn-fault" : "rfs-btn-outline"}`}
            type="button"
            aria-pressed={voice.listening}
            title={voice.listening ? "Stop voice dictation" : "Dictate prompt with microphone"}
            style={{ flexShrink: 0 }}
            onClick={voice.toggle}
          >
            <ActionLabel labels={["Mic", "[rec]"]} current={voice.listening} />
          </button>
        )}
        <button
          className={`rfs-btn ${floorChatOpen ? "rfs-btn-steel" : "rfs-btn-outline"}`}
          type="button"
          aria-pressed={floorChatOpen}
          title="Toggle live chat transcript beside the 2D floor"
          style={{ flexShrink: 0 }}
          onClick={() => setFloorChatOpen((v) => !v)}
        >
          <span>Live Chat</span>
        </button>
        <button className="rfs-btn rfs-btn-horizon" type="submit" style={{ flexShrink: 0 }}>
          <span>Send</span>
          <UiIcon name="arrow-right" size={12} />
        </button>
      </div>
    </form>
  );
}
