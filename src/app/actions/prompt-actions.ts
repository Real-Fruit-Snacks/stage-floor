/* The quick prompts above the composers. */

import { DEFAULT_PROMPT_TEMPLATES } from "../../engine/persistence";
import type { StudioState } from "../studio-state";

export type PromptActions = ReturnType<typeof promptActions>;

export function promptActions({ workspace, dialogs, notices }: StudioState) {
  const { settings, setSettings } = workspace;
  const { setDestructive } = dialogs;
  const { showToast } = notices;

  const handleAddPromptTemplate = (text: string) => {
    const clean = text.trim().slice(0, 180);
    if (!clean) return;
    setSettings((prev) => {
      const cur = prev.promptTemplates ?? DEFAULT_PROMPT_TEMPLATES;
      if (cur.includes(clean)) return prev;
      return { ...prev, promptTemplates: [...cur, clean].slice(0, 16) };
    });
    showToast("[ok] saved quick prompt template");
  };

  const handleRemovePromptTemplate = (index: number) => {
    const prompt = (settings.promptTemplates ?? DEFAULT_PROMPT_TEMPLATES)[index];
    if (!prompt) return;
    setDestructive({
      title: "Remove this quick prompt?",
      body: prompt,
      confirmLabel: "Remove prompt",
      uses: (now) => [(now.workspace.settings.promptTemplates ?? DEFAULT_PROMPT_TEMPLATES).includes(prompt)],
      onConfirm: () => setSettings(prev => ({
        ...prev,
        promptTemplates: (prev.promptTemplates ?? DEFAULT_PROMPT_TEMPLATES).filter((entry) => entry !== prompt)
      }))
    });
  };

  return { handleAddPromptTemplate, handleRemovePromptTemplate };
}
