(function () {
  "use strict";
  const G = window.ChemGame;
  const $ = function (id) { return document.getElementById(id); };
  const modeNames = { skeletal: "键线式", condensed: "结构简式", formula: "分子式" };
  let graph = { nodes: [], edges: [] }, analyzedMolecule = null;
  let nextId = 1;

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
  function showMode() { $("modeButton").textContent = modeNames[G.MoleculeDisplay.getMode()]; }
  function newId(prefix) { return prefix + "-" + nextId++; }
  function invalidateAnalysis() {
    analyzedMolecule = null;
    $("saveBuild").disabled = true;
    $("copyBuild").disabled = true;
    $("retryBuild").hidden = true;
    $("buildPreview").innerHTML = '<p class="muted">结构已更改，请重新分析。</p>';
    $("buildAnalysisStatus").textContent = "尚未分析";
    renderLocalSummary();
  }
  function setStatus(message, kind) {
    $("buildStatus").textContent = message;
    $("buildStatus").className = "status-text" + (kind ? " " + kind : "");
  }
  function carbonNodes() {
    return graph.nodes.filter(function (node) { return node.type === "atom" && node.symbol === "C"; })
      .sort(function (a, b) { return a.chainIndex - b.chainIndex; });
  }
  function groupName(id) {
    const template = G.GROUP_TEMPLATES.find(function (item) { return item.id === id; });
    return template ? template.name : id;
  }
  function label(node) {
    return node.type === "group" ? groupName(node.groupId) : node.symbol;
  }
  function buildChain() {
    const count = Number($("carbonCount").value);
    if (!Number.isInteger(count) || count < 1 || count > 12) {
      G.toast("碳链长度必须为 1 到 12", "error");
      return;
    }
    graph = { nodes: [], edges: [] };
    for (let i = 0; i < count; i++) {
      graph.nodes.push({
        id: newId("carbon"), type: "atom", symbol: "C",
        x: count === 1 ? 500 : 75 + i * (850 / (count - 1)), y: 250,
        bondsUsed: 0, chainIndex: i
      });
      if (i > 0) graph.edges.push({
        id: newId("bond"), from: graph.nodes[i - 1].id, to: graph.nodes[i].id, type: "single"
      });
    }
    invalidateAnalysis();
    refreshSelectors();
    renderGraph();
  }
  function refreshSelectors() {
    const carbons = carbonNodes();
    $("substitutionPosition").innerHTML = carbons.map(function (node, index) {
      return '<option value="' + G.escapeHtml(node.id) + '">C' + (index + 1) + '</option>';
    }).join("");

    const groups = G.GROUP_TEMPLATES.map(function (template) {
      const owned = G.isGroupOwned(template.id);
      const limit = getGroupLimit(template.id);
      const used = getUsedGroupCount(template.id);
      const available = owned && (limit === Infinity || used < limit);
      let suffix = "";
      if (!owned) suffix = " · 未解锁";
      else if (limit === Infinity) suffix = " · ∞";
      else if (used >= limit) suffix = " · 库存已用完";
      else suffix = " · 剩余 " + (limit - used);
      return '<option value="' + G.escapeHtml(template.id) + '" ' + (available ? "" : "disabled") + '>' +
        G.escapeHtml(template.name) + suffix + '</option>';
    });
    $("substitutionGroup").innerHTML = groups.join("");
    const firstAvailable = G.GROUP_TEMPLATES.find(function (template) {
      const owned = G.isGroupOwned(template.id);
      const limit = getGroupLimit(template.id);
      return owned && (limit === Infinity || getUsedGroupCount(template.id) < limit);
    });
    if (firstAvailable) $("substitutionGroup").value = firstAvailable.id;
    refreshEtherBonds();
  }
  function refreshEtherBonds() {
    const carbons = new Map(carbonNodes().map(function (node) { return [node.id, node]; }));
    const options = graph.edges.filter(function (edge) {
      return edge.type === "single" && carbons.has(edge.from) && carbons.has(edge.to);
    }).map(function (edge) {
      const from = carbons.get(edge.from), to = carbons.get(edge.to);
      const low = Math.min(from.chainIndex, to.chainIndex) + 1;
      return '<option value="' + G.escapeHtml(edge.id) + '">C' + low + '—C' + (low + 1) + '</option>';
    });
    $("etherBond").innerHTML = options.join("");
    const etherOwned = G.isGroupOwned("ether");
    const etherLimit = getGroupLimit("ether");
    const etherUsed = getUsedGroupCount("ether");
    const etherAvailable = etherOwned && (etherLimit === Infinity || etherUsed < etherLimit);
    $("insertEther").disabled = !options.length || !etherAvailable;
  }
  function renderGraph() {
    const edges = $("buildEdges"), nodes = $("buildNodes");
    edges.innerHTML = "";
    nodes.innerHTML = "";
    graph.edges.forEach(function (edge) {
      const from = graph.nodes.find(function (node) { return node.id === edge.from; });
      const to = graph.nodes.find(function (node) { return node.id === edge.to; });
      if (!from || !to) return;
      const line = document.createElementNS("http://www.w3.org/2000/svg", "line");
      line.setAttribute("x1", from.x); line.setAttribute("y1", from.y);
      line.setAttribute("x2", to.x); line.setAttribute("y2", to.y);
      line.setAttribute("class", "assembly-bond bond-" + edge.type);
      edges.appendChild(line);
    });
    const groupOffsets = {};
    graph.nodes.forEach(function (node) {
      if (node.type === "group" && node.groupId !== "ether") {
        const anchor = graph.edges.find(function (edge) { return edge.from === node.id || edge.to === node.id; });
        const carbonId = anchor && (anchor.from === node.id ? anchor.to : anchor.from);
        const carbon = graph.nodes.find(function (item) { return item.id === carbonId; });
        const offset = groupOffsets[carbonId] || 0;
        groupOffsets[carbonId] = offset + 1;
        node.x = carbon ? carbon.x : node.x;
        node.y = carbon ? Math.max(50, carbon.y - 90 - offset * 54) : node.y;
      }
      const element = document.createElement("div");
      element.className = "build-node " + (node.type === "group" ? "group-node" : "atom-node");
      element.style.left = (node.x / 1000 * 100) + "%";
      element.style.top = (node.y / 500 * 100) + "%";
      element.innerHTML = '<strong>' + G.escapeHtml(label(node)) + '</strong>';
      nodes.appendChild(element);
    });
    $("buildCanvasHint").hidden = graph.nodes.length > 0;
    $("buildGraphSummary").textContent = graph.nodes.length + " 个原子/积木 · " + graph.edges.length + " 条键";
    if (!graph.nodes.length) setStatus("先生成碳链骨架");
    else {
      const result = G.validateGraph(graph);
      setStatus(result.valid ? "结构有效" : result.error, result.valid ? "" : "error");
    }
    renderLocalSummary();
    refreshSelectors();
  }
  function renderLocalSummary() {
    if (!graph.nodes.length) {
      $("buildLocalSummary").innerHTML = '<p class="muted">结构生成后显示本地化学式与摩尔质量。</p>';
      return;
    }
    try {
      const formula = G.graphToFormula(graph), mass = G.calcMolarMass(formula);
      $("buildLocalSummary").innerHTML = '<p><strong>' + G.escapeHtml(formula) + '</strong></p><p class="muted">' +
        Number(mass).toFixed(2) + ' g/mol · 本地价键校验通过</p>';
    } catch (error) {
      $("buildLocalSummary").innerHTML = '<p class="warning-text">' + G.escapeHtml(error.message) + '</p>';
    }
  }
  function addSubstitution() {
    const carbonId = $("substitutionPosition").value, groupId = $("substitutionGroup").value;
    if (!carbonId || !groupId) { G.toast("请先生成碳链并选择已拥有的官能团", "error"); return; }
    if (!G.isGroupOwned(groupId)) { G.toast("尚未拥有该官能团积木，请先前往商店购买", "error"); return; }
    if (getUsedGroupCount(groupId) >= getGroupLimit(groupId)) {
      G.toast("该官能团固定库存已用完，不能继续添加", "error");
      return;
    }
    const carbon = graph.nodes.find(function (node) { return node.id === carbonId; });
    const template = G.GROUP_TEMPLATES.find(function (item) { return item.id === groupId; });
    if (!carbon || !template) { G.toast("所选结构不存在", "error"); return; }
    const groupNode = {
      id: newId("group"), type: "group", groupId: groupId, symbol: template.formulaContribution,
      x: carbon.x, y: carbon.y - 90, bondsUsed: 0
    };
    graph.nodes.push(groupNode);
    graph.edges.push({ id: newId("bond"), from: carbon.id, to: groupNode.id, type: "single" });
    const result = G.validateGraph(graph);
    if (!result.valid) {
      graph.nodes.pop();
      graph.edges.pop();
      G.toast(result.error, "error");
      return;
    }
    invalidateAnalysis();
    renderGraph();
  }
  function insertEther() {
    if (!G.isGroupOwned("ether")) { G.toast("尚未拥有醚键官能团，请先到商店购买", "error"); return; }
    if (getUsedGroupCount("ether") >= getGroupLimit("ether")) {
      G.toast("醚键固定库存已用完，不能继续插入", "error");
      return;
    }
    const edgeId = $("etherBond").value;
    const index = graph.edges.findIndex(function (edge) { return edge.id === edgeId; });
    if (index < 0) { G.toast("请选择可插入的碳碳单键", "error"); return; }
    const old = graph.edges[index], from = graph.nodes.find(function (node) { return node.id === old.from; });
    const to = graph.nodes.find(function (node) { return node.id === old.to; });
    if (old.type !== "single" || !from || !to || from.symbol !== "C" || to.symbol !== "C") {
      G.toast("醚氧只能插入碳碳单键之间", "error");
      return;
    }
    const template = G.GROUP_TEMPLATES.find(function (item) { return item.id === "ether"; });
    const oxygenGroup = {
      id: newId("group"), type: "group", groupId: "ether",
      symbol: template ? template.formulaContribution : "O",
      x: (from.x + to.x) / 2, y: Math.max(50, Math.min(from.y, to.y) - 70), bondsUsed: 0
    };
    graph.edges.splice(index, 1,
      { id: newId("bond"), from: from.id, to: oxygenGroup.id, type: "single" },
      { id: newId("bond"), from: oxygenGroup.id, to: to.id, type: "single" });
    graph.nodes.push(oxygenGroup);
    const result = G.validateGraph(graph);
    if (!result.valid) {
      graph.edges.splice(index, 2, old);
      graph.nodes.pop();
      G.toast(result.error, "error");
      return;
    }
    invalidateAnalysis();
    renderGraph();
  }
  async function analyze() {
    analyzedMolecule = null;
    $("saveBuild").disabled = true;
    $("copyBuild").disabled = true;
    $("retryBuild").hidden = true;
    $("analyzeBuild").disabled = true;
    $("buildAnalysisStatus").textContent = "性质分析中…";
    $("buildAnalysisStatus").className = "status-text pending";
    try {
      const validation = G.validateGraph(graph);
      if (!validation.valid) throw new Error(validation.error);
      const formula = G.graphToFormula(graph), mass = G.calcMolarMass(formula);
      if (!G.isOrganicFormula(formula)) throw new Error("结构必须是有机物");
      if (mass === null || mass > 1000) throw new Error("相对分子质量必须不超过 1000");
      const fragments = Array.from(new Set(graph.nodes.filter(function (node) {
        return node.type === "group";
      }).map(function (node) { return node.groupId; })));
      const candidate = {
        id: "build-preview", systematicName: "", formula: formula, molarMass: mass,
        smiles: G.graphToSmiles(graph), condensedFormula: formula, skeletalSvg: "",
        displayModeFallback: "condensed", graph: G.deepClone(graph), buildMethod: "assemble",
        isomerGroupId: "isomer-" + formula, isOrganic: true, fragments: fragments,
        functionalGroups: [], properties: {}, favorite: false, createdAt: Date.now(), sourceStage: 0
      };
      analyzedMolecule = await G.inferMolecule(candidate, fragments);
      const moleculeCheck = G.validateMolecule(analyzedMolecule);
      if (!moleculeCheck.valid) throw new Error(moleculeCheck.error);
      if (!G.validateUniqueName(G.StorageAdapter.getActiveSlot(), analyzedMolecule.systematicName)) {
        throw new Error("分子库中已存在同名分子");
      }
      $("buildAnalysisStatus").textContent = "分析完成，可保存";
      $("buildAnalysisStatus").className = "status-text success";
      G.renderPropertyPanel(analyzedMolecule, $("buildPreview"));
      $("saveBuild").disabled = false;
      $("copyBuild").disabled = false;
    } catch (error) {
      $("buildAnalysisStatus").textContent = "分析失败：" + error.message;
      $("buildAnalysisStatus").className = "status-text error";
      $("retryBuild").hidden = false;
      $("buildPreview").innerHTML = '<p class="warning-text">' + G.escapeHtml(error.message) + '</p>';
    } finally { $("analyzeBuild").disabled = false; }
  }
  function save(copy) {
    if (!analyzedMolecule) return;
    try {
      let molecule = analyzedMolecule;
      if (copy) {
        const slot = G.StorageAdapter.getActiveSlot();
        let name = molecule.systematicName + "（副本）", suffix = 2;
        while (!G.validateUniqueName(slot, name)) name = molecule.systematicName + "（副本 " + suffix++ + "）";
        molecule = Object.assign({}, G.deepClone(molecule), { systematicName: name });
      }
      G.saveMolecule(molecule);
      G.restoreFixedInventory();
      G.toast(copy ? "结构副本已保存" : "分子已保存，固定库存已恢复");
      $("buildAnalysisStatus").textContent = copy ? "副本已保存" : "分子已保存";
      $("buildAnalysisStatus").className = "status-text success";
      renderGraph();
    } catch (error) { G.toast(error.message, "error"); }
  }

  for (let count = 1; count <= 12; count++) {
    const option = document.createElement("option");
    option.value = String(count);
    option.textContent = count + " 个碳";
    if (count === 3) option.selected = true;
    $("carbonCount").appendChild(option);
  }
  showMode();
  refreshSelectors();
  renderGraph();
  $("createChain").addEventListener("click", buildChain);
  $("addSubstitution").addEventListener("click", addSubstitution);
  $("insertEther").addEventListener("click", insertEther);
  $("analyzeBuild").addEventListener("click", analyze);
  $("retryBuild").addEventListener("click", analyze);
  $("saveBuild").addEventListener("click", function () { save(false); });
  $("copyBuild").addEventListener("click", function () { save(true); });
  $("clearBuild").addEventListener("click", function () {
    graph = { nodes: [], edges: [] };
    invalidateAnalysis(); refreshSelectors(); renderGraph();
  });
  $("resetBuild").addEventListener("click", function () {
    graph = { nodes: [], edges: [] };
    $("carbonCount").value = "3";
    invalidateAnalysis(); refreshSelectors(); renderGraph();
  });
  $("modeButton").addEventListener("click", function () {
    const modes = ["skeletal", "condensed", "formula"];
    G.MoleculeDisplay.setMode(modes[(modes.indexOf(G.MoleculeDisplay.getMode()) + 1) % modes.length]);
  });
  G.MoleculeDisplay.onModeChange(function () {
    showMode();
    if (analyzedMolecule) G.renderPropertyPanel(analyzedMolecule, $("buildPreview"));
  });
  window.addEventListener("chemgame:updated", function () { refreshSelectors(); renderGraph(); });
}());