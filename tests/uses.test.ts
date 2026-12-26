// What closes a menu and ends a question: every row changes one thing that an item names or that yes would act on.
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "vite";
import { unchanged } from "../src/app/still.ts";

const vite = await createServer({
  configFile: false, logLevel: "error", appType: "custom", optimizeDeps: { noDiscovery: true },
  server: { middlewareMode: true, watch: null, hmr: false, ws: false }
});
after(() => vite.close());
const load = async (name: string) => (await vite.ssrLoadModule(`/src/app/actions/${name}.ts`))[name.replace(/-(.)/g, (_, c) => c.toUpperCase())];
const [contextMenus, floorActions, threadActions, removalActions, promptActions] = await Promise.all(
  ["context-menus", "floor-actions", "thread-actions", "removal-actions", "prompt-actions"].map(load)
);

const event = { clientX: 0, clientY: 0, currentTarget: null };
const nothing = () => {};

/** As much of the studio as these actions read, connected to a server with one thread on one floor. */
function sample() {
  const agent = {
    id: "t-1", name: "First", fullTitle: "First thread", worktree: "main", projectId: "p-1", repo: "main",
    permissionMode: "ask", activeRunId: "run-1", state: "idle", pinnedAt: null as string | null
  };
  return {
    link: {
      connStatus: "connected", connStatusRef: { current: "connected" }, fleetRef: { current: null },
      transportRef: { current: {} }, getTransportForAgent: nothing
    },
    threads: { agents: [agent], liveAutomations: [{ id: "a-1", name: "Nightly" }] },
    workspace: {
      settings: {
        floorDisplayNames: { "p-1": "Lab", __hq__: "Lobby" } as Record<string, string>, promptTemplates: ["One", "Two", "Three"]
      },
      tasks: [{ id: "tsk-1", title: "Task", agentId: "t-1", repo: "main", archived: false, priority: "p1" }],
      facts: [{ id: "f-1", text: "Fact", author: "OPERATOR", repo: "all", timestamp: "10:00" }],
      foundFacts: null, factVersions: new Map(), automations: []
    },
    nav: { selectedId: "t-1", activeRepo: "p-1", page: "floor" },
    roster: { collapsedFloors: {} as Record<string, boolean> },
    model: {
      allAgents: [agent], visibleAgents: [agent], isAgentLive: () => true, hqDisplayName: "Lobby",
      allProjects: [{ id: "p-1", title: "main", workspaceRoot: "/work/main", threadCount: 1 }],
      repoSuites: [{ suiteKey: "p-1", repo: "main", projectId: "p-1", displayName: "Lab", theme: { floorLabel: "F2" } }],
      pinnedRepoSet: new Set<string>()
    },
    services: { hiveOnline: true, activeHiveUrl: "http://127.0.0.1:3774" },
    floor: {}, notices: { showToast: nothing }
  };
}
type Sample = ReturnType<typeof sample>;
type Actions = Record<string, (...args: unknown[]) => void>;
type Change = (now: Sample) => void;

/** Opens something, and returns what it asked for. */
function open(from: (actions: Actions, now: Sample) => void) {
  const now = sample();
  const opened: Array<{ uses: (now: Sample) => unknown[]; onConfirm: () => void }> = [];
  const add = (request: (typeof opened)[number]) => { opened.push(request); };
  const studio = { ...now, dialogs: { setCtxMenu: add, setDestructive: add } };
  const actions = Object.assign({}, ...[floorActions, threadActions, removalActions].map((make) => make(studio)));
  from({ ...actions, ...contextMenus(studio, actions) }, now);
  assert.equal(opened.length, 1);
  return opened[0];
}

