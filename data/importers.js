(function () {
  "use strict";
  const CACHE_KEY = "externalDataCache";
  const API_BASE_KEY = "API_BASE_URL";
  const CACHE_VERSION = "1";
  const RARITY_PRICES = { common: 25, uncommon: 40, rare: 60, epic: 85, legendary: 120 };
  const SOURCE_CONFIG = [
    { id: "smarts", name: "开放 SMARTS 官能团列表", version: CACHE_VERSION, format: "smarts" },
    { id: "rdkit", name: "RDKit 官能团 SMARTS TSV", version: CACHE_VERSION, format: "tsv" },
    { id: "zenodo", name: "Zenodo 官能团分类数据集", version: CACHE_VERSION, format: "json-or-csv" },
    { id: "radlogk", name: "RadLogk-AI 自由基 CSV", version: CACHE_VERSION, format: "csv" },
    { id: "nist", name: "NIST CCCBDB 自由基物种列表", version: CACHE_VERSION, format: "json-or-csv" }
  ];
  const builtinGroups = window.ChemFunctionalGroups.groups;
  const builtinRadicals = window.ChemRadicals.radicals;
  const allowedRadicalEffects = new Set(["methyl", "hydroxyl", "chlorine", "phenyl", "allyl", "amino", "carboxyl", "peroxy", "benzyl", "phenoxy", "diazomethyl"]);

  function notify(message, type) {
    if (window.ChemGame && window.ChemGame.toast) window.ChemGame.toast(message, type || "info");
    else if (type === "error") console.error(message);
  }
  function readCache() {
    try {
      const value = JSON.parse(localStorage.getItem(CACHE_KEY) || "{}");
      return value && typeof value === "object" && !Array.isArray(value) ? value : {};
    } catch (error) {
      console.error("外部数据缓存无法读取", error);
      return {};
    }
  }
  function writeCache(cache) {
    try {
      localStorage.setItem(CACHE_KEY, JSON.stringify(cache));
      window.dispatchEvent(new CustomEvent("chemgame:externaldata"));
      return true;
    } catch (error) {
      notify("本地存储空间不足，请清理外部数据缓存；核心存档未受影响。", "error");
      return false;
    }
  }
  function setApiBaseURL(value) {
    const url = String(value || "").trim();
    if (url && !/^https?:\/\/[^/]+/i.test(url)) throw new Error("代理地址必须以 http:// 或 https:// 开头");
    if (url) localStorage.setItem(API_BASE_KEY, url);
    else localStorage.removeItem(API_BASE_KEY);
    return url;
  }
  function getApiBaseURL() { return localStorage.getItem(API_BASE_KEY) || ""; }
  function proxyURL(target) {
    const base = getApiBaseURL();
    if (!base) throw new Error("请先在主菜单设置页填写 API_BASE_URL 代理地址；离线数据仍可正常使用");
    return base + (base.indexOf("?") >= 0 ? "&" : "?") + "url=" + encodeURIComponent(target);
  }
  function looksLikeUrl(input) { return typeof input === "string" && /^https?:\/\//i.test(input.trim()); }
  async function getText(url) {
    let lastError;
    for (let attempt = 0; attempt < 2; attempt++) {
      const controller = new AbortController();
      const timeout = setTimeout(function () { controller.abort(); }, 15000);
      try {
        const response = await fetch(proxyURL(url), { signal: controller.signal, headers: { Accept: "application/json,text/csv,text/plain" } });
        if (!response.ok) throw new Error("数据源返回 HTTP " + response.status);
        const text = await response.text();
        if (/^\s*(<!doctype\s+html|<html|<head|<body)/i.test(text)) throw new Error("代理返回了 HTML 页面，不是数据文件");
        if (!text.trim()) throw new Error("数据源返回空内容");
        return text;
      } catch (error) {
        lastError = error.name === "AbortError" ? new Error("外部数据请求超时（15 秒）") : error;
        if (attempt === 0) continue;
      } finally { clearTimeout(timeout); }
    }
    throw lastError;
  }
  async function inputText(urlOrText) {
    if (typeof urlOrText !== "string" || !urlOrText.trim()) throw new Error("请提供数据 URL 或粘贴本地数据文本");
    return looksLikeUrl(urlOrText) ? getText(urlOrText.trim()) : urlOrText;
  }
  async function getJson(target) {
    let lastError;
    for (let attempt = 0; attempt < 2; attempt++) {
      const controller = new AbortController();
      const timeout = setTimeout(function () { controller.abort(); }, 15000);
      try {
        const response = await fetch(proxyURL(target), { signal: controller.signal, headers: { Accept: "application/json" } });
        if (!response.ok) throw new Error("数据源返回 HTTP " + response.status);
        const contentType = response.headers.get("content-type") || "";
        const text = await response.text();
        if (/^\s*(<!doctype\s+html|<html|<head|<body)/i.test(text) || /text\/html/i.test(contentType)) {
          throw new Error("代理返回了 HTML 页面，不是 JSON");
        }
        let data;
        try { data = JSON.parse(text); } catch (_) { throw new Error("远程响应不是有效 JSON，未写入缓存"); }
        return data;
      } catch (error) {
        lastError = error.name === "AbortError" ? new Error("外部数据请求超时（15 秒）") : error;
        if (attempt === 0) continue;
      } finally { clearTimeout(timeout); }
    }
    throw lastError;
  }
  function parseDelimited(text, delimiter) {
    const lines = String(text).replace(/^\uFEFF/, "").split(/\r?\n/).filter(function (line) { return line.trim(); });
    if (lines.length < 2) return [];
    function parseLine(line) {
      const cells = [];
      let value = "", quoted = false;
      for (let i = 0; i < line.length; i++) {
        const c = line[i];
        if (c === '"' && line[i + 1] === '"' && quoted) { value += '"'; i++; }
        else if (c === '"') quoted = !quoted;
        else if (c === delimiter && !quoted) { cells.push(value.trim()); value = ""; }
        else value += c;
      }
      cells.push(value.trim());
      return cells;
    }
    const headers = parseLine(lines[0]).map(function (h) { return h.toLowerCase().replace(/[^a-z0-9]+/g, ""); });
    return lines.slice(1).map(function (line) {
      const values = parseLine(line), row = {};
      headers.forEach(function (header, i) { row[header] = values[i] || ""; });
      return row;
    });
  }
  function parseDataset(text, format) {
    const trimmed = text.trim();
    if (trimmed[0] === "{" || trimmed[0] === "[") {
      let data;
      try { data = JSON.parse(trimmed); } catch (_) { throw new Error("数据文本不是有效 JSON"); }
      if (data && !Array.isArray(data)) {
        data = data.data || data.results || data.records || data.items || data.compounds || data.radicals ||
          data.groups || (data._embedded && (data._embedded.docs || data._embedded.results)) || data;
      }
      if (!Array.isArray(data)) throw new Error("JSON 中找不到数据列表");
      return data;
    }
    if (trimmed.indexOf("\n") >= 0 && (format === "tsv" || trimmed.indexOf("\t") >= 0)) return parseDelimited(trimmed, "\t");
    if ((format === "csv" || trimmed.indexOf(",") >= 0) && trimmed.indexOf("\n") >= 0) return parseDelimited(trimmed, ",");
    return [];
  }
  function slug(value, prefix) {
    const ascii = String(value || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    if (ascii) return (prefix ? prefix + "-" : "") + ascii.slice(0, 48);
    let hash = 2166136261;
    String(value || "").split("").forEach(function (ch) { hash = Math.imul(hash ^ ch.charCodeAt(0), 16777619); });
    return (prefix || "external") + "-" + (hash >>> 0).toString(16);
  }
  function pick(row, names) {
    if (!row || typeof row !== "object") return "";
    for (const name of names) {
      const normalized = name.toLowerCase().replace(/[^a-z0-9]+/g, "");
      if (row[normalized] !== undefined && row[normalized] !== "") return row[normalized];
      if (row[name] !== undefined && row[name] !== "") return row[name];
    }
    return "";
  }
  function formulaFromSmarts(smarts) {
    const builtin = builtinGroups.find(function (group) { return group.smarts === smarts; });
    if (builtin) return builtin.formulaContribution;
    const atomic = { "#6": "C", "#7": "N", "#8": "O", "#9": "F", "#15": "P", "#16": "S", "#17": "Cl", "#35": "Br", "#53": "I" };
    const simplified = String(smarts || "").replace(/\[([^\]]+)\]/g, function (_, expression) {
      if (expression === "F,Cl,Br,I") return "Cl";
      const elementMatch = expression.match(/#\d+|Cl|Br|[A-Z][a-z]?|[cnops]/);
      if (!elementMatch) return "";
      const raw = elementMatch[0];
      const element = atomic[raw] || raw;
      const hydrogen = expression.match(/H(\d*)/);
      if (hydrogen) return "[" + element + "H" + (Number(hydrogen[1]) > 1 ? hydrogen[1] : "") + "]";
      return raw === raw.toLowerCase() ? raw : element;
    });
    return formulaFromSmiles(simplified);
  }
  function inferConnections(smarts) {
    const builtin = builtinGroups.find(function (group) { return group.smarts === smarts; });
    if (builtin) return builtin.connectionPoints;
    const text = String(smarts || "");
    if (/\[CX3H1\]|\[CH3\]|\[NX3H2\]|\[OX2H\d*\]|\[SX2H\d*\]/.test(text)) return 1;
    if (text.indexOf("=") >= 0 || text.indexOf("#") >= 0 || (text.match(/#6/g) || []).length >= 2) return 2;
    return 1;
  }
  function normalizeGroup(row, source) {
    const name = String(pick(row, ["name", "groupName", "functionalGroup", "label", "title"]) || "").trim();
    const exampleSmiles = String(pick(row, ["exampleSmiles", "smiles", "canonicalSmiles"]) || "").trim();
    const knownPatterns = [
      { match: /hydroxyl|alcohol|羟基|醇/i, smarts: "[OX2H]" },
      { match: /carboxyl|羧基|羧酸/i, smarts: "C(=O)[OX2H1]" },
      { match: /aldehyde|醛基/i, smarts: "[CX3H1](=O)" },
      { match: /ketone|酮羰基/i, smarts: "[CX3](=O)[#6]" },
      { match: /amino|amine|氨基/i, smarts: "[NX3H2]" },
      { match: /nitro|硝基/i, smarts: "[NX3](=O)=O" },
      { match: /ether|醚/i, smarts: "[OX2]([#6])[#6]" },
      { match: /ester|酯基/i, smarts: "C(=O)[OX2][#6]" },
      { match: /cyano|nitrile|氰基/i, smarts: "C#N" },
      { match: /phenyl|benzene|苯环|苯基/i, smarts: "c1ccccc1" }
    ];
    const inferredPattern = source === "zenodo" && knownPatterns.find(function (item) { return item.match.test(name); });
    const smarts = String(pick(row, ["smarts", "pattern", "query"]) || (inferredPattern && inferredPattern.smarts) || "").trim();
    const idRaw = String(pick(row, ["id", "groupId", "nameEn", "name_en"]) || name);
    const rarityValue = String(pick(row, ["rarity"]) || "common").toLowerCase();
    const rarity = RARITY_PRICES[rarityValue] ? rarityValue : "common";
    const connectionValue = pick(row, ["connectionPoints", "connections", "attachmentPoints"]);
    const connections = Number(connectionValue === "" ? inferConnections(smarts) : connectionValue);
    const rawPrice = pick(row, ["price"]);
    const priceValue = Number(rawPrice === "" ? RARITY_PRICES[rarity] : rawPrice);
    const formula = String(pick(row, ["formulaContribution", "formula", "composition"]) || formulaFromSmarts(smarts));
    if (!name || !smarts || !Number.isInteger(connections) || connections < 1 || connections > 4 ||
        !Number.isFinite(priceValue) || priceValue < 0 || !/^(?:[A-Z][a-z]?\d*)+$/.test(formula)) return null;
    const id = slug(idRaw);
    const rawSvg = String(pick(row, ["skeletalSvg", "svg"]) || "");
    const skeletalSvg = rawSvg && window.ChemGame && window.ChemGame.sanitizeSkeletalSvg ?
      window.ChemGame.sanitizeSkeletalSvg(rawSvg) : "";
    return {
      id: id, name: name, nameEn: String(pick(row, ["nameEn", "name_en", "englishName"]) || idRaw),
      smarts: smarts, formulaContribution: formula, connectionPoints: connections,
      category: String(pick(row, ["category", "class", "family"]) || "外部导入"),
      rarity: rarity, price: priceValue, description: String(pick(row, ["description"]) || "外部数据条目，请核验结构模板。"),
      exampleSmiles: exampleSmiles, skeletalSvg: skeletalSvg,
      groupTemplate: { atoms: formula.match(/[A-Z][a-z]?/g) || [], connections: Array.from({ length: connections }, function () { return { atom: "C", valence: 4, bondOrder: 1 }; }) },
      source: source, onSale: false, manualReview: true
    };
  }
  function normalizeRadical(row, source) {
    const name = String(pick(row, ["name", "radicalName", "radicalSystem", "systemName", "speciesName", "species", "system"]) || "").trim();
    const nameEn = String(pick(row, ["nameEn", "englishName", "speciesName", "radical"]) || name);
    let smiles = String(pick(row, ["smiles", "canonicalSmiles", "canonicalSmilesString"]) || "").trim();
    const formula = String(pick(row, ["formula", "molecularFormula", "composition"]) || formulaFromSmiles(smiles)).trim();
    const id = slug(pick(row, ["id", "nameEn", "englishName", "species"]) || name);
    if (!smiles && source === "nist") {
      const knownSmiles = { CH3: "[CH3]", OH: "[OH]", Cl: "[Cl]", C6H5: "c1ccccc1", C3H5: "C=CC",
        NH2: "[NH2]", COOH: "O=C(O)", C6H5O: "Oc1ccccc1", CH2N2: "C=[N+]=[N-]" };
      smiles = knownSmiles[formula.replace(/[·•]/g, "")] || "";
    }
    if (!name || !formula || !/^[·•]?(?:(?:R|[A-Z][a-z]?\d*)+)[·•]?$/.test(formula) || !smiles ||
        !/^[A-Za-z0-9()[\]=#@+*+\-\\/.:%]+$/.test(smiles)) return null;
    const effectId = String(pick(row, ["effectId"]) || "external");
    const rarityValue = String(pick(row, ["rarity"]) || "rare").toLowerCase();
    const rarity = RARITY_PRICES[rarityValue] ? rarityValue : "rare";
    const rawPrice = pick(row, ["price"]);
    const price = Number(rawPrice === "" ? RARITY_PRICES[rarity] : rawPrice);
    if (!Number.isFinite(price) || price < 0) return null;
    return {
      id: id, name: name, nameEn: nameEn, formula: formula, smiles: smiles,
      skeletalSvg: pick(row, ["skeletalSvg", "svg"]) && window.ChemGame && window.ChemGame.sanitizeSkeletalSvg ?
        window.ChemGame.sanitizeSkeletalSvg(String(pick(row, ["skeletalSvg", "svg"]))) : "",
      effectId: allowedRadicalEffects.has(effectId) ? effectId : "external",
      description: String(pick(row, ["description"]) || "外部导入自由基；碰撞时应用本地通用自由基效果。"),
      price: price, rarity: rarity, source: source, onSale: false
    };
  }
  function formulaFromSmiles(smiles) {
    if (!smiles) return "";
    const tokens = String(smiles).match(/\[[^\]]+\]|Cl|Br|[A-Z][a-z]?|[bcnops]|\(|\)|=|#|:|\.|\d/g) || [];
    const atoms = [], branches = [], rings = {};
    let current = -1, bond = 1;
    for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i];
      if (token === "(") { branches.push(current); continue; }
      if (token === ")") { current = branches.pop(); continue; }
      if (token === "=") { bond = 2; continue; }
      if (token === "#") { bond = 3; continue; }
      if (token === ":") { bond = 1.5; continue; }
      if (token === ".") { current = -1; continue; }
      if (/^\d$/.test(token)) {
        if (rings[token] !== undefined && current >= 0) {
          const other = rings[token];
          atoms[current].bondOrder += bond;
          atoms[other].bondOrder += bond;
          atoms[current].degree++;
          atoms[other].degree++;
          delete rings[token];
        } else rings[token] = current;
        bond = 1;
        continue;
      }
      const bracketed = token[0] === "[";
      const atomText = bracketed ? token.slice(1, -1) : token;
      const atomic = atomText.match(/#\d+|Cl|Br|[A-Z][a-z]?|[bcnops]/);
      if (!atomic) continue;
      const numberToElement = { "#6": "C", "#7": "N", "#8": "O", "#9": "F", "#15": "P", "#16": "S", "#17": "Cl", "#35": "Br", "#53": "I" };
      const rawElement = atomic[0];
      const element = numberToElement[rawElement] || (rawElement === rawElement.toLowerCase() ? rawElement.toUpperCase() : rawElement);
      const hydrogenMatch = atomText.match(/H(\d*)/);
      const atom = {
        element: element, explicitHydrogens: hydrogenMatch ? (Number(hydrogenMatch[1]) || 1) : null,
        aromatic: rawElement === rawElement.toLowerCase(), bracketed: bracketed, degree: 0, bondOrder: 0
      };
      const index = atoms.push(atom) - 1;
      if (current >= 0) {
        const order = bond === 1 && atom.aromatic && atoms[current].aromatic ? 1.5 : bond;
        atom.bondOrder += order;
        atom.degree++;
        atoms[current].bondOrder += order;
        atoms[current].degree++;
      }
      current = index;
      bond = 1;
    }
    if (!atoms.length || Object.keys(rings).length) return "";
    const counts = {};
    const valences = { C: 4, N: 3, O: 2, S: 2, P: 3, F: 1, Cl: 1, Br: 1, I: 1 };
    atoms.forEach(function (atom) {
      counts[atom.element] = (counts[atom.element] || 0) + 1;
      let hydrogens = atom.explicitHydrogens;
      if (hydrogens === null && !atom.bracketed) {
        const valence = atom.aromatic && atom.element === "C" ? 3 : (valences[atom.element] || 0);
        hydrogens = Math.max(0, Math.floor(valence - atom.bondOrder + 0.001));
      }
      if (hydrogens) counts.H = (counts.H || 0) + hydrogens;
    });
    return ["C", "H", "N", "O", "S", "P", "F", "Cl", "Br", "I"]
      .filter(function (element) { return counts[element]; })
      .map(function (element) { return element + (counts[element] === 1 ? "" : counts[element]); }).join("");
  }
  function cachedEntries(kind) {
    const cache = readCache(), result = [];
    Object.keys(cache).forEach(function (key) {
      const record = cache[key];
      if (record && record.kind === kind && Array.isArray(record.entries)) {
        record.entries.forEach(function (entry) {
          if (!result.some(function (item) { return item.id === entry.id; })) result.push(entry);
        });
      }
    });
    return result;
  }
  function getFunctionalGroups() { return builtinGroups.concat(cachedEntries("group")); }
  function getRadicals() { return builtinRadicals.concat(cachedEntries("radical")); }
  function cacheKey(source, url) { return source + "|" + url + "|" + CACHE_VERSION; }
  function getQueryCache(source, target) {
    const record = readCache()[cacheKey(source, target)];
    return record && record.kind === "query" && Array.isArray(record.entries) ? record.entries : null;
  }
  function putQueryCache(source, target, entries) {
    const cache = readCache();
    cache[cacheKey(source, target)] = {
      source: source, url: target, version: CACHE_VERSION, kind: "query",
      importedAt: Date.now(), entries: entries
    };
    writeCache(cache);
  }
  function emptyReport(error) { return { added: 0, updated: 0, skipped: 0, errors: error ? [String(error.message || error)] : [] }; }
  function importRows(rows, kind, source, url, normalizer) {
    const report = { added: 0, updated: 0, skipped: 0, errors: [] };
    const maxCount = 200;
    const existing = new Set((kind === "group" ? getFunctionalGroups() : getRadicals()).map(function (item) { return item.id; }));
    const accepted = [];
    rows.forEach(function (row, index) {
      if (existing.size + accepted.length >= maxCount + (kind === "group" ? builtinGroups.length : builtinRadicals.length)) {
        report.errors.push("数据总量超过 200 项上限");
        return;
      }
      const item = normalizer(row, source);
      if (!item) { report.skipped++; report.errors.push("第 " + (index + 1) + " 项 schema 校验失败"); return; }
      if (existing.has(item.id) || accepted.some(function (entry) { return entry.id === item.id; })) {
        report.skipped++;
        return;
      }
      accepted.push(item);
      report.added++;
    });
    if (accepted.length) {
      const cache = readCache(), key = cacheKey(source, url), previous = cache[key];
      const entries = (previous && Array.isArray(previous.entries) ? previous.entries : []).concat(accepted);
      cache[key] = { source: source, url: url, version: CACHE_VERSION, kind: kind, importedAt: Date.now(), entries: entries };
      if (!writeCache(cache)) {
        report.errors.push("写入 localStorage 失败；已保留原始本地数据");
        report.added = 0;
        report.skipped += accepted.length;
      }
    } else {
      const cache = readCache(), key = cacheKey(source, url);
      cache[key] = { source: source, url: url, version: CACHE_VERSION, kind: kind, importedAt: Date.now(), entries: cache[key] ? cache[key].entries : [] };
      writeCache(cache);
    }
    return report;
  }
  async function runImport(input, source, kind, format, normalizer) {
    try {
      if (looksLikeUrl(input) && !getApiBaseURL()) {
        notify("尚未配置 API_BASE_URL；未发起网络请求，请配置代理或粘贴本地数据。");
        return emptyReport(null);
      }
      const text = await inputText(input);
      let rows = parseDataset(text, format);
      if (!rows.length && source === "smarts") {
        rows = text.split(/\r?\n/).filter(function (line) {
          return line.trim() && !/^\s*(#|\/\/)/.test(line) && !/smarts/i.test(line);
        }).map(function (line) {
          const parts = line.split(/\t|,|;/).map(function (part) { return part.trim(); });
          if (parts.length >= 2) return { name: parts[0], smarts: parts[1] };
          const match = line.match(/^(.+?)\s+(\[[^\]]+\].*|[A-Za-z0-9()[\]=#@+*\-\\/]+)$/);
          return match ? { name: match[1], smarts: match[2] } : {};
        });
      }
      if (!rows.length) throw new Error("无法识别数据格式，请提供 JSON、CSV 或 SMARTS 文本");
      const report = importRows(rows, kind, source, looksLikeUrl(input) ? input.trim() : "local-text", normalizer);
      const message = source + " 导入完成：新增 " + report.added + "、更新 " + report.updated + "、跳过 " + report.skipped + "、错误 " + report.errors.length;
      notify(message + (report.errors.length ? "（详情见数据源面板）" : ""));
      return report;
    } catch (error) {
      const report = emptyReport(error);
      notify("外部导入失败，继续使用内置数据：" + report.errors[0], "error");
      return report;
    }
  }
  function importFunctionalGroupsFromSmarts(urlOrText) {
    return runImport(urlOrText, "smarts", "group", "smarts", normalizeGroup);
  }
  function importFunctionalGroupsFromRDKitTsv(urlOrText) {
    return runImport(urlOrText, "rdkit", "group", "tsv", normalizeGroup);
  }
  function importZenodoFunctionalGroups(url) {
    return runImport(url, "zenodo", "group", "json-or-csv", normalizeGroup);
  }
  function importRadicalsFromRadLogk(url) {
    return runImport(url, "radlogk", "radical", "csv", normalizeRadical);
  }
  function importRadicalsFromNIST(url) {
    return runImport(url, "nist", "radical", "json-or-csv", normalizeRadical);
  }
  function localPubChemFallback(smarts) {
    return getFunctionalGroups().filter(function (group) {
      return String(group.smarts || "").trim() === String(smarts || "").trim();
    }).slice(0, 10).map(function (group) {
      return { id: group.id, name: group.name, nameEn: group.nameEn, smiles: group.exampleSmiles, source: group.source || "builtin" };
    });
  }
  async function queryPubChemBySmarts(smarts, limit) {
    const max = Math.max(1, Math.min(50, Number(limit) || 10));
    const local = localPubChemFallback(smarts);
    const targetKey = "smarts=" + String(smarts) + "&limit=" + max;
    const cached = getQueryCache("pubchem", targetKey);
    if (!getApiBaseURL()) return cached || local;
    try {
      const data = await getJson("https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/fastsubstructure/smarts/" +
        encodeURIComponent(smarts) + "/cids/JSON?MaxRecords=" + max);
      const cids = data && data.IdentifierList && data.IdentifierList.CID;
      if (!Array.isArray(cids) || cids.some(function (cid) { return !Number.isInteger(Number(cid)) || Number(cid) < 1; })) {
        throw new Error("PubChem 响应 schema 无效");
      }
      if (!cids.length) return [];
      const propertyData = await getJson("https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/cid/" +
        cids.slice(0, max).join(",") + "/property/IUPACName,CanonicalSMILES,IsomericSMILES,MolecularFormula,MolecularWeight/JSON");
      const rows = propertyData && propertyData.PropertyTable && propertyData.PropertyTable.Properties;
      if (!Array.isArray(rows) || rows.some(function (row) {
        return !row || !Number.isInteger(Number(row.CID)) || typeof row.MolecularFormula !== "string" ||
          typeof (row.IsomericSMILES || row.CanonicalSMILES) !== "string";
      })) throw new Error("PubChem PropertyTable.Properties 响应 schema 无效");
      const candidates = rows.slice(0, max).map(function (row) {
        return {
          cid: Number(row.CID), nameEn: String(row.IUPACName || ""),
          formula: row.MolecularFormula, smiles: row.IsomericSMILES || row.CanonicalSMILES,
          molarMass: Number(row.MolecularWeight), source: "pubchem"
        };
      });
      putQueryCache("pubchem", targetKey, candidates);
      return candidates;
    } catch (error) {
      notify("PubChem 查询失败，已返回本地示例：" + error.message, "error");
      return cached || local;
    }
  }
  async function queryChEMBLBySmarts(smarts, limit) {
    const max = Math.max(1, Math.min(50, Number(limit) || 10));
    const local = localPubChemFallback(smarts);
    const targetKey = "smarts=" + String(smarts) + "&limit=" + max;
    const cached = getQueryCache("chembl", targetKey);
    if (!getApiBaseURL()) return cached || local;
    try {
      const data = await getJson("https://www.ebi.ac.uk/chembl/api/data/substructure/" +
        encodeURIComponent(smarts) + ".json?limit=" + max);
      const items = data && (data.molecules || data.compounds);
      if (!Array.isArray(items) || items.some(function (item) {
        return !item || typeof (item.molecule_chembl_id || item.id) !== "string";
      })) throw new Error("ChEMBL 响应 schema 无效");
      const candidates = items.slice(0, max).map(function (item) {
        const structure = item.molecule_structures || {};
        return { id: item.molecule_chembl_id || item.id || "", nameEn: item.pref_name || "",
          smiles: structure.canonical_smiles || "", formula: item.molecule_properties && item.molecule_properties.full_molformula || "",
          source: "chembl" };
      });
      putQueryCache("chembl", targetKey, candidates);
      return candidates;
    } catch (error) {
      notify("ChEMBL 查询失败，已返回本地示例：" + error.message, "error");
      return cached || local;
    }
  }
  async function queryChEBIByName(name) {
    const local = getRadicals().filter(function (radical) {
      return radical.name.toLowerCase().indexOf(String(name).toLowerCase()) >= 0 ||
        radical.nameEn.toLowerCase().indexOf(String(name).toLowerCase()) >= 0;
    }).map(function (radical) {
      return { id: radical.id, name: radical.name, nameEn: radical.nameEn, formula: radical.formula, smiles: radical.smiles, source: radical.source };
    });
    const targetKey = "name=" + String(name);
    const cached = getQueryCache("chebi", targetKey);
    if (!getApiBaseURL()) return cached || local;
    try {
      const data = await getJson("https://www.ebi.ac.uk/ols4/api/search?q=" + encodeURIComponent(name) + "&ontology=chebi");
      const results = data && data._embedded && data._embedded.docs;
      if (!Array.isArray(results) || results.some(function (entry) {
        return !entry || !(entry.obo_id || entry.oboId || entry.iri) || !(entry.label || entry.title);
      })) throw new Error("ChEBI OLS4 _embedded.docs 响应 schema 无效");
      const candidates = results.slice(0, 20).map(function (entry) {
        return { id: String(entry.obo_id || entry.oboId || entry.iri || ""),
          nameEn: String(entry.label || entry.title || ""), description: Array.isArray(entry.description) ? entry.description[0] : "",
          source: "chebi" };
      });
      putQueryCache("chebi", targetKey, candidates);
      return candidates;
    } catch (error) {
      notify("ChEBI 查询失败，已返回本地数据：" + error.message, "error");
      return cached || local;
    }
  }
  function matchFunctionalGroups(molecule, fragmentIds, groupCatalog) {
    const smiles = String(molecule && molecule.smiles || "");
    const fragments = new Set((fragmentIds || molecule && molecule.fragments || []).map(function (id) { return String(id).toLowerCase(); }));
    const groups = Array.isArray(groupCatalog) ? groupCatalog : getFunctionalGroups();
    const checks = {
      carboxyl: /C\(=O\)(?:O|\[O[+-]?\])/.test(smiles),
      ester: /C\(=O\)O[Cc]/.test(smiles),
      amide: /C\(=O\)N/.test(smiles),
      ketone: /[Cc]C\(=O\)[Cc]/.test(smiles),
      aldehyde: /(?:^|[Cc])C=O(?:$|[.)])/.test(smiles),
      carbonyl: /C=O/.test(smiles),
      ether: /[Cc]O[Cc]/.test(smiles),
      hydroxyl: /O(?:$|\))/.test(smiles) || /O\]?$/.test(smiles),
      phenol: /c1ccccc1O|Oc1ccccc1/.test(smiles),
      phenyl: /c1ccccc1/.test(smiles),
      benzene: /c1ccccc1/.test(smiles),
      nitro: /\[N\+\].*=\[O-\]|N\(=O\)=O/.test(smiles),
      cyano: /C#N/.test(smiles),
      thiol: /S(?:$|\))/.test(smiles),
      sulfonic: /S\(=O\)\(=O\)O/.test(smiles),
      acylHalide: /C\(=O\)[FClBrI]/.test(smiles),
      alkene: /C=C|c=c/.test(smiles),
      alkyne: /C#C/.test(smiles),
      amino: /N(?:$|\))/.test(smiles),
      methyl: /(?:^|[([])C(?:$|[)])/.test(smiles),
      ethyl: /CC(?!\()/.test(smiles)
    };
    const names = [];
    groups.forEach(function (group) {
      const id = group.id.replace(/^ext-/, "");
      const smartsLiteral = String(group.smarts || "").replace(/\[#6\]/g, "C").replace(/\[#7\]/g, "N")
        .replace(/\[#8\]/g, "O").replace(/\[([A-Z][a-z]?)[^\]]*\]/g, "$1");
      const basePattern = builtinGroups.find(function (builtin) { return builtin.smarts === group.smarts; });
      const patternMatched = basePattern ? checks[basePattern.id] === true :
        (!Object.prototype.hasOwnProperty.call(checks, group.id) && smartsLiteral.length >= 2 && smiles.indexOf(smartsLiteral) >= 0);
      const matched = fragments.has(group.id.toLowerCase()) || fragments.has(id.toLowerCase()) || checks[group.id] === true ||
        patternMatched ||
        (group.exampleSmiles && smiles && smiles === group.exampleSmiles);
      if (matched && names.indexOf(group.name) === -1) names.push(group.name);
    });
    return names;
  }
  function sourcesStatus() {
    const cache = readCache(), records = Object.keys(cache).map(function (key) { return cache[key]; }).filter(Boolean);
    const lastImport = records.reduce(function (latest, record) { return Math.max(latest, Number(record.importedAt) || 0); }, 0);
    return {
      functionalGroupCount: getFunctionalGroups().length, radicalCount: getRadicals().length,
      cachedSources: records.map(function (record) { return record.source; }).filter(function (v, i, a) { return a.indexOf(v) === i; }),
      lastImport: lastImport, externalGroupCount: cachedEntries("group").length, externalRadicalCount: cachedEntries("radical").length,
      apiBaseURL: getApiBaseURL()
    };
  }
  function setOnSale(kind, id, enabled) {
    const cache = readCache();
    let found = false;
    Object.keys(cache).forEach(function (key) {
      const record = cache[key];
      if (!record || record.kind !== kind || !Array.isArray(record.entries)) return;
      record.entries.forEach(function (entry) {
        if (entry.id === id) { entry.onSale = Boolean(enabled); found = true; }
      });
    });
    if (!found) return false;
    return writeCache(cache);
  }
  function clearExternalCache() {
    try {
      localStorage.removeItem(CACHE_KEY);
      window.dispatchEvent(new CustomEvent("chemgame:externaldata"));
      return true;
    } catch (error) {
      notify("清理外部缓存失败：" + error.message, "error");
      return false;
    }
  }
  function listImportSources() { return SOURCE_CONFIG.map(function (item) { return Object.assign({}, item); }); }

  window.ChemDataImporters = {
    listImportSources: listImportSources,
    importFunctionalGroupsFromSmarts: importFunctionalGroupsFromSmarts,
    importFunctionalGroupsFromRDKitTsv: importFunctionalGroupsFromRDKitTsv,
    importZenodoFunctionalGroups: importZenodoFunctionalGroups,
    importRadicalsFromRadLogk: importRadicalsFromRadLogk,
    importRadicalsFromNIST: importRadicalsFromNIST,
    queryPubChemBySmarts: queryPubChemBySmarts,
    queryChEMBLBySmarts: queryChEMBLBySmarts,
    queryChEBIByName: queryChEBIByName,
    getFunctionalGroups: getFunctionalGroups,
    getRadicals: getRadicals,
    formulaFromSmiles: formulaFromSmiles,
    matchFunctionalGroups: matchFunctionalGroups,
    sourcesStatus: sourcesStatus,
    setOnSale: setOnSale,
    clearExternalCache: clearExternalCache,
    setApiBaseURL: setApiBaseURL,
    getApiBaseURL: getApiBaseURL
  };
}());
