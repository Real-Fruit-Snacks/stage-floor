/* Hive memory: facts, handoffs and project instructions. */

import { HiveMemoryView } from "../../components/ProSuiteViews";
import { copyText } from "../../engine/clipboard";
import {
  hiveAckHandoff,
  hivePostHandoff,
  hiveSaveProjectRules,
  searchHiveFacts,
  type HiveHandoff
} from "../../transport/hive-client";
import { useComposerControls } from "../composer";
import { newId } from "../new-id";
import { fieldsOf, shownFact, shownFacts } from "../still";
import type { ViewProps } from "./types";

export function MemoryPage({ studio, actions }: ViewProps) {
  const { setPage } = studio.nav;
  const { setCtxMenu } = studio.dialogs;
  const { showToast } = studio.notices;
  const { tasks, facts, setFacts, foundFacts, showFoundFacts, factVersions, projectRules, setProjectRules } = studio.workspace;
  const { hiveOnline, sharedHiveUrl, hiveDbPath, hiveHandoffs, setHiveHandoffs } = studio.services;
  const { visibleAgents, selectedAgent, activeRepoTitle } = studio.model;
  const { requestHiveSync } = studio;
  const { requestRemoval } = actions;
  const composer = useComposerControls();

  return (
    <HiveMemoryView
      facts={facts}
      foundFacts={foundFacts && shownFacts({ facts, foundFacts, factVersions })}
      agents={visibleAgents}
      tasks={tasks}
      activeRepo={activeRepoTitle}
      handoffs={hiveHandoffs}
      projectRules={projectRules}
      hiveOnline={hiveOnline}
      hiveDbPath={hiveDbPath}
      onAddFact={(text, repo) => {
        const id = newId("f");
        const timestamp = new Date().toTimeString().slice(0, 5);
        setFacts((prev) => [{ id, author: "OPERATOR", repo, text, timestamp, unsentTo: sharedHiveUrl }, ...prev]);
        showToast(`[ok] pinned fact (${repo === "all" ? "global" : repo})`);
      }}
      onDeleteFact={id => requestRemoval("fact", id)}
      onSearchFacts={searchHiveFacts}
      onFoundFacts={showFoundFacts}
      onPostHandoff={(toAgent, summary, repo) => {
        const localItem: HiveHandoff = {
          id: newId("ho"),
          fromAgent: "OPERATOR",
          toAgent,
          repo,
          kind: "handoff",
          summary,
          body: "",
          status: "unread",
          timestamp: new Date().toTimeString().slice(0, 5)
        };
        setHiveHandoffs((prev) => [localItem, ...prev]);
        if (hiveOnline) {
          void hivePostHandoff({ fromAgent: "OPERATOR", toAgent, repo, kind: "handoff", summary });
        }
        showToast(`[ok] posted handoff -> ${toAgent}`);
      }}
      onAckHandoff={(id, status) => {
        setHiveHandoffs((prev) => prev.map((h) => (h.id === id ? { ...h, status } : h)));
        if (hiveOnline) void hiveAckHandoff(id, status);
      }}
      onSaveProjectRules={(repo, rules) => {
        setProjectRules((prev) => ({ ...prev, [repo]: rules }));
        if (hiveOnline) void hiveSaveProjectRules(repo, rules);
        showToast(`[ok] saved project rules for ${repo}`);
      }}
      onSendBriefToAgent={(brief) => {
        composer.setText(brief);
        setPage("floor");
        showToast(`[ok] loaded Context Brief into ${selectedAgent.name} composer`);
      }}
      onContextFact={(e, fact) => {
        setCtxMenu({
          x: e.clientX,
          y: e.clientY,
          header: `${fact.author} · ${fact.repo && fact.repo !== "all" ? fact.repo : "global"}`,
          opener: e.currentTarget,
          uses: ({ workspace, model }) => [
            ...fieldsOf(shownFact(workspace, fact.id), "text", "author", "repo"),
            ...fieldsOf(model.selectedAgent, "id", "name")
          ],
          items: [
            {
              id: "hf-copy",
              label: "Copy Fact",
              onSelect: () => {
                void copyText(fact.text, showToast);
              }
            },
            {
              id: "hf-send",
              label: `Load into ${selectedAgent.name} Composer`,
              icon: "arrow-right",
              onSelect: () => {
                composer.setText(`Context fact [${fact.author}]: ${fact.text}`);
                setPage("floor");
              }
            },
            { type: "separator" },
            {
              id: "hf-del",
              label: "Delete Fact",
              icon: "close",
              danger: true,
              onSelect: () => requestRemoval("fact", fact.id)
            }
          ]
        });
      }}
      onRefreshHive={requestHiveSync}
      onToast={showToast}
    />
  );
}
