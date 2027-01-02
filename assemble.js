(function () {
  "use strict";
  const G = window.ChemGame;
  const $ = function (id) { return document.getElementById(id); };
  const atoms = ["C", "N", "O", "S", "P", "F", "Cl", "Br", "I"];
  const width = 1000, height = 650;
  let graph = { nodes: [], edges: [] };
  let selectedNodeId = null, connectFrom = null, connecting = false;
  let analyzedMolecule = null, dragging = null;
  let editorMode = "ocl", oclEditor = null;
  const modeNames = { skeletal: "键线式", condensed: "结构简式", formula: "分子式" };

  function showMode() { $("modeButton").textContent = modeNames[G.MoleculeDisplay.getMode()]; }
  function isFreeGroup(id) {
    const list = G.FREE_ATOM_GROUPS || ["fluoro", "chloro", "bromo", "iodo"];
    return list.indexOf(id) !== -1;
  }
  function getGroupLimit(id) {
    if (isFreeGroup(id)) return Infinity;
    const slot = G.StorageAdapter.getActiveSlot();
    return Number(slot && slot.fixedInventory && slot.fixedInventory.groups && slot.fixedInventory.groups[id]) || 0;
  }
  function getUsedGroupCount(id) {
    return graph.nodes.filter(function (n) { return n.type === "group" && n.groupId === id; }).length;
  }
  /* 原子积木已改为免费无限使用（氢按剩余价自动补全），不再受储备约束 */
  /* ============ 拼装草稿持久化：切到商店购买后返回，画布结构不丢失 ============ */
  const DRAFT_PREFIX = "chemgame.assembleDraft.";
  function draftKey() {
    try {
      const state = G.StorageAdapter.read();
      return DRAFT_PREFIX + ((state && state.activeSlotId) || "slot_1");
    } catch (_) { return null; }
  }
  function saveDraft() {
    const key = draftKey();
    if (!key) return;
    try {
      const draft = {
        editorMode: editorMode,
        graph: editorMode === "blocks" ? graph : { nodes: [], edges: [] },
        oclSmiles: editorMode === "ocl" && oclEditor ? oclEditor.getSmiles() : ""
      };
      if ((!draft.graph || !draft.graph.nodes.length) && !draft.oclSmiles) localStorage.removeItem(key);
      else localStorage.setItem(key, JSON.stringify(draft));
    } catch (_) { /* 存储不可用时静默降级 */ }
  }
  function clearDraft() {
    const key = draftKey();
    if (key) { try { localStorage.removeItem(key); } catch (_) { } }
  }
  function restoreDraft() {
    const key = draftKey();
    if (!key) return null;
    let draft = null;
    try { draft = JSON.parse(localStorage.getItem(key) || "null"); } catch (_) { }
    if (!draft) return null;
    if (draft.editorMode === "blocks" && draft.graph && Array.isArray(draft.graph.nodes) && draft.graph.nodes.length) {
      graph = { nodes: draft.graph.nodes, edges: Array.isArray(draft.graph.edges) ? draft.graph.edges : [] };
      selectedNodeId = null;
      connectFrom = null;
      editorMode = "blocks";
      $("oclEditorPanel").hidden = true;
      $("blockEditorPanel").hidden = false;
      $("editorHeading").textContent = "积木编辑器";
      $("toggleEditor").textContent = "切换到 OpenChemLib 编辑器";
      return "已恢复上次未保存的拼装结构";
    }
    if (draft.editorMode === "ocl" && draft.oclSmiles && oclEditor) {
      oclEditor.setSmiles(draft.oclSmiles);
      return "已恢复上次未保存的结构";
    }
    return null;
  }
  /* 材料不足时的统一引导：询问一次是否立刻前往商店（画布已持久化，返回不丢） */
  function askGoShop(message) {
    if (window.confirm(message + "\n\n是否立刻前往商店购买？（当前拼装结构已自动保存，购买后返回不会丢失）")) {
      location.href = "shop.html";
    }
  }
  function setStatus(message, kind) {
    $("assemblyStatus").textContent = message;
    $("assemblyStatus").className = "status-text" + (kind ? " " + kind : "");
  }
  function getCurrency() {
    const slot = G.StorageAdapter.getActiveSlot();
    return Number(slot && slot.currency) || 0;
  }
  function renderCurrency() {
    const el = $("assembleCurrency");
    if (el) el.textContent = getCurrency();
  }
  function graphFromSmiles(smiles) {
    const parsed = G.parseSmilesToGraph(smiles);
    if (!parsed || !parsed.atoms.length) return null;
    const nodes = parsed.atoms.map(function (atom, index) {
      return {
        id: "ocl-atom-" + index, type: "atom", symbol: atom.symbol,
        aromatic: !!atom.aromatic, x: 70 + (index % 8) * 120,
        y: 90 + Math.floor(index / 8) * 130, bondsUsed: 0
      };
    });
    const edges = parsed.edges.map(function (edge, index) {
      return {
        id: "ocl-bond-" + index, from: nodes[edge.from].id, to: nodes[edge.to].id,
        type: edge.order === 1.5 ? "aromatic" : edge.order === 3 ? "triple" : edge.order === 2 ? "double" : "single"
      };
    });
    const result = { nodes: nodes, edges: edges };
    return G.validateGraph(result).valid ? result : null;
  }
  function toggleEditorMode() {
    if (editorMode === "ocl") {
      const smiles = oclEditor && oclEditor.getSmiles();
      const converted = smiles ? graphFromSmiles(smiles) : null;
      if (converted) {
        graph = converted;
        selectedNodeId = null;
        connectFrom = null;
        renderGraph();
      } else if (smiles) {
        G.toast("该结构包含积木编辑器不支持的特性；保留在 OpenChemLib 编辑器中", "error");
        return;
      }
      editorMode = "blocks";
      $("oclEditorPanel").hidden = true;
      $("blockEditorPanel").hidden = false;
      $("editorHeading").textContent = "积木编辑器";
      $("toggleEditor").textContent = "切换到 OpenChemLib 编辑器";
    } else {
      if (graph.nodes.length) {
        const smiles = G.graphToSmiles(graph);
        const canonical = window.ChemCore.canonicalizeSmiles(smiles) || smiles;
        oclEditor.setSmiles(canonical);
      }
      editorMode = "ocl";
      $("blockEditorPanel").hidden = true;
      $("oclEditorPanel").hidden = false;
      $("editorHeading").textContent = "OpenChemLib 分子编辑器";
      $("toggleEditor").textContent = "切换到积木编辑器";
    }
    invalidateAnalysis();
    setStatus(editorMode === "ocl" ? "OpenChemLib 编辑器已就绪" : "积木编辑器已就绪");
  }
  function invalidateAnalysis() {
    analyzedMolecule = null;
    $("saveMolecule").disabled = true;
    $("retryAnalysis").hidden = true;
    $("previewContent").innerHTML = '<p class="muted">结构已更改，请重新分析。</p>';
    $("analysisStatus").textContent = "尚未分析";
    saveDraft();
  }
  function addTool(container, type, symbol, name) {
    const item = document.createElement("button");
    item.type = "button";
    const owned = type !== "group" || G.isGroupOwned(symbol);
    const limit = type === "group" ? getGroupLimit(symbol) : Infinity;
    const used = type === "group" ? getUsedGroupCount(symbol) : 0;
    const available = owned && (type !== "group" || used < limit);
    item.className = "assembly-tool-block " + (type === "atom" ? "atom-tool" : "group-tool") + (available ? "" : " locked");
    item.draggable = available;
    item.disabled = !available;
    item.dataset.blockType = type;
    item.dataset.blockId = symbol;
    const groupData = type === "group" ? G.getFunctionalGroups().find(function (group) { return group.id === symbol; }) : null;
    const sourceName = { builtin: "内置", smarts: "SMARTS", rdkit: "RDKit", zenodo: "Zenodo" }[groupData && groupData.source] || "内置";
    let badge = "";
    if (type === "group") {
      if (!owned) badge = "未拥有 · 商店购买";
      else if (isFreeGroup(symbol)) badge = "免费 · ∞";
      else badge = "剩余 " + Math.max(0, limit - used) + "/" + limit;
    } else {
      badge = "免费 · ∞";
    }
    item.innerHTML = '<strong>' + G.escapeHtml(name) + '</strong><small>' +
      G.escapeHtml(type === "atom" ? symbol : (G.GROUP_TEMPLATES.find(function (group) { return group.id === symbol; }).formulaContribution)) +
      '</small>' + (type === "group" ? '<small class="source-badge">' + sourceName + '</small>' : '') +
      '<small class="ownership-badge">' + G.escapeHtml(badge) + '</small>';
    item.addEventListener("dragstart", function (event) {
      if (!available) { event.preventDefault(); return; }
      event.dataTransfer.setData("application/x-chemgame-block", JSON.stringify({ type: type, id: symbol }));
      event.dataTransfer.effectAllowed = "copy";
    });
    container.appendChild(item);
  }
  function renderTools() {
    $("atomTools").innerHTML = "";
    $("groupTools").innerHTML = "";
    atoms.forEach(function (symbol) { addTool($("atomTools"), "atom", symbol, symbol); });
    G.GROUP_TEMPLATES.forEach(function (group) { addTool($("groupTools"), "group", group.id, group.name); });
  }
  function newId(prefix) { return prefix + "-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
  function addBlock(type, id, x, y) {
    if (type === "group") {
      if (!G.isGroupOwned(id)) {
        G.toast("尚未拥有该官能团积木，请先前往商店购买", "error");
        return;
      }
      const limit = getGroupLimit(id);
      if (getUsedGroupCount(id) >= limit) {
        askGoShop("该官能团固定库存已用完，请到商店购买补充");
        return;
      }
    }
    const node = {
      id: newId(type === "atom" ? "atom" : "group"), type: type,
      x: Math.max(35, Math.min(width - 35, x)), y: Math.max(35, Math.min(height - 35, y)),
      bondsUsed: 0
    };
    if (type === "atom") node.symbol = id;
    else {
      node.groupId = id;
      node.symbol = G.GROUP_TEMPLATES.find(function (group) { return group.id === id; }).formulaContribution;
    }
    graph.nodes.push(node);
    selectedNodeId = node.id;
    invalidateAnalysis();
    renderGraph();
    renderTools();
    renderCurrency();
  }
  function blockCoordinates(event) {
    const rect = $("assemblyCanvas").getBoundingClientRect();
    return { x: (event.clientX - rect.left) / rect.width * width, y: (event.clientY - rect.top) / rect.height * height };
  }
  function labelFor(node) {
    return node.type === "atom" ? node.symbol : (G.GROUP_TEMPLATES.find(function (group) { return group.id === node.groupId; }) || {}).name || node.groupId;
  }
  function nodeValenceText(node) {
    if (node.type === "group") {
      const template = G.GROUP_TEMPLATES.find(function (group) { return group.id === node.groupId; });
      return "连接点 " + (node.bondsUsed || 0) + "/" + template.connectionPoints;
    }
    const valences = G.VALENCE_TABLE[node.symbol], used = Number(node.bondsUsed) || 0;
    const target = valences.find(function (value) { return value >= used; });
    return target === undefined ? "价键超限" : "自动补 H " + Math.floor(target - used);
  }
  function renderGraph() {
    const nodesLayer = $("assemblyNodes"), svg = $("assemblyEdges");
    nodesLayer.innerHTML = "";
    svg.innerHTML = "";
    const validation = graph.nodes.length ? G.validateGraph(graph) : { valid: false, error: "尚无节点" };
    graph.edges.forEach(function (edge) {
      const from = graph.nodes.find(function (node) { return node.id === edge.from; });
      const to = graph.nodes.find(function (node) { return node.id === edge.to; });
      if (!from || !to) return;
      const line = document.createElementNS("http://www.w3.org/2000/svg", "line");
      line.setAttribute("x1", from.x); line.setAttribute("y1", from.y);
      line.setAttribute("x2", to.x); line.setAttribute("y2", to.y);
      line.setAttribute("class", "assembly-bond bond-" + edge.type);
      svg.appendChild(line);
      if (edge.type !== "single") {
        const label = document.createElementNS("http://www.w3.org/2000/svg", "text");
        label.setAttribute("x", (from.x + to.x) / 2);
        label.setAttribute("y", (from.y + to.y) / 2 - 7);
        label.setAttribute("class", "bond-label");
        label.textContent = edge.type === "double" ? "=" : edge.type === "triple" ? "≡" : ":";
        svg.appendChild(label);
      }
    });
    graph.nodes.forEach(function (node) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "assembly-node " + (node.type === "group" ? "group-node" : "atom-node") +
        (node.id === selectedNodeId ? " selected" : "") + (node.id === connectFrom ? " connect-origin" : "");
      button.style.left = (node.x / width * 100) + "%";
      button.style.top = (node.y / height * 100) + "%";
      button.dataset.nodeId = node.id;
      button.innerHTML = '<strong>' + G.escapeHtml(labelFor(node)) + '</strong><small>' +
        G.escapeHtml(nodeValenceText(node)) + '</small>';
      button.addEventListener("pointerdown", startDragging);
      button.addEventListener("click", handleNodeClick);
      nodesLayer.appendChild(button);
    });
    $("canvasHint").hidden = graph.nodes.length > 0;
    $("graphSummary").textContent = graph.nodes.length + " 个积木 · " + graph.edges.length + " 条键";
    if (!graph.nodes.length) setStatus("选择积木开始构建结构");
    else if (!validation.valid && validation.error !== "所有积木必须连接成同一分子") setStatus(validation.error, "error");
    else setStatus(connecting ? (connectFrom ? "选择另一个积木完成连接" : "选择第一个连接点") : "结构已更新");
  }
  function startDragging(event) {
    if (connecting) return;
    const node = graph.nodes.find(function (item) { return item.id === event.currentTarget.dataset.nodeId; });
    if (!node) return;
    selectedNodeId = node.id;
    dragging = { node: node, pointerId: event.pointerId, moved: false };
    event.currentTarget.setPointerCapture(event.pointerId);
    event.currentTarget.classList.add("selected");
    event.preventDefault();
  }
  function makeBond(from, to) {
    if (from === to) { G.toast("不能将积木连接到自身", "error"); return false; }
    if (graph.edges.some(function (edge) { return (edge.from === from && edge.to === to) || (edge.from === to && edge.to === from); })) {
      G.toast("这两个积木已经连接", "error");
      return false;
    }
    const edge = { id: newId("bond"), from: from, to: to, type: $("bondType").value };
    graph.edges.push(edge);
    const result = G.validateGraph(graph);
    if (!result.valid && result.error !== "所有积木必须连接成同一分子") {
      graph.edges.pop();
      G.toast(result.error, "error");
      return false;
    }
    invalidateAnalysis();
    return true;
  }
  function handleNodeClick(event) {
    const id = event.currentTarget.dataset.nodeId;
    selectedNodeId = id;
    if (connecting) {
      if (!connectFrom) connectFrom = id;
      else if (makeBond(connectFrom, id)) {
        connectFrom = id;
        G.toast("化学键已建立，可继续连接其他积木");
      }
    }
    renderGraph();
  }
  function deleteSelected() {
    if (!selectedNodeId) { G.toast("请先选择要删除的积木", "error"); return; }
    graph.nodes = graph.nodes.filter(function (node) { return node.id !== selectedNodeId; });
    graph.edges = graph.edges.filter(function (edge) { return edge.from !== selectedNodeId && edge.to !== selectedNodeId; });
    if (connectFrom === selectedNodeId) connectFrom = null;
    selectedNodeId = null;
    invalidateAnalysis();
    renderGraph();
    renderTools();
    renderCurrency();
  }
  function duplicateSelected() {
    const node = graph.nodes.find(function (item) { return item.id === selectedNodeId; });
    if (!node) { G.toast("请先选择要复制的积木", "error"); return; }
    if (node.type === "group") {
      if (!G.isGroupOwned(node.groupId)) {
        G.toast("尚未拥有该官能团积木", "error");
        return;
      }
      if (getUsedGroupCount(node.groupId) >= getGroupLimit(node.groupId)) {
        askGoShop("该官能团固定库存已用完，请到商店购买补充");
        return;
      }
    }
    const copy = Object.assign({}, node, { id: newId(node.type), x: Math.min(width - 35, node.x + 55), y: Math.min(height - 35, node.y + 35), bondsUsed: 0 });
    graph.nodes.push(copy);
    selectedNodeId = copy.id;
    invalidateAnalysis();
    renderGraph();
    renderTools();
    renderCurrency();
  }
  function clearCanvas(reset) {
    graph = { nodes: [], edges: [] };
    selectedNodeId = null;
    connectFrom = null;
    connecting = false;
    $("connectMode").classList.remove("active");
    invalidateAnalysis();
    renderGraph();
    renderTools();
    if (reset) $("analysisStatus").textContent = "画布与连接工具已重置";
  }
  async function analyze() {
    analyzedMolecule = null;
    $("saveMolecule").disabled = true;
    $("retryAnalysis").hidden = true;
    try {
      let formula, smiles, fragments, moleculeGraph, groupCounts = {};
      if (editorMode === "ocl") {
        const editorSmiles = oclEditor && oclEditor.getSmiles();
        if (!editorSmiles) throw new Error("请先在 OpenChemLib 编辑器中绘制或粘贴一个分子结构");
        if (window.ChemCore && !window.ChemCore.ready) await window.ChemCore.init();
        const structure = window.ChemCore.analyzeSmiles(editorSmiles);
        if (!structure || !structure.ok) throw new Error("OpenChemLib 无法解析当前结构，请检查价键或 SMILES");
        formula = structure.formula;
        smiles = structure.canonicalSmiles;
        groupCounts = structure.functionalGroupCounts || {};
        fragments = [];
        moleculeGraph = { nodes: [], edges: [] };
      } else {
        const graphCheck = G.validateGraph(graph);
        if (!graphCheck.valid) throw new Error(graphCheck.error);
        formula = G.graphToFormula(graph);
        smiles = G.graphToSmiles(graph);
        fragments = Array.from(new Set(graph.nodes.filter(function (node) {
          return node.type === "group";
        }).map(function (node) { return node.groupId; })));
        moleculeGraph = G.deepClone(graph);
      }
      const mass = G.calcMolarMass(formula);
      if (!G.isOrganicFormula(formula)) throw new Error("结构不是含碳有机物");
      if (mass === null || mass > 1000) throw new Error("相对分子质量必须不超过 1000");
      const structureCode = moleculeGraph.nodes.length ? G.graphToStructureCode(moleculeGraph) : "";
      const candidate = {
        id: "assembly-preview", systematicName: "", formula: formula, molarMass: mass,
        smiles: smiles, condensedFormula: "", skeletalSvg: "", structureCode: structureCode, displayModeFallback: "condensed",
        graph: moleculeGraph, buildMethod: "assemble", isomerGroupId: "isomer-" + formula,
        isOrganic: true, fragments: fragments, functionalGroups: [], properties: {},
        favorite: false, createdAt: Date.now(), sourceStage: 0
      };
      $("analysisStatus").textContent = "性质分析中…（可能需要一些时间，请耐心等待）";
      $("analysisStatus").className = "status-text pending";
      $("analyzeGraph").disabled = true;
      $("saveMolecule").disabled = true;
      analyzedMolecule = await G.inferMolecule(candidate, fragments);
      const moleculeCheck = G.validateMolecule(analyzedMolecule);
      if (!moleculeCheck.valid) throw new Error(moleculeCheck.error);
      const slot = G.StorageAdapter.getActiveSlot();
      if (!G.validateUniqueName(slot, analyzedMolecule.systematicName)) throw new Error("分子库中已存在同名分子");
      $("analysisStatus").textContent = "分析完成，可保存";
      $("analysisStatus").className = "status-text success";
      G.renderPropertyPanel(analyzedMolecule, $("previewContent"));
      $("saveMolecule").disabled = false;
    } catch (error) {
      analyzedMolecule = null;
      $("analysisStatus").textContent = "分析失败：" + error.message;
      $("analysisStatus").className = "status-text error";
      $("retryAnalysis").hidden = false;
      $("previewContent").innerHTML = '<p class="warning-text">' + G.escapeHtml(error.message) + '</p>';
    } finally { $("analyzeGraph").disabled = false; }
  }
  function save() {
    if (!analyzedMolecule || $("saveMolecule").disabled) return;
    try {
      G.saveMolecule(analyzedMolecule);
      G.restoreFixedInventory();
      clearDraft();
      analyzedMolecule = null;
      $("saveMolecule").disabled = true;
      $("analysisStatus").textContent = "分子已保存，固定库存已恢复";
      $("analysisStatus").className = "status-text success";
      G.toast("分子已保存到分子库");
      renderTools();
      renderCurrency();
    } catch (error) { G.toast(error.message, "error"); }
  }

  let searchSeq = 0;

  function renderSearchResults(response) {
    const container = $("compoundSearchResults");
    const status = $("compoundSearchStatus");
    const results = response && Array.isArray(response.results) ? response.results : [];
    container.innerHTML = "";
    if (!results.length) {
      container.hidden = true;
      status.textContent = (response && response.message) || "未找到化合物";
      status.className = "status-text" + (response && response.ok ? "" : " error");
      return;
    }
    if (response.type === "formula") {
      const summary = document.createElement("div");
      summary.className = "compound-search-summary";
      summary.innerHTML = '<strong>' + G.escapeHtml(response.formula || response.query) + '</strong><span>' +
        G.escapeHtml("共 " + results.length + " 个常见同分异构体" + (results.length >= 30 ? "（最多显示 30 个）" : "")) + '</span>';
      container.appendChild(summary);
    }
    const grid = document.createElement("div");
    grid.className = "compound-search-grid";
    results.forEach(function (item, index) {
      const card = document.createElement("article");
      card.className = "compound-result-card";
      const title = item.chineseName || item.iupacName || item.title || item.formula || item.smiles;
      const subParts = [];
      if (item.chineseName && item.iupacName) subParts.push(item.iupacName);
      else if (!item.chineseName && item.iupacName && item.title &&
        item.title.toLowerCase() !== item.iupacName.toLowerCase()) subParts.push(item.title);
      if (item.formula) subParts.push(item.formula);
      let svg = "";
      try {
        if (window.ChemCore && window.ChemCore.ready && typeof window.ChemCore.getSvg === "function") {
          svg = window.ChemCore.getSvg(item.smiles);
        }
      } catch (_) { svg = ""; }
      card.innerHTML =
        '<div class="compound-result-graphic">' +
          (svg || '<span class="compound-result-fallback">' + G.escapeHtml(item.smiles) + '</span>') +
        '</div>' +
        '<div class="compound-result-body">' +
          '<strong class="compound-result-name">' + G.escapeHtml(title) + '</strong>' +
          (subParts.length ? '<small class="compound-result-sub">' + G.escapeHtml(subParts.join(" · ")) + '</small>' : '') +
          '<code class="compound-result-smiles" title="' + G.escapeHtml(item.smiles) + '">' + G.escapeHtml(item.smiles) + '</code>' +
          '<div class="compound-result-footer">' +
            '<span class="compound-result-source">' + G.escapeHtml(item.source || "") +
              (item.cid ? " · CID " + G.escapeHtml(String(item.cid)) : "") + '</span>' +
            '<button type="button" class="button small primary compound-result-load" data-index="' + index + '">载入</button>' +
          '</div>' +
        '</div>';
      card.addEventListener("click", function (event) {
        if (event.target && event.target.closest && event.target.closest("button")) return;
        loadSearchResult(item);
      });
      const loadButton = card.querySelector(".compound-result-load");
      if (loadButton) {
        loadButton.addEventListener("click", function (event) {
          event.stopPropagation();
          loadSearchResult(item);
        });
      }
      grid.appendChild(card);
    });
    container.appendChild(grid);
    container.hidden = false;
    status.textContent = response.message || ("找到 " + results.length + " 个结果，点击卡片载入结构");
    status.className = "status-text success";
  }

  async function loadSearchResult(item) {
    if (!item || !item.smiles) return;
    const smiles = item.smiles;
    const label = item.chineseName || item.iupacName || item.formula || smiles;
    /* 导入校验：结构合法性（无机物 / 自由基 / 离子 / 金属 / 不含碳会被拒绝） */
    const check = G.checkImportRequirements(smiles);
    if (!check.ok) {
      const reason = check.reason || "无法载入该结构";
      G.toast("无法载入：" + reason, "error");
      setStatus("导入被拒绝：" + reason, "error");
      return;
    }
    if (editorMode === "ocl" && oclEditor) {
      oclEditor.setSmiles(smiles);
      setStatus("已载入搜索结果：" + label);
      $("analysisStatus").textContent = "已载入结构，正在分析…";
      $("analysisStatus").className = "status-text pending";
      await analyze();
    } else {
      const converted = graphFromSmiles(smiles);
      if (converted) {
        graph = converted;
        selectedNodeId = null;
        connectFrom = null;
        connecting = false;
        $("connectMode").classList.remove("active");
        invalidateAnalysis();
        renderGraph();
        renderTools();
        setStatus("已载入搜索结果：" + label);
        $("analysisStatus").textContent = "已载入结构，正在分析…";
        $("analysisStatus").className = "status-text pending";
        await analyze();
      } else if (oclEditor) {
        editorMode = "ocl";
        $("blockEditorPanel").hidden = true;
        $("oclEditorPanel").hidden = false;
        $("editorHeading").textContent = "OpenChemLib 分子编辑器";
        $("toggleEditor").textContent = "切换到积木编辑器";
        oclEditor.setSmiles(smiles);
        setStatus("该结构无法用积木表示，已切换到 OpenChemLib 编辑器并载入：" + label);
        $("analysisStatus").textContent = "已载入结构，正在分析…";
        $("analysisStatus").className = "status-text pending";
        await analyze();
      } else {
        G.toast("当前环境不支持 OpenChemLib 编辑器，无法载入该结构", "error");
        return;
      }
    }
    const workspace = document.querySelector(".assembly-workspace");
    if (workspace && workspace.scrollIntoView) {
      try { workspace.scrollIntoView({ behavior: "smooth", block: "start" }); } catch (_) { }
    }
  }

  async function runCompoundSearch(event) {
    if (event && event.preventDefault) event.preventDefault();
    const query = $("compoundSearchInput").value.trim();
    const status = $("compoundSearchStatus");
    const button = $("compoundSearchButton");
    if (!query) {
      status.textContent = "请输入 SMILES、IUPAC 名、系统名或分子式";
      status.className = "status-text error";
      return;
    }
    const seq = ++searchSeq;
    button.disabled = true;
    status.textContent = "搜索中…（分子式同分异构体可能需要几秒）";
    status.className = "status-text pending";
    $("compoundSearchResults").hidden = true;
    try {
      const response = await G.searchCompounds(query);
      if (seq !== searchSeq) return;
      renderSearchResults(response);
    } catch (error) {
      if (seq !== searchSeq) return;
      status.textContent = "搜索失败：" + (error && error.message || error);
      status.className = "status-text error";
      $("compoundSearchResults").hidden = true;
    } finally {
      if (seq === searchSeq) button.disabled = false;
    }
  }

  if (!window.OCL || !window.OCL.StructureEditor) {
    $("oclEditorPanel").hidden = true;
    editorMode = "blocks";
    $("blockEditorPanel").hidden = false;
    $("editorHeading").textContent = "积木式分子编辑器";
    $("toggleEditor").disabled = true;
    setStatus("OpenChemLib 分子编辑器 API 未加载", "error");
  } else {
    try {
      // OpenChemLib 8.9 (GWT) 在小数 devicePixelRatio（如 1.25）下，
      // 工具栏 canvas 的绘图缓冲与鼠标热区坐标换算不一致，会导致
      // "鼠标明显不在按钮上，却触发了那个按钮"的错位。
      // 创建编辑器期间临时将 DPR 锁为 1，使 canvas 缓冲与 CSS 尺寸 1:1，
      // 从而让绘制位置与点击热区对齐；结束后恢复原值。
      const dprDescriptor = Object.getOwnPropertyDescriptor(window, "devicePixelRatio");
      let dprLocked = false;
      try {
        if (!dprDescriptor || dprDescriptor.configurable) {
          Object.defineProperty(window, "devicePixelRatio", {
            configurable: true,
            get: function () { return 1; }
          });
          dprLocked = true;
        }
      } catch (_) { /* 宿主禁止覆盖时降级为原始创建流程 */ }
      try {
        oclEditor = window.OCL.StructureEditor.createEditor("oclEditorHost");
      } finally {
        if (dprLocked) {
          try {
            if (dprDescriptor) Object.defineProperty(window, "devicePixelRatio", dprDescriptor);
            else delete window.devicePixelRatio;
          } catch (_) { }
        }
      }
      oclEditor.setSmiles("");
      oclEditor.setChangeListenerCallback(function () {
        if (editorMode !== "ocl") return;
        invalidateAnalysis();
        const currentSmiles = oclEditor.getSmiles();
        setStatus(currentSmiles ? "OpenChemLib 结构已更新" : "请在编辑器中绘制或粘贴结构");
      });
    } catch (error) {
      $("oclEditorPanel").hidden = true;
      editorMode = "blocks";
      $("blockEditorPanel").hidden = false;
      $("editorHeading").textContent = "积木式分子编辑器";
      $("toggleEditor").disabled = true;
      setStatus("OpenChemLib 编辑器启动失败：" + error.message, "error");
      G.toast("OpenChemLib 编辑器启动失败：" + error.message, "error");
    }
  }

  const restoredMessage = restoreDraft();
  renderTools();
  renderGraph();
  renderCurrency();
  showMode();
  if (restoredMessage) setStatus(restoredMessage);
  $("assemblyCanvas").addEventListener("dragover", function (event) { event.preventDefault(); });
  $("assemblyCanvas").addEventListener("drop", function (event) {
    event.preventDefault();
    try {
      const block = JSON.parse(event.dataTransfer.getData("application/x-chemgame-block"));
      const point = blockCoordinates(event);
      addBlock(block.type, block.id, point.x, point.y);
    } catch (error) { G.toast("无法读取积木：" + error.message, "error"); }
  });
  window.addEventListener("pointermove", function (event) {
    if (!dragging || event.pointerId !== dragging.pointerId) return;
    const point = blockCoordinates(event);
    dragging.moved = true;
    dragging.node.x = Math.max(30, Math.min(width - 30, point.x));
    dragging.node.y = Math.max(30, Math.min(height - 30, point.y));
    renderGraph();
  });
  window.addEventListener("pointerup", function (event) {
    if (!dragging || event.pointerId !== dragging.pointerId) return;
    const moved = dragging.moved;
    dragging = null;
    if (moved) invalidateAnalysis();
    renderGraph();
  });
  $("connectMode").addEventListener("click", function () {
    connecting = !connecting;
    connectFrom = null;
    $("connectMode").classList.toggle("active", connecting);
    setStatus(connecting ? "选择第一个连接点" : "连接工具已关闭");
  });
  $("deleteSelected").addEventListener("click", deleteSelected);
  $("duplicateSelected").addEventListener("click", duplicateSelected);
  $("toggleEditor").addEventListener("click", toggleEditorMode);
  $("clearCanvas").addEventListener("click", function () {
    if (editorMode === "ocl" && oclEditor) {
      oclEditor.setSmiles("");
      invalidateAnalysis();
      setStatus("OpenChemLib 编辑器已清空");
    } else {
      clearCanvas(false);
    }
  });
  $("resetCanvas").addEventListener("click", function () {
    clearCanvas(true);
    if (oclEditor) oclEditor.setSmiles("");
    editorMode = "ocl";
    $("oclEditorPanel").hidden = false;
    $("blockEditorPanel").hidden = true;
    $("editorHeading").textContent = "OpenChemLib 分子编辑器";
    $("toggleEditor").textContent = "切换到积木编辑器";
  });
  $("analyzeGraph").addEventListener("click", analyze);
  $("retryAnalysis").addEventListener("click", analyze);
  $("saveMolecule").addEventListener("click", save);
  $("compoundSearchForm").addEventListener("submit", runCompoundSearch);
  $("compoundSearchClear").addEventListener("click", function () {
    searchSeq++;
    $("compoundSearchInput").value = "";
    $("compoundSearchResults").innerHTML = "";
    $("compoundSearchResults").hidden = true;
    $("compoundSearchStatus").textContent = "支持 SMILES（如 CCO）、英文 IUPAC 名（如 cyclohexanol）、中文系统名（如 2-甲基丙酸、环己醇）或分子式（如 C4H10O，返回最多 30 个常见同分异构体）。";
    $("compoundSearchStatus").className = "status-text";
    $("compoundSearchButton").disabled = false;
    $("compoundSearchInput").focus();
  });
  $("modeButton").addEventListener("click", function () {
    const modes = ["skeletal", "condensed", "formula"];
    G.MoleculeDisplay.setMode(modes[(modes.indexOf(G.MoleculeDisplay.getMode()) + 1) % modes.length]);
  });
  G.MoleculeDisplay.onModeChange(function () {
    showMode();
    if (analyzedMolecule) G.renderPropertyPanel(analyzedMolecule, $("previewContent"));
  });
  window.addEventListener("keydown", function (event) {
    if (editorMode === "blocks" && (event.key === "Delete" || event.key === "Backspace") && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) deleteSelected();
    if (editorMode === "blocks" && event.key === "Escape" && connecting) {
      connecting = false; connectFrom = null; $("connectMode").classList.remove("active"); renderGraph();
    }
  });
  window.addEventListener("chemgame:updated", function () { showMode(); renderTools(); renderCurrency(); });
}());