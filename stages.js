(function () {
  "use strict";

  const G = window.ChemGame;
  if (!G) {
    console.error("[Stages] ChemGame 尚未加载");
    return;
  }
  const $ = function (id) { return document.getElementById(id); };
  const esc = function (text) { return G.escapeHtml(String(text == null ? "" : text)); };
  const STAGES = G.STAGES || [];
  const TOTAL = STAGES.length;
  const MODE_NAMES = { skeletal: "键线式", condensed: "结构简式", formula: "分子式" };
  const MODE_CYCLE = ["skeletal", "condensed", "formula"];

  // 支链杂原子事件：挂在碳节点外侧，不穿过主链键线
  const EVENT_DEFS = [
    { id: "ev2",  carbon: 2,  symbol: "O",  label: "羟基",   kind: "item" },
    { id: "ev3",  carbon: 3,  symbol: "N",  label: "氨基",   kind: "radical" },
    { id: "ev5",  carbon: 5,  symbol: "Cl", label: "氯代",   kind: "item" },
    { id: "ev7",  carbon: 7,  symbol: "O",  label: "过氧",   kind: "radical" },
    { id: "ev8",  carbon: 8,  symbol: "S",  label: "巯基",   kind: "currency" },
    { id: "ev9",  carbon: 9,  symbol: "F",  label: "氟代",   kind: "hazard" },
    { id: "ev10", carbon: 10, symbol: "N",  label: "硝基",   kind: "tool" },
    { id: "ev11", carbon: 11, symbol: "O",  label: "醚氧",   kind: "fragment" }
  ];
  const EVENT_KIND_NAMES = {
    item: "获得弹药", radical: "自由基事件", currency: "研究经费",
    tool: "获得工具", fragment: "官能团积木", hazard: "自由基反噬"
  };

  const START_X = 92, STEP_X = 94, TOP_Y = 160, BOTTOM_Y = 258, BRANCH_LEN = 72;

  let selected = { type: "stage", id: 1 };
  let animating = false;

  function carbonPoint(index) {
    return { x: START_X + (index - 1) * STEP_X, y: index % 2 === 1 ? BOTTOM_Y : TOP_Y };
  }
  function eventPoint(ev) {
    const base = carbonPoint(ev.carbon);
    return { x: base.x + (ev.carbon % 2 === 0 ? 16 : -16), y: base.y + (ev.carbon % 2 === 1 ? BRANCH_LEN : -BRANCH_LEN) };
  }
  function stageById(id) { return STAGES.find(function (s) { return s.stageId === Number(id); }) || null; }
  function eventById(id) { return EVENT_DEFS.find(function (e) { return e.id === id; }) || null; }
  function eventForCarbon(id) { return EVENT_DEFS.find(function (e) { return e.carbon === Number(id); }) || null; }
  function randInt(min, max) { return Math.floor(Math.random() * (max - min + 1)) + min; }
  function pick(arr) { return arr && arr.length ? arr[randInt(0, arr.length - 1)] : null; }

  function getMapState() {
    const slot = G.StorageAdapter.getActiveSlot();
    let state = slot && slot.stageMapState;
    if (!state || typeof state !== "object") state = { position: 1, events: {}, log: [] };
    state.position = Math.max(1, Math.min(TOTAL, Number(state.position) || 1));
    state.events = state.events && typeof state.events === "object" ? state.events : {};
    state.log = Array.isArray(state.log) ? state.log : [];
    const unlocked = (slot && slot.unlockedStages) || [1];
    if (unlocked.indexOf(state.position) === -1) state.position = Math.max.apply(null, unlocked);
    return state;
  }
  function saveMapState(state) {
    G.StorageAdapter.updateSlot(null, function (slot) { slot.stageMapState = state; });
  }
  function appendLog(state, title, detail, kind) {
    state.log.unshift({ title: title, detail: detail, kind: kind || "info", at: Date.now() });
    state.log = state.log.slice(0, 24);
  }

  /* ===== 随机事件结算 ===== */
  function triggerEvent(ev) {
    const slot = G.StorageAdapter.getActiveSlot();
    const state = getMapState();
    if (state.events[ev.id]) {
      selected = { type: "event", id: ev.id };
      renderAll();
      return;
    }
    let title = EVENT_KIND_NAMES[ev.kind] || "随机事件", detail = "", logKind = "info";
    if (ev.kind === "item" || ev.kind === "radical") {
      const pool = G.getAmmunition().filter(function (a) {
        return ev.kind === "radical" ? a.type === "radical" : a.type !== "radical";
      });
      const ammo = pick(pool);
      if (ammo) {
        G.StorageAdapter.updateSlot(null, function (s) {
          s.ammoInventory[ammo.id] = (Number(s.ammoInventory[ammo.id]) || 0) + 1;
        });
        title = (ev.kind === "radical" ? "自由基装填：" : "获得弹药：") + ammo.name;
        const effect = ammo.effectId && G.RADICAL_EFFECTS
          ? G.RADICAL_EFFECTS.find(function (r) { return r.id === ammo.effectId; }) : null;
        detail = "已加入弹药库存（" + ammo.formula + "）" + (effect ? " · " + effect.description : " · " + (ammo.description || ""));
        logKind = ev.kind === "radical" ? "radical" : "info";
      } else detail = "补给箱为空，未获得弹药。";
    } else if (ev.kind === "tool") {
      // 工具一次性永久解锁：只从未拥有的工具中抽取，不累加数量
      const pool = G.getTools().filter(function (t) { return !G.isToolOwned(t.id); });
      const tool = pick(pool);
      if (tool) {
        G.grantTool(tool.id);
        title = "永久解锁工具：" + tool.name;
        detail = "工具仅可解锁一次，已可装备到工具槽 · " + (tool.description || "");
      } else {
        const amount = 80;
        G.StorageAdapter.updateSlot(null, function (s) { s.currency = (Number(s.currency) || 0) + amount; });
        title = "工具已全部解锁 · 折算经费 +" + amount + " ◈";
        detail = "所有工具均已拥有，该支链补给折现为研究经费。";
      }
    } else if (ev.kind === "fragment") {
      const group = pick(G.GROUP_TEMPLATES || []);
      if (group) {
        G.StorageAdapter.updateSlot(null, function (s) {
          s.inventory.groups[group.id] = (Number(s.inventory.groups[group.id]) || 0) + 1;
        });
        title = "获得官能团积木：" + group.name;
        detail = "可用于组装新分子（" + (group.formula || group.formulaContribution || group.id) + "）。";
      } else detail = "积木包为空。";
    } else if (ev.kind === "currency") {
      const amount = randInt(60, 140);
      G.StorageAdapter.updateSlot(null, function (s) { s.currency = (Number(s.currency) || 0) + amount; });
      title = "发现研究经费 +" + amount + " ◈";
      detail = "杂原子支链上附着一枚未反应的试剂瓶，折现为研究经费。";
    } else if (ev.kind === "hazard") {
      const loss = Math.min(Number(slot.currency) || 0, randInt(20, 50));
      G.StorageAdapter.updateSlot(null, function (s) { s.currency = Math.max(0, (Number(s.currency) || 0) - loss); });
      title = "遭遇游离自由基 −" + loss + " ◈";
      detail = "高活性自由基引发副反应，仪器损耗抵消了部分经费；下一次战斗请注意温控。";
      logKind = "hazard";
    }

    const latest = getMapState();
    latest.events[ev.id] = { title: title, detail: detail, kind: ev.kind, at: Date.now() };
    appendLog(latest, title, detail, logKind);
    saveMapState(latest);
    selected = { type: "event", id: ev.id };
    G.toast(title + "：" + detail);
    renderAll();
  }

  /* ===== 人物沿键线平滑移动 ===== */
  function animateSegment(from, to, duration) {
    return new Promise(function (resolve) {
      const start = performance.now();
      function frame(now) {
        const t = Math.min(1, (now - start) / duration);
        const e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
        const x = from.x + (to.x - from.x) * e;
        const y = from.y + (to.y - from.y) * e;
        const token = $("traveler");
        if (token) token.setAttribute("transform", "translate(" + x.toFixed(1) + "," + (y - 30).toFixed(1) + ")");
        if (t < 1) window.requestAnimationFrame(frame);
        else resolve();
      }
      window.requestAnimationFrame(frame);
    });
  }

  async function moveTo(targetId) {
    if (animating || targetId < 1 || targetId > TOTAL) return;
    const slot = G.StorageAdapter.getActiveSlot();
    const unlocked = slot.unlockedStages || [1];
    const state = getMapState();
    if (unlocked.indexOf(targetId) === -1) {
      G.toast("第 " + targetId + " 关尚未解锁，请先完成前置关卡", "error");
      return;
    }
    const from = state.position;
    if (from === targetId) {
      selected = { type: "stage", id: targetId };
      renderDetail();
      return;
    }
    animating = true;
    const step = targetId > from ? 1 : -1;
    let current = from;
    while (current !== targetId) {
      const next = current + step;
      await animateSegment(carbonPoint(current), carbonPoint(next), 280);
      current = next;
      state.position = next;
      const live = getMapState();
      live.position = next;
      saveMapState(live);
      renderMap();
      renderHeader();
    }
    animating = false;
    const finalState = getMapState();
    finalState.position = targetId;
    saveMapState(finalState);
    const ev = eventForCarbon(targetId);
    if (ev && !finalState.events[ev.id]) {
      selected = { type: "event", id: ev.id };
      G.toast("支链上发现 " + ev.symbol + "（" + ev.label + "）随机事件！");
    } else {
      selected = { type: "stage", id: targetId };
    }
    renderAll();
  }

  /* ===== 渲染 ===== */
  function starText(count) {
    const n = Math.max(0, Math.min(3, Number(count) || 0));
    return "★".repeat(n) + "☆".repeat(3 - n);
  }
  function difficultyLabel(stage) {
    const d = (stage.difficulty && stage.difficulty.reactionDelay) || 1400;
    if (d <= 420) return "极高";
    if (d <= 600) return "高";
    if (d <= 900) return "中";
    return "入门";
  }

  function renderHeader() {
    const slot = G.StorageAdapter.getActiveSlot();
    const state = getMapState();
    const cleared = STAGES.filter(function (s) { return (slot.stageStars || {})[s.stageId] > 0; }).length;
    const stars = Object.keys(slot.stageStars || {}).reduce(function (sum, k) { return sum + (Number(slot.stageStars[k]) || 0); }, 0);
    $("stageCurrency").textContent = Number(slot.currency) || 0;
    $("stageProgress").textContent = "已通关 " + cleared + " / " + TOTAL + " · ★ " + stars + " / " + (TOTAL * 3);
    const cur = stageById(state.position);
    const enter = $("enterStageBtn");
    enter.href = "fight.html?stage=" + state.position;
    enter.textContent = "进入当前关卡 · " + (cur ? cur.name : "第 " + state.position + " 关");
    $("mapStatus").textContent = "点击相邻碳节点移动实验员；点击已解锁的碳查看关卡，点击支链杂原子触发随机事件。";
    $("modeButton").textContent = MODE_NAMES[G.MoleculeDisplay.getMode()] || "键线式";
  }

  function renderMap() {
    const slot = G.StorageAdapter.getActiveSlot();
    const state = getMapState();
    const unlocked = slot.unlockedStages || [1];
    const stars = slot.stageStars || {};
    let html = "";

    // 主链键线（先画键，再画节点）
    for (let i = 1; i < TOTAL; i++) {
      const a = carbonPoint(i), b = carbonPoint(i + 1);
      const done = stars[i] > 0 && stars[i + 1] > 0;
      const locked = unlocked.indexOf(i + 1) === -1;
      html += '<line class="chain-bond ' + (done ? "done" : locked ? "locked" : "") +
        '" x1="' + a.x + '" y1="' + a.y + '" x2="' + b.x + '" y2="' + b.y + '"/>';
    }

    // 支链与杂原子事件节点
    EVENT_DEFS.forEach(function (ev) {
      const base = carbonPoint(ev.carbon), pt = eventPoint(ev);
      const used = !!state.events[ev.id];
      const active = selected.type === "event" && selected.id === ev.id;
      const reachable = unlocked.indexOf(ev.carbon) !== -1;
      html += '<line class="chain-branch ' + (used ? "used" : "") +
        '" x1="' + base.x + '" y1="' + base.y + '" x2="' + pt.x + '" y2="' + pt.y + '"/>';
      html += '<g class="event-node ' + (used ? "used" : "") + (reachable && !used ? " pulse" : "") +
        '" data-event="' + ev.id + '" role="button" tabindex="0" aria-label="' + esc(ev.label + " 随机事件") + '">';
      if (!used && reachable) html += '<circle class="pulse-ring" cx="' + pt.x + '" cy="' + pt.y + '" r="21" fill="none" stroke="var(--amber)" stroke-width="1.5"/>';
      html += '<circle class="atom-bg" cx="' + pt.x + '" cy="' + pt.y + '" r="16"/>';
      html += '<text class="atom-label" x="' + pt.x + '" y="' + pt.y + '">' + esc(ev.symbol) + '</text>';
      const hintY = ev.carbon % 2 === 1 ? pt.y + 30 : pt.y - 24;
      html += '<text class="event-hint" x="' + pt.x + '" y="' + hintY + '">' +
        esc(ev.label + (used ? " · 已触发" : "")) + '</text>';
      if (active) html += '<circle cx="' + pt.x + '" cy="' + pt.y + '" r="23" fill="none" stroke="var(--mint)" stroke-width="2"/>';
      html += '</g>';
    });

    // 碳节点（键线式折点不写元素符号）
    STAGES.forEach(function (stage) {
      const id = stage.stageId, pt = carbonPoint(id);
      const isUnlocked = unlocked.indexOf(id) !== -1;
      const done = (stars[id] || 0) > 0;
      const current = state.position === id;
      const isSelected = selected.type === "stage" && selected.id === id;
      const labelY = id % 2 === 1 ? pt.y + 42 : pt.y - 40;
      const starsY = id % 2 === 1 ? pt.y + 57 : pt.y - 55;
      const cls = ["carbon-node", isUnlocked ? "" : "locked", done ? "done" : "", current ? "current" : "",
        stage.boss ? "boss" : "", isSelected ? "selected" : ""].filter(Boolean).join(" ");
      html += '<g class="' + cls + '" data-stage="' + id + '" role="button" tabindex="0" aria-label="' +
        esc("第 " + id + " 关 " + stage.name) + '">';
      html += '<circle class="halo" cx="' + pt.x + '" cy="' + pt.y + '" r="24"/>';
      if (stage.boss) html += '<circle cx="' + pt.x + '" cy="' + pt.y + '" r="18" fill="none" stroke="' +
        (done ? "#0b1d29" : "var(--danger)") + '" stroke-width="1.3" stroke-dasharray="3 3"/>';
      html += '<circle class="core" cx="' + pt.x + '" cy="' + pt.y + '" r="11"/>';
      html += '<text class="carbon-name" x="' + pt.x + '" y="' + labelY + '">' +
        esc((stage.boss ? "⬡ " : "") + stage.name) + '</text>';
      html += '<text class="carbon-stars" x="' + pt.x + '" y="' + starsY + '">' +
        (isUnlocked ? starText(stars[id]) : "未解锁") + '</text>';
      html += '</g>';
    });

    // 人物（站立在所在碳节点上方，沿键线移动）
    const pos = carbonPoint(state.position);
    html += '<g id="traveler" class="traveler" transform="translate(' + pos.x + ',' + (pos.y - 30) + ')">' +
      '<circle cx="0" cy="0" r="18" fill="rgba(85,224,195,.10)" stroke="rgba(85,224,195,.45)" stroke-width="1"/>' +
      '<path class="suit" d="M-9 12 Q-11 2 -7 -3 L7 -3 Q11 2 9 12 Z"/>' +
      '<circle class="visor" cx="0" cy="-9" r="8"/>' +
      '<path class="badge" d="M0 -13 L3 -11 L3 -7 L0 -5 L-3 -7 L-3 -11 Z"/>' +
      '</g>';

    $("chainMap").innerHTML = html;
  }

  function renderDetail() {
    const slot = G.StorageAdapter.getActiveSlot();
    const state = getMapState();
    const host = $("nodePanel");
    if (selected.type === "event") {
      const ev = eventById(selected.id);
      if (!ev) { selected = { type: "stage", id: state.position }; renderDetail(); return; }
      const result = state.events[ev.id];
      const reachable = (slot.unlockedStages || [1]).indexOf(ev.carbon) !== -1;
      let graphic = '<div class="stage-event-symbol">' + esc(ev.symbol) + '</div>';
      let body = '<div style="flex:1"><p class="eyebrow">RANDOM EVENT · ' + esc(EVENT_KIND_NAMES[ev.kind]) + '</p>' +
        '<h3>' + esc(ev.label + "支链事件") + '</h3>' +
        '<p class="muted">位于第 ' + ev.carbon + ' 个碳的' + esc(ev.label) + '支链上。' +
        (result ? "事件已结算：" + esc(result.detail) : "尚未触发，可能获得道具、自由基、积木或研究经费，也可能遭遇自由基反噬。") + '</p>';
      if (!result) {
        body += '<div class="toolbar" style="margin-top:12px"><button id="triggerEventBtn" class="button primary" ' +
          (reachable ? "" : "disabled") + '>触发随机事件</button></div>';
      } else {
        body += '<div class="toolbar" style="margin-top:12px"><button class="button subtle" disabled>已领取</button></div>';
      }
      body += '</div>';
      host.innerHTML = '<div class="section-heading"><div><p class="eyebrow">NODE DETAIL</p><h2>杂原子事件</h2></div>' +
        '<span class="stage-badge event">' + esc(ev.symbol) + ' · ' + esc(ev.label) + '</span></div>' +
        '<div class="stage-event-card">' + graphic + body + '</div>';
      const btn = $("triggerEventBtn");
      if (btn) btn.addEventListener("click", function () { triggerEvent(ev); });
      return;
    }

    const stage = stageById(selected.id) || STAGES[0];
    const id = stage.stageId;
    const unlocked = (slot.unlockedStages || [1]).indexOf(id) !== -1;
    const starCount = (slot.stageStars || {})[id] || 0;
    let graphic;
    try {
      graphic = G.MoleculeDisplay && G.MoleculeDisplay.render
        ? G.MoleculeDisplay.render(stage.enemyMolecule)
        : '<div class="molecule-graphic"><span>' + esc(stage.enemyMolecule.formula) + '</span></div>';
    } catch (_) {
      graphic = '<div class="molecule-graphic"><span>' + esc(stage.enemyMolecule.formula) + '</span></div>';
    }
    let restrictions = [];
    if (stage.maxMolarMass) restrictions.push("出战分子 ≤ " + stage.maxMolarMass + " g/mol");
    if (stage.requiredFunctionalGroup) restrictions.push("需含 " + stage.requiredFunctionalGroup);
    host.innerHTML = '<div class="stage-detail-head"><div><p class="eyebrow">CARBON NODE · C' + id + '</p>' +
      '<h2>' + esc(stage.name) + '</h2></div><span class="stage-badge ' + (stage.boss ? "boss" : "") + '">' +
      (stage.boss ? "BOSS 关卡" : "普通关卡") + '</span></div>' +
      '<div class="stage-detail-body">' + graphic + '<div>' +
      '<strong>' + esc(stage.enemyMolecule.systematicName) + ' <small class="muted">' + esc(stage.enemyMolecule.formula) + '</small></strong>' +
      '<div class="stage-meta"><span>难度 ' + difficultyLabel(stage) + '</span><span>奖励 ' + stage.reward + ' ◈</span>' +
      '<span>' + starText(starCount) + '</span><span>' + (unlocked ? "已解锁" : "未解锁") + '</span></div>' +
      '<p class="hint">' + (restrictions.length ? "限制：" + esc(restrictions.join("；")) + "。" : "无特殊分子限制。") +
      ' 弹药无限使用，仅受冷却限制。</p>' +
      '<div class="toolbar" style="margin-top:12px">' +
      '<a class="button primary" href="fight.html?stage=' + id + '" ' +
      (unlocked ? "" : 'data-locked="true" style="opacity:.43;pointer-events:none;"') + '>进入本关</a>' +
      (unlocked ? "" : '<button class="button subtle" disabled>通关前置关卡后解锁</button>') +
      '</div></div></div>';
    host.querySelectorAll("a[data-locked]").forEach(function (link) {
      link.addEventListener("click", function (e) { e.preventDefault(); });
    });
  }

  function renderLog() {
    const state = getMapState();
    const host = $("eventLog");
    if (!state.log.length) {
      host.innerHTML = '<p class="muted">沿碳链移动并触碰杂原子支链，触发的随机事件会记录在这里。</p>';
      return;
    }
    host.innerHTML = state.log.map(function (item) {
      const time = new Date(item.at || Date.now());
      return '<div class="event-log-item ' + esc(item.kind || "") + '"><strong>' + esc(item.title) +
        '</strong><div>' + esc(item.detail) + '</div><time>' + esc(time.toLocaleString("zh-CN")) + '</time></div>';
    }).join("");
  }

  function renderSideChallenge() {
    const host = $("randomChallengeStats");
    if (!host) return;
    const slot = G.StorageAdapter.getActiveSlot();
    const stats = slot && slot.randomChallengeStats;
    const plays = Math.max(0, Number(stats && stats.plays) || 0);
    const wins = Math.max(0, Number(stats && stats.wins) || 0);
    let html = '<span>独立战绩 ' + wins + ' 胜 / ' + plays + ' 场</span>';
    if (stats && stats.lastOpponent) {
      html += '<span>最近对手：' + esc(stats.lastOpponent) +
        (stats.lastFormula ? '（' + esc(stats.lastFormula) + '）' : '') + '</span>';
    } else {
      html += '<span>尚未挑战</span>';
    }
    host.innerHTML = html;
  }

  function renderAll() { renderHeader(); renderMap(); renderDetail(); renderLog(); renderSideChallenge(); }

  /* ===== 事件绑定 ===== */
  $("chainMap").addEventListener("click", function (event) {
    const carbon = event.target.closest(".carbon-node");
    if (carbon) { moveTo(Number(carbon.getAttribute("data-stage"))); return; }
    const node = event.target.closest(".event-node");
    if (node) {
      const ev = eventById(node.getAttribute("data-event"));
      if (ev) {
        selected = { type: "event", id: ev.id };
        const state = getMapState();
        const slot = G.StorageAdapter.getActiveSlot();
        if (!state.events[ev.id]) {
          if ((slot.unlockedStages || [1]).indexOf(ev.carbon) === -1) {
            renderAll();
            G.toast("先抵达第 " + ev.carbon + " 个碳后才能触发该支链事件", "error");
          } else {
            triggerEvent(ev);
          }
        } else {
          renderAll();
        }
      }
    }
  });
  $("chainMap").addEventListener("keydown", function (event) {
    if (event.key !== "Enter" && event.key !== " ") return;
    const carbon = event.target.closest(".carbon-node");
    if (carbon) { event.preventDefault(); moveTo(Number(carbon.getAttribute("data-stage"))); }
  });
  $("modeButton").addEventListener("click", function () {
    G.MoleculeDisplay.setMode(MODE_CYCLE[(MODE_CYCLE.indexOf(G.MoleculeDisplay.getMode()) + 1) % MODE_CYCLE.length]);
    renderHeader(); renderDetail();
  });
  $("resetMapBtn").addEventListener("click", function () {
    if (!window.confirm("重置碳链上的随机事件记录？已触发的事件可重新领取，关卡进度与星级不受影响。")) return;
    const state = getMapState();
    state.events = {};
    state.log = [];
    saveMapState(state);
    selected = { type: "stage", id: state.position };
    G.toast("随机事件节点已重置");
    renderAll();
  });
  window.addEventListener("chemgame:updated", function () { if (!animating) renderAll(); });

  const initial = getMapState();
  selected = { type: "stage", id: initial.position };
  renderAll();
})();
