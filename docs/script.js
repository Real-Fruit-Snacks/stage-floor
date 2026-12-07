(() => {
  const meta = document.querySelector('meta[name="color-scheme"]');
  const themeColor = document.querySelector('meta[name="theme-color"]');
  const themeBtn = document.getElementById("theme-toggle");

  /* 1. Explicit Dark Default (LX 263) with Opt-In Light Toggle (LX 512) + Cross-Tab Sync */
  const syncThemeUi = () => {
    if (!meta || !themeBtn) return;
    const isLight = meta.content === "light";
    themeBtn.setAttribute("aria-pressed", String(isLight));
    themeBtn.textContent = isLight ? "LX 512 Light" : "LX 263 Dark";
    if (themeColor) themeColor.content = isLight ? "#f5f7f9" : "#050507";
  };

  const applyTheme = (next, persist) => {
    if (!meta) return;
    const commit = () => {
      meta.content = next;
      if (persist) {
        try {
          if (next === "dark") {
            localStorage.removeItem("rfs-theme");
            localStorage.removeItem("color-scheme");
          } else {
            localStorage.setItem("rfs-theme", "light");
            localStorage.setItem("color-scheme", "light");
          }
        } catch {}
      }
      syncThemeUi();
    };
    if (document.startViewTransition) {
      document.startViewTransition(commit);
    } else {
      commit();
    }
  };

  if (themeBtn && meta) {
    themeBtn.addEventListener("click", () => {
      const next = meta.content === "light" ? "dark" : "light";
      applyTheme(next, true);
    });
    window.addEventListener("storage", (ev) => {
      if (ev.key === "rfs-theme" || ev.key === "color-scheme") {
        const next = ev.newValue === "light" ? "light" : "dark";
        applyTheme(next, false);
      }
    });
    syncThemeUi();
  }

  /* 2. Interactive Studio Proof Gallery */
  const stageTabs = Array.from(document.querySelectorAll("[data-stage-tab]"));
  const stagePanels = Array.from(document.querySelectorAll("[data-stage-panel]"));
  const stageCaption = document.getElementById("stage-caption-text");

  const activateStage = (key) => {
    stageTabs.forEach((btn) => {
      const on = btn.getAttribute("data-stage-tab") === key;
      btn.setAttribute("aria-selected", String(on));
      btn.tabIndex = on ? 0 : -1;
    });
    stagePanels.forEach((panel) => {
      const on = panel.getAttribute("data-stage-panel") === key;
      panel.hidden = !on;
      if (on && stageCaption) {
        stageCaption.textContent = panel.getAttribute("data-caption") || "";
      }
    });
  };

  stageTabs.forEach((btn, idx) => {
    btn.addEventListener("click", () => activateStage(btn.getAttribute("data-stage-tab")));
    btn.addEventListener("keydown", (ev) => {
      let nextIdx = -1;
      if (ev.key === "ArrowRight") nextIdx = (idx + 1) % stageTabs.length;
      else if (ev.key === "ArrowLeft") nextIdx = (idx - 1 + stageTabs.length) % stageTabs.length;
      else if (ev.key === "Home") nextIdx = 0;
      else if (ev.key === "End") nextIdx = stageTabs.length - 1;
      if (nextIdx === -1) return;
      ev.preventDefault();
      stageTabs[nextIdx].focus();
      activateStage(stageTabs[nextIdx].getAttribute("data-stage-tab"));
    });
  });

  /* 3. Interactive Topology Pipeline Inspector */
  const TOPO_SPECS = {
    server: {
      badge: "[in] Effect-RPC v2 · /ws",
      badgeClass: "b-steel",
      title: "T3 Code Host (Local or Private Mesh)",
      copy: "Your existing t3code server stays the single source of truth for git worktrees, live PTYs, provider tokens, skills, and scheduled automations.",
      items: [
        "Auth: POST bearer exchange -> short-lived wsTicket (fail-closed)",
        "Catalog: server.getConfig, server.getUsageSummary, tools.list",
        "Streams: orchestration.subscribeShell, orchestration.subscribeThread, terminal.attach",
        "Commands: thread.create, message.dispatch (sourcePlanRef), runtime-request.respond",
        "Workspace: projects.searchEntries (@file mentions), review.getDiffPreview"
      ]
    },
    client: {
      badge: "[stage-floor] Thin Studio Client",
      badgeClass: "b-beacon",
      title: "2D Studio Floor & Operator Console",
      copy: "Renders every active repository as a live 16x16 pixel-art studio floor with A* pathfinding while exposing Thread Timeline, Plan Mode, Ask-Question cards, @xterm/xterm PTYs, and Git Diffs.",
      items: [
        "Floor Engine: 480x272 virtual canvas (60x34 A* grid of 8x8 px cells), 6 bullpen + 6 War-Room bays, auto wings (13+)",
        "Native UX: user_input_request cards, todo_list, proposed_plan approval, /skill + @file",
        "Layouts: Full 2D Studio + Building Directory HQ + Classic Split + 390px mobile PWA",
        "Targets: Web browser, Windows x64 Tauri v2 installers (.exe & .msi), Android ARM64 APK",
        "Privacy: Zero telemetry, zero external font CDNs, localStorage preferences only"
      ]
    },
    hive: {
      badge: "[out] SQLite WAL + FTS5",
      badgeClass: "b-ok",
      title: "stagefloor-hive Local MCP & HTTP API",
      copy: "Shared local blackboard memory and Kanban board backed by Node built-in SQLite FTS5 so Claude Code, Codex CLI, Gemini, and OpenCode share context without a cloud service.",
      items: [
        "Database: ~/.stage-floor/hive.db (WAL journal + FTS5 full-text search)",
        "Stdio MCP (15 tools): pin_fact, search_facts, list_facts, list_tasks, create_task, claim_task, advance_task, edit_task, delete_task, post_handoff, read_inbox, ack_handoff, report_status, record_cron_run, get_recent_runs",
        "HTTP API: 127.0.0.1:3774 loopback-only with Host allowlist & explicit CORS origins",
        "Guards: Content-Type: application/json (415) + Origin/Host checks, UTF-8 validation, 1 MiB body limit",
        "Setup: Built-in copyable JSON/TOML snippets for 4 agent CLIs via pnpm hive:configs"
      ]
    }
  };

  const topoBtns = Array.from(document.querySelectorAll("[data-topo-node]"));
  const topoSvgNodes = Array.from(document.querySelectorAll("[data-topo-svg]"));
  const topoBadge = document.getElementById("topo-badge");
  const topoTitle = document.getElementById("topo-title");
  const topoCopy = document.getElementById("topo-copy");
  const topoList = document.getElementById("topo-list");

  const selectTopo = (id) => {
    const spec = TOPO_SPECS[id];
    if (!spec) return;
    topoBtns.forEach((b) => b.setAttribute("aria-pressed", String(b.getAttribute("data-topo-node") === id)));
    topoSvgNodes.forEach((g) => g.classList.toggle("is-active", g.getAttribute("data-topo-svg") === id));
    if (topoBadge) {
      topoBadge.className = `rfs-badge ${spec.badgeClass}`;
      const [tag, ...rest] = spec.badge.split(" ");
      const kSpan = document.createElement("span");
      kSpan.className = "k";
      kSpan.textContent = tag;
      topoBadge.replaceChildren(kSpan, document.createTextNode(` ${rest.join(" ")}`));
    }
    if (topoTitle) topoTitle.textContent = spec.title;
    if (topoCopy) topoCopy.textContent = spec.copy;
    if (topoList) {
      const nodes = spec.items.map((line) => {
        const li = document.createElement("li");
        li.textContent = line;
        return li;
      });
      topoList.replaceChildren(...nodes);
    }
  };

  topoBtns.forEach((btn) => {
    btn.addEventListener("click", () => selectTopo(btn.getAttribute("data-topo-node")));
  });
  topoSvgNodes.forEach((node) => {
    node.addEventListener("click", () => selectTopo(node.getAttribute("data-topo-svg")));
    node.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        selectTopo(node.getAttribute("data-topo-svg"));
      }
    });
  });

  /* 4. Surface Matrix Filter Tabs */
  const filterBtns = Array.from(document.querySelectorAll("[data-surface-filter]"));
  const surfaceCards = Array.from(document.querySelectorAll("[data-surface-cat]"));

  filterBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      const target = btn.getAttribute("data-surface-filter");
      filterBtns.forEach((b) => b.setAttribute("aria-pressed", String(b === btn)));
      surfaceCards.forEach((card) => {
        const cat = card.getAttribute("data-surface-cat");
        card.hidden = target !== "all" && cat !== target;
      });
    });
  });

  /* 5. Copy Code Cards with Non-Blocking Toast */
  const toastStack = document.getElementById("rfs-toast-stack");
  const showToast = (msg, isWarn = false) => {
    if (!toastStack) return;
    try { if (!toastStack.matches(":popover-open")) toastStack.showPopover(); } catch {}
    const el = document.createElement("div");
    el.className = isWarn ? "rfs-toast is-warn" : "rfs-toast is-ok";
    el.setAttribute("role", "status");
    el.textContent = msg;
    toastStack.replaceChildren(el);
    window.setTimeout(() => {
      el.remove();
      try { if (!toastStack.childElementCount) toastStack.hidePopover(); } catch {}
    }, 2400);
  };

  document.querySelectorAll("[data-copy-target]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const id = btn.getAttribute("data-copy-target");
      const target = id ? document.getElementById(id) : null;
      if (!target) return;
      const text = target.textContent.trim();
      try {
        await navigator.clipboard.writeText(text);
        showToast("[ok] Copied command to clipboard.");
      } catch {
        showToast("[!] Clipboard unavailable — select text to copy.", true);
      }
    });
  });
})();