const anyone: Record<string, Change> = {
  "another state": ({ model }) => { model.allAgents[0].state = "typing"; },
  "a new thread elsewhere": ({ model }) => { model.allAgents.push({ ...model.allAgents[0], id: "t-2", projectId: "p-2" }); }
};
const rows: Array<[string, (actions: Actions, now: Sample) => void, Record<string, Change>]> = [
  ["the menu of an agent", (on, { model }) => on.openAgentContextMenu(event, model.allAgents[0]), {
    "it is gone": ({ model }) => { model.allAgents = []; },
    "its name": ({ model }) => { model.allAgents[0].name = "Other"; },
    "its title": ({ model }) => { model.allAgents[0].fullTitle = "Other"; },
    "its branch": ({ model }) => { model.allAgents[0].worktree = "other"; },
    "its floor": ({ model }) => { model.allAgents[0].projectId = "p-2"; },
    "its permission": ({ model }) => { model.allAgents[0].permissionMode = "full"; },
    "its run": ({ model }) => { model.allAgents[0].activeRunId = "run-2"; },
    "its pin": ({ model }) => { model.allAgents[0].pinnedAt = "now"; },
    "it sleeps": ({ model }) => { model.allAgents[0].state = "sleeping"; },
    "the selection": ({ nav }) => { nav.selectedId = "t-2"; }
  }],
  ["the menu of F1", (on) => on.openHqContextMenu(event), {
    "its name": ({ model }) => { model.hqDisplayName = "Other"; },
    "it has no name of its own": ({ workspace }) => { workspace.settings.floorDisplayNames = {}; }
  }],
  ["the menu of a floor", (on) => on.openSuiteContextMenu(event, "p-1", true), {
    "it is gone": ({ model }) => { model.repoSuites = []; },
    "its name": ({ model }) => { model.repoSuites[0].displayName = "Other"; },
    "its number": ({ model }) => { model.repoSuites[0].theme.floorLabel = "F3"; },
    "it has no name of its own": ({ workspace }) => { workspace.settings.floorDisplayNames = {}; },
    "its pin": ({ model }) => { model.pinnedRepoSet.add("p-1"); },
    "it is folded": ({ roster }) => { roster.collapsedFloors["p-1"] = true; }
  }],
  ["the menu of the room", (on) => on.openWorkspaceContextMenu(event, true), {
    "another room": ({ nav }) => { nav.activeRepo = "p-2"; },
    "the name of F1": ({ model }) => { model.hqDisplayName = "Other"; },
    "its number": ({ model }) => { model.repoSuites[0].theme.floorLabel = "F3"; }
  }],
  ["Delete floor", (on) => on.handleRequestDeleteFloor("p-1", "Lab"), {
    "one more thread": ({ model }) => { model.allProjects[0].threadCount = 2; },
    "its folder": ({ model }) => { model.allProjects[0].workspaceRoot = "/work/other"; },
    "its project": ({ model }) => { model.allProjects[0].title = "other"; },
    "it is gone": ({ model }) => { model.allProjects = []; },
    "its name": ({ workspace }) => { workspace.settings.floorDisplayNames["p-1"] = "Other"; },
    "the connection": ({ link }) => { link.connStatus = "disconnected"; }
  }],
  ["Reset floor name", (on) => on.saveFloorDisplayName("p-1", ""), {
    "its name": ({ workspace }) => { workspace.settings.floorDisplayNames["p-1"] = "Other"; },
    "its project": ({ model }) => { model.repoSuites[0].repo = "other"; }
  }],
  ["Delete thread", (on, { model }) => on.handleRequestDeleteThread(model.allAgents[0]), {
    "it is gone": ({ model }) => { model.allAgents = []; },
    "its title": ({ model }) => { model.allAgents[0].fullTitle = "Other"; },
    "its server": ({ model }) => { model.isAgentLive = () => false; }
  }],
  ["Delete task", (on) => on.requestRemoval("task", "tsk-1"), {
    "its title": ({ workspace }) => { workspace.tasks[0].title = "Other"; },
    "its owner": ({ workspace }) => { workspace.tasks[0].agentId = "t-2"; },
    "another Hive": ({ services }) => { services.activeHiveUrl = "http://127.0.0.1:3999"; },
    "Hive is down": ({ services }) => { services.hiveOnline = false; }
  }],
  ["Delete fact", (on) => on.requestRemoval("fact", "f-1"), {
    "its text": ({ workspace }) => { workspace.facts[0].text = "Other"; },
    "another Hive": ({ services }) => { services.activeHiveUrl = "http://127.0.0.1:3999"; }
  }],
  ["Delete schedule", (on) => on.requestRemoval("schedule", "a-1"), {
    "its name": ({ threads }) => { threads.liveAutomations[0].name = "Other"; },
    "the connection": ({ link }) => { link.connStatus = "disconnected"; }
  }]
];

for (const [name, from, changes] of rows) {
  test(`${name} notices what changes`, () => {
    const { uses } = open(from);
    const before = uses(sample());
    const after = (change: Change) => {
      const now = sample();
      change(now);
      return unchanged(uses(now), before);
    };
    for (const [what, change] of Object.entries(anyone)) assert(after(change), `ended by: ${what}`);
    for (const [what, change] of Object.entries(changes)) assert(!after(change), `not noticed: ${what}`);
  });
}

test("a quick prompt is removed by its text, also when it has moved", () => {
  const now = sample();
  let settings = now.workspace.settings;
  let request: { uses: (now: Sample) => unknown[]; onConfirm: () => void } | undefined;
  const { handleRemovePromptTemplate } = promptActions({
    workspace: { settings, setSettings: (next: (prev: typeof settings) => typeof settings) => { settings = next(settings); } },
    dialogs: { setDestructive: (asked: typeof request) => { request = asked; } },
    notices: now.notices
  });
  handleRemovePromptTemplate(1);
  assert(request);
  const before = request.uses(now);
  now.workspace.settings = settings = { ...settings, promptTemplates: ["Two", "One", "Three"] };
  assert(unchanged(request.uses(now), before));
  request.onConfirm();
  assert.deepEqual(settings.promptTemplates, ["One", "Three"]);
  now.workspace.settings = settings;
  assert(!unchanged(request.uses(now), before));
});
