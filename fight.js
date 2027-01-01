(function () {
  "use strict";
  const G = window.ChemGame;
  const $ = function (id) { return document.getElementById(id); };
  const canvas = $("battleCanvas"), ctx = canvas.getContext("2d");
  const arena = { width: canvas.width, height: canvas.height, radius: 34 };
  const modeNames = { skeletal: "键线式", condensed: "结构简式", formula: "分子式" };
  const modeCycle = ["skeletal", "condensed", "formula"];
  const PYROLYSIS_SHIELD_MS = G.PYROLYSIS_SHIELD_MS || 3000;
  const GAS_FIELD_DURATION = G.GAS_FIELD_DURATION || 20000;
  const RADICAL_CONTACT_COOLDOWN_MS = 2000;
  const ROOM_TEMP = 25, TEMP_MIN = -196, TEMP_MAX = 1200;
  const TEMP_COLS = 10, TEMP_ROWS = 6;
  const TEMP_TOOL_RADIUS = 300;
  const TEMP_RECOVER_RATE = 0.14; // 未使用道具时，各点温度每秒向室温靠近的比例

  let selectedStage = G.STAGES[0], player = null, enemy = null, bullets = [], radicals = [], gasFields = [];
  let running = false, finished = false, animationId = 0, startTime = 0, lastFrame = 0;
  let timeLeft = 180, lootMolecule = null, lastHudAt = 0;
  let thermalCheckRunning = false, randomLoading = false, randomRequestSeq = 0;
  let equationHistory = [];
  let temperatureGrid = [];
  const mixedSlots = new Set();
  const cooldowns = [{}, {}], toolCooldowns = [{}, {}], reactionBusy = [false, false], pendingHits = [[], []], pressed = new Set();
  const tokenSignature = ["", ""];

  const CELL_W = arena.width / TEMP_COLS, CELL_H = arena.height / TEMP_ROWS;
  function resetTemperatureGrid() {
    temperatureGrid = [];
    for (let i = 0; i < TEMP_COLS * TEMP_ROWS; i++) temperatureGrid.push(ROOM_TEMP);
  }
  function cellCenter(col, row) {
    return { x: (col + 0.5) * CELL_W, y: (row + 0.5) * CELL_H };
  }
  function temperatureAt(x, y) {
    const col = clamp(Math.floor((Number(x) || 0) / CELL_W), 0, TEMP_COLS - 1);
    const row = clamp(Math.floor((Number(y) || 0) / CELL_H), 0, TEMP_ROWS - 1);
    return temperatureGrid[row * TEMP_COLS + col];
  }
  function fighterTemperature(fighter) {
    return fighter ? temperatureAt(fighter.x, fighter.y) : ROOM_TEMP;
  }
  // 不使用道具时，场上每个温度点独立向室温靠近
  function relaxTemperatures(delta) {
    const factor = Math.min(1, delta * TEMP_RECOVER_RATE);
    for (let i = 0; i < temperatureGrid.length; i++) {
      const next = temperatureGrid[i] + (ROOM_TEMP - temperatureGrid[i]) * factor;
      temperatureGrid[i] = Math.abs(next - ROOM_TEMP) < 0.05 ? ROOM_TEMP : clamp(next, TEMP_MIN, TEMP_MAX);
    }
  }
  // 温度道具：立刻把作用范围内各点温度改为与道具最高/最低温取最大/最小值
  function applyTemperatureTool(tool, actor) {
    const limit = clamp(ROOM_TEMP + Number(tool.delta) || 0, TEMP_MIN, TEMP_MAX);
    const heating = Number(tool.delta) > 0;
    const originX = actor ? actor.x : arena.width / 2, originY = actor ? actor.y : arena.height / 2;
    let affected = 0;
    for (let row = 0; row < TEMP_ROWS; row++) {
      for (let col = 0; col < TEMP_COLS; col++) {
        const center = cellCenter(col, row);
        if (Math.hypot(center.x - originX, center.y - originY) > TEMP_TOOL_RADIUS) continue;
        const index = row * TEMP_COLS + col;
        const current = temperatureGrid[index];
        const next = heating ? Math.max(current, limit) : Math.min(current, limit);
        if (Math.abs(next - current) > 0.01) affected++;
        temperatureGrid[index] = next;
      }
    }
    const label = heating ? "最高 " + Math.round(limit) + "°C" : "最低 " + Math.round(limit) + "°C";
    return { limit: limit, heating: heating, affected: affected, label: label };
  }

  function getFighterRadius(fighter) {
    return fighter && fighter.molecule && typeof G.getMoleculeRadius === "function" ? G.getMoleculeRadius(fighter.molecule) : arena.radius;
  }
  function showMode() { $("modeButton").textContent = modeNames[G.MoleculeDisplay.getMode()]; }
  function activeMolecule() {
    const slot = G.StorageAdapter.getActiveSlot();
    return slot.molecules.find(function (molecule) { return molecule.id === slot.activeMoleculeId; }) || null;
  }
  function ammoById(id) { return G.getAmmunition().find(function (ammo) { return ammo.id === id; }) || null; }
  function clamp(value, min, max) { return Math.max(min, Math.min(max, value)); }

  /* ===== 实时方程式 HUD ===== */
  function ensureEquationHud() {
    let box = $("reactionEquation");
    if (!box) {
      box = document.createElement("div");
      box.id = "reactionEquation";
      box.className = "reaction-equation-hud";
      const host = $("arenaSection") || document.body;
      host.insertBefore(box, host.firstChild);
    }
    return box;
  }
  function pushEquation(html, kind) {
    equationHistory.unshift({ html: html, kind: kind || "info" });
    equationHistory = equationHistory.slice(0, 5);
    const box = ensureEquationHud();
    box.innerHTML = '<div class="equation-title">实时反应方程式</div>' +
      equationHistory.map(function (item) {
        return '<div class="equation-line ' + item.kind + '">' + item.html + '</div>';
      }).join("");
  }
  function moleculeEqLabel(m) {
    if (!m) return "未知分子";
    return G.escapeHtml(m.systematicName || m.formula || "未知") +
      (m.formula ? ' <small>(' + G.escapeHtml(m.formula) + ')</small>' : "");
  }
  function productEqLabel(p) {
    if (!p) return "产物";
    return G.escapeHtml(p.systematicName || p.formula || "产物") +
      (p.formula ? ' <small>(' + G.escapeHtml(p.formula) + ')</small>' : "") +
      (p.isRadical ? ' <em>自由基</em>' : "");
  }
  function pushReactionEquation(target, projectile, result, temp, extra) {
    const reagents = Array.isArray(projectile) ? projectile : [projectile];
    const left = moleculeEqLabel(target && target.molecule) + reagents.map(function (reagent) {
      return ' <b>+</b> ' + G.escapeHtml(reagent && (reagent.name || reagent.formula || "弹丸")) +
        (reagent && reagent.formula ? ' <small>(' + G.escapeHtml(reagent.formula) + ')</small>' : "");
    }).join("");
    const cond = ' --[ ' + Math.round(temp) + '°C' + (extra ? ' ' + G.escapeHtml(extra) : '') + ' ]→ ';
    if (result && result.feasible) {
      const products = (result.products || []).map(productEqLabel).join(' <b>+</b> ') || '无稳定产物';
      pushEquation(left + cond + products, "feasible");
    } else {
      pushEquation(left + cond + '✕ 不反应（' + G.escapeHtml((result && result.reason) || "条件不足") + '）', "infeasible");
    }
  }
  function pushPyrolysisEquation(molecule, products, temp, extra) {
    const left = moleculeEqLabel(molecule);
    const cond = ' --[ ' + Math.round(temp) + '°C 热裂解' + (extra ? ' ' + G.escapeHtml(extra) : '') + ' ]→ ';
    const list = (products || []).map(productEqLabel).join(' <b>+</b> ');
    pushEquation(left + cond + (list || '无机化'), "pyrolysis");
  }

  function validForStage(molecule, stage) {
    if (!molecule || !molecule.isOrganic || G.calcMolarMass(molecule.formula) > 1000) return false;
    if (stage.random) return true;
    if (stage.maxMolarMass && molecule.molarMass > stage.maxMolarMass) return false;
    if (stage.requiredFunctionalGroup && !(molecule.functionalGroups || []).includes(stage.requiredFunctionalGroup)) return false;
    return true;
  }

  function renderMoleculeOptions() {
    const slot = G.StorageAdapter.getActiveSlot();
    const list = slot.molecules.filter(function (molecule) { return validForStage(molecule, selectedStage); });
    $("moleculeSelect").innerHTML = list.map(function (molecule) {
      return '<option value="' + G.escapeHtml(molecule.id) + '">' + G.escapeHtml(molecule.systematicName) +
        " · " + G.escapeHtml(molecule.formula) + '</option>';
    }).join("");
    $("moleculeSelect").disabled = !list.length;
    if (!list.length) {
      $("selectedMolecule").innerHTML = '<p class="warning-text">没有符合本关限制的分子，请先组装分子或选择其他关卡。</p>';
      $("startBattle").disabled = true; return;
    }
    $("moleculeSelect").value = list.some(function (molecule) { return molecule.id === slot.activeMoleculeId; }) ? slot.activeMoleculeId : list[0].id;
    renderSelected();
  }
  function renderSelected() {
    const molecule = G.StorageAdapter.getActiveSlot().molecules.find(function (item) { return item.id === $("moleculeSelect").value; });
    $("selectedMolecule").innerHTML = molecule ? G.MoleculeDisplay.render(molecule) + '<strong>' +
      G.escapeHtml(molecule.systematicName) + '</strong><small>' + G.escapeHtml(molecule.formula) +
      " · " + Number(molecule.molarMass).toFixed(2) + " g/mol</small>" : "";
  }

  function loadRandomStage() {
    const seq = ++randomRequestSeq;
    randomLoading = true;
    selectedStage = {
      stageId: "random", random: true, name: "随机挑战生成中…",
      enemyMolecule: G.makeStageMolecule("生成中", "CH4", "C", "CH4", ["烷烃"], { decompositionTemperature: 400 }),
      enemyAmmoSlots: [null, null, null], enemyToolSlots: [null, null, null, null],
      difficulty: { aimError: 0.1, reactionDelay: 1000, cooldownMultiplier: 1, slotWeights: [] },
      reward: 200, unlockRequirement: 0
    };
    $("stageHint").textContent = "AI 正在生成随机复杂分子…";
    $("startBattle").disabled = true;
    renderMoleculeOptions();
    return G.generateRandomChallengeStageLLM({ difficulty: "normal" }).then(function (stage) {
      if (seq !== randomRequestSeq) return;
      selectedStage = stage;
    }).catch(function () {
      if (seq !== randomRequestSeq) return;
      selectedStage = G.generateRandomChallengeStage();
    }).then(function () {
      if (seq !== randomRequestSeq) return;
      randomLoading = false;
      renderMoleculeOptions();
      const slot = G.StorageAdapter.getActiveSlot();
      const hasLoadout = slot.ammoSlots.some(Boolean) || slot.toolSlots.some(Boolean);
      $("startBattle").disabled = !hasLoadout || !activeMolecule() || randomLoading;
      const source = selectedStage.generatedBy === "llm" ? "AI" : "本地兜底";
      $("stageHint").textContent = "随机挑战（" + source + "）：" +
        selectedStage.enemyMolecule.systematicName + " · " + selectedStage.enemyMolecule.formula +
        " · " + Number(selectedStage.enemyMolecule.molarMass).toFixed(2) + " g/mol；奖励 " +
        selectedStage.reward + " ◈。独立支线，不计入主线进度与星级。";
      renderStageCard();
      showMode();
    });
  }

  function starText(count) {
    const n = Math.max(0, Math.min(3, Number(count) || 0));
    return "★".repeat(n) + "☆".repeat(3 - n);
  }
  function applyStageFromQuery() {
    const slot = G.StorageAdapter.getActiveSlot();
    const params = new URLSearchParams(window.location.search);
    let raw = params.get("stage");
    if (!raw) { try { raw = sessionStorage.getItem("chemgame_selected_stage"); } catch (_) { } }
    if (raw === "random") { loadRandomStage(); return; }
    const id = Number(raw);
    const stage = G.STAGES.find(function (s) { return s.stageId === id; });
    if (stage && (slot.unlockedStages || [1]).indexOf(id) !== -1) {
      selectedStage = stage;
      try { sessionStorage.setItem("chemgame_selected_stage", String(id)); } catch (_) { }
    } else {
      selectedStage = G.STAGES[0];
    }
    renderMoleculeOptions();
  }
  function renderStageCard() {
    const slot = G.StorageAdapter.getActiveSlot();
    const s = selectedStage;
    const id = s.random ? "?" : s.stageId;
    const stars = s.random ? 0 : (slot.stageStars || {})[s.stageId] || 0;
    let graphic = "";
    try { graphic = G.MoleculeDisplay.render(s.enemyMolecule); } catch (_) { graphic = ""; }
    $("stageCard").innerHTML =
      '<div class="stage-card-head"><p class="eyebrow">CARBON NODE ' + (s.random ? "?" : "C" + id) + '</p>' +
      '<span class="stage-badge ' + (s.boss ? "boss" : "") + '">' +
      (s.random ? "随机挑战" : s.boss ? "BOSS" : "普通关卡") + '</span></div>' +
      '<h3>' + G.escapeHtml(s.name || "随机挑战") + '</h3>' +
      '<div class="stage-card-mol">' + graphic + '<div><strong>' +
      G.escapeHtml(s.enemyMolecule.systematicName) + '</strong><small>' +
      G.escapeHtml(s.enemyMolecule.formula) + ' · ' + Number(s.enemyMolecule.molarMass).toFixed(2) +
      ' g/mol</small></div></div>' +
      '<div class="stage-card-meta"><span>奖励 ' + s.reward + ' ◈</span>' +
      (s.random ? "<span>主线之外 · 不计星级</span>" : "<span>" + starText(stars) + "</span>") +
      '<a class="text-link" href="stages.html">' + (s.random ? "返回碳链地图 →" : "更换关卡 →") + '</a></div>';
    const sideLink = $("randomChallengeLink");
    if (sideLink) {
      sideLink.href = s.random ? "fight.html" : "fight.html?stage=random";
      sideLink.textContent = s.random ? "↩ 返回主线关卡" : "🎲 进入随机挑战";
    }
  }
  function renderPreparation() {
    const slot = G.StorageAdapter.getActiveSlot();
    if (selectedStage && selectedStage.random) loadRandomStage();
    else applyStageFromQuery();

    const hasLoadout = slot.ammoSlots.some(Boolean) || slot.toolSlots.some(Boolean);
    $("ammoWarning").hidden = hasLoadout;
    $("startBattle").disabled = !hasLoadout || !activeMolecule() || randomLoading;
    if (!randomLoading) {
      $("stageHint").textContent = selectedStage.random
        ? ("随机挑战：" + selectedStage.enemyMolecule.systematicName + " · " + selectedStage.enemyMolecule.formula +
           " · " + Number(selectedStage.enemyMolecule.molarMass).toFixed(2) + " g/mol；奖励 " + selectedStage.reward + " ◈。")
        : (selectedStage.boss ? "Boss 关：击败本关强敌，获得额外奖励与星级。" : "本关奖励 " + selectedStage.reward + " ◈。弹药无限使用，仅受冷却限制。");
    }
    renderStageCard();
    showMode();
  }

  function ammoConfiguration(side) { return side === 0 ? G.StorageAdapter.getActiveSlot().ammoSlots : selectedStage.enemyAmmoSlots; }
  function toolConfiguration(side) { return side === 0 ? G.StorageAdapter.getActiveSlot().toolSlots : (selectedStage.enemyToolSlots || []); }

  function renderToken(fighter) {
    const index = fighter.side, tokenId = index === 0 ? "playerToken" : "enemyToken";
    const container = $(tokenId), signature = [
      fighter.molecule.id, fighter.molecule.systematicName, fighter.molecule.formula,
      (fighter.molecule.skeletalSvg || "").length, G.MoleculeDisplay.getMode()
    ].join("|");
    if (tokenSignature[index] !== signature) {
      const sideClass = index === 0 ? "player-token" : "enemy-token";
      container.innerHTML = '<div class="fighter-token ' + sideClass + '"><div class="token-molecule">' +
        G.MoleculeDisplay.render(fighter.molecule) + '</div></div><div class="fighter-caption">' +
        G.escapeHtml(fighter.molecule.systematicName) + '</div><div class="token-cooldowns"></div>';
      tokenSignature[index] = signature;
    }
    container.style.left = (fighter.x / arena.width * 100) + "%";
    container.style.top = (fighter.y / arena.height * 100) + "%";
    const dots = container.querySelector(".token-cooldowns");
    const config = ammoConfiguration(index);
    dots.innerHTML = config.map(function (id, slotIndex) {
      const loaded = !!ammoById(id), cooling = (cooldowns[index][slotIndex] || 0) > Date.now();
      return '<i class="' + (loaded ? (cooling ? "cooling" : "ready") : "empty") + '" title="弹槽 ' + (slotIndex + 1) + '"></i>';
    }).join("");
  }

  function renderPanels() {
    if (!player || !enemy) return;
    const now = performance.now();
    const pShield = player.thermalShieldUntil > now ? Math.ceil((player.thermalShieldUntil - now) / 1000) : 0;
    const eShield = enemy.thermalShieldUntil > now ? Math.ceil((enemy.thermalShieldUntil - now) / 1000) : 0;
    const pEffects = (pShield > 0 ? ["裂解保护套 " + pShield + "s"] : []).concat(player.effects);
    const eEffects = (eShield > 0 ? ["裂解保护套 " + eShield + "s"] : []).concat(enemy.effects);
    $("playerSummary").innerHTML = G.MoleculeDisplay.render(player.molecule, { mode: G.MoleculeDisplay.getMode() }) +
      '<span class="summary-name">' + G.escapeHtml(player.molecule.systematicName) + " · " + G.escapeHtml(player.molecule.formula) +
      (pShield > 0 ? " · 🛡 " + pShield + "s" : "") + '</span>';
    $("enemySummary").innerHTML = G.MoleculeDisplay.render(enemy.molecule, { mode: G.MoleculeDisplay.getMode() }) +
      '<span class="summary-name">' + G.escapeHtml(enemy.molecule.systematicName) + " · " + G.escapeHtml(enemy.molecule.formula) +
      (eShield > 0 ? " · 🛡 " + eShield + "s" : "") + '</span>';
    G.renderPropertyPanel(player.molecule, $("playerPanel"), { temperature: fighterTemperature(player), effects: pEffects });
    G.renderPropertyPanel(enemy.molecule, $("enemyPanel"), { temperature: fighterTemperature(enemy), effects: eEffects });
  }

  function renderCombatHud() {
    if (!player || !enemy) return;
    const slot = G.StorageAdapter.getActiveSlot();
    $("battleSlots").innerHTML = slot.ammoSlots.map(function (id, index) {
      const ammo = ammoById(id), cooling = (cooldowns[0][index] || 0) > Date.now();
      const mixed = mixedSlots.has(index);
      return '<div class="battle-slot clickable ' + (ammo ? "loaded" : "") + (mixed ? " mix-selected" : "") +
        '" data-mix-slot="' + index + '" title="点击编入/移出混合弹"><kbd>' + (index + 1) + '</kbd><span>' +
        (ammo ? G.escapeHtml(ammo.name) : "空") + (mixed ? ' <em class="mix-tag">混</em>' : '') + '</span><small>' +
        (cooling ? "冷却中" : (ammo ? ammo.formula : "未装备")) +
        (ammo && ammo.type === "radical" ? ' · <em class="source-badge">' + G.escapeHtml(ammo.sourceName || "内置") + '</em>' : "") +
        '</small></div>';
    }).join("");
    const selectedReagents = Array.from(mixedSlots).sort().map(function (index) { return ammoById(slot.ammoSlots[index]); }).filter(Boolean);
    const mixButton = $("mixFire");
    if (mixButton) {
      mixButton.disabled = !running || finished || selectedReagents.length < 2;
      mixButton.textContent = selectedReagents.length >= 2
        ? "发射混合弹（" + selectedReagents.map(function (a) { return a.formula; }).join(" + ") + "）"
        : "勾选 2 个以上弹槽混合发射";
    }
    const tools = G.getTools();
    $("battleTools").innerHTML = slot.toolSlots.map(function (id, index) {
      const tool = tools.find(function (item) { return item.id === id; });
      const cooling = (toolCooldowns[0][index] || 0) > Date.now();
      const tempLabel = tool && tool.type === "temperature"
        ? (Number(tool.delta) > 0 ? "最高 " : "最低 ") + Math.round(ROOM_TEMP + Number(tool.delta)) + "°C"
        : null;
      return '<div class="battle-slot ' + (tool ? "loaded" : "") + '"><kbd>' + ["Q", "E", "R", "F"][index] + '</kbd><span>' +
        (tool ? G.escapeHtml(tool.name) : "空") + '</span><small>' +
        (cooling ? "冷却中" : (tool ? (tempLabel ||
          (tool.type === "shield" ? "保护气 " + tool.gas : "热裂解")) : "未装备")) + '</small></div>';
    }).join("");
    $("radicalList").innerHTML = radicals.length ? radicals.map(function (radical) {
      return '<span class="radical-tag">' + G.escapeHtml(radical.formula) + " " + G.escapeHtml(radical.name) +
        ' <small>' + G.escapeHtml(radical.source || "内置") + "</small> ×" + radical.count + "</span>";
    }).join("") : "当前没有游离自由基";
    $("gasFieldList").innerHTML = gasFields.length ? gasFields.map(function (field) {
      return '<span class="radical-tag gas-field-tag">' + G.escapeHtml(field.ammo.name) + " · " +
        G.escapeHtml(field.ammo.formula) + " · " + Math.max(0, Math.ceil((field.expiresAt - performance.now()) / 1000)) + " 秒</span>";
    }).join("") : "当前没有气体域";
    $("timer").textContent = Math.max(0, Math.ceil(timeLeft));
    if ($("playerTemperature")) $("playerTemperature").textContent = Math.round(fighterTemperature(player));
    if ($("enemyTemperature")) $("enemyTemperature").textContent = Math.round(fighterTemperature(enemy));
    renderToken(player); renderToken(enemy); renderPanels();
  }

  function startBattle() {
    const slot = G.StorageAdapter.getActiveSlot();
    if (!selectedStage.random && (slot.unlockedStages || [1]).indexOf(selectedStage.stageId) === -1) {
      G.toast("该关卡尚未解锁，请先完成碳链上的前置关卡", "error"); return;
    }
    const molecule = slot.molecules.find(function (item) { return item.id === $("moleculeSelect").value; });
    if (!molecule || !validForStage(molecule, selectedStage)) { G.toast("当前分子不符合关卡条件", "error"); return; }
    if (!slot.ammoSlots.some(Boolean) && !slot.toolSlots.some(Boolean)) { G.toast("请先装备至少一种弹药或工具", "error"); return; }
    player = { side: 0, x: 130, y: arena.height / 2, aim: 0, molecule: G.deepClone(molecule), buffs: {}, effects: [], stunnedUntil: 0, protection: null, pyrolysisBusy: false, thermalShieldUntil: 0 };
    enemy = { side: 1, x: arena.width - 130, y: arena.height / 2, aim: Math.PI, molecule: G.deepClone(selectedStage.enemyMolecule), buffs: {}, effects: [], stunnedUntil: 0, protection: null, pyrolysisBusy: false, thermalShieldUntil: 0 };
    bullets = []; radicals = []; gasFields = [];
    cooldowns[0] = {}; cooldowns[1] = {}; toolCooldowns[0] = {}; toolCooldowns[1] = {};
    reactionBusy[0] = false; reactionBusy[1] = false; pendingHits[0] = []; pendingHits[1] = [];
    tokenSignature[0] = ""; tokenSignature[1] = "";
    equationHistory = [];
    const box = ensureEquationHud();
    box.innerHTML = '<div class="equation-title">实时反应方程式</div><div class="equation-line info">等待反应…</div>';
    finished = false; running = true; timeLeft = 180; thermalCheckRunning = false;
    resetTemperatureGrid(); mixedSlots.clear();
    startTime = performance.now(); lastFrame = startTime;
    lastHudAt = 0; pressed.clear();
    $("arenaSection").hidden = false; $("resultPanel").hidden = true; $("resetBattle").disabled = false;
    $("battleStatus").textContent = "战斗进行中";
    renderCombatHud();
    cancelAnimationFrame(animationId);
    animationId = requestAnimationFrame(loop);
  }

  function screenPoint(event) {
    const rect = canvas.getBoundingClientRect();
    return { x: (event.clientX - rect.left) / rect.width * arena.width, y: (event.clientY - rect.top) / rect.height * arena.height };
  }

  function shoot(actor, slotIndex, slotIndices) {
    if (!running || finished || !actor || performance.now() < actor.stunnedUntil) return;
    const config = ammoConfiguration(actor.side);
    const indices = Array.isArray(slotIndices) && slotIndices.length ? slotIndices : [slotIndex];
    const reagents = indices.map(function (index) { return ammoById(config[index]); }).filter(Boolean);
    if (!reagents.length) return;
    const now = Date.now(), difficulty = actor.side === 1 ? selectedStage.difficulty.cooldownMultiplier : 1;
    const buff = actor.buffs.expiresAt > now ? actor.buffs.cooldownMultiplier || 1 : 1;
    const baseCooldown = Math.max.apply(null, reagents.map(function (ammo) {
      return ammo.cooldownMs || (ammo.type === "radical" ? 1350 : 1050);
    }));
    const cooldown = baseCooldown * difficulty * buff * (reagents.length > 1 ? 1.25 : 1);
    if (indices.some(function (index) { return (cooldowns[actor.side][index] || 0) > now; })) return;
    indices.forEach(function (index) { cooldowns[actor.side][index] = now + cooldown; });
    const direction = actor.aim || (actor.side === 0 ? 0 : Math.PI);
    const ammo = reagents[0], blended = reagents.length > 1;
    bullets.push({
      x: actor.x + Math.cos(direction) * (getFighterRadius(actor) + 8),
      y: actor.y + Math.sin(direction) * (getFighterRadius(actor) + 8),
      vx: Math.cos(direction) * 440, vy: Math.sin(direction) * 440,
      owner: actor.side, slotIndex: slotIndex, ammo: ammo, reactants: reagents,
      blended: blended, color: blended ? "#fbbf24" : ammo.color, alive: true
    });
  }
  function fireMixedShot(actor) {
    if (!actor || actor.side !== 0) return;
    const indices = Array.from(mixedSlots).sort(function (a, b) { return a - b; });
    if (indices.length < 2) { G.toast("请先勾选至少 2 个弹槽", "error"); return; }
    shoot(actor, indices[0], indices);
    mixedSlots.clear();
    renderCombatHud();
  }

  function spawnRadical(radicalData, x, y, effectId, source, protectedSide) {
    const formula = radicalData.formula || "·";
    const existing = radicals.find(function (radical) { return radical.formula === formula && radical.effectId === effectId; });
    if (existing) { existing.count++; return; }
    const cooldownUntil = [0, 0];
    if (protectedSide === 0 || protectedSide === 1) cooldownUntil[protectedSide] = performance.now() + 1800;
    radicals.push({
      id: "rad-" + Date.now() + Math.random(), name: radicalData.name || formula, formula: formula,
      effectId: effectId || null, source: source || radicalData.sourceName || "AI 产物",
      x: x, y: y, vx: (Math.random() - 0.5) * 34, vy: (Math.random() - 0.5) * 34,
      count: 1, cooldownUntil: cooldownUntil
    });
  }

  function spawnGasField(bullet, ammo) {
    const now = performance.now();
    const radius = Math.max(getFighterRadius(player), getFighterRadius(enemy), 190);
    const gas = ammo || bullet.ammo;
    gasFields.push({
      id: "gas-" + Date.now() + Math.random(), owner: bullet.owner, ammo: gas,
      x: bullet.x, y: bullet.y, radius: radius, expiresAt: now + GAS_FIELD_DURATION,
      lastReactionAt: [-Infinity, -Infinity]
    });
  }

  function isProtected(fighter, now) { return !!(fighter && fighter.protection && fighter.protection.expiresAt > now); }

  function effectFromFormula(formula) {
    const radical = G.getRadicals().find(function (item) { return item.formula === formula; });
    const fallback = { "CH3·": "methyl", "·OH": "hydroxyl", "Cl·": "chlorine", "C6H5·": "phenyl", "C3H5·": "allyl", "·NH2": "amino", "·COOH": "carboxyl", "ROO·": "peroxy" };
    return radical ? radical.effectId : (fallback[formula] || null);
  }

  function applyEffect(fighter, effectId, actor, label) {
    if (!effectId) return;
    G.applyRadicalEffect(effectId, { target: fighter.molecule, actorBuffs: actor && actor.buffs });
    const effect = G.RADICAL_EFFECTS.find(function (item) { return item.id === effectId; });
    if (effect) {
      const summary = label + "：" + effect.name + "（" + effect.description + "）";
      fighter.effects.unshift(summary);
      if (actor && actor !== fighter && (effectId === "phenyl" || effectId === "allyl")) actor.effects.unshift(summary);
    }
    if (fighter.effects.length > 4) fighter.effects.length = 4;
  }

  async function replaceWithProduct(target, productData) {
    if (!G.isOrganicFormula(productData.formula) || productData.isOrganic === false) {
      finish(target.side === 0 ? "enemy" : "player", "最大稳定产物为无机物，目标分子失去有机结构。"); return null;
    }
    // 产物识别与命名统一由本地 openchemlib_full.js 完成；不再调用 LLM 或 inferMolecule，
    // 避免命名/网络异常导致产物分析失败而保留原分子。
    const built = typeof G.buildReactionProduct === "function"
      ? await G.buildReactionProduct(productData, { stageId: selectedStage.stageId })
      : await G.localInferMolecule(Object.assign({}, productData, {
          graph: { nodes: [], edges: [] }, buildMethod: "react", isOrganic: true
        }), []);
    if (!built.skeletalSvg) built.skeletalSvg = G.renderSmilesToSkeletalSvg(built.smiles || "");
    if (!built.systematicName) built.systematicName = built.formula;
    target.molecule = built;
    tokenSignature[target.side] = "";
    if ($("battleStatus")) {
      $("battleStatus").textContent = (target.side === 0 ? "玩家" : "对手") + " 已变为：" +
        built.systematicName + "（" + built.formula + "）";
    }
    renderCombatHud();
    return built;
  }

  function pickLargestOrganic(products, targetMolecule, options) {
    const targetC = targetMolecule && targetMolecule.formula
      ? ((G.parseFormula(targetMolecule.formula) || {}).C || 0)
      : Infinity;
    const extraC = options && Number.isFinite(options.extraCarbon) ? options.extraCarbon : 0;
    if (typeof G.pickBattleProduct === "function") {
      return G.pickBattleProduct(products, targetMolecule, { maxCarbon: targetC + extraC });
    }
    const organic = (Array.isArray(products) ? products : []).filter(function (p) {
      if (!p || p.isRadical === true) return false;
      const mass = G.calcMolarMass(p.formula);
      if (mass === null || mass > 1000) return false;
      const c = ((G.parseFormula(p.formula) || {}).C || 0);
      if (c > targetC + extraC) return false;
      return G.isOrganicFormula(p.formula) && p.isOrganic !== false;
    }).map(function (p) { return Object.assign({}, p, { molarMass: G.calcMolarMass(p.formula) }); });
    organic.sort(function (a, b) { return b.molarMass - a.molarMass; });
    return organic.length ? { product: organic[0], failed: false } : { product: null, failed: true };
  }

  async function performPyrolysis(fighter, reasonText, autoTrigger) {
    if (!running || finished || !fighter || !fighter.molecule || fighter.pyrolysisBusy) return null;
    const now = performance.now();
    if (now < (fighter.thermalShieldUntil || 0)) return null;
    const localTemp = fighterTemperature(fighter);
    const decomp = Number(fighter.molecule.properties && fighter.molecule.properties.decompositionTemperature || 400);
    if (autoTrigger && localTemp < decomp) return null;
    fighter.pyrolysisBusy = true;
    const label = fighter.side === 0 ? "玩家" : "对手";
    $("battleStatus").textContent = label + " 热裂解判定中…";
    const activeField = gasFields.find(function (field) { return field.expiresAt > performance.now() && Math.hypot(fighter.x - field.x, fighter.y - field.y) <= field.radius; });
    const protection = isProtected(fighter, performance.now()) ? fighter.protection.gas : "";
    const conditions = {
      activeGas: activeField ? { name: activeField.ammo.name, formula: activeField.ammo.formula } : null,
      protectiveGas: protection || null, catalyst: null,
      trigger: autoTrigger ? "temperature_threshold" : "pyrolysis_tool"
    };
    try {
      let result = await G.judgePyrolysis(fighter.molecule, localTemp, conditions);
      if (!running || finished) return null;
      if (autoTrigger && localTemp >= decomp && (!result || !result.feasible || !Array.isArray(result.products))) {
        if (typeof G.localJudgePyrolysis === "function") result = G.localJudgePyrolysis(fighter.molecule, localTemp, conditions);
      }
      if (!result || !result.feasible) {
        $("battleStatus").textContent = label + " 未发生热裂解：" + (result && result.reason || "条件不足");
        pushPyrolysisEquation(fighter.molecule, [], localTemp, "未裂解");
        if (autoTrigger) fighter.thermalShieldUntil = performance.now() + 1500;
        return { inorganic: false, replaced: false, feasible: false };
      }
      // 所有热裂解产物统一由本地 OpenChemLib 重新识别、命名与绘制键线式
      if (typeof G.normalizeProductsWithOpenChemLib === "function") {
        result.products = G.normalizeProductsWithOpenChemLib(result.products);
      }
      (result.products || []).filter(function (product) { return product && product.isRadical; }).forEach(function (product) {
        spawnRadical(product, fighter.x, fighter.y, effectFromFormula(product.formula), "热裂解产物", fighter.side);
      });
      pushPyrolysisEquation(fighter.molecule, result.products, localTemp);
      const largest = pickLargestOrganic(result.products, fighter.molecule, { extraCarbon: 0 });
      if (largest.failed || !largest.product) {
        $("battleStatus").textContent = label + " 热裂解后变为无机物";
        return { inorganic: true, replaced: false, feasible: true };
      }
      await replaceWithProduct(fighter, largest.product);
      if (!running || finished) return null;
      const after = performance.now();
      fighter.thermalShieldUntil = after + PYROLYSIS_SHIELD_MS;
      tokenSignature[fighter.side] = "";
      $("battleStatus").textContent = label + " 热裂解生成：" + fighter.molecule.systematicName + "（获得 " + (PYROLYSIS_SHIELD_MS / 1000) + " 秒裂解保护套）";
      G.toast(label + " 裂解生成：" + fighter.molecule.systematicName, "info");
      renderCombatHud();
      return { inorganic: false, replaced: true, feasible: true, product: fighter.molecule };
    } catch (error) {
      G.toast("热裂解失败：" + error.message, "error");
      $("battleStatus").textContent = label + " 热裂解判定异常，2 秒后重试";
      fighter.thermalShieldUntil = performance.now() + 2000;
      return null;
    } finally { fighter.pyrolysisBusy = false; }
  }

  async function checkThermalDecomposition(now) {
    if (!running || finished || !player || !enemy) return;
    if (thermalCheckRunning) return;
    if (player.pyrolysisBusy || enemy.pyrolysisBusy) return;
    thermalCheckRunning = true;
    try {
      const pTemp = fighterTemperature(player), eTemp = fighterTemperature(enemy);
      const pDecomp = Number(player.molecule.properties && player.molecule.properties.decompositionTemperature || 400);
      const eDecomp = Number(enemy.molecule.properties && enemy.molecule.properties.decompositionTemperature || 400);
      const pShielded = now < (player.thermalShieldUntil || 0), eShielded = now < (enemy.thermalShieldUntil || 0);
      const pBreaks = pTemp >= pDecomp && !pShielded, eBreaks = eTemp >= eDecomp && !eShielded;
      if (!pBreaks && !eBreaks) return;
      if (pBreaks && eBreaks) {
        const results = await Promise.all([performPyrolysis(player, "温度达到分解温度", true), performPyrolysis(enemy, "温度达到分解温度", true)]);
        if (!running || finished) return;
        const pInorganic = results[0] && results[0].inorganic, eInorganic = results[1] && results[1].inorganic;
        if (pInorganic && eInorganic) finish("draw", "双方分子在同一温度阈值下裂解并变为无机物。");
        else if (pInorganic) finish("enemy", "你的分子热裂解后变为无机物。");
        else if (eInorganic) finish("player", "对手分子热裂解后变为无机物。");
      } else if (pBreaks) {
        const res = await performPyrolysis(player, "温度达到分解温度", true);
        if (!running || finished) return;
        if (res && res.inorganic) finish("enemy", "你的分子热裂解后变为无机物。");
      } else if (eBreaks) {
        const res = await performPyrolysis(enemy, "温度达到分解温度", true);
        if (!running || finished) return;
        if (res && res.inorganic) finish("player", "对手分子热裂解后变为无机物。");
      }
    } finally { thermalCheckRunning = false; }
  }

  function useTool(actor, slotIndex) {
    if (!running || finished || !actor || actor.side !== 0 || performance.now() < actor.stunnedUntil) return;
    const toolId = toolConfiguration(actor.side)[slotIndex];
    const tool = G.getTools().find(function (item) { return item.id === toolId; });
    if (!tool || (toolCooldowns[actor.side][slotIndex] || 0) > Date.now()) return;
    toolCooldowns[actor.side][slotIndex] = Date.now() + tool.cooldown;
    if (tool.type === "temperature") {
      const applied = applyTemperatureTool(tool, actor);
      const pTemp = Math.round(fighterTemperature(player)), eTemp = Math.round(fighterTemperature(enemy));
      $("battleStatus").textContent = tool.name + "：" + applied.label + "，取" + (applied.heating ? "较大" : "较小") +
        "值（玩家处 " + pTemp + "°C / 对手处 " + eTemp + "°C）";
      pushEquation('温控道具 --[ ' + G.escapeHtml(tool.name) + ' ]→ ' + applied.label +
        '（玩家处 ' + pTemp + '°C / 对手处 ' + eTemp + '°C）', "info");
      renderCombatHud();
      checkThermalDecomposition(performance.now());
      return;
    } else if (tool.type === "shield") {
      actor.protection = { gas: tool.gas, expiresAt: performance.now() + tool.duration };
      actor.effects.unshift(tool.name + "（" + Math.round(tool.duration / 1000) + " 秒）");
      actor.effects.length = Math.min(actor.effects.length, 4);
      $("battleStatus").textContent = tool.name + "已生效";
      pushEquation('保护气 --[ ' + G.escapeHtml(tool.name) + ' ]→ 生成 ' + Math.round(tool.duration / 1000) + ' 秒护盾', "info");
    } else if (tool.type === "pyrolysis") {
      if (fighterTemperature(actor) < 100) { G.toast("所在位置需要至少 100°C 才能热裂解", "error"); $("battleStatus").textContent = "所在位置需要至少 100°C 才能热裂解"; }
      else performPyrolysis(actor, "热裂解反应器", false).then(function (res) {
        if (running && !finished && res && res.inorganic) finish(actor.side === 0 ? "enemy" : "player", "热裂解后分子变为无机物。");
      });
    }
    renderCombatHud();
  }

  async function resolveHit(bullet, target) {
    if (!running || finished) return;
    target.stunnedUntil = performance.now() + 500;
    if (reactionBusy[target.side]) {
      if (pendingHits[target.side].length < 1) pendingHits[target.side].push({ bullet: bullet, target: target });
      return;
    }
    reactionBusy[target.side] = true;
    $("battleStatus").textContent = "反应判定中…";
    const attacker = bullet.owner === 0 ? player : enemy, ammo = bullet.ammo;
    const reagents = Array.isArray(bullet.reactants) && bullet.reactants.length ? bullet.reactants : [ammo];
    reagents.forEach(function (reagent) {
      if (reagent.type === "radical") {
        applyEffect(target, reagent.effectId, attacker, reagent.sourceName || "自由基弹丸");
        if (!bullet.fromFreeRadical) spawnRadical(reagent, target.x, target.y, reagent.effectId, reagent.sourceName || "内置", target.side);
      }
    });
    if (reagents.some(function (reagent) { return reagent.type === "radical"; })) renderCombatHud();
    try {
      const localTemp = fighterTemperature(target);
      const protection = isProtected(target, performance.now()) ? target.protection.gas : "";
      const catalyst = reagents.find(function (reagent) { return reagent.type === "catalyst"; });
      const conditions = {
        activeGas: bullet.gasField ? { name: ammo.name, formula: ammo.formula } : null,
        protectiveGas: protection || null,
        catalyst: catalyst ? { name: catalyst.name, formula: catalyst.formula } : null,
        freeRadicalContact: !!bullet.fromFreeRadical,
        mixedReagents: reagents.length > 1 ? reagents.map(function (r) { return { name: r.name, formula: r.formula, type: r.type }; }) : null
      };
      const result = typeof G.judgeReactionMulti === "function"
        ? await G.judgeReactionMulti(target.molecule, reagents, localTemp, conditions)
        : await G.judgeReaction(target.molecule, ammo, localTemp, conditions);
      if (!running || finished) return;
      // 所有反应产物统一由本地 OpenChemLib 重新识别、命名与绘制键线式
      if (typeof G.normalizeProductsWithOpenChemLib === "function") {
        result.products = G.normalizeProductsWithOpenChemLib(result.products);
      }
      pushReactionEquation(target, reagents, result, localTemp,
        bullet.fromFreeRadical ? "游离自由基接触" : (reagents.length > 1 ? "多反应物混合" : ""));
      if (result.feasible) {
        result.products.filter(function (product) { return product.isRadical; }).forEach(function (product) {
          spawnRadical(product, target.x, target.y, effectFromFormula(product.formula), "反应产物", target.side);
        });
        const reagentCarbon = reagents.reduce(function (sum, reagent) {
          return sum + ((G.parseFormula(reagent.formula || "") || {}).C || 0);
        }, 0);
        const largest = pickLargestOrganic(result.products, target.molecule, { extraCarbon: reagentCarbon });
        if (largest.failed) { finish(bullet.owner === 0 ? "player" : "enemy", "最大稳定产物为无机物，目标分子失去有机结构。"); return; }
        if (largest.product) {
          try { await replaceWithProduct(target, largest.product); }
          catch (error) { G.toast("产物识别异常：" + error.message, "error"); }
        }
      } else {
        $("battleStatus").textContent = "反应不可行：" + (result.reason || "没有发生有效反应");
      }
    } catch (error) {
      G.toast("反应判定失败，保留当前分子：" + error.message, "error");
      $("battleStatus").textContent = "反应判定失败；自由基效果已保留";
    } finally {
      reactionBusy[target.side] = false;
      const queuedHit = pendingHits[target.side].shift();
      if (running && !finished && queuedHit) {
        $("battleStatus").textContent = "反应判定中…";
        window.setTimeout(function () { resolveHit(queuedHit.bullet, queuedHit.target); }, 0);
        return;
      }
      if (running && !finished) {
        if ($("battleStatus").textContent === "反应判定中…") $("battleStatus").textContent = "战斗进行中";
        renderCombatHud();
      }
    }
  }

  function activateFreeRadicalContacts(now) {
    radicals.forEach(function (radical) {
      [player, enemy].forEach(function (fighter) {
        if (!fighter || radical.cooldownUntil[fighter.side] > now) return;
        if (isProtected(fighter, now)) return;
        const contactRadius = getFighterRadius(fighter) + 14;
        if (Math.hypot(radical.x - fighter.x, radical.y - fighter.y) > contactRadius) return;
        radical.cooldownUntil[fighter.side] = now + RADICAL_CONTACT_COOLDOWN_MS;
        const freeRadicalAmmo = {
          id: radical.id || ("rad-" + (radical.effectId || radical.formula)),
          name: radical.name || radical.formula, formula: radical.formula || "·",
          type: "radical", effectId: radical.effectId || null,
          sourceName: radical.source || "游离自由基", color: "#fbbf24"
        };
        resolveHit({
          owner: 1 - fighter.side, ammo: freeRadicalAmmo, fromFreeRadical: true,
          radicalEntity: radical, x: radical.x, y: radical.y, alive: false
        }, fighter);
      });
    });
  }

  function updateGasFields(now) {
    gasFields = gasFields.filter(function (field) { return field.expiresAt > now; });
    gasFields.forEach(function (field) {
      const target = field.owner === 0 ? enemy : player;
      if (!target || isProtected(target, now)) return;
      const radius = Math.max(getFighterRadius(target), 20);
      if (Math.hypot(target.x - field.x, target.y - field.y) > field.radius + radius * 0.35) return;
      if (now - field.lastReactionAt[target.side] < 1000) return;
      field.lastReactionAt[target.side] = now;
      resolveHit({ owner: field.owner, ammo: field.ammo, gasField: field, x: field.x, y: field.y, alive: false }, target);
    });
  }

  function updatePlayer(delta, now) {
    if (now < player.stunnedUntil) return;
    let dx = (pressed.has("KeyD") ? 1 : 0) - (pressed.has("KeyA") ? 1 : 0);
    let dy = (pressed.has("KeyS") ? 1 : 0) - (pressed.has("KeyW") ? 1 : 0);
    const length = Math.hypot(dx, dy);
    if (length) { dx /= length; dy /= length; }
    const speed = player.buffs.expiresAt > Date.now() ? 235 * (player.buffs.speedMultiplier || 1) : 235;
    const r = getFighterRadius(player);
    player.x = clamp(player.x + dx * speed * delta, r, arena.width - r);
    player.y = clamp(player.y + dy * speed * delta, r, arena.height - r);
    let aimX = (pressed.has("ArrowRight") ? 1 : 0) - (pressed.has("ArrowLeft") ? 1 : 0);
    let aimY = (pressed.has("ArrowDown") ? 1 : 0) - (pressed.has("ArrowUp") ? 1 : 0);
    if (aimX || aimY) player.aim = Math.atan2(aimY, aimX);
  }

  function updateEnemy(delta, now) {
    if (now >= enemy.stunnedUntil) {
      const dx = player.x - enemy.x, dy = player.y - enemy.y, distance = Math.max(1, Math.hypot(dx, dy));
      const ux = dx / distance, uy = dy / distance;
      let moveX = distance > 390 ? ux : distance < 260 ? -ux : -uy * 0.55;
      let moveY = distance > 390 ? uy : distance < 260 ? -uy : ux * 0.55;
      bullets.forEach(function (bullet) {
        if (bullet.owner !== 0 || !bullet.alive) return;
        const bx = enemy.x - bullet.x, by = enemy.y - bullet.y;
        const gap = Math.hypot(bx, by);
        const approaching = bullet.vx * bx + bullet.vy * by > 0;
        if (gap < 150 && approaching) {
          const evade = bullet.vx * uy - bullet.vy * ux > 0 ? 1 : -1;
          moveX += (-uy * evade) * (1 - gap / 150) * 2.2;
          moveY += (ux * evade) * (1 - gap / 150) * 2.2;
        }
      });
      const length = Math.hypot(moveX, moveY) || 1;
      const speed = 175 * (enemy.buffs.expiresAt > Date.now() ? enemy.buffs.speedMultiplier || 1 : 1);
      const r = getFighterRadius(enemy);
      enemy.x = clamp(enemy.x + moveX / length * speed * delta, r, arena.width - r);
      enemy.y = clamp(enemy.y + moveY / length * speed * delta, r, arena.height - r);
      const difficulty = selectedStage.difficulty.aimError || 0;
      enemy.aim = Math.atan2(dy, dx) + (Math.random() - 0.5) * difficulty * 2;
    }
    if (now - (enemy.lastShot || 0) > 1250 + Math.random() * 850) {
      enemy.lastShot = now;
      const chosen = chooseEnemySlot();
      if (chosen >= 0) shoot(enemy, chosen);
    }
  }

  function chooseEnemySlot() {
    const ammoIds = selectedStage.enemyAmmoSlots || [];
    let best = -1, bestScore = -1;
    ammoIds.forEach(function (id, index) {
      if ((cooldowns[1][index] || 0) > Date.now()) return;
      const ammo = ammoById(id); if (!ammo) return;
      const properties = player.molecule.properties || {}, weights = selectedStage.difficulty.slotWeights || [];
      let score = weights.indexOf(ammo.type) >= 0 ? 2 : 1;
      if (ammo.type === "acid") score += (properties.basicity || 0) * 0.15;
      if (ammo.type === "base") score += (properties.acidity || 0) * 0.15;
      if (ammo.type === "oxidizer") score += (properties.flammability || 0) * 0.12;
      if (ammo.type === "radical") score += (10 - (properties.stability || 5)) * 0.1;
      if (score > bestScore) { bestScore = score; best = index; }
    });
    return best;
  }

  function update(delta, now) {
    if (!running || finished) return;
    updatePlayer(delta, now);
    updateEnemy(delta, now);
    bullets.forEach(function (bullet) {
      bullet.x += bullet.vx * delta; bullet.y += bullet.vy * delta;
      if (bullet.x < 0 || bullet.x > arena.width || bullet.y < 0 || bullet.y > arena.height) bullet.alive = false;
    });
    bullets.forEach(function (bullet) {
      if (!bullet.alive) return;
      const target = bullet.owner === 0 ? enemy : player;
      const radius = getFighterRadius(target);
      if (Math.hypot(bullet.x - target.x, bullet.y - target.y) <= radius + 8) {
        bullet.alive = false;
        if (isProtected(target, now)) { G.toast((target.side === 0 ? "玩家" : "对手") + " 的护盾阻挡了弹丸", "info"); return; }
        const reagents = bullet.reactants || [bullet.ammo];
        const gases = reagents.filter(function (reagent) { return reagent.type === "active_gas"; });
        gases.forEach(function (gas) { spawnGasField(bullet, gas); });
        if (gases.length !== reagents.length) resolveHit(bullet, target);
      }
    });
    bullets = bullets.filter(function (bullet) { return bullet.alive; });
    radicals.forEach(function (radical) {
      radical.x += radical.vx * delta; radical.y += radical.vy * delta;
      if (radical.x < 16 || radical.x > arena.width - 16) radical.vx *= -1;
      if (radical.y < 16 || radical.y > arena.height - 16) radical.vy *= -1;
    });
    activateFreeRadicalContacts(now);
    updateGasFields(now);
    relaxTemperatures(delta);
    const elapsed = (now - startTime) / 1000;
    timeLeft = Math.max(0, 180 - elapsed);
    const anyPyrolyzing = (player && player.pyrolysisBusy) || (enemy && enemy.pyrolysisBusy);
    if (!anyPyrolyzing) checkThermalDecomposition(now);
    if (elapsed >= 180) finish("draw", "战斗时间耗尽，未能分出胜负。");
  }

  function draw() {
    ctx.clearRect(0, 0, arena.width, arena.height);
    const gradient = ctx.createLinearGradient(0, 0, arena.width, arena.height);
    gradient.addColorStop(0, "#0b1725"); gradient.addColorStop(1, "#101c2a");
    ctx.fillStyle = gradient; ctx.fillRect(0, 0, arena.width, arena.height);
    for (let row = 0; row < TEMP_ROWS; row++) {
      for (let col = 0; col < TEMP_COLS; col++) {
        const t = temperatureGrid[row * TEMP_COLS + col];
        const diff = t - ROOM_TEMP;
        if (Math.abs(diff) < 1 || !Number.isFinite(t)) continue;
        const intensity = Math.min(0.26, Math.abs(diff) / 300 * 0.24 + 0.04);
        ctx.fillStyle = diff > 0 ? 'rgba(251, 113, 133, ' + intensity.toFixed(3) + ')'
          : 'rgba(56, 189, 248, ' + intensity.toFixed(3) + ')';
        ctx.fillRect(col * CELL_W, row * CELL_H, CELL_W, CELL_H);
      }
    }
    ctx.strokeStyle = "rgba(98, 222, 203, .08)"; ctx.lineWidth = 1;
    for (let x = 25; x < arena.width; x += 50) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, arena.height); ctx.stroke(); }
    for (let y = 25; y < arena.height; y += 50) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(arena.width, y); ctx.stroke(); }
    ctx.strokeStyle = "rgba(55, 220, 193, .72)"; ctx.lineWidth = 3;
    ctx.strokeRect(2, 2, arena.width - 4, arena.height - 4);
    if (player && enemy) {
      drawAim(player, "#37dcc1"); drawAim(enemy, "#fa7185");
      drawShield(player, "rgba(163, 230, 53, .35)"); drawShield(enemy, "rgba(163, 230, 53, .35)");
      [player, enemy].forEach(function (fighter) {
        const t = Math.round(fighterTemperature(fighter));
        ctx.fillStyle = t > ROOM_TEMP ? "#ffb16d" : t < ROOM_TEMP ? "#7dd3fc" : "rgba(203,213,225,.75)";
        ctx.font = "bold 11px sans-serif"; ctx.textAlign = "center";
        ctx.fillText(t + "°C", fighter.x, fighter.y - getFighterRadius(fighter) - 16);
      });
    }
    bullets.forEach(function (bullet) {
      ctx.beginPath(); ctx.fillStyle = bullet.color; ctx.shadowColor = bullet.color; ctx.shadowBlur = 14;
      ctx.arc(bullet.x, bullet.y, 7, 0, Math.PI * 2); ctx.fill(); ctx.shadowBlur = 0;
      ctx.fillStyle = "#eaf3fa"; ctx.font = "11px sans-serif"; ctx.textAlign = "center";
      ctx.fillText(bullet.ammo.formula, bullet.x, bullet.y - 12);
    });
    gasFields.forEach(function (field) {
      ctx.beginPath(); ctx.fillStyle = "rgba(167, 139, 250, .08)"; ctx.strokeStyle = "rgba(167, 139, 250, .5)"; ctx.lineWidth = 2;
      ctx.arc(field.x, field.y, field.radius, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = "#ddd6fe"; ctx.font = "bold 12px sans-serif"; ctx.textAlign = "center";
      ctx.fillText(field.ammo.name, field.x, field.y - field.radius + 18);
    });
    radicals.forEach(function (radical) {
      ctx.beginPath(); ctx.fillStyle = "#fbbf24"; ctx.shadowColor = "#fbbf24"; ctx.shadowBlur = 12;
      ctx.arc(radical.x, radical.y, 10, 0, Math.PI * 2); ctx.fill(); ctx.shadowBlur = 0;
      ctx.fillStyle = "#fff4c2"; ctx.font = "bold 12px sans-serif"; ctx.textAlign = "center";
      ctx.fillText(radical.formula, radical.x, radical.y - 15);
    });
  }
  function drawAim(fighter, color) {
    ctx.beginPath(); ctx.strokeStyle = color; ctx.globalAlpha = 0.45; ctx.lineWidth = 2;
    ctx.moveTo(fighter.x, fighter.y);
    ctx.lineTo(fighter.x + Math.cos(fighter.aim) * 55, fighter.y + Math.sin(fighter.aim) * 55);
    ctx.stroke(); ctx.globalAlpha = 1;
  }
  function drawShield(fighter, color) {
    const now = performance.now(), r = getFighterRadius(fighter);
    if (fighter.thermalShieldUntil > now) { ctx.beginPath(); ctx.strokeStyle = color; ctx.lineWidth = 3; ctx.arc(fighter.x, fighter.y, r + 10, 0, Math.PI * 2); ctx.stroke(); }
    if (isProtected(fighter, now)) { ctx.beginPath(); ctx.strokeStyle = "rgba(96, 165, 250, .75)"; ctx.lineWidth = 3; ctx.arc(fighter.x, fighter.y, r + 6, 0, Math.PI * 2); ctx.stroke(); }
  }
  function loop(now) {
    const delta = Math.min(0.05, (now - lastFrame) / 1000);
    lastFrame = now;
    update(delta, now);
    draw();
    if (player && enemy) {
      renderToken(player); renderToken(enemy);
      if (now - lastHudAt > 180) { renderCombatHud(); lastHudAt = now; }
    }
    if (running && !finished) animationId = requestAnimationFrame(loop);
  }

  function finish(winner, reason) {
    if (finished) return;
    finished = true; running = false; thermalCheckRunning = false;
    mixedSlots.clear();
    bullets = []; radicals = []; gasFields = [];
    pendingHits[0] = []; pendingHits[1] = [];
    cancelAnimationFrame(animationId);
    $("battleStatus").textContent = "战斗结束";
    $("resultPanel").hidden = false;
    $("resultTitle").textContent = winner === "player" ? "胜利！" : winner === "enemy" ? "本局失败" : "平局";
    $("resultText").textContent = reason;
    $("saveLoot").hidden = true; $("saveLoot").disabled = false; $("saveLoot").textContent = "花费 50 ◈ 保存战利品";
    $("lootPreview").innerHTML = "";
    if (winner === "player") {
      const slot = G.StorageAdapter.getActiveSlot();
      let reward, stars;
      if (selectedStage.random) {
        reward = selectedStage.reward; stars = timeLeft > 100 ? 3 : timeLeft > 40 ? 2 : 1;
        G.StorageAdapter.updateSlot(null, function (s) {
          s.currency += reward;
          const st = s.randomChallengeStats && typeof s.randomChallengeStats === "object"
            ? s.randomChallengeStats : { plays: 0, wins: 0 };
          st.plays = (Number(st.plays) || 0) + 1;
          st.wins = (Number(st.wins) || 0) + 1;
          st.lastOpponent = (selectedStage.enemyMolecule && selectedStage.enemyMolecule.systematicName) || "";
          st.lastFormula = (selectedStage.enemyMolecule && selectedStage.enemyMolecule.formula) || "";
          s.randomChallengeStats = st;
        });
      } else {
        const firstClear = !slot.stageStars[selectedStage.stageId];
        reward = selectedStage.reward + (firstClear ? 50 : 20); stars = timeLeft > 100 ? 3 : timeLeft > 40 ? 2 : 1;
        G.StorageAdapter.updateSlot(null, function (s) {
          s.currency += reward;
          s.stageStars[selectedStage.stageId] = Math.max(s.stageStars[selectedStage.stageId] || 0, stars);
          if (s.unlockedStages.indexOf(selectedStage.stageId + 1) === -1 && selectedStage.stageId < G.STAGES.length) s.unlockedStages.push(selectedStage.stageId + 1);
        });
      }
      lootMolecule = G.deepClone(enemy.molecule);
      $("resultText").textContent += " 获得 " + reward + " ◈，本关 " + stars + " 星。";
      $("lootPreview").innerHTML = '<div class="loot-card">' + G.MoleculeDisplay.render(lootMolecule) + '<div><strong>战利品候选：' +
        G.escapeHtml(lootMolecule.systematicName) + '</strong><small>' + G.escapeHtml(lootMolecule.formula) + " · " +
        Number(lootMolecule.molarMass).toFixed(2) + ' g/mol</small></div></div>';
      $("saveLoot").hidden = false;
    } else {
      lootMolecule = null;
      if (selectedStage.random) {
        G.StorageAdapter.updateSlot(null, function (s) {
          const st = s.randomChallengeStats && typeof s.randomChallengeStats === "object"
            ? s.randomChallengeStats : { plays: 0, wins: 0 };
          st.plays = (Number(st.plays) || 0) + 1;
          st.lastOpponent = (selectedStage.enemyMolecule && selectedStage.enemyMolecule.systematicName) || "";
          st.lastFormula = (selectedStage.enemyMolecule && selectedStage.enemyMolecule.formula) || "";
          s.randomChallengeStats = st;
        });
      }
    }
    draw(); renderCombatHud();
  }

  $("moleculeSelect").addEventListener("change", renderSelected);
  $("startBattle").addEventListener("click", startBattle);
  $("resetBattle").addEventListener("click", function () {
    running = false; finished = true; thermalCheckRunning = false; cancelAnimationFrame(animationId);
    mixedSlots.clear();
    bullets = []; radicals = []; gasFields = []; pendingHits[0] = []; pendingHits[1] = [];
    $("arenaSection").hidden = true; $("resultPanel").hidden = true; $("resetBattle").disabled = true;
    player = null; enemy = null; lootMolecule = null; renderPreparation();
  });
  $("closeResult").addEventListener("click", function () { $("resultPanel").hidden = true; });
  $("saveLoot").addEventListener("click", function () {
    if (!lootMolecule) return;
    try {
      const slot = G.StorageAdapter.getActiveSlot();
      if (slot.currency < G.LOOT_SAVE_COST) throw new Error("货币不足，保存战利品需要 50 ◈");
      if (!lootMolecule.properties || !lootMolecule.condensedFormula || !lootMolecule.smiles) throw new Error("战利品分子显示或属性数据不完整");
      lootMolecule.sourceStage = selectedStage.stageId; lootMolecule.buildMethod = "react";
      G.saveMolecule(lootMolecule);
      G.StorageAdapter.updateSlot(null, function (state) { state.currency -= G.LOOT_SAVE_COST; });
      $("saveLoot").disabled = true; $("saveLoot").textContent = "战利品已保存";
      G.toast("战利品已保存至分子库");
    } catch (error) { G.toast(error.message, "error"); }
  });
  $("modeButton").addEventListener("click", function () {
    G.MoleculeDisplay.setMode(modeCycle[(modeCycle.indexOf(G.MoleculeDisplay.getMode()) + 1) % modeCycle.length]);
  });
  canvas.addEventListener("pointermove", function (event) {
    if (!player || !running || pressed.has("ArrowUp") || pressed.has("ArrowDown") || pressed.has("ArrowLeft") || pressed.has("ArrowRight")) return;
    const point = screenPoint(event);
    player.aim = Math.atan2(point.y - player.y, point.x - player.x);
  });
  $("battleSlots").addEventListener("click", function (event) {
    const slot = event.target.closest("[data-mix-slot]");
    if (!slot || !running || finished) return;
    const index = Number(slot.dataset.mixSlot);
    if (!ammoById(G.StorageAdapter.getActiveSlot().ammoSlots[index])) return;
    if (mixedSlots.has(index)) mixedSlots.delete(index);
    else mixedSlots.add(index);
    renderCombatHud();
  });
  if ($("mixFire")) $("mixFire").addEventListener("click", function () { fireMixedShot(player); });
  window.addEventListener("keydown", function (event) {
    if (/^(ArrowUp|ArrowDown|ArrowLeft|ArrowRight|Space)$/.test(event.code) && !$("arenaSection").hidden) event.preventDefault();
    pressed.add(event.code);
    if (event.code === "Digit1") shoot(player, 0);
    if (event.code === "Digit2") shoot(player, 1);
    if (event.code === "Digit3") shoot(player, 2);
    if (event.code === "Space") fireMixedShot(player);
    if (event.code === "KeyQ") useTool(player, 0);
    if (event.code === "KeyE") useTool(player, 1);
    if (event.code === "KeyR") useTool(player, 2);
    if (event.code === "KeyF") useTool(player, 3);
  });
  window.addEventListener("keyup", function (event) { pressed.delete(event.code); });
  G.MoleculeDisplay.onModeChange(function () {
    showMode(); tokenSignature[0] = ""; tokenSignature[1] = "";
    if (player && enemy) renderCombatHud(); else renderPreparation();
  });
  window.addEventListener("chemgame:updated", renderPreparation);
  window.addEventListener("chemgame:externaldata", renderPreparation);
  renderPreparation();
}());