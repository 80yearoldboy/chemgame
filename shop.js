(function () {
  "use strict";
  const G = window.ChemGame;
  const Importers = G.DataImporters;
  const $ = function (id) { return document.getElementById(id); };
  const modeNames = { skeletal: "键线式", condensed: "结构简式", formula: "分子式" };
  const sourceNames = { builtin: "内置", smarts: "SMARTS", rdkit: "RDKit", zenodo: "Zenodo", radlogk: "RadLogk", nist: "NIST" };

  function currentSlot() { return G.StorageAdapter.getActiveSlot(); }
  function refresh() {
    const slot = currentSlot();
    $("shopCurrency").textContent = slot.currency;
    $("capacity").textContent = slot.molecules.length + "/" + slot.maxMoleculeSlots;
    $("expandSlots").textContent = slot.maxMoleculeSlots >= 30 ? "已达上限" : "扩容 · " + (100 + (slot.maxMoleculeSlots - 3) * 25) + " ◈";
    $("expandSlots").disabled = slot.maxMoleculeSlots >= 30;
    $("modeButton").textContent = modeNames[G.MoleculeDisplay.getMode()];
    renderFragments(slot);
    renderAmmo(slot);
    renderLoadout(slot);
    renderTools(slot);
    renderToolLoadout(slot);
    renderInventory(slot);
    renderDataSources();
  }
  function renderFragments(slot) {
    const items = G.getFragments().concat(G.getFunctionalGroups().filter(function (group) {
      return group.source !== "builtin" && group.onSale &&
        !G.getFragments().some(function (fragment) { return fragment.id === group.id; });
    }));
    const maxCopies = G.MAX_GROUP_COPIES || 6;
    $("fragmentShop").innerHTML = items.map(function (fragment) {
      const count = Number(slot.fixedInventory.groups[fragment.id]) || 0;
      const usable = G.GROUP_TEMPLATES.some(function (template) { return template.id === fragment.id; });
      const isFree = (G.FREE_ATOM_GROUPS || []).indexOf(fragment.id) !== -1;
      const price = Number(fragment.price) || 0;
      const canBuy = usable && !isFree && count < maxCopies && slot.currency >= price;

      let statusText = "";
      if (isFree) statusText = "免费 · 无限";
      else if (count > 0) statusText = "固定库存 ×" + count + "/" + maxCopies;
      else statusText = "未拥有";

      let buttonText = "购买";
      if (!usable) buttonText = "模板待审核";
      else if (isFree) buttonText = "免费无限";
      else if (count >= maxCopies) buttonText = "已达上限 ×" + maxCopies;
      else if (count > 0) buttonText = "追加库存 +1 · " + price + " ◈";
      else buttonText = "购买 · " + price + " ◈";

      return '<article class="shop-card"><div class="shop-card-head"><span class="item-icon">✣</span><span class="price">' + price + ' ◈</span></div>' +
        '<h3>' + G.escapeHtml(fragment.name) + '</h3><p class="formula-line">' + G.escapeHtml(fragment.formulaContribution) + ' · ' + G.escapeHtml(fragment.category) + '</p>' +
        '<small class="source-badge">' + (sourceNames[fragment.source || "builtin"] || "外部导入") + '</small>' +
        '<small class="muted">' + statusText + '</small>' +
        '<button class="button full-width" data-buy-fragment="' + G.escapeHtml(fragment.id) + '"' +
        (canBuy ? "" : " disabled") + '>' + buttonText + '</button></article>';
    }).join("");
  }
  function renderAmmo(slot) {
    $("ammoShop").innerHTML = G.getAmmunition().map(function (ammo) {
      const effect = ammo.effectId && G.RADICAL_EFFECTS.find(function (item) { return item.id === ammo.effectId; });
      return '<article class="shop-card ammo-card"><div class="shop-card-head"><span class="item-icon ammo-' + ammo.type + '">●</span><span class="price">' + ammo.price + ' ◈</span></div>' +
        '<h3>' + G.escapeHtml(ammo.name) + '</h3><p class="formula-line">' + G.escapeHtml(ammo.formula) + ' · ' + typeName(ammo.type) + '</p>' +
        (ammo.type === "radical" ? '<small class="source-badge">' + G.escapeHtml(ammo.sourceName || "内置") + '</small>' : "") +
        (effect ? '<p class="effect-note">' + G.escapeHtml(effect.description) + '</p>' : '<p class="muted">命中后请求 AI 判定反应可行性。</p>') +
        '<small class="muted">拥有 ' + (slot.ammoInventory[ammo.id] || 0) + ' 份</small>' +
        '<button class="button full-width" data-buy-ammo="' + G.escapeHtml(ammo.id) + '">购买</button></article>';
    }).join("");
  }
  function typeName(type) {
    return { acid: "强酸", base: "强碱", oxidizer: "氧化剂", reducer: "还原剂",
      radical: "自由基子弹", active_gas: "活泼气体域", catalyst: "催化剂", neutral: "试剂" }[type] || type;
  }
  function renderLoadout(slot) {
    const catalog = G.getAmmunition();
    $("ammoSlots").innerHTML = slot.ammoSlots.map(function (id, index) {
      const ammo = catalog.find(function (item) { return item.id === id; });
      const options = catalog.filter(function (item) { return (slot.ammoInventory[item.id] || 0) > 0; })
        .map(function (item) {
          return '<option value="' + G.escapeHtml(item.id) + '" ' + (id === item.id ? "selected" : "") + '>' +
            G.escapeHtml(item.name) + " · " + G.escapeHtml(item.formula) + "</option>";
        }).join("");
      return '<div class="loadout-slot"><span class="keycap">' + (index + 1) + '</span><div><strong>' +
        (ammo ? G.escapeHtml(ammo.name) : "空弹槽") + '</strong><small>' +
        (ammo ? G.escapeHtml(ammo.formula) + (ammo.type === "radical" ? " · " + G.escapeHtml(ammo.sourceName || "内置") : "") : "购买弹药后装备") +
        '</small></div><select data-slot="' + index + '" aria-label="弹槽 ' + (index + 1) + '"><option value="">空</option>' +
        options + '</select></div>';
    }).join("");
  }
  function renderInventory(slot) {
    const fragments = G.getFunctionalGroups().filter(function (item) { return G.isGroupOwned(item.id); })
      .map(function (item) {
        const count = Number(slot.fixedInventory.groups[item.id]) || 0;
        const isFree = (G.FREE_ATOM_GROUPS || []).indexOf(item.id) !== -1;
        return '<div><span>' + G.escapeHtml(item.name) + '</span><b>' +
          (isFree ? "免费 ∞" : "×" + count) + '</b></div>';
      }).join("");
    const ammo = G.getAmmunition().filter(function (item) { return (slot.ammoInventory[item.id] || 0) > 0; })
      .map(function (item) { return '<div><span>' + G.escapeHtml(item.name) + '</span><b>×' + slot.ammoInventory[item.id] + '</b></div>'; }).join("");
    const tools = G.getTools().filter(function (item) { return G.isToolOwned(item.id); })
      .map(function (item) { return '<div><span>' + G.escapeHtml(item.name) + '</span><b>已解锁</b></div>'; }).join("");
    $("inventory").innerHTML = (fragments || ammo || tools) ? fragments + tools + ammo : '<p class="muted">背包还是空的，去商店补充库存吧。</p>';
  }
  function renderTools(slot) {
    $("toolShop").innerHTML = G.getTools().filter(function (tool) { return tool.price > 0; }).map(function (tool) {
      const owned = G.isToolOwned(tool.id);
      return '<article class="shop-card"><div class="shop-card-head"><span class="item-icon">⚗</span><span class="price">' + tool.price + ' ◈</span></div>' +
        '<h3>' + G.escapeHtml(tool.name) + '</h3><p class="formula-line">' +
        (tool.type === "temperature" ? "温度 " + (tool.delta > 0 ? "+" : "") + tool.delta + "°C" : "保护气 " + G.escapeHtml(tool.gas)) +
        ' · 冷却 ' + Math.round(tool.cooldown / 1000) + ' 秒</p><small class="muted">' + (owned ? "已解锁 · 限购一次" : "未拥有 · 限购一次") +
        '</small><button class="button full-width" data-buy-tool="' + G.escapeHtml(tool.id) + '"' +
        (owned ? " disabled" : "") + '>' + (owned ? "已解锁" : "购买 · " + tool.price + ' ◈') + '</button></article>';
    }).join("");
  }
  function renderToolLoadout(slot) {
    const tools = G.getTools();
    $("toolSlots").innerHTML = slot.toolSlots.map(function (id, index) {
      const tool = tools.find(function (item) { return item.id === id; });
      const options = tools.filter(function (item) { return G.isToolOwned(item.id); })
        .map(function (item) {
          return '<option value="' + G.escapeHtml(item.id) + '" ' + (id === item.id ? "selected" : "") + '>' +
            G.escapeHtml(item.name) + "</option>";
        }).join("");
      return '<div class="loadout-slot"><span class="keycap">' + ["Q", "E", "R", "F"][index] + '</span><div><strong>' +
        (tool ? G.escapeHtml(tool.name) : "空工具槽") + '</strong><small>' +
        (tool ? (tool.type === "temperature" ? (tool.delta > 0 ? "+" : "") + tool.delta + "°C" : "保护气 " + G.escapeHtml(tool.gas)) : "装备工具") +
        '</small></div><select data-tool-slot="' + index + '" aria-label="工具槽 ' + (index + 1) + '"><option value="">空</option>' +
        options + '</select></div>';
    }).join("");
  }
  function renderDataSources() {
    /* data/importers.js 缺失或未定义时降级展示，避免整个商店面板报错 */
    if (!Importers || typeof Importers.sourcesStatus !== "function") {
      $("dataSourceCount").textContent = "外部数据模块未加载";
      $("dataSourceStatus").innerHTML = '<div class="muted">外部数据导入模块（data/importers.js）未加载，仅提供内置官能团与自由基。</div>';
      $("externalListings").innerHTML = '<p class="muted">外部数据导入不可用。</p>';
      return;
    }
    const status = Importers.sourcesStatus();
    $("dataSourceCount").textContent = "官能团 " + status.functionalGroupCount + " · 自由基 " + status.radicalCount;
    $("dataSourceStatus").innerHTML = '<div>内置数据：官能团 ' + (status.functionalGroupCount - status.externalGroupCount) + ' 项，自由基 ' +
      (status.radicalCount - status.externalRadicalCount) + ' 项</div><div>缓存扩展：官能团 ' + status.externalGroupCount + ' 项，自由基 ' +
      status.externalRadicalCount + ' 项</div><div>上次导入：' + (status.lastImport ? new Date(status.lastImport).toLocaleString() : "尚无导入") +
      '</div><div>代理：' + (status.apiBaseURL ? "已配置" : "未配置（仅接受本地粘贴数据）") + '</div>';
    const entries = Importers.getFunctionalGroups().filter(function (item) { return item.source !== "builtin"; })
      .map(function (item) { return { kind: "group", item: item }; })
      .concat(Importers.getRadicals().filter(function (item) { return item.source !== "builtin"; })
        .map(function (item) { return { kind: "radical", item: item }; }));
    $("externalListings").innerHTML = entries.length ? entries.map(function (entry) {
      const item = entry.item;
      return '<div class="external-listing"><div><strong>' + G.escapeHtml(item.name) + '</strong><small>' +
        G.escapeHtml(entry.kind === "group" ? item.smarts : item.formula) + ' · ' + (sourceNames[item.source] || "外部导入") +
        ' · ' + G.escapeHtml(item.rarity || "common") + ' · ' + (item.price || 25) + ' ◈</small></div><button class="button small ' +
        (item.onSale ? "primary" : "") + '" data-list-kind="' + entry.kind + '" data-list-id="' + G.escapeHtml(item.id) +
        '" data-listed="' + Boolean(item.onSale) + '">' + (item.onSale ? "已上架 · 撤下" : "确认上架") + '</button></div>';
    }).join("") : '<p class="muted">还没有导入的外部条目。导入结果不会自动出现在商店。</p>';
  }
  function buyFragment(id) {
    const item = G.getFragments().find(function (fragment) { return fragment.id === id; });
    if (!item) throw new Error("找不到该碎片商品");
    G.purchaseGroup(id);
    const slot = currentSlot();
    const count = Number(slot.fixedInventory.groups[id]) || 0;
    G.toast("已购买 " + item.name + "，固定库存 ×" + count);
  }
  function buyTool(id) {
    const tool = G.getTools().find(function (item) { return item.id === id; });
    if (!tool) throw new Error("找不到该工具商品");
    G.purchaseTool(id);
    G.toast("已购买 " + tool.name);
  }
  function buyAmmo(id) {
    const ammo = G.getAmmunition().find(function (item) { return item.id === id; });
    if (!ammo) throw new Error("找不到该弹药商品");
    G.StorageAdapter.updateSlot(null, function (slot) {
      if (slot.currency < ammo.price) throw new Error("货币不足");
      slot.currency -= ammo.price;
      slot.ammoInventory[id] = (slot.ammoInventory[id] || 0) + 1;
      if (ammo.source && ammo.source !== "builtin") {
        slot.externalDataUnlocked = slot.externalDataUnlocked || { groups: {}, radicals: {} };
        slot.externalDataUnlocked.radicals = slot.externalDataUnlocked.radicals || {};
        slot.externalDataUnlocked.radicals[id] = {
          id: id, name: ammo.name, nameEn: ammo.name, formula: ammo.formula, smiles: "",
          effectId: ammo.effectId, description: ammo.description, price: ammo.price,
          rarity: "rare", source: ammo.source, sourceName: ammo.sourceName, onSale: true
        };
      }
    });
    G.toast("已购买 " + ammo.name + "，可装备到弹槽");
  }

  $("fragmentShop").addEventListener("click", function (event) {
    const button = event.target.closest("[data-buy-fragment]");
    if (!button) return;
    try { buyFragment(button.dataset.buyFragment); refresh(); } catch (error) { G.toast(error.message, "error"); }
  });
  $("ammoShop").addEventListener("click", function (event) {
    const button = event.target.closest("[data-buy-ammo]");
    if (!button) return;
    try { buyAmmo(button.dataset.buyAmmo); refresh(); } catch (error) { G.toast(error.message, "error"); }
  });
  $("toolShop").addEventListener("click", function (event) {
    const button = event.target.closest("[data-buy-tool]");
    if (!button) return;
    try { buyTool(button.dataset.buyTool); refresh(); } catch (error) { G.toast(error.message, "error"); }
  });
  $("ammoSlots").addEventListener("change", function (event) {
    const select = event.target.closest("[data-slot]");
    if (!select) return;
    try { G.updateAmmoSlot(Number(select.dataset.slot), select.value || null); refresh(); }
    catch (error) { G.toast(error.message, "error"); refresh(); }
  });
  $("toolSlots").addEventListener("change", function (event) {
    const select = event.target.closest("[data-tool-slot]");
    if (!select) return;
    try { G.updateToolSlot(Number(select.dataset.toolSlot), select.value || null); refresh(); }
    catch (error) { G.toast(error.message, "error"); refresh(); }
  });
  $("expandSlots").addEventListener("click", function () {
    try {
      G.StorageAdapter.updateSlot(null, function (slot) {
        const cost = 100 + (slot.maxMoleculeSlots - 3) * 25;
        if (slot.maxMoleculeSlots >= 30) throw new Error("分子库已达上限");
        if (slot.currency < cost) throw new Error("货币不足");
        slot.currency -= cost;
        slot.maxMoleculeSlots += 1;
      });
      G.toast("分子库容量已扩充");
    } catch (error) { G.toast(error.message, "error"); }
  });
  $("randomPack").addEventListener("click", function () {
    try {
      const maxCopies = G.MAX_GROUP_COPIES || 6;
      G.StorageAdapter.updateSlot(null, function (slot) {
        if (slot.currency < 90) throw new Error("货币不足");
        slot.currency -= 90;
        const pool = G.getFragments().filter(function (fragment) {
          const count = Number(slot.fixedInventory.groups[fragment.id]) || 0;
          const isFree = (G.FREE_ATOM_GROUPS || []).indexOf(fragment.id) !== -1;
          return !isFree && count < maxCopies && G.GROUP_TEMPLATES.some(function (t) { return t.id === fragment.id; });
        });
        if (!pool.length) throw new Error("所有可购买官能团的固定库存都已达上限");
        for (let i = 0; i < 3 && pool.length; i++) {
          const item = pool.splice(Math.floor(Math.random() * pool.length), 1)[0];
          const next = (Number(slot.fixedInventory.groups[item.id]) || 0) + 1;
          slot.fixedInventory.groups[item.id] = next;
          slot.inventory.groups[item.id] = next;
        }
      });
      G.toast("随机碎片包已加入固定库存");
    } catch (error) { G.toast(error.message, "error"); }
  });
  $("dataSourcePanel").addEventListener("click", async function (event) {
    const importButton = event.target.closest("[data-import]");
    if (importButton) {
      const source = importButton.dataset.import;
      const input = {
        smarts: $("smartsInput").value, rdkit: $("rdkitInput").value, zenodo: $("zenodoInput").value,
        radlogk: $("radlogkInput").value, nist: $("nistInput").value
      }[source];
      const imports = {
        smarts: Importers.importFunctionalGroupsFromSmarts,
        rdkit: Importers.importFunctionalGroupsFromRDKitTsv,
        zenodo: Importers.importZenodoFunctionalGroups,
        radlogk: Importers.importRadicalsFromRadLogk,
        nist: Importers.importRadicalsFromNIST
      };
      importButton.disabled = true;
      importButton.textContent = "导入中…";
      $("importReport").textContent = "正在读取并校验数据…";
      try {
        const report = await imports[source](input);
        $("importReport").textContent = "新增 " + report.added + " · 更新 " + report.updated + " · 跳过 " +
          report.skipped + " · 错误 " + report.errors.length + (report.errors.length ? "：" + report.errors.slice(0, 3).join("；") : "");
      } finally {
        importButton.disabled = false;
        importButton.textContent = { smarts: "导入 SMARTS", rdkit: "导入 RDKit TSV", zenodo: "导入 Zenodo", radlogk: "导入 RadLogk", nist: "导入 NIST" }[source];
        refresh();
      }
      return;
    }
    const exampleButton = event.target.closest("[data-example]");
    if (exampleButton) {
      const examples = {
        smarts: '[{"id":"boronic-acid","name":"硼酸基","nameEn":"boronic acid group","smarts":"B(O)(O)[#6]","formulaContribution":"BO2H2","connectionPoints":1,"category":"含硼基团","price":60}]',
        rdkit: "id\tname\tsmarts\tformulaContribution\tconnectionPoints\tcategory\nrdkit-example\t硼酸基\tB(O)(O)[#6]\tBO2H2\t1\t含硼基团",
        zenodo: '[{"id":"azido-group","name":"叠氮基","nameEn":"azido group","smarts":"[N-]=[N+]=N","formulaContribution":"N3","connectionPoints":1,"category":"含氮基团","exampleSmiles":"CCN=[N+]=[N-]"}]',
        radlogk: "id,name,nameEn,formula,smiles,effectId,description\nradlogk-example,烯丙基自由基,allyl radical,C3H5·,[CH2]C=C,allyl,本地数据源示例",
        nist: '[{"id":"nist-example","name":"苄基自由基","nameEn":"benzyl radical","formula":"C7H7·","smiles":"[CH2]c1ccccc1","effectId":"benzyl","description":"NIST 导入格式示例"}]'
      };
      const target = {
        smarts: $("smartsInput"), rdkit: $("rdkitInput"), zenodo: $("zenodoInput"),
        radlogk: $("radlogkInput"), nist: $("nistInput")
      }[exampleButton.dataset.example];
      if (target) { target.value = examples[exampleButton.dataset.example]; G.toast("已填入本地导入示例"); }
      return;
    }
    const listing = event.target.closest("[data-list-kind]");
    if (listing) {
      const enabled = listing.dataset.listed !== "true";
      if (!Importers.setOnSale(listing.dataset.listKind, listing.dataset.listId, enabled)) {
        G.toast("外部数据条目已不存在", "error");
        return;
      }
      G.toast(enabled ? "已确认上架；玩家现在可以购买" : "该条目已从商店撤下");
      refresh();
    }
  });
  $("clearExternalCache").addEventListener("click", function () {
    if (!confirm("清空外部导入缓存？核心存档、库存、弹药槽和已购买的外部商品不会删除。")) return;
    if (Importers.clearExternalCache()) {
      $("importReport").textContent = "外部数据缓存已清空。";
      G.toast("外部缓存已清空，核心存档未改变");
      refresh();
    }
  });
  $("modeButton").addEventListener("click", function () {
    const modes = ["skeletal", "condensed", "formula"];
    G.MoleculeDisplay.setMode(modes[(modes.indexOf(G.MoleculeDisplay.getMode()) + 1) % modes.length]);
  });
  window.addEventListener("chemgame:updated", refresh);
  window.addEventListener("chemgame:externaldata", refresh);
  G.MoleculeDisplay.onModeChange(refresh);
  refresh();
}());
