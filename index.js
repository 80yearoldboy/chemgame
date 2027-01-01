(function () {
  "use strict";
  const G = window.ChemGame;
  const $ = function (id) { return document.getElementById(id); };
  const modeNames = { skeletal: "键线式", condensed: "结构简式", formula: "分子式" };

  function showMode() {
    const btn = $("modeButton");
    if (btn) btn.textContent = modeNames[G.MoleculeDisplay.getMode()];
  }

  function download(name, text) {
    const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    link.click();
    URL.revokeObjectURL(url);
  }

  function renderSlots() {
    const state = G.StorageAdapter.getState(), container = $("slotManager");
    if (!container) return;
    container.innerHTML = "";
    Object.keys(state.slots).forEach(function (id) {
      const slot = state.slots[id], card = document.createElement("div");
      card.className = "slot-card" + (id === state.activeSlotId ? " selected" : "");
      card.innerHTML = '<div><strong>' + G.escapeHtml(slot.name) + '</strong><small>' +
        G.escapeHtml(slot.username || "玩家") + " · " + slot.molecules.length + " 个分子 · " +
        slot.currency + ' ◈</small></div><div class="slot-actions"><button class="button small" data-switch="' +
        G.escapeHtml(id) + '">' + (id === state.activeSlotId ? "当前存档" : "切换") +
        '</button><button class="button small danger" data-delete="' + G.escapeHtml(id) + '">删除</button></div>';
      container.appendChild(card);
    });
  }

  function renderMoleculeCard(molecule, active) {
    const props = molecule.properties || {};
    return '<article class="molecule-card' + (active ? " active" : "") + '">' + G.MoleculeDisplay.render(molecule) +
      '<div class="molecule-info"><div class="molecule-title"><h3>' + G.escapeHtml(molecule.systematicName) +
      '</h3><span>' + Number(molecule.molarMass || 0).toFixed(2) + ' g/mol</span></div>' +
      (molecule.iupacName
        ? '<p class="iupac-line">IUPAC: ' + G.escapeHtml(molecule.iupacName) + '</p>'
        : "") +
      '<p class="formula-line">' + G.escapeHtml(molecule.formula) + ' <span>·</span> ' +
      G.escapeHtml((molecule.functionalGroups || []).join("、")) +
      '</p><div class="property-chips"><span>酸性 ' + (props.acidity || 0) +
      '</span><span>稳定 ' + (props.stability || 0) + '</span><span>分解 ' +
      (props.decompositionTemperature || 0) + '°C</span></div></div></article>';
  }

  function renderLibrary() {
    const slot = G.StorageAdapter.getActiveSlot();
    const container = $("moleculeLibrary");
    if (!slot || !container) return;

    const countEl = $("moleculeCount");
    if (countEl) countEl.textContent = slot.molecules.length + "/" + slot.maxMoleculeSlots;

    container.innerHTML = "";
    slot.molecules.forEach(function (molecule) {
      const wrapper = document.createElement("div");
      wrapper.innerHTML = renderMoleculeCard(molecule, molecule.id === slot.activeMoleculeId) +
        '<div class="card-actions"><button class="button small" data-active="' + G.escapeHtml(molecule.id) +
        '">设为出战</button><button class="button small" data-favorite="' + G.escapeHtml(molecule.id) + '">' +
        (molecule.favorite ? "★ 已收藏" : "☆ 收藏") + '</button><button class="button small" data-copy="' +
        G.escapeHtml(molecule.id) + '">复制</button><button class="button small" data-export="' +
        G.escapeHtml(molecule.id) + '">导出</button>' + (molecule.id !== "methane" ?
        '<button class="button small danger" data-remove="' + G.escapeHtml(molecule.id) + '">删除</button>' : "") + '</div>';
      container.appendChild(wrapper);
    });

    const active = slot.molecules.find(function (molecule) {
      return molecule.id === slot.activeMoleculeId;
    });
    const activeEl = $("activeMolecule");
    if (activeEl) {
      activeEl.innerHTML = active ? renderMoleculeCard(active, true)
        : '<p class="muted">请先创建并选择出战分子。</p>';
    }

    const currencyEl = $("currency");
    if (currencyEl) currencyEl.textContent = slot.currency;
  }

  function render() {
    renderSlots();
    renderLibrary();
    showMode();

    const usernameInput = $("username");
    if (usernameInput) {
      usernameInput.value = G.StorageAdapter.getActiveSlot().username || "玩家";
    }

    // Cloudflare Pages 代理模式下 apiKey 区域可能被注释掉
    const apiKeyInput = $("apiKey");
    if (apiKeyInput) {
      apiKeyInput.value = G.StorageAdapter.getApiKey();
    }

    const apiBaseInput = $("apiBaseUrl");
    if (apiBaseInput && G.DataImporters && typeof G.DataImporters.getApiBaseURL === "function") {
      try {
        apiBaseInput.value = G.DataImporters.getApiBaseURL();
      } catch (_) {}
    }
  }

  const modeButton = $("modeButton");
  if (modeButton) {
    modeButton.addEventListener("click", function () {
      const modes = ["skeletal", "condensed", "formula"];
      G.MoleculeDisplay.setMode(modes[(modes.indexOf(G.MoleculeDisplay.getMode()) + 1) % modes.length]);
    });
  }

  const createSlotBtn = $("createSlot");
  if (createSlotBtn) {
    createSlotBtn.addEventListener("click", function () {
      try {
        G.StorageAdapter.createSlot();
        render();
      } catch (error) {
        G.toast("新建存档失败：" + error.message, "error");
      }
    });
  }

  const usernameForm = $("usernameForm");
  if (usernameForm) {
    usernameForm.addEventListener("submit", function (event) {
      event.preventDefault();
      const username = $("username").value.trim();
      if (!username) { G.toast("用户名不能为空", "error"); return; }
      if (Array.from(username).length > 24) { G.toast("用户名最多 24 个字符", "error"); return; }
      try {
        G.StorageAdapter.updateSlot(null, function (slot) { slot.username = username; });
        G.toast("用户名已保存到当前存档");
      } catch (error) {
        G.toast("用户名保存失败：" + error.message, "error");
      }
    });
  }

  const slotManager = $("slotManager");
  if (slotManager) {
    slotManager.addEventListener("click", function (event) {
      const switchButton = event.target.closest("[data-switch]");
      const deleteButton = event.target.closest("[data-delete]");
      try {
        if (switchButton) G.StorageAdapter.setActiveSlot(switchButton.dataset.switch);
        if (deleteButton && confirm("确定删除此存档槽？此操作不可撤销。")) {
          G.StorageAdapter.deleteSlot(deleteButton.dataset.delete);
        }
        render();
      } catch (error) {
        G.toast(error.message, "error");
      }
    });
  }

  const exportSlotBtn = $("exportSlot");
  if (exportSlotBtn) {
    exportSlotBtn.addEventListener("click", function () {
      const slot = G.StorageAdapter.getActiveSlot();
      download(slot.name + ".json", G.StorageAdapter.exportSlot(slot.id));
    });
  }

  const importSlotInput = $("importSlot");
  if (importSlotInput) {
    importSlotInput.addEventListener("change", async function (event) {
      const file = event.target.files[0];
      if (!file) return;
      try {
        G.StorageAdapter.importSlot(await file.text());
        render();
        G.toast("存档导入成功");
      } catch (error) {
        G.toast("导入失败：" + error.message, "error");
      }
      event.target.value = "";
    });
  }

  const moleculeLibrary = $("moleculeLibrary");
  if (moleculeLibrary) {
    moleculeLibrary.addEventListener("click", function (event) {
      const button = event.target.closest("button");
      if (!button) return;
      const slot = G.StorageAdapter.getActiveSlot();
      try {
        if (button.dataset.active) {
          G.StorageAdapter.updateSlot(null, function (s) { s.activeMoleculeId = button.dataset.active; });
        }
        if (button.dataset.favorite) {
          G.StorageAdapter.updateSlot(null, function (s) {
            const molecule = s.molecules.find(function (item) { return item.id === button.dataset.favorite; });
            if (molecule) molecule.favorite = !molecule.favorite;
          });
        }
        if (button.dataset.copy) {
          G.copyMolecule(button.dataset.copy);
          G.toast("分子副本已保存");
        }
        if (button.dataset.remove && confirm("删除分子不会返还库存，确定继续？")) {
          G.StorageAdapter.updateSlot(null, function (s) {
            s.molecules = s.molecules.filter(function (molecule) { return molecule.id !== button.dataset.remove; });
            if (s.activeMoleculeId === button.dataset.remove) {
              s.activeMoleculeId = s.molecules[0] && s.molecules[0].id;
            }
          });
        }
        if (button.dataset.export) {
          const molecule = slot.molecules.find(function (item) { return item.id === button.dataset.export; });
          if (molecule) {
            download(molecule.systematicName + ".json", JSON.stringify(molecule, null, 2));
          }
        }
        render();
      } catch (error) {
        G.toast(error.message, "error");
      }
    });
  }

  // API Key 区域可能被注释掉，存在才绑定
  const apiKeyForm = $("apiKeyForm");
  if (apiKeyForm) {
    apiKeyForm.addEventListener("submit", function (event) {
      event.preventDefault();
      G.StorageAdapter.setApiKey($("apiKey").value);
      G.toast("API Key 已保存在本机浏览器");
    });
  }

  const clearApiKeyBtn = $("clearApiKey");
  if (clearApiKeyBtn) {
    clearApiKeyBtn.addEventListener("click", function () {
      G.StorageAdapter.setApiKey("");
      const apiKeyInput = $("apiKey");
      if (apiKeyInput) apiKeyInput.value = "";
      G.toast("API Key 已清除");
    });
  }

  const apiBaseForm = $("apiBaseForm");
  if (apiBaseForm) {
    apiBaseForm.addEventListener("submit", function (event) {
      event.preventDefault();
      try {
        G.DataImporters.setApiBaseURL($("apiBaseUrl").value);
        G.toast("外部数据代理地址已保存");
      } catch (error) {
        G.toast(error.message, "error");
      }
    });
  }

  const clearApiBaseBtn = $("clearApiBaseUrl");
  if (clearApiBaseBtn) {
    clearApiBaseBtn.addEventListener("click", function () {
      G.DataImporters.setApiBaseURL("");
      const apiBaseInput = $("apiBaseUrl");
      if (apiBaseInput) apiBaseInput.value = "";
      G.toast("外部数据代理已关闭，游戏继续使用本地数据");
    });
  }

  G.MoleculeDisplay.onModeChange(render);
  window.addEventListener("chemgame:updated", render);
  window.addEventListener("chemgame:externaldata", render);

  render();
}());