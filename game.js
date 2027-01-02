/* game.js — 完整版 */
(function () {
  "use strict";

  const STORAGE_KEY = "chemgame.v3";
  const API_KEY_STORAGE = "chemgame.apiKey";
  const API_BASE_URL_STORAGE = "chemgame.apiBaseUrl";
  const INITIAL_CURRENCY = 100;
  const LOOT_SAVE_COST = 50;
  const MAX_MOLECULES = 30;
  const PYROLYSIS_SHIELD_MS = 3000;
  const GAS_FIELD_DURATION = 20000;
  const AI_BACKOFF_MS = 30000;
  const MAX_GROUP_COPIES = 26;

  const ELEMENTS = {
    H: 1.008, He: 4.003, Li: 6.94, Be: 9.012, B: 10.81, C: 12.011, N: 14.007, O: 15.999,
    F: 18.998, Ne: 20.180, Na: 22.990, Mg: 24.305, Al: 26.982, Si: 28.085, P: 30.974,
    S: 32.06, Cl: 35.45, Ar: 39.948, K: 39.098, Ca: 40.078, Cr: 51.996, Mn: 54.938,
    Fe: 55.845, Cu: 63.546, Zn: 65.38, Br: 79.904, Kr: 83.798, Ag: 107.868, I: 126.904,
    Xe: 131.293, Ba: 137.327
  };

  const VALENCE_TABLE = {
    C: [4], N: [3], O: [2], S: [2, 4, 6], P: [3, 5],
    F: [1], Cl: [1], Br: [1], I: [1], H: [1]
  };

  const FREE_ATOM_GROUPS = ["fluoro", "chloro", "bromo", "iodo"];

  /* 组装页原子积木：免费无限使用（氢按剩余价自动补全）。 */

  /* 组装页官能团检测结果（chem-core 中文名）→ 官能团积木模板 id。
     无对应积木的类别（仲胺/叔胺/季铵/芳香杂环/脂环烃/烷烃等）不在表中，不参与储备校验。 */
  const GROUP_CN_TO_TEMPLATE = {
    "羟基": ["hydroxyl"], "酚羟基": ["phenol", "hydroxyl"], "羧基": ["carboxyl"],
    "醛基": ["aldehyde"], "酮羰基": ["ketone", "carbonyl"], "羰基": ["carbonyl", "ketone"],
    "氨基": ["amino"], "硝基": ["nitro"], "磺酸基": ["sulfonic"], "巯基": ["thiol"],
    "氰基": ["cyano"], "酯基": ["ester"], "酰胺基": ["amide"], "酰卤": ["acylHalide"],
    "醚键": ["ether"], "烯基": ["alkene"], "炔基": ["alkyne"], "苯环": ["benzene", "phenyl"]
  };

  const GROUP_TEMPLATES = [
    { id: "hydroxyl", name: "-OH 羟基", formulaContribution: "OH", connectionPoints: 1, maxExternalBondOrder: 1, atomCount: 2, atoms: [{ symbol: "O" }], edges: [], connectionAtoms: [0], category: "羟基", price: 40, rarity: "common", description: "醇/酚类羟基", smarts: "[OX2H]" },
    { id: "carboxyl", name: "-COOH 羧基", formulaContribution: "CO2H", connectionPoints: 1, maxExternalBondOrder: 1, atomCount: 4, atoms: [{ symbol: "C" }, { symbol: "O" }, { symbol: "O" }], edges: [{ from: 0, to: 1, type: "double" }, { from: 0, to: 2, type: "single" }], connectionAtoms: [0], category: "羧基", price: 60, rarity: "common", description: "羧酸官能团", smarts: "[CX3](=O)[OX2H1]" },
    { id: "aldehyde", name: "-CHO 醛基", formulaContribution: "CHO", connectionPoints: 1, maxExternalBondOrder: 1, atomCount: 3, atoms: [{ symbol: "C" }, { symbol: "O" }], edges: [{ from: 0, to: 1, type: "double" }], connectionAtoms: [0], category: "醛基", price: 55, rarity: "common", description: "醛类官能团", smarts: "[CX3H1](=O)" },
    { id: "ketone", name: "酮羰基", formulaContribution: "CO", connectionPoints: 2, maxExternalBondOrder: 2, atomCount: 2, atoms: [{ symbol: "C" }, { symbol: "O" }], edges: [{ from: 0, to: 1, type: "double" }], connectionAtoms: [0, 0], category: "羰基", price: 65, rarity: "common", description: "酮羰基", smarts: "[#6][CX3](=O)[#6]" },
    { id: "amino", name: "-NH2 氨基", formulaContribution: "NH2", connectionPoints: 1, maxExternalBondOrder: 1, atomCount: 3, atoms: [{ symbol: "N" }], edges: [], connectionAtoms: [0], category: "氨基", price: 50, rarity: "common", description: "伯胺氨基", smarts: "[NX3H2]" },
    { id: "nitro", name: "-NO2 硝基", formulaContribution: "NO2", connectionPoints: 1, maxExternalBondOrder: 1, atomCount: 3, atoms: [{ symbol: "N" }, { symbol: "O" }, { symbol: "O" }], edges: [{ from: 0, to: 1, type: "double" }, { from: 0, to: 2, type: "double" }], connectionAtoms: [0], category: "硝基", price: 80, rarity: "rare", description: "硝基", smarts: "[N+](=O)[O-]" },
    { id: "sulfonic", name: "-SO3H 磺酸基", formulaContribution: "SO3H", connectionPoints: 1, maxExternalBondOrder: 1, atomCount: 5, atoms: [{ symbol: "S" }, { symbol: "O" }, { symbol: "O" }, { symbol: "O" }], edges: [{ from: 0, to: 1, type: "double" }, { from: 0, to: 2, type: "double" }, { from: 0, to: 3, type: "single" }], connectionAtoms: [0], category: "磺酸基", price: 120, rarity: "rare", description: "磺酸基", smarts: "S(=O)(=O)[OX2H1]" },
    { id: "thiol", name: "-SH 巯基", formulaContribution: "SH", connectionPoints: 1, maxExternalBondOrder: 1, atomCount: 2, atoms: [{ symbol: "S" }], edges: [], connectionAtoms: [0], category: "巯基", price: 55, rarity: "common", description: "巯基", smarts: "[SX2H]" },
    { id: "cyano", name: "-C≡N 氰基", formulaContribution: "CN", connectionPoints: 1, maxExternalBondOrder: 1, atomCount: 2, atoms: [{ symbol: "C" }, { symbol: "N" }], edges: [{ from: 0, to: 1, type: "triple" }], connectionAtoms: [0], category: "氰基", price: 90, rarity: "rare", description: "氰基，连接点碳端", smarts: "[CX2]#[NX1]" },
    { id: "ester", name: "-COOR 酯基", formulaContribution: "CO2", connectionPoints: 2, maxExternalBondOrder: 2, atomCount: 3, atoms: [{ symbol: "C" }, { symbol: "O" }, { symbol: "O" }], edges: [{ from: 0, to: 1, type: "double" }, { from: 0, to: 2, type: "single" }], connectionAtoms: [0, 2], category: "酯基", price: 110, rarity: "rare", description: "酯基", smarts: "C(=O)[OX2][#6]" },
    { id: "amide", name: "-CONH2 酰胺基", formulaContribution: "CONH2", connectionPoints: 1, maxExternalBondOrder: 1, atomCount: 5, atoms: [{ symbol: "C" }, { symbol: "O" }, { symbol: "N" }], edges: [{ from: 0, to: 1, type: "double" }, { from: 0, to: 2, type: "single" }], connectionAtoms: [0], category: "酰胺", price: 95, rarity: "rare", description: "酰胺基", smarts: "[NX3][CX3](=[OX1])" },
    { id: "acylHalide", name: "-COX 酰卤", formulaContribution: "COCl", connectionPoints: 1, maxExternalBondOrder: 1, atomCount: 3, atoms: [{ symbol: "C" }, { symbol: "O" }, { symbol: "Cl" }], edges: [{ from: 0, to: 1, type: "double" }, { from: 0, to: 2, type: "single" }], connectionAtoms: [0], category: "酰卤", price: 100, rarity: "rare", description: "酰卤", smarts: "C(=O)[F,Cl,Br,I]" },
    { id: "carbonyl", name: "-C=O 羰基", formulaContribution: "CO", connectionPoints: 2, maxExternalBondOrder: 2, atomCount: 2, atoms: [{ symbol: "C" }, { symbol: "O" }], edges: [{ from: 0, to: 1, type: "double" }], connectionAtoms: [0, 0], category: "羰基", price: 70, rarity: "common", description: "通用羰基", smarts: "[CX3]=[OX1]" },
    { id: "alkene", name: "烯基 C=C", formulaContribution: "C2H2", connectionPoints: 2, maxExternalBondOrder: 2, atomCount: 4, atoms: [{ symbol: "C" }, { symbol: "C" }], edges: [{ from: 0, to: 1, type: "double" }], connectionAtoms: [0, 1], category: "烯基", price: 45, rarity: "common", description: "烯基", smarts: "[CX3]=[CX3]" },
    { id: "alkyne", name: "炔基 C≡C", formulaContribution: "C2", connectionPoints: 2, maxExternalBondOrder: 2, atomCount: 2, atoms: [{ symbol: "C" }, { symbol: "C" }], edges: [{ from: 0, to: 1, type: "triple" }], connectionAtoms: [0, 1], category: "炔基", price: 60, rarity: "common", description: "炔基", smarts: "[CX2]#[CX2]" },
    { id: "phenol", name: "酚羟基 Ar-OH", formulaContribution: "OH", connectionPoints: 1, maxExternalBondOrder: 1, atomCount: 2, atoms: [{ symbol: "O" }], edges: [], connectionAtoms: [0], category: "酚羟基", price: 70, rarity: "common", description: "酚羟基", smarts: "[OX2H][c]" },
    { id: "phenyl", name: "苯基 C6H5-", formulaContribution: "C6H5", connectionPoints: 1, maxExternalBondOrder: 1, atomCount: 11, atoms: [{ symbol: "C", aromatic: true }, { symbol: "C", aromatic: true }, { symbol: "C", aromatic: true }, { symbol: "C", aromatic: true }, { symbol: "C", aromatic: true }, { symbol: "C", aromatic: true }], edges: [{ from: 0, to: 1, type: "aromatic" }, { from: 1, to: 2, type: "aromatic" }, { from: 2, to: 3, type: "aromatic" }, { from: 3, to: 4, type: "aromatic" }, { from: 4, to: 5, type: "aromatic" }, { from: 5, to: 0, type: "aromatic" }], connectionAtoms: [0], category: "芳基", price: 150, rarity: "rare", description: "苯基", smarts: "c1ccccc1" },
    { id: "benzene", name: "苯环 C6H5-", formulaContribution: "C6H5", connectionPoints: 1, maxExternalBondOrder: 1, atomCount: 11, atoms: [{ symbol: "C", aromatic: true }, { symbol: "C", aromatic: true }, { symbol: "C", aromatic: true }, { symbol: "C", aromatic: true }, { symbol: "C", aromatic: true }, { symbol: "C", aromatic: true }], edges: [{ from: 0, to: 1, type: "aromatic" }, { from: 1, to: 2, type: "aromatic" }, { from: 2, to: 3, type: "aromatic" }, { from: 3, to: 4, type: "aromatic" }, { from: 4, to: 5, type: "aromatic" }, { from: 5, to: 0, type: "aromatic" }], connectionAtoms: [0], category: "芳基", price: 150, rarity: "rare", description: "苯环", smarts: "c1ccccc1" },
    { id: "methyl", name: "甲基 -CH3", formulaContribution: "CH3", connectionPoints: 1, maxExternalBondOrder: 1, atomCount: 4, atoms: [{ symbol: "C" }], edges: [], connectionAtoms: [0], category: "烷基", price: 35, rarity: "common", description: "甲基", smarts: "[CH3]" },
    { id: "ethyl", name: "乙基 -C2H5", formulaContribution: "C2H5", connectionPoints: 1, maxExternalBondOrder: 1, atomCount: 7, atoms: [{ symbol: "C" }, { symbol: "C" }], edges: [{ from: 0, to: 1, type: "single" }], connectionAtoms: [0], category: "烷基", price: 50, rarity: "common", description: "乙基", smarts: "[CH2][CH3]" },
    { id: "ether", name: "-O- 醚键", formulaContribution: "O", connectionPoints: 2, maxExternalBondOrder: 2, atomCount: 1, atoms: [{ symbol: "O" }], edges: [], connectionAtoms: [0, 0], category: "醚键", price: 65, rarity: "common", description: "桥接两个碳", smarts: "[OD2]([#6])[#6]" },
    { id: "fluoro", name: "-F 氟", formulaContribution: "F", connectionPoints: 1, maxExternalBondOrder: 1, atomCount: 1, atoms: [{ symbol: "F" }], edges: [], connectionAtoms: [0], category: "卤素", price: 0, rarity: "common", description: "氟取代基（免费）", smarts: "[F]" },
    { id: "chloro", name: "-Cl 氯", formulaContribution: "Cl", connectionPoints: 1, maxExternalBondOrder: 1, atomCount: 1, atoms: [{ symbol: "Cl" }], edges: [], connectionAtoms: [0], category: "卤素", price: 0, rarity: "common", description: "氯取代基（免费）", smarts: "[Cl]" },
    { id: "bromo", name: "-Br 溴", formulaContribution: "Br", connectionPoints: 1, maxExternalBondOrder: 1, atomCount: 1, atoms: [{ symbol: "Br" }], edges: [], connectionAtoms: [0], category: "卤素", price: 0, rarity: "common", description: "溴取代基（免费）", smarts: "[Br]" },
    { id: "iodo", name: "-I 碘", formulaContribution: "I", connectionPoints: 1, maxExternalBondOrder: 1, atomCount: 1, atoms: [{ symbol: "I" }], edges: [], connectionAtoms: [0], category: "卤素", price: 0, rarity: "common", description: "碘取代基（免费）", smarts: "[I]" }
  ];

  const DEFAULT_PROPERTIES = {
    acidity: 0, basicity: 0, oxidizability: 1, reducibility: 1,
    stability: 6, flammability: 4, toxicity: 1, corrosiveness: 1,
    decompositionTemperature: 400, notes: ""
  };

  const TOOLS = [
    { id: "alcohol_lamp", name: "酒精灯", type: "temperature", delta: 30, price: 0, cooldown: 8000, color: "#fb923c", description: "+30°C" },
    { id: "heat_pack", name: "加热包", type: "temperature", delta: 40, price: 35, cooldown: 10000, color: "#fb923c", description: "+40°C" },
    { id: "bunsen_burner", name: "本生灯", type: "temperature", delta: 60, price: 55, cooldown: 12000, color: "#f97316", description: "+60°C" },
    { id: "heating_mantle", name: "电热套", type: "temperature", delta: 80, price: 70, cooldown: 14000, color: "#ef4444", description: "+80°C" },
    { id: "ice_bath", name: "冰水浴", type: "temperature", delta: -30, price: 35, cooldown: 10000, color: "#38bdf8", description: "-30°C" },
    { id: "dry_ice", name: "干冰", type: "temperature", delta: -50, price: 55, cooldown: 12000, color: "#38bdf8", description: "-50°C" },
    { id: "liquid_nitrogen", name: "液氮", type: "temperature", delta: -100, price: 85, cooldown: 15000, color: "#60a5fa", description: "-100°C" },
    { id: "nitrogen_shield", name: "氮气保护", type: "shield", delta: 0, gas: "N2", price: 120, cooldown: 20000, duration: 15000, color: "#a3e635", description: "15秒护盾，随后20秒冷却" },
    { id: "argon_shield", name: "氩气保护", type: "shield", delta: 0, gas: "Ar", price: 150, cooldown: 20000, duration: 15000, color: "#a3e635", description: "15秒护盾，随后20秒冷却" },
    { id: "helium_shield", name: "氦气保护", type: "shield", delta: 0, gas: "He", price: 160, cooldown: 20000, duration: 15000, color: "#a3e635", description: "15秒护盾，随后20秒冷却" },
    { id: "pyrolysis", name: "热裂解反应器", type: "pyrolysis", delta: 0, price: 90, cooldown: 25000, color: "#fb923c", description: "主动触发热裂解（需≥100°C）" }
  ];

  const FRAGMENTS = [
    { id: "methyl", name: "甲基", formulaContribution: "CH3", category: "烷基", price: 25 },
    { id: "methylene", name: "亚甲基", formulaContribution: "CH2", category: "烷基", price: 20 },
    { id: "hydroxyl", name: "羟基", formulaContribution: "OH", category: "羟基", price: 25 },
    { id: "carbonyl", name: "羰基", formulaContribution: "CO", category: "羰基", price: 30 },
    { id: "carboxyl", name: "羧基", formulaContribution: "CO2H", category: "羧基", price: 40 },
    { id: "amino", name: "氨基", formulaContribution: "NH2", category: "氨基", price: 30 },
    { id: "vinyl", name: "乙烯基", formulaContribution: "C2H3", category: "烯基", price: 35 },
    { id: "phenyl", name: "苯基", formulaContribution: "C6H5", category: "芳基", price: 55 },
    { id: "methyl-radical", name: "甲基自由基碎片", formulaContribution: "CH3", category: "自由基", price: 45 },
    { id: "hydroxy-radical", name: "羟基自由基碎片", formulaContribution: "OH", category: "自由基", price: 45 }
  ];

  const AMMUNITION = [
    { id: "hcl", name: "盐酸", formula: "HCl", type: "acid", price: 45, color: "#fb7185", cooldownMs: 1050, description: "强酸" },
    { id: "hbr", name: "氢溴酸", formula: "HBr", type: "acid", price: 55, color: "#fb7185", cooldownMs: 1050, description: "强酸" },
    { id: "hf", name: "氢氟酸", formula: "HF", type: "acid", price: 55, color: "#fb7185", cooldownMs: 1050, description: "弱酸" },
    { id: "hclo4", name: "高氯酸", formula: "HClO4", type: "acid", price: 75, color: "#fb7185", cooldownMs: 1100, description: "强酸/氧化性" },
    { id: "h2so4", name: "浓硫酸", formula: "H2SO4", type: "acid", price: 60, color: "#fb7185", cooldownMs: 1100, description: "强酸/脱水" },
    { id: "hno3", name: "浓硝酸", formula: "HNO3", type: "acid", price: 55, color: "#fb7185", cooldownMs: 1100, description: "强酸/氧化性" },
    { id: "naoh", name: "氢氧化钠", formula: "NaOH", type: "base", price: 45, color: "#60a5fa", cooldownMs: 1050, description: "强碱" },
    { id: "koh", name: "氢氧化钾", formula: "KOH", type: "base", price: 50, color: "#60a5fa", cooldownMs: 1050, description: "强碱" },
    { id: "baoh2", name: "氢氧化钡", formula: "Ba(OH)2", type: "base", price: 60, color: "#60a5fa", cooldownMs: 1100, description: "强碱" },
    { id: "nanh2", name: "氨基钠", formula: "NaNH2", type: "base", price: 65, color: "#60a5fa", cooldownMs: 1100, description: "强碱" },
    { id: "caoh2", name: "氢氧化钙", formula: "Ca(OH)2", type: "base", price: 55, color: "#60a5fa", cooldownMs: 1050, description: "中强碱" },
    { id: "kmno4", name: "高锰酸钾", formula: "KMnO4", type: "oxidizer", price: 65, color: "#c084fc", cooldownMs: 1150, description: "强氧化剂" },
    { id: "h2o2", name: "过氧化氢", formula: "H2O2", type: "oxidizer", price: 50, color: "#c084fc", cooldownMs: 1050, description: "氧化剂" },
    { id: "k2cr2o7", name: "重铬酸钾", formula: "K2Cr2O7", type: "oxidizer", price: 70, color: "#c084fc", cooldownMs: 1150, description: "强氧化剂" },
    { id: "o3-oxidizer", name: "臭氧", formula: "O3", type: "oxidizer", price: 60, color: "#c084fc", cooldownMs: 1150, description: "极强氧化剂" },
    { id: "na2o2", name: "过氧化钠", formula: "Na2O2", type: "oxidizer", price: 55, color: "#c084fc", cooldownMs: 1100, description: "强氧化剂" },
    { id: "naclo", name: "次氯酸钠", formula: "NaClO", type: "oxidizer", price: 50, color: "#c084fc", cooldownMs: 1050, description: "氧化剂" },
    { id: "oxygen", name: "氧气", formula: "O2", type: "oxidizer", price: 35, color: "#c084fc", cooldownMs: 1000, description: "助燃/氧化" },
    { id: "h2", name: "氢气", formula: "H2", type: "reducer", price: 35, color: "#34d399", cooldownMs: 1000, description: "还原剂" },
    { id: "zn", name: "锌粉", formula: "Zn", type: "reducer", price: 40, color: "#34d399", cooldownMs: 1000, description: "还原剂" },
    { id: "na2so3", name: "亚硫酸钠", formula: "Na2SO3", type: "reducer", price: 45, color: "#34d399", cooldownMs: 1050, description: "还原剂" },
    { id: "nabh4", name: "硼氢化钠", formula: "NaBH4", type: "reducer", price: 60, color: "#34d399", cooldownMs: 1150, description: "强还原剂" },
    { id: "lialh4", name: "氢化铝锂", formula: "LiAlH4", type: "reducer", price: 75, color: "#34d399", cooldownMs: 1200, description: "强还原剂" },
    { id: "n2h4", name: "肼", formula: "N2H4", type: "reducer", price: 55, color: "#34d399", cooldownMs: 1100, description: "还原剂" },
    { id: "co-reducer", name: "一氧化碳", formula: "CO", type: "reducer", price: 45, color: "#34d399", cooldownMs: 1000, description: "还原剂" },
    { id: "water", name: "水", formula: "H2O", type: "neutral", price: 20, color: "#38bdf8", cooldownMs: 900, description: "水解" },
    { id: "catalyst", name: "催化剂", formula: "cat.", type: "catalyst", price: 65, color: "#e879f9", cooldownMs: 1200, description: "催化剂" },
    { id: "gas-f2", name: "氟气", formula: "F2", type: "active_gas", price: 130, color: "#a78bfa", cooldownMs: 1500, description: "室温剧烈反应，生成气体域" },
    { id: "gas-cl2", name: "氯气", formula: "Cl2", type: "active_gas", price: 110, color: "#a78bfa", cooldownMs: 1400, description: "卤代/加成，生成气体域" },
    { id: "gas-o3", name: "臭氧气体", formula: "O3", type: "active_gas", price: 140, color: "#a78bfa", cooldownMs: 1600, description: "强氧化气体域" },
    { id: "gas-o2", name: "氧气域", formula: "O2", type: "active_gas", price: 80, color: "#a78bfa", cooldownMs: 1200, description: "助燃气体域" },
    { id: "gas-h2", name: "氢气域", formula: "H2", type: "active_gas", price: 90, color: "#a78bfa", cooldownMs: 1200, description: "还原性气体域" },
    { id: "gas-nh3", name: "氨气", formula: "NH3", type: "active_gas", price: 100, color: "#a78bfa", cooldownMs: 1300, description: "碱性气体域" },
    { id: "gas-so2", name: "二氧化硫", formula: "SO2", type: "active_gas", price: 110, color: "#a78bfa", cooldownMs: 1400, description: "酸性还原气体域" },
    { id: "methyl-radical", name: "甲基自由基", formula: "CH3·", type: "radical", effectId: "methyl", price: 65, color: "#fbbf24", cooldownMs: 1350, description: "目标分解温度-20°C" },
    { id: "hydroxyl-radical", name: "羟基自由基", formula: "·OH", type: "radical", effectId: "hydroxyl", price: 65, color: "#fbbf24", cooldownMs: 1350, description: "目标稳定性-2、氧化性+2" },
    { id: "chlorine-radical", name: "氯自由基", formula: "Cl·", type: "radical", effectId: "chlorine", price: 60, color: "#fbbf24", cooldownMs: 1300, description: "目标毒性+2、易燃性-1" },
    { id: "phenyl-radical", name: "苯基自由基", formula: "C6H5·", type: "radical", effectId: "phenyl", price: 75, color: "#fbbf24", cooldownMs: 1400, description: "下一发冷却-30%，8秒" },
    { id: "allyl-radical", name: "烯丙基自由基", formula: "C3H5·", type: "radical", effectId: "allyl", price: 70, color: "#fbbf24", cooldownMs: 1350, description: "移动速度+15%，8秒" },
    { id: "amino-radical", name: "氨基自由基", formula: "·NH2", type: "radical", effectId: "amino", price: 65, color: "#fbbf24", cooldownMs: 1350, description: "目标碱性+2、酸性-1" },
    { id: "carboxyl-radical", name: "羧基自由基", formula: "·COOH", type: "radical", effectId: "carboxyl", price: 75, color: "#fbbf24", cooldownMs: 1400, description: "目标酸性+2" },
    { id: "peroxy-radical", name: "过氧自由基", formula: "ROO·", type: "radical", effectId: "peroxy", price: 70, color: "#fbbf24", cooldownMs: 1400, description: "目标氧化性+2、稳定性-1" }
  ];

  const RADICAL_EFFECTS = [
    { id: "methyl", name: "甲基自由基", description: "目标分解温度 −20°C（最低 50°C）", apply: function (c) { alter(c, "decompositionTemperature", -20, 50, 2000); } },
    { id: "hydroxyl", name: "羟基自由基", description: "目标稳定性 −2、氧化性 +2", apply: function (c) { alter(c, "stability", -2); alter(c, "oxidizability", 2); } },
    { id: "chlorine", name: "氯自由基", description: "目标毒性 +2、易燃性 −1", apply: function (c) { alter(c, "toxicity", 2); alter(c, "flammability", -1); } },
    { id: "phenyl", name: "苯基自由基", description: "触发者下一发子弹冷却缩短 30%，持续 8 秒", apply: function (c) { c.actorBuffs = c.actorBuffs || {}; c.actorBuffs.cooldownMultiplier = 0.7; c.actorBuffs.expiresAt = Date.now() + 8000; } },
    { id: "allyl", name: "烯丙基自由基", description: "触发者移动速度 +15%，持续 8 秒", apply: function (c) { c.actorBuffs = c.actorBuffs || {}; c.actorBuffs.speedMultiplier = 1.15; c.actorBuffs.expiresAt = Date.now() + 8000; } },
    { id: "amino", name: "氨基自由基", description: "目标碱性 +2、酸性 −1", apply: function (c) { alter(c, "basicity", 2); alter(c, "acidity", -1); } },
    { id: "carboxyl", name: "羧基自由基", description: "目标酸性 +2", apply: function (c) { alter(c, "acidity", 2); } },
    { id: "peroxy", name: "过氧自由基", description: "目标氧化性 +2、稳定性 −1", apply: function (c) { alter(c, "oxidizability", 2); alter(c, "stability", -1); } },
    { id: "benzyl", name: "苄基自由基", description: "目标稳定性 −1", apply: function (c) { alter(c, "stability", -1); } },
    { id: "phenoxy", name: "苯氧自由基", description: "目标氧化性 +2", apply: function (c) { alter(c, "oxidizability", 2); } },
    { id: "diazomethyl", name: "二氮甲基自由基", description: "目标稳定性 −1、氧化性 +1", apply: function (c) { alter(c, "stability", -1); alter(c, "oxidizability", 1); } },
    { id: "external", name: "外部自由基", description: "本地通用效果：目标稳定性 −1", apply: function (c) { alter(c, "stability", -1); } }
  ];

  function alter(context, key, amount, min, max) {
    if (!context || !context.target || !context.target.properties) return;
    const lower = min === undefined ? 0 : min;
    const upper = max === undefined ? 10 : max;
    context.target.properties[key] = Math.max(lower, Math.min(upper,
      (Number(context.target.properties[key]) || 0) + amount));
  }

  function getGroupTemplate(id) { return GROUP_TEMPLATES.find(function (item) { return item.id === id; }) || null; }
  function deepClone(value) { return JSON.parse(JSON.stringify(value)); }
  function escapeHtml(text) {
    return String(text == null ? "" : text).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function bondOrder(type) {
    return type === "double" ? 2 : type === "triple" ? 3 : type === "aromatic" ? 1.5 : type === "single" ? 1 : 0;
  }

  function parseFormula(formula) {
    if (typeof formula !== "string" || !formula.trim()) return null;
    const input = formula.replace(/[·•]/g, "");
    let index = 0;
    function parseGroup(nested) {
      const counts = {};
      let found = false;
      while (index < input.length) {
        const char = input[index];
        if (char === ")") {
          if (!nested) return null;
          index++;
          return { counts: counts, found: found };
        }
        if (char === "(") {
          index++;
          const inner = parseGroup(true);
          if (!inner || !inner.found) return null;
          let digits = "";
          while (/\d/.test(input[index] || "")) digits += input[index++];
          const multiplier = digits ? Number(digits) : 1;
          if (!Number.isSafeInteger(multiplier) || multiplier < 1) return null;
          Object.keys(inner.counts).forEach(function (element) {
            counts[element] = (counts[element] || 0) + inner.counts[element] * multiplier;
          });
          found = true;
          continue;
        }
        const match = input.slice(index).match(/^([A-Z][a-z]?)(\d*)/);
        if (!match || !Object.prototype.hasOwnProperty.call(ELEMENTS, match[1])) return null;
        index += match[1].length;
        let digits = "";
        while (/\d/.test(input[index] || "")) digits += input[index++];
        const amount = digits ? Number(digits) : 1;
        if (!Number.isSafeInteger(amount) || amount < 1) return null;
        counts[match[1]] = (counts[match[1]] || 0) + amount;
        found = true;
      }
      return nested ? null : { counts: counts, found: found };
    }
    const result = parseGroup(false);
    if (!result || !result.found || index !== input.length) return null;
    return result.counts;
  }
  function carbonCount(formula) {
    const counts = parseFormula(formula);
    return counts ? (counts.C || 0) : 0;
  }

  function validateNameFormulaConsistency(systematicName, formula, smiles) {
    if (!systematicName || !formula) return { valid: true, error: "" };
    const name = String(systematicName);
    const form = String(formula);
    const smi = String(smiles || "").replace(/\s+/g, "");

    if (/环己三烯/.test(name) && form !== "C6H6") {
      return { valid: false, error: "1,3,5-环己三烯（苯）的分子式必须是 C6H6，不能是 " + form };
    }
    if (form === "C6H6" && /环己三烯/.test(name)) {
      return { valid: true, error: "" };
    }
    if (/环己烯/.test(name) && form === "C6H6") {
      return { valid: false, error: "苯（C6H6）不能命名为环己烯" };
    }
    if (/苯/.test(name) && form === "C6H10") {
      return { valid: false, error: "苯的分子式应为 C6H6，不能是 C6H10" };
    }
    if (/^(c1ccccc1|C1=CC=CC=C1)$/i.test(smi) && form !== "C6H6") {
      return { valid: false, error: "纯苯环 SMILES 对应分子式必须是 C6H6" };
    }

    const c = carbonCount(form);
    if (c === 0 && /[甲乙丙丁戊己庚辛壬癸]|烷|烯|炔|苯|醇|酸|醛|酮|胺/.test(name)) {
      return { valid: false, error: "名称是有机物但化学式不含碳：" + form };
    }
    // 通用骨架一致性：阻断"乙酰胺 C2H5NO 被命名为乙烷"之类结构/名称不符
    if (typeof window !== "undefined" && window.ChemCore &&
        typeof window.ChemCore.validateChineseNameFormula === "function") {
      const check = window.ChemCore.validateChineseNameFormula(name, form);
      if (!check.valid) return check;
    }
    return { valid: true, error: "" };
  }
  function calcMolarMass(formula) {
    const counts = parseFormula(formula);
    if (!counts) return null;
    const mass = Object.keys(counts).reduce(function (sum, element) {
      return sum + ELEMENTS[element] * counts[element];
    }, 0);
    return Math.round((mass + Number.EPSILON) * 100) / 100;
  }

  function isOrganicFormula(formula) {
    const counts = parseFormula(formula);
    if (!counts || !counts.C) return false;

    const inorganic = [
      "CO", "CO2", "H2CO3", "CH2O3", "Na2CO3", "NaHCO3", "CaCO3", "K2CO3",
      "HCN", "NaCN", "KCN", "CS2", "CCl4"
    ];
    if (inorganic.indexOf(formula) !== -1) return false;

    const heavyKeys = Object.keys(counts).filter(function (k) { return k !== "H" && counts[k] > 0; });
    if ((counts.C || 0) === 1 && (counts.H || 0) === 2 && (counts.O || 0) === 3 &&
      heavyKeys.length === 2 && heavyKeys.indexOf("C") >= 0 && heavyKeys.indexOf("O") >= 0) {
      return false;
    }
    return true;
  }

  function orderFormula(counts) {
    const keys = Object.keys(counts).filter(function (key) { return counts[key] > 0; });
    keys.sort(function (a, b) {
      if (a === "C") return -1;
      if (b === "C") return 1;
      if (a === "H") return b === "C" ? 1 : -1;
      if (b === "H") return a === "C" ? -1 : 1;
      return a.localeCompare(b);
    });
    return keys.map(function (key) { return key + (counts[key] === 1 ? "" : counts[key]); }).join("");
  }

  function validateGraph(graph) {
    if (!graph || !Array.isArray(graph.nodes) || !Array.isArray(graph.edges) || !graph.nodes.length) {
      return { valid: false, error: "分子图必须包含节点和边数组" };
    }
    const nodes = new Map(), used = new Map(), connectionCount = new Map(), connectionOrder = new Map(), edgeKeys = new Set();
    const groupUsage = new Map();
    const slot = StorageAdapter.getActiveSlot();
    const limits = (slot && slot.fixedInventory && slot.fixedInventory.groups) || {};

    for (const node of graph.nodes) {
      if (!node || typeof node.id !== "string" || !node.id || nodes.has(node.id)) {
        return { valid: false, error: "节点 ID 缺失或重复" };
      }
      if (node.type === "atom") {
        if (!Object.prototype.hasOwnProperty.call(VALENCE_TABLE, node.symbol)) {
          return { valid: false, error: "不支持的原子：" + node.symbol };
        }
        used.set(node.id, 0);
      } else if (node.type === "group") {
        const template = getGroupTemplate(node.groupId);
        if (!template) return { valid: false, error: "找不到官能团模板：" + (node.groupId || "") };
        if (!isGroupOwned(node.groupId)) {
          return { valid: false, error: "尚未拥有官能团积木：" + template.name + "，请先前往商店购买" };
        }
        const isFree = FREE_ATOM_GROUPS.indexOf(node.groupId) !== -1;
        if (!isFree) {
          const count = (groupUsage.get(node.groupId) || 0) + 1;
          groupUsage.set(node.groupId, count);
          const max = Number(limits[node.groupId]) || 0;
          if (count > max) {
            return { valid: false, error: template.name + " 超出固定库存上限（当前最多 " + max + " 个）" };
          }
        }
        connectionCount.set(node.id, 0);
        connectionOrder.set(node.id, 0);
      } else {
        return { valid: false, error: "节点类型必须是 atom 或 group" };
      }
      nodes.set(node.id, node);
    }

    for (const edge of graph.edges) {
      if (!edge || !nodes.has(edge.from) || !nodes.has(edge.to) || edge.from === edge.to) {
        return { valid: false, error: "化学键端点无效" };
      }
      const order = bondOrder(edge.type);
      if (!order) return { valid: false, error: "不支持的键类型" };
      if ((nodes.get(edge.from).type === "group" || nodes.get(edge.to).type === "group") && order !== 1) {
        return { valid: false, error: "官能团连接点仅支持单键" };
      }
      const key = [edge.from, edge.to].sort().join("|");
      if (edgeKeys.has(key)) return { valid: false, error: "两个节点之间不能重复连接" };
      edgeKeys.add(key);
      [edge.from, edge.to].forEach(function (id) {
        if (used.has(id)) used.set(id, used.get(id) + order);
        else {
          connectionCount.set(id, connectionCount.get(id) + 1);
          connectionOrder.set(id, connectionOrder.get(id) + order);
        }
      });
    }

    for (const node of graph.nodes) {
      if (node.type === "atom") {
        const max = VALENCE_TABLE[node.symbol][VALENCE_TABLE[node.symbol].length - 1];
        if (used.get(node.id) > max) return { valid: false, error: node.symbol + " 超出最大价键数 " + max };
        node.bondsUsed = used.get(node.id);
      } else {
        const template = getGroupTemplate(node.groupId);
        const count = connectionCount.get(node.id);
        if (count > template.connectionPoints || connectionOrder.get(node.id) > template.maxExternalBondOrder) {
          return { valid: false, error: template.name + " 最多允许 " + template.connectionPoints + " 个外部连接点" };
        }
        node.bondsUsed = count;
      }
    }

    const visited = new Set(), pending = [graph.nodes[0].id];
    while (pending.length) {
      const id = pending.pop();
      if (visited.has(id)) continue;
      visited.add(id);
      graph.edges.forEach(function (edge) {
        if (edge.from === id && !visited.has(edge.to)) pending.push(edge.to);
        else if (edge.to === id && !visited.has(edge.from)) pending.push(edge.from);
      });
    }
    if (visited.size !== graph.nodes.length) return { valid: false, error: "所有积木必须连接成同一分子" };
    return { valid: true, error: "" };
  }

  function graphToFormula(graph) {
    const validation = validateGraph(graph);
    if (!validation.valid) throw new Error(validation.error);
    const counts = {};
    graph.nodes.forEach(function (node) {
      if (node.type === "group") {
        const template = getGroupTemplate(node.groupId);
        const contribution = parseFormula(template.formulaContribution);
        if (!contribution) throw new Error("官能团化学式无效：" + node.groupId);
        Object.keys(contribution).forEach(function (element) { counts[element] = (counts[element] || 0) + contribution[element]; });
        const missingConnections = Math.max(0, template.connectionPoints - (Number(node.bondsUsed) || 0));
        if (missingConnections) counts.H = (counts.H || 0) + missingConnections;
        return;
      }
      counts[node.symbol] = (counts[node.symbol] || 0) + 1;
      const allowed = VALENCE_TABLE[node.symbol];
      const used = Number(node.bondsUsed) || 0;
      const target = allowed.find(function (valence) { return valence >= used; });
      if (target === undefined) throw new Error(node.symbol + " 的价键数不合法");
      const hydrogens = target - used;
      if (hydrogens > 0) counts.H = (counts.H || 0) + hydrogens;
    });
    return orderFormula(counts);
  }

  function expandGraphToHeavyAtoms(graph) {
    if (!graph || !Array.isArray(graph.nodes)) return { atoms: [], edges: [] };
    const atoms = [], edges = [], anchors = new Map(), cursors = new Map();

    graph.nodes.forEach(function (node) {
      if (node.type === "atom") {
        const idx = atoms.push({ symbol: node.symbol, aromatic: !!node.aromatic }) - 1;
        anchors.set(node.id, [idx]);
      } else if (node.type === "group") {
        const tpl = getGroupTemplate(node.groupId);
        if (!tpl) return;
        const offset = atoms.length;
        (tpl.atoms || []).forEach(function (a) {
          atoms.push({ symbol: a.symbol, aromatic: !!a.aromatic });
        });
        (tpl.edges || []).forEach(function (e) {
          edges.push({ from: offset + e.from, to: offset + e.to, order: bondOrder(e.type) || 1 });
        });
        anchors.set(node.id, (tpl.connectionAtoms || [0]).map(function (i) { return offset + i; }));
        cursors.set(node.id, 0);
      }
    });

    (graph.edges || []).forEach(function (edge) {
      const fromNode = graph.nodes.find(function (n) { return n.id === edge.from; });
      const toNode = graph.nodes.find(function (n) { return n.id === edge.to; });
      if (!fromNode || !toNode) return;
      function takeAnchor(node) {
        const list = anchors.get(node.id);
        if (!list || !list.length) return -1;
        if (node.type !== "group") return list[0];
        const cur = cursors.get(node.id) || 0;
        cursors.set(node.id, cur + 1);
        return list[Math.min(cur, list.length - 1)];
      }
      const a = takeAnchor(fromNode), b = takeAnchor(toNode);
      if (a >= 0 && b >= 0) edges.push({ from: a, to: b, order: bondOrder(edge.type) || 1 });
    });

    return { atoms: atoms, edges: edges };
  }

  function wlHash(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0).toString(36);
  }
  function analyzeExpandedFeatures(expanded) {
    const atoms = (expanded && expanded.atoms) || [];
    const edges = (expanded && expanded.edges) || [];
    const n = atoms.length;
    const syms = atoms.map(function (a) { return String(a.symbol || "").toUpperCase(); });
    const adj = Array.from({ length: n }, function () { return []; });
    const deg = new Array(n).fill(0);
    edges.forEach(function (e, id) {
      if (e.from < 0 || e.from >= n || e.to < 0 || e.to >= n) return;
      const order = e.order || 1;
      adj[e.from].push({ to: e.to, order: order, id: id });
      adj[e.to].push({ to: e.from, order: order, id: id });
      deg[e.from]++; deg[e.to]++;
    });

    const rings = [], seenRing = new Set();
    for (let start = 0; start < n; start++) {
      (function dfs(path, u) {
        if (path.length > 8) return;
        adj[u].forEach(function (link) {
          const v = link.to;
          if (v === path[0] && path.length >= 3) {
            const key = path.slice().sort(function (a, b) { return a - b; }).join(",");
            if (!seenRing.has(key)) { seenRing.add(key); rings.push(path.slice()); }
          } else if (path.indexOf(v) === -1 && v > path[0]) {
            path.push(v); dfs(path, v); path.pop();
          }
        });
      })([start], start);
    }
    const sixRings = rings.filter(function (r) { return r.length === 6; });

    const ringAtomSet = new Set();
    rings.forEach(function (r) { r.forEach(function (i) { ringAtomSet.add(i); }); });

    const cHasDoubleO = new Array(n).fill(false);
    for (let i = 0; i < n; i++) {
      if (syms[i] !== "C") continue;
      if (adj[i].some(function (l) { return syms[l.to] === "O" && l.order === 2; })) cHasDoubleO[i] = true;
    }

    let carboxylC = 0;
    for (let i = 0; i < n; i++) {
      if (syms[i] !== "C") continue;
      const oLinks = adj[i].filter(function (l) { return syms[l.to] === "O"; });
      if (oLinks.some(function (l) { return l.order === 2; }) && oLinks.some(function (l) { return l.order === 1; })) carboxylC++;
    }

    let etherO = 0, alcoholO = 0, phenolO = 0, carbonylO = 0, esterO = 0;
    for (let i = 0; i < n; i++) {
      if (syms[i] !== "O") continue;
      const nb = adj[i];
      const singleC = nb.filter(function (l) { return syms[l.to] === "C" && l.order === 1; });
      const doubleC = nb.filter(function (l) { return syms[l.to] === "C" && l.order === 2; });
      if (doubleC.length > 0) { carbonylO++; continue; }
      if (deg[i] === 1 && singleC.length === 1) {
        const c = singleC[0].to;
        const cO = adj[c].filter(function (l) { return syms[l.to] === "O"; });
        if (cO.length >= 2 && cO.some(function (l) { return l.order === 2; })) continue;
        const cHasDouble = adj[c].some(function (l) { return l.order === 2; });
        const inRing = sixRings.some(function (r) { return r.indexOf(c) !== -1; });
        if (inRing && cHasDouble) phenolO++; else alcoholO++;
      } else if (deg[i] === 2 && singleC.length === 2) {
        const c1 = singleC[0].to, c2 = singleC[1].to;
        if (cHasDoubleO[c1] || cHasDoubleO[c2]) esterO++; else etherO++;
      }
    }

    let primaryN = 0, secondaryN = 0, tertiaryN = 0, quaternaryN = 0, cyanoN = 0, ringN = 0, exoN = 0;
    for (let i = 0; i < n; i++) {
      if (syms[i] !== "N") continue;
      const nb = adj[i];
      if (nb.some(function (l) { return syms[l.to] === "C" && l.order === 3; })) { cyanoN++; continue; }
      if (ringAtomSet.has(i)) { ringN++; continue; }
      const singleC = nb.filter(function (l) { return syms[l.to] === "C" && l.order === 1; }).length;
      if (nb.some(function (l) { return l.order > 1; })) continue;
      if (singleC >= 1) exoN++;
      if (singleC === 1) primaryN++;
      else if (singleC === 2) secondaryN++;
      else if (singleC === 3) tertiaryN++;
      else if (singleC >= 4) quaternaryN++;
    }

    let fused66 = false, fused66C = 0, fused66N = 0;
    if (n === 10 && edges.length === 11 && deg.filter(function (d) { return d === 3; }).length === 2 &&
      deg.filter(function (d) { return d === 2; }).length === 8) {
      let sharedFound = false;
      for (let i = 0; i < sixRings.length && !sharedFound; i++) {
        for (let j = i + 1; j < sixRings.length; j++) {
          const shared = sixRings[i].filter(function (a) { return sixRings[j].indexOf(a) !== -1; });
          if (shared.length === 2) { sharedFound = true; break; }
        }
      }
      if (sharedFound) {
        fused66 = true;
        fused66C = syms.filter(function (s) { return s === "C"; }).length;
        fused66N = syms.filter(function (s) { return s === "N"; }).length;
      }
    }

    let ring6Info = null;
    if (sixRings.length && !fused66) {
      const r = sixRings[0];
      const ringC = r.filter(function (i) { return syms[i] === "C"; }).length;
      const ringN = r.filter(function (i) { return syms[i] === "N"; }).length;
      const exoNToRing = [];
      r.forEach(function (ri, pos) {
        adj[ri].forEach(function (l) {
          if (r.indexOf(l.to) === -1 && syms[l.to] === "N" && deg[l.to] === 1) {
            exoNToRing.push({ ringAtom: ri, pos: pos, atom: l.to });
          }
        });
      });
      const nPos = [];
      r.forEach(function (ri, pos) { if (syms[ri] === "N") nPos.push(pos); });
      let alternating = true;
      for (let i = 0; i < r.length; i++) {
        if (syms[r[i]] === syms[r[(i + 1) % r.length]]) { alternating = false; break; }
      }
      ring6Info = { ring: r, ringC: ringC, ringN: ringN, exoNToRing: exoNToRing, nPos: nPos, alternating: alternating };
    }

    const elementCounts = {};
    syms.forEach(function (s) { elementCounts[s] = (elementCounts[s] || 0) + 1; });

    return {
      atoms: atoms, edges: edges, syms: syms, adj: adj, deg: deg, n: n,
      elementCounts: elementCounts,
      rings: rings, sixRings: sixRings,
      hasCycle: rings.length > 0,
      fused66: fused66, fused66C: fused66C, fused66N: fused66N,
      ring6Info: ring6Info,
      etherO: etherO, alcoholO: alcoholO, phenolO: phenolO,
      carbonylO: carbonylO, carboxylC: carboxylC, esterO: esterO,
      primaryN: primaryN, secondaryN: secondaryN, tertiaryN: tertiaryN,
      quaternaryN: quaternaryN, cyanoN: cyanoN, ringN: ringN, exoN: exoN
    };
  }
  function identifyTopologyFromFeatures(f, formula) {
    if (!f || !f.n) return null;
    const ec = f.elementCounts || {};
    const C = ec.C || 0, N = ec.N || 0, O = ec.O || 0, S = ec.S || 0;

    // 三氰基胺 / 三氰基甲烷
    if (formula === "C3N4" && f.cyanoN === 3) {
      return { id: "tricyanoamine", systematicName: "三氰基胺", condensedFormula: "N(CN)3", smilesFallback: "N(C#N)(C#N)C#N", functionalGroups: ["氰基"], hint: "central N connected to 3 C#N" };
    }
    if (formula === "C4HN3" && f.cyanoN === 3) {
      return { id: "tricyanomethane", systematicName: "三氰基甲烷", condensedFormula: "HC(CN)3", smilesFallback: "C(C#N)(C#N)C#N", functionalGroups: ["氰基"], hint: "central C connected to 3 C#N" };
    }

    const r6 = f.ring6Info;

    // 三聚氰胺：1,3,5-三嗪-2,4,6-三胺
    if (formula === "C3H6N6" && r6 && r6.ringC === 3 && r6.ringN === 3 && r6.exoNToRing.length === 3 && r6.alternating) {
      return { id: "triazine_triamine", systematicName: "1,3,5-三嗪-2,4,6-三胺", condensedFormula: "C3N3(NH2)3", smilesFallback: "Nc1nc(N)nc(N)n1", functionalGroups: ["氨基", "三嗪环", "杂芳环"], hint: "6-ring alternating 3C3N + 3 exocyclic N" };
    }

    // 胍基三聚氰胺：2-(4,6-二氨基-1,3,5-三嗪-2-基)胍（C4H8N8，非饱和氮杂环己烷）
    if (formula === "C4H8N8" && r6 && r6.ringC === 3 && r6.ringN === 3 && r6.exoNToRing.length === 3 && r6.alternating) {
      return { id: "guanylmelamine", systematicName: "2-(4,6-二氨基-1,3,5-三嗪-2-基)胍", condensedFormula: "C3N3(NH2)2NHC(=NH)NH2", smilesFallback: "NC(=N)Nc1nc(N)nc(N)n1", functionalGroups: ["氨基", "胍基", "三嗪环", "杂芳环"], hint: "6-ring alternating 3C3N with 2 amino + 1 guanidino" };
    }

    // 嘧啶-2,4,6-三胺（三聚氰胺换一个环N为C）
    if (formula === "C4H7N5" && r6 && r6.ringC === 4 && r6.ringN === 2 && r6.exoNToRing.length === 3) {
      let d = 3;
      if (r6.nPos.length === 2) {
        const diff = Math.abs(r6.nPos[0] - r6.nPos[1]);
        d = Math.min(diff, 6 - diff);
      }
      const parent = d === 2 ? "嘧啶" : (d === 3 ? "吡嗪" : "哒嗪");
      return { id: "diazine_triamine", systematicName: parent + "-2,4,6-三胺", condensedFormula: "C4HN2(NH2)3", smilesFallback: "Nc1nc(N)nc(N)c1", functionalGroups: ["氨基", parent + "环", "杂芳环"], hint: "6-ring " + parent + " + 3 exocyclic N" };
    }

    // 1,3,5-三嗪
    if (formula === "C3H3N3" && r6 && r6.ringC === 3 && r6.ringN === 3 && r6.exoNToRing.length === 0) {
      return { id: "triazine", systematicName: r6.alternating ? "1,3,5-三嗪" : "1,2,4-三嗪", condensedFormula: "C3H3N3", smilesFallback: "c1ncncn1", functionalGroups: ["三嗪环", "杂芳环"], hint: "6-ring 3C3N" };
    }

    // 吡啶
    if (formula === "C5H5N" && r6 && r6.ringC === 5 && r6.ringN === 1 && r6.exoNToRing.length === 0) {
      return { id: "pyridine", systematicName: "吡啶", condensedFormula: "C5H5N", smilesFallback: "c1ccncc1", functionalGroups: ["吡啶环", "杂芳环"], hint: "6-ring 5C1N" };
    }

    // 萘
    if (formula === "C10H8" && f.fused66 && f.fused66C === 10 && f.fused66N === 0) {
      return { id: "naphthalene", systematicName: "萘", condensedFormula: "C10H8", smilesFallback: "c1ccc2ccccc2c1", functionalGroups: ["萘环", "稠环芳烃"], hint: "fused 6+6 all-C ring" };
    }

    // 喹啉/异喹啉
    if (formula === "C9H7N" && f.fused66 && f.fused66C === 9 && f.fused66N === 1) {
      let isQuinoline = false;
      for (let i = 0; i < f.n; i++) {
        if (f.syms[i] !== "N") continue;
        if (f.adj[i].some(function (l) { return f.deg[l.to] === 3; })) isQuinoline = true;
      }
      return { id: isQuinoline ? "quinoline" : "isoquinoline", systematicName: isQuinoline ? "喹啉" : "异喹啉", condensedFormula: "C9H7N", smilesFallback: isQuinoline ? "c1ccc2ncccc2c1" : "c1ccc2cnccc2c1", functionalGroups: ["吡啶环", "苯环", "稠杂环"], hint: "fused 6+6 9C1N" };
    }

    // C2H6O 二甲醚 / 乙醇
    if (formula === "C2H6O") {
      if (f.etherO > 0 && f.alcoholO === 0) {
        return { id: "dimethyl_ether", systematicName: "二甲醚", condensedFormula: "CH3OCH3", smilesFallback: "COC", functionalGroups: ["醚键"], hint: "C-O-C, O degree 2" };
      }
      if (f.alcoholO > 0 && f.etherO === 0) {
        return { id: "ethanol", systematicName: "乙醇", condensedFormula: "CH3CH2OH", smilesFallback: "CCO", functionalGroups: ["羟基"], hint: "C-C-O, O degree 1" };
      }
    }

    // C3H8O 1-丙醇 / 2-丙醇 / 甲乙醚
    if (formula === "C3H8O") {
      if (f.etherO > 0) {
        return { id: "ethyl_methyl_ether", systematicName: "甲乙醚", condensedFormula: "CH3OCH2CH3", smilesFallback: "COCC", functionalGroups: ["醚键"], hint: "C-O-C with C3" };
      }
      if (f.alcoholO > 0) {
        let ohC = -1;
        for (let i = 0; i < f.n; i++) {
          if (f.syms[i] !== "O") continue;
          if (f.deg[i] === 1) {
            const link = f.adj[i].find(function (l) { return f.syms[l.to] === "C"; });
            if (link) ohC = link.to;
          }
        }
        if (ohC >= 0 && f.deg[ohC] >= 3) {
          return { id: "isopropanol", systematicName: "丙-2-醇", condensedFormula: "CH3CH(OH)CH3", smilesFallback: "CC(C)O", functionalGroups: ["羟基"], hint: "secondary alcohol C3" };
        }
        return { id: "propanol", systematicName: "丙-1-醇", condensedFormula: "CH3CH2CH2OH", smilesFallback: "CCCO", functionalGroups: ["羟基"], hint: "primary alcohol C3" };
      }
    }

    // 三甲胺 / 二甲胺 / 甲胺 / 乙胺
    if (formula === "C3H9N" && f.tertiaryN === 1 && f.primaryN === 0 && f.secondaryN === 0) {
      let allMethyl = true;
      for (let i = 0; i < f.n; i++) {
        if (f.syms[i] !== "N") continue;
        f.adj[i].forEach(function (l) { if (f.deg[l.to] !== 1) allMethyl = false; });
      }
      if (allMethyl) {
        return { id: "trimethylamine", systematicName: "三甲胺", condensedFormula: "N(CH3)3", smilesFallback: "CN(C)C", functionalGroups: ["叔胺基"], hint: "central N connected to 3 CH3" };
      }
    }
    if (formula === "C2H7N") {
      if (f.secondaryN === 1) {
        return { id: "dimethylamine", systematicName: "二甲胺", condensedFormula: "CH3NHCH3", smilesFallback: "CNC", functionalGroups: ["仲胺基"], hint: "N connected to 2 CH3" };
      }
      if (f.primaryN === 1) {
        return { id: "ethylamine", systematicName: "乙胺", condensedFormula: "CH3CH2NH2", smilesFallback: "CCN", functionalGroups: ["氨基"], hint: "primary amine C2" };
      }
    }
    if (formula === "CH5N" && f.primaryN === 1) {
      return { id: "methylamine", systematicName: "甲胺", condensedFormula: "CH3NH2", smilesFallback: "CN", functionalGroups: ["氨基"], hint: "primary amine C1" };
    }

    // 1,3-二氮杂环丁烷
    if (formula === "C2H6N2" && f.rings.some(function (r) { return r.length === 4; })) {
      const r4 = f.rings.find(function (r) { return r.length === 4; });
      const seq = r4.map(function (i) { return f.syms[i]; });
      if (seq.filter(function (s) { return s === "C"; }).length === 2 && seq.filter(function (s) { return s === "N"; }).length === 2) {
        const alt = seq[0] !== seq[1] && seq[1] !== seq[2] && seq[2] !== seq[3];
        return { id: "diazetidine", systematicName: alt ? "1,3-二氮杂环丁烷" : "1,2-二氮杂环丁烷", condensedFormula: "HN(CH2)2NH", smilesFallback: "C1NCN1", functionalGroups: ["仲胺基"], hint: "4-ring C2N2" };
      }
    }

    // 直链饱和一元羧酸
    if (f.carboxylC === 1 && O === 2 && N === 0 && !f.hasCycle && f.etherO === 0 && f.esterO === 0) {
      const acidNames = { 1: "甲酸", 2: "乙酸", 3: "丙酸", 4: "丁酸", 5: "戊酸", 6: "己酸", 7: "庚酸", 8: "辛酸", 9: "壬酸", 10: "癸酸" };
      if (C >= 1 && C <= 10) {
        const name = acidNames[C];
        const condensed = C === 1 ? "HCOOH" : ("CH3" + "CH2".repeat(Math.max(0, C - 2)) + "COOH");
        const smiles = C === 1 ? "O=CO" : ("C".repeat(C - 1) + "C(=O)O");
        return { id: "linear_carboxylic_acid", systematicName: name, condensedFormula: condensed, smilesFallback: smiles, functionalGroups: ["羧基"], hint: "linear saturated monocarboxylic acid C" + C };
      }
    }

    // 直链饱和烷烃
    if (C >= 1 && N === 0 && O === 0 && S === 0 && !f.hasCycle) {
      const onlyC = f.syms.every(function (s) { return s === "C"; });
      const allSingle = f.edges.every(function (e) { return (e.order || 1) === 1; });
      const linear = f.deg.every(function (d) { return d <= 2; });
      if (onlyC && allSingle && linear) {
        const alkaneNames = { 1: "甲烷", 2: "乙烷", 3: "丙烷", 4: "丁烷", 5: "戊烷", 6: "己烷", 7: "庚烷", 8: "辛烷", 9: "壬烷", 10: "癸烷", 11: "十一烷", 12: "十二烷" };
        if (alkaneNames[C]) {
          const condensed = C === 1 ? "CH4" : (C === 2 ? "CH3CH3" : ("CH3" + "CH2".repeat(C - 2) + "CH3"));
          return { id: "linear_alkane", systematicName: alkaneNames[C], condensedFormula: condensed, smilesFallback: "C".repeat(C), functionalGroups: ["烷烃"], hint: "linear alkane C" + C };
        }
      }
    }

    return null;
  }
  function parseSmilesToGraph(smiles) {
    if (typeof smiles !== "string" || !smiles.trim()) return null;
    const s = smiles.replace(/\s+/g, "");
    const atoms = [], edges = [];
    const stack = [], rings = new Map();
    let prev = -1, pendingOrder = 1, i = 0;

    function addAtom(symbol, aromatic) {
      const idx = atoms.push({ symbol: symbol, aromatic: !!aromatic }) - 1;
      if (prev >= 0) {
        const order = pendingOrder === 1 && atoms[prev].aromatic && aromatic ? 1.5 : pendingOrder;
        edges.push({ from: prev, to: idx, order: order });
      }
      pendingOrder = 1;
      prev = idx;
    }

    while (i < s.length) {
      const ch = s[i];
      if (ch === ".") { prev = -1; i++; continue; }
      if (ch === "(") { stack.push(prev); i++; continue; }
      if (ch === ")") { prev = stack.pop(); i++; continue; }
      if (ch === "=") { pendingOrder = 2; i++; continue; }
      if (ch === "#") { pendingOrder = 3; i++; continue; }
      if (ch === "-" || ch === "/" || ch === "\\") { i++; continue; }
      if (ch === ":") { pendingOrder = 1.5; i++; continue; }

      if (ch === "%" && i + 2 < s.length) {
        const num = s.substr(i + 1, 2);
        i += 3;
        if (rings.has(num)) {
          const open = rings.get(num);
          rings.delete(num);
          const aromaticBond = pendingOrder === 1 && open.order === 1 &&
            atoms[open.node].aromatic && atoms[prev] && atoms[prev].aromatic;
          const order = aromaticBond ? 1.5 : (pendingOrder !== 1 ? pendingOrder : open.order);
          if (prev >= 0) edges.push({ from: open.node, to: prev, order: order });
          pendingOrder = 1;
        } else {
          rings.set(num, { node: prev, order: pendingOrder });
          pendingOrder = 1;
        }
        continue;
      }
      if (ch >= "0" && ch <= "9") {
        const num = ch;
        i++;
        if (rings.has(num)) {
          const open = rings.get(num);
          rings.delete(num);
          const aromaticBond = pendingOrder === 1 && open.order === 1 &&
            atoms[open.node].aromatic && atoms[prev] && atoms[prev].aromatic;
          const order = aromaticBond ? 1.5 : (pendingOrder !== 1 ? pendingOrder : open.order);
          if (prev >= 0) edges.push({ from: open.node, to: prev, order: order });
          pendingOrder = 1;
        } else {
          rings.set(num, { node: prev, order: pendingOrder });
          pendingOrder = 1;
        }
        continue;
      }

      if (ch === "[") {
        const end = s.indexOf("]", i);
        if (end < 0) return null;
        const content = s.slice(i + 1, end);
        const m = content.match(/([A-Z][a-z]?|[cnops])/);
        if (m) {
          const raw = m[1];
          const aromatic = /^[a-z]$/.test(raw);
          addAtom(aromatic ? raw.toUpperCase() : raw, aromatic);
        }
        i = end + 1;
        continue;
      }

      const two = s.slice(i, i + 2);
      if (two === "Cl" || two === "Br") { addAtom(two, false); i += 2; continue; }
      if (/[A-Za-z]/.test(ch)) {
        const aromatic = /^[cnops]$/.test(ch);
        addAtom(ch.toUpperCase(), aromatic);
        i++;
        continue;
      }
      i++;
    }
    return { atoms: atoms, edges: edges };
  }
  function identifyDeterministicTopology(molecule) {
    if (!molecule) return null;
    const formula = molecule.formula || "";
    let expanded = null;
    if (molecule.graph && Array.isArray(molecule.graph.nodes) && molecule.graph.nodes.length) {
      expanded = expandGraphToHeavyAtoms(molecule.graph);
    } else if (molecule.smiles) {
      const parsed = parseSmilesToGraph(molecule.smiles);
      if (parsed) expanded = { atoms: parsed.atoms, edges: parsed.edges };
    }
    if (!expanded || !expanded.atoms || !expanded.atoms.length) return null;
    const f = analyzeExpandedFeatures(expanded);
    const det = identifyTopologyFromFeatures(f, formula);
    if (det) {
      let smi = "";
      if (molecule.graph && Array.isArray(molecule.graph.nodes) && molecule.graph.nodes.length) {
        smi = graphToSmiles(molecule.graph);
      }
      det.canonicalSmiles = smi || molecule.smiles || det.smilesFallback || det.condensedFormula;
      det.expanded = expanded;
    }
    return det;
  }
  function heavyGraphCanonicalSignature(atoms, edges, ignoreBondOrder) {
    const n = atoms.length;
    const adj = Array.from({ length: n }, function () { return []; });
    edges.forEach(function (e) {
      if (e.from < 0 || e.from >= n || e.to < 0 || e.to >= n) return;
      adj[e.from].push({ to: e.to, order: ignoreBondOrder ? 1 : (e.order || 1) });
      adj[e.to].push({ to: e.from, order: ignoreBondOrder ? 1 : (e.order || 1) });
    });

    let labels = atoms.map(function (a, i) {
      // 芳香 c/n 归一化为普通 C/N，避免凯库勒式与芳香 SMILES 误判
      const sym = String(a.symbol || "").toUpperCase();
      if (ignoreBondOrder) {
        return sym + ":d" + adj[i].length;
      }
      const bo = adj[i].reduce(function (s, x) { return s + x.order; }, 0);
      return sym + ":d" + adj[i].length + ":b" + bo;
    });

    for (let iter = 0; iter < 4; iter++) {
      labels = labels.map(function (lab, i) {
        const nb = adj[i].map(function (x) {
          return labels[x.to] + (ignoreBondOrder ? "" : "@" + x.order);
        }).sort();
        return wlHash(lab + "[" + nb.join(",") + "]");
      });
    }
    return JSON.stringify(labels.slice().sort());
  }

  function graphSummary(expanded) {
    if (!expanded) return "无结构";
    const atoms = expanded.atoms || [];
    const edges = expanded.edges || [];
    const counts = {};
    atoms.forEach(function (a) {
      const s = String(a.symbol || "").toUpperCase();
      counts[s] = (counts[s] || 0) + 1;
    });
    const deg = atoms.map(function () { return 0; });
    edges.forEach(function (e) {
      if (e.from >= 0 && e.from < deg.length) deg[e.from]++;
      if (e.to >= 0 && e.to < deg.length) deg[e.to]++;
    });
    const degHist = {};
    deg.forEach(function (d) { degHist[d] = (degHist[d] || 0) + 1; });
    return "atoms=" + atoms.length +
      " edges=" + edges.length +
      " elements=" + JSON.stringify(counts) +
      " degreeHist=" + JSON.stringify(degHist);
  }
  function parseCondensedComposition(condensed) {
    if (!condensed) return null;
    let s = String(condensed).replace(/\s+/g, "");
    if (!s) return null;
    s = s.replace(/[=≡#·•\-—–]/g, "");
    if (/[^A-Za-z0-9()]/.test(s)) return null;
    let idx = 0;
    function parseGroup(nested) {
      const counts = {};
      let found = false;
      while (idx < s.length) {
        const ch = s[idx];
        if (ch === ")") {
          if (!nested) return null;
          idx++;
          return { counts: counts, found: found };
        }
        if (ch === "(") {
          idx++;
          const inner = parseGroup(true);
          if (!inner || !inner.found) return null;
          let digits = "";
          while (/\d/.test(s[idx] || "")) digits += s[idx++];
          const mult = digits ? Number(digits) : 1;
          if (!Number.isSafeInteger(mult) || mult < 1) return null;
          Object.keys(inner.counts).forEach(function (k) {
            counts[k] = (counts[k] || 0) + inner.counts[k] * mult;
          });
          found = true;
          continue;
        }
        const m = s.slice(idx).match(/^(Cl|Br|[A-Z][a-z]?)(\d*)/);
        if (!m) return null;
        const sym = m[1];
        if (!Object.prototype.hasOwnProperty.call(ELEMENTS, sym)) return null;
        idx += sym.length;
        let digits = "";
        while (/\d/.test(s[idx] || "")) digits += s[idx++];
        const amount = digits ? Number(digits) : 1;
        if (!Number.isSafeInteger(amount) || amount < 1) return null;
        counts[sym] = (counts[sym] || 0) + amount;
        found = true;
      }
      return nested ? null : { counts: counts, found: found };
    }
    const res = parseGroup(false);
    if (!res || !res.found || idx !== s.length) return null;
    return res.counts;
  }

  function validateCondensedComposition(condensed, expectedFormula) {
    if (!condensed || !expectedFormula) return { valid: true, error: "" };
    const c1 = parseCondensedComposition(condensed);
    if (!c1) return { valid: true, error: "" }; // 非纯元素/结构简式（如 SMILES 形式）跳过
    const c2 = parseFormula(expectedFormula);
    if (!c2) return { valid: true, error: "" };
    const keys = Array.from(new Set(Object.keys(c1).concat(Object.keys(c2))));
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      if ((c1[k] || 0) !== (c2[k] || 0)) {
        return { valid: false, error: "结构简式 " + condensed + " 与分子式 " + expectedFormula + " 元素组成不一致（" + k + "）" };
      }
    }
    return { valid: true, error: "" };
  }

  function parseNameCarbonInfo(text) {
    text = String(text || "").replace(/\s+/g, "");
    if (/二甲苯/.test(text)) return { expectedC: 8, ringSize: 6, isRing: true };
    if (/甲苯/.test(text)) return { expectedC: 7, ringSize: 6, isRing: true };
    if (/乙苯/.test(text)) return { expectedC: 8, ringSize: 6, isRing: true };
    if (/丙苯/.test(text)) return { expectedC: 9, ringSize: 6, isRing: true };
    if (/丁苯/.test(text)) return { expectedC: 10, ringSize: 6, isRing: true };
    if (/苯乙烯/.test(text)) return { expectedC: 8, ringSize: 6, isRing: true };
    if (/苯甲酸|苯甲醛|苯甲腈|苯甲酰胺|苯甲酸甲酯/.test(text)) return { expectedC: 7, ringSize: 6, isRing: true };
    if (/苯酚|苯胺|硝基苯|氯苯|溴苯|氟苯|碘苯/.test(text)) return { expectedC: 6, ringSize: 6, isRing: true };
    if (/苯并\[?a\]?芘|苯并芘/.test(text)) return { expectedC: 20, ringSize: 0, isRing: true };
    if (/萘/.test(text)) return { expectedC: 10, ringSize: 6, isRing: true, isFused: true };
    if (/蒽|菲/.test(text)) return { expectedC: 14, ringSize: 6, isRing: true, isFused: true };
    if (/芘/.test(text)) return { expectedC: 16, ringSize: 6, isRing: true, isFused: true };
    if (/喹啉|异喹啉/.test(text)) return { expectedC: 9, ringSize: 6, isRing: true, isFused: true };
    if (/吲哚/.test(text)) return { expectedC: 8, ringSize: 6, isRing: true, isFused: true };

    if (/三甲胺/.test(text)) return { expectedC: 3, ringSize: 0, isRing: false };
    if (/二甲胺/.test(text)) return { expectedC: 2, ringSize: 0, isRing: false };
    if (/甲乙胺/.test(text)) return { expectedC: 3, ringSize: 0, isRing: false };
    if (/三乙胺/.test(text)) return { expectedC: 6, ringSize: 0, isRing: false };
    if (/二乙胺/.test(text)) return { expectedC: 4, ringSize: 0, isRing: false };
    if (/甲胺/.test(text)) return { expectedC: 1, ringSize: 0, isRing: false };
    if (/乙胺/.test(text)) return { expectedC: 2, ringSize: 0, isRing: false };
    if (/丙胺/.test(text)) return { expectedC: 3, ringSize: 0, isRing: false };
    if (/丁胺/.test(text)) return { expectedC: 4, ringSize: 0, isRing: false };
    if (/二甲醚|甲醚/.test(text)) return { expectedC: 2, ringSize: 0, isRing: false };
    if (/甲乙醚/.test(text)) return { expectedC: 3, ringSize: 0, isRing: false };
    if (/二乙醚|乙醚/.test(text)) return { expectedC: 4, ringSize: 0, isRing: false };

    let isRing = false, ringSize = 0, baseC = 0, heteroReplace = 0;
    const sixMap = [
      [/四嗪/, 6, 4],
      [/三嗪/, 6, 3],
      [/嘧啶|吡嗪|哒嗪/, 6, 2],
      [/吡啶/, 6, 1],
      [/苯|环己/, 6, 0]
    ];
    for (let i = 0; i < sixMap.length; i++) {
      if (sixMap[i][0].test(text)) { isRing = true; ringSize = sixMap[i][1]; baseC = sixMap[i][1]; heteroReplace = sixMap[i][2]; break; }
    }
    if (!isRing) {
      const fiveMap = [
        [/四唑/, 5, 4], [/三唑/, 5, 3],
        [/咪唑|吡唑/, 5, 2],
        [/噁唑|噻唑|异噁唑|异噻唑/, 5, 2],
        [/呋喃|噻吩|吡咯/, 5, 1],
        [/环戊/, 5, 0]
      ];
      for (let i = 0; i < fiveMap.length; i++) {
        if (fiveMap[i][0].test(text)) { isRing = true; ringSize = fiveMap[i][1]; baseC = fiveMap[i][1]; heteroReplace = fiveMap[i][2]; break; }
      }
    }
    if (!isRing) {
      const ringMap = [
        [/环十五/, 15], [/环十四/, 14], [/环十三/, 13], [/环十二/, 12], [/环十一/, 11],
        [/环癸/, 10], [/环壬/, 9], [/环辛/, 8], [/环庚/, 7]
      ];
      for (let i = 0; i < ringMap.length; i++) {
        if (ringMap[i][0].test(text)) { isRing = true; ringSize = ringMap[i][1]; baseC = ringMap[i][1]; break; }
      }
      if (!isRing) {
        if (/环丁/.test(text)) { isRing = true; ringSize = 4; baseC = 4; }
        else if (/环氧乙烷/.test(text)) { isRing = true; ringSize = 3; baseC = 2; heteroReplace = 1; }
        else if (/环丙/.test(text)) { isRing = true; ringSize = 3; baseC = 3; }
      }
    }

    if (isRing) {
      const countPrefix = function (re) {
        const list = text.match(re) || [];
        return list.reduce(function (sum, m) {
          const map = { 二: 2, 三: 3, 四: 4, 五: 5, 六: 6 };
          let n = 1;
          for (const k in map) if (m.indexOf(k) === 0) n = map[k];
          return sum + n;
        }, 0);
      };
      heteroReplace += countPrefix(/([二三四五六]?)氮杂/g);
      heteroReplace += countPrefix(/([二三四五六]?)氧杂/g);
      heteroReplace += countPrefix(/([二三四五六]?)硫杂/g);
    }

    let parentC = baseC > 0 ? Math.max(0, baseC - heteroReplace) : 0;

    if (!isRing) {
      const chainMap = [
        [/癸烷|癸烯|癸酸|癸醇|癸醛/, 10],
        [/壬烷/, 9],
        [/辛烷|辛酸/, 8],
        [/庚烷|庚酸/, 7],
        [/己烷|己烯|己酸|己醇|己醛|己胺/, 6],
        [/戊烷|戊烯|戊酸|戊醇|戊醛|戊胺/, 5],
        [/丁烷|丁烯|丁酸|丁醇|丁醛|丁酮|丁胺/, 4],
        [/丙烷|丙烯|丙炔|丙酸|丙醇|丙醛|丙酮|丙胺/, 3],
        [/乙烷|乙烯|乙炔|乙酸|乙醇|乙醛|乙酮|乙胺/, 2],
        [/甲烷|甲酸|甲醇|甲醛|甲胺/, 1]
      ];
      for (let i = 0; i < chainMap.length; i++) {
        if (chainMap[i][0].test(text)) { parentC = chainMap[i][1]; break; }
      }
    }

    let subC = 0;
    const addSub = function (re, per) {
      const list = text.match(re) || [];
      list.forEach(function (m) {
        const map = { 二: 2, 三: 3, 四: 4, 五: 5, 六: 6 };
        let n = 1;
        for (const k in map) if (m.indexOf(k) === 0) n = map[k];
        subC += n * per;
      });
    };
    addSub(/[二三四五六]?甲基/g, 1);
    addSub(/[二三四五六]?乙基/g, 2);
    addSub(/[二三四五六]?丙基/g, 3);
    addSub(/[二三四五六]?丁基/g, 4);
    addSub(/[二三四五六]?苯基/g, 6);
    addSub(/[二三四五六]?氰基/g, 1);
    addSub(/[二三四五六]?羧基/g, 1);
    addSub(/[二三四五六]?醛基/g, 1);
    addSub(/[二三四五六]?甲酯基/g, 2);
    addSub(/[二三四五六]?乙酯基/g, 3);
    if (/甲苯/.test(text) && !/[二三四五六]?甲基/.test(text)) subC += 1;
    if (/乙苯/.test(text)) subC += 2;
    if (/二甲苯/.test(text)) subC += 2;
    return { expectedC: parentC > 0 ? parentC + subC : 0, ringSize: ringSize, isRing: isRing, isFused: false };
  }

  function parseFormulaDOU(formula) {
    const c = parseFormula(formula);
    if (!c) return null;
    const C = c.C || 0, H = c.H || 0, N = c.N || 0;
    const X = (c.F || 0) + (c.Cl || 0) + (c.Br || 0) + (c.I || 0);
    return C + 1 + N / 2 - H / 2 - X / 2;
  }

  function validateNameStructureLogic(name, formula, expanded) {
    if (!name || !formula || !expanded) return { valid: true, error: "" };
    const text = String(name).replace(/\s+/g, "");
    const counts = parseFormula(formula) || {};
    const actualC = counts.C || 0, actualN = counts.N || 0, actualO = counts.O || 0, actualS = counts.S || 0;
    const actualHal = (counts.F || 0) + (counts.Cl || 0) + (counts.Br || 0) + (counts.I || 0);

    const banned = ["三聚氰胺", "酒精", "醋酸", "冰醋酸", "甘油", "福尔马林", "阿司匹林", "氯仿", "蚁酸", "草酸", "双酚A", "TNT", "苦味酸", "香蕉水"];
    for (let i = 0; i < banned.length; i++) {
      if (text.indexOf(banned[i]) !== -1) return { valid: false, error: "禁止使用俗名：" + banned[i] + "，必须使用中文系统命名法" };
    }

    if (actualO === 0 && (/羧酸|甲酸|乙酸|丙酸|丁酸|戊酸|己酸|酯|醛|酮|醇|酚|羟基|醚|环氧|酸酐|甲酯|乙酯/.test(text) ||
        (/脲/.test(text) && !/硫脲|硒脲/.test(text)))) {
      return { valid: false, error: "名称含含氧官能团，但分子式 " + formula + " 中 O=0" };
    }
    if (actualN === 0 && /胺|氨基|氨|腈|氰|吡啶|嘧啶|吡嗪|哒嗪|三嗪|四嗪|喹啉|异喹啉|吲哚|咪唑|吡咯|吡唑|噻唑|噁唑|三唑|四唑/.test(text)) {
      return { valid: false, error: "名称含氮母体/官能团，但分子式 " + formula + " 中 N=0" };
    }
    if (actualS === 0 && /硫|磺|巯|噻吩|噻唑|异噻唑/.test(text)) {
      return { valid: false, error: "名称含硫，但分子式 " + formula + " 中 S=0" };
    }
    if (actualHal === 0 && /氟|氯|溴|碘|卤代/.test(text) && !/氯仿|聚氯/.test(text)) {
      return { valid: false, error: "名称含卤素，但分子式 " + formula + " 中无卤素" };
    }
    if (/三羧酸/.test(text) && actualO < 6) return { valid: false, error: "三羧酸至少需要 6 个 O" };
    if (/二羧酸/.test(text) && actualO < 4) return { valid: false, error: "二羧酸至少需要 4 个 O" };
    if (/羧酸/.test(text) && actualO < 2) return { valid: false, error: "羧酸至少需要 2 个 O" };

    const f = analyzeExpandedFeatures(expanded);
    const claimsRing = /环|苯|吡啶|嘧啶|吡嗪|哒嗪|三嗪|四嗪|呋喃|噻吩|吡咯|咪唑|吡唑|噁唑|噻唑|三唑|四唑|萘|蒽|菲|芘|喹啉|异喹啉|吲哚/.test(text);

    if (f.hasCycle && !claimsRing) {
      return { valid: false, error: "输入结构含环，但名称 " + name + " 未体现环状母体" };
    }
    if (!f.hasCycle && claimsRing) {
      return { valid: false, error: "输入结构为链状无环，但名称 " + name + " 声称环状" };
    }

    const cinfo = parseNameCarbonInfo(text);

    if (cinfo.isRing && cinfo.ringSize) {
      const nums = text.match(/\d+/g) || [];
      const maxPos = nums.reduce(function (m, s) { return Math.max(m, Number(s)); }, 0);
      if (maxPos > cinfo.ringSize) {
        return { valid: false, error: name + " 位次 " + maxPos + " 超过母体环容量 " + cinfo.ringSize };
      }
      if (f.hasCycle && f.rings.length) {
        const sizes = f.rings.map(function (r) { return r.length; });
        if (sizes.indexOf(cinfo.ringSize) === -1 && !cinfo.isFused) {
          return { valid: false, error: name + " 声称 " + cinfo.ringSize + " 元环，但图的实际环大小为 " + JSON.stringify(sizes) };
        }
      }
    }
    if (cinfo.isFused) {
      if (!f.fused66) return { valid: false, error: name + " 声称稠双六元环，但输入图不是稠双六元环" };
    }

    if (cinfo.expectedC > 0 && actualC > 0 && actualC < cinfo.expectedC) {
      return { valid: false, error: name + " 的母体与取代基共需 " + cinfo.expectedC + " 个碳，但分子式 " + formula + " 有 " + actualC + " 个碳" };
    }

    const dou = parseFormulaDOU(formula);
    if (dou !== null && dou >= 4 && !/芳|苯|吡啶|嘧啶|吡嗪|哒嗪|三嗪|四嗪|萘|喹啉|异喹啉|吲哚|吡咯|呋喃|噻吩/.test(text)) {
      const ringBonus = claimsRing ? 1 : 0;
      const ene = (text.match(/烯/g) || []).length;
      const yne = (text.match(/炔/g) || []).length;
      const nameDOU = ringBonus + ene + yne * 2;
      if (nameDOU < 3) {
        return { valid: false, error: name + " 不饱和度（约 " + nameDOU + "）无法对应 " + formula + "（DoU=" + dou + "）" };
      }
    }

    const r6 = f.ring6Info;
    if (/三嗪/.test(text)) {
      if (r6 && r6.ringC === 3 && r6.ringN === 3 && r6.exoNToRing.length > 0 && !/胺|氨基|三聚氰胺/.test(text)) {
        return { valid: false, error: formula + " 是三嗪的取代衍生物，不能只写母体 1,3,5-三嗪，必须写出取代基位次" };
      }
      if (formula === "C3H6N6" && !/三嗪.*2,4,6.*三(?:胺|氨基)|三嗪-2,4,6-三(?:胺|氨基)/.test(text)) {
        return { valid: false, error: "C3H6N6 的系统命名应为 1,3,5-三嗪-2,4,6-三胺" };
      }
      if (formula !== "C3H6N6" && /三嗪.*三(?:胺|氨基)|三嗪-2,4,6-三(?:胺|氨基)/.test(text) &&
          !/脒|胍|酰胺|腈|酰|基-|基\)/.test(text)) {
        return { valid: false, error: formula + " 不是 C3H6N6（三聚氰胺），不能命名为 1,3,5-三嗪-2,4,6-三胺/三氨基；三嗪环上存在其他取代基时必须写出取代基名称" };
      }
    }
    // 芳香 1,3,5-三嗪环绝不能降级命名为饱和"氮杂环己烷/环己烷"衍生物
    if (r6 && r6.ringC === 3 && r6.ringN === 3 && r6.alternating &&
        /氮杂环己烷|环己烷|triazacyclohexane/i.test(text)) {
      return { valid: false, error: formula + " 含 1,3,5-三嗪芳香杂环，不能命名为饱和的氮杂环己烷：" + name };
    }
    if (formula === "C4H8N8" && r6 && r6.ringC === 3 && r6.ringN === 3 &&
        !/三嗪.*胍|胍.*三嗪/.test(text)) {
      return { valid: false, error: "C4H8N8 为胍基三聚氰胺，系统命名应为 2-(4,6-二氨基-1,3,5-三嗪-2-基)胍" };
    }
    if (formula === "C4H7N5" && r6 && r6.ringC === 4 && r6.ringN === 2 && r6.exoNToRing.length === 3 && !/嘧啶.*三胺|吡嗪.*三胺|哒嗪.*三胺/.test(text)) {
      return { valid: false, error: "C4H7N5 为二嗪三胺，必须写出二嗪母体和三胺位次（如嘧啶-2,4,6-三胺）" };
    }

    if (f.etherO > 0 && f.alcoholO === 0 && /醇|羟基/.test(text)) {
      return { valid: false, error: "输入图为 C-O-C 醚，AI 却命名为醇/羟基：" + name };
    }
    if (f.alcoholO > 0 && f.etherO === 0 && /醚/.test(text)) {
      return { valid: false, error: "输入图为醇，AI 却命名为醚：" + name };
    }
    if (f.ringN > 0 && f.exoN === 0 && /氨基|胺/.test(text)) {
      return { valid: false, error: "输入图的 N 在环内（度≥2），不能命名为氨基/胺：" + name };
    }
    if (f.tertiaryN > 0 && f.primaryN === 0 && f.secondaryN === 0 && /氨基/.test(text)) {
      return { valid: false, error: "输入为叔胺结构，不能命名为氨基：" + name };
    }
    if (formula === "C3H9N" && f.tertiaryN === 1 && f.primaryN === 0 && f.secondaryN === 0 && !/三甲胺/.test(text)) {
      return { valid: false, error: "C3H9N 且中心 N 连 3 个 CH3，系统命名为三甲胺，不能是：" + name };
    }
    if (formula === "C2H3N" && /氰基乙炔|乙炔基氰/.test(text)) {
      return { valid: false, error: "C2H3N（CH3CN，SMILES CC#N）是乙腈，氰基乙炔为 C3HN（N#CC#C）" };
    }

    return { valid: true, error: "" };
  }

  function validateAIStructureConsistency(inputExpanded, aiResult, context) {
    const ctx = context || {};
    if (!inputExpanded || !inputExpanded.atoms.length || !aiResult) return;

    const det = ctx.det;
    if (det) {
      let needNote = false;
      const oldName = String(aiResult.systematicName || "");
      if (oldName !== det.systematicName) needNote = true;
      aiResult.systematicName = det.systematicName;
      aiResult.condensedFormula = det.condensedFormula;
      aiResult.functionalGroups = det.functionalGroups.slice();
      aiResult.smiles = det.canonicalSmiles || ctx.canonicalSmiles || aiResult.smiles || det.smilesFallback || "";
      if (needNote) {
        aiResult.properties = aiResult.properties || {};
        aiResult.properties.notes = ((aiResult.properties.notes || "") + " 命名/结构简式/官能团已按本地拓扑校验修正。").trim();
      }
      return;
    }

    const aiSmiles = String(aiResult.smiles || "");
    if (!aiSmiles) throw new Error("AI 返回缺少 smiles");
    const parsed = parseSmilesToGraph(aiSmiles);
    if (!parsed || !parsed.atoms.length) throw new Error("AI smiles 无法解析：" + aiSmiles.slice(0, 80));
    const topo1 = heavyGraphCanonicalSignature(inputExpanded.atoms, inputExpanded.edges, true);
    const topo2 = heavyGraphCanonicalSignature(parsed.atoms, parsed.edges, true);
    if (topo1 !== topo2) {
      throw new Error("SMILES 拓扑不一致：输入 " + graphSummary(inputExpanded) + "；AI " + graphSummary(parsed));
    }
    const cc = validateCondensedComposition(aiResult.condensedFormula, ctx.formula || aiResult.formula || "");
    if (!cc.valid) throw new Error(cc.error);
    const nc = validateNameStructureLogic(aiResult.systematicName, ctx.formula || aiResult.formula || "", inputExpanded);
    if (!nc.valid) throw new Error(nc.error);
  }

  function graphToStructureCode(graph) {
    const expanded = expandGraphToHeavyAtoms(graph);
    const atoms = expanded.atoms, edges = expanded.edges;
    const n = atoms.length;
    if (!n) return "";

    const adj = Array.from({ length: n }, function () { return []; });
    edges.forEach(function (e) {
      adj[e.from].push({ to: e.to, order: e.order });
      adj[e.to].push({ to: e.from, order: e.order });
    });

    let labels = atoms.map(function (a, i) {
      const bo = adj[i].reduce(function (s, x) { return s + x.order; }, 0);
      return (a.aromatic ? a.symbol.toLowerCase() : a.symbol) + ":d" + adj[i].length + ":b" + bo;
    });
    for (let iter = 0; iter < 4; iter++) {
      labels = labels.map(function (lab, i) {
        const nb = adj[i].map(function (x) { return labels[x.to] + "@" + x.order; }).sort();
        return wlHash(lab + "[" + nb.join(",") + "]");
      });
    }

    const order = atoms.map(function (_, i) { return i; }).sort(function (a, b) {
      if (labels[a] !== labels[b]) return labels[a].localeCompare(labels[b]);
      if (atoms[a].symbol !== atoms[b].symbol) return atoms[a].symbol.localeCompare(atoms[b].symbol);
      return a - b;
    });

    const remap = new Map();
    order.forEach(function (oldIdx, newIdx) { remap.set(oldIdx, newIdx); });

    const atomParts = order.map(function (oldIdx, newIdx) {
      const a = atoms[oldIdx];
      return newIdx + ":" + (a.aromatic ? a.symbol.toLowerCase() : a.symbol);
    });
    const bondParts = edges.map(function (e) {
      const u = remap.get(e.from), v = remap.get(e.to);
      if (u === undefined || v === undefined) return null;
      const lo = Math.min(u, v), hi = Math.max(u, v);
      return lo + "-" + hi + ":" + e.order;
    }).filter(Boolean).sort(function (a, b) { return a.localeCompare(b); });

    return "ATOMS[" + atomParts.join(",") + "]|BONDS[" + bondParts.join(",") + "]";
  }
  function normalizeAromaticRings(expanded) {
    if (!expanded || !expanded.atoms || !expanded.edges) return expanded;
    const atoms = expanded.atoms, edges = expanded.edges;
    const n = atoms.length;
    const adj = Array.from({ length: n }, function () { return []; });
    edges.forEach(function (e, id) {
      if (e.from < 0 || e.from >= n || e.to < 0 || e.to >= n) return;
      adj[e.from].push({ to: e.to, order: e.order || 1, id: id });
      adj[e.to].push({ to: e.from, order: e.order || 1, id: id });
    });

    const rings = [], seen = new Set();
    for (let s = 0; s < n; s++) {
      (function dfs(path) {
        if (path.length > 6) return;
        const u = path[path.length - 1];
        adj[u].forEach(function (l) {
          const v = l.to;
          if (v === path[0] && path.length === 6) {
            const key = path.slice().sort(function (a, b) { return a - b; }).join(",");
            if (!seen.has(key)) { seen.add(key); rings.push(path.slice()); }
          } else if (path.indexOf(v) === -1 && v > path[0]) {
            path.push(v); dfs(path); path.pop();
          }
        });
      })([s]);
    }

    rings.forEach(function (r) {
      const syms = r.map(function (i) { return String(atoms[i].symbol).toUpperCase(); });
      const isCN = syms.every(function (s) { return s === "C" || s === "N" || s === "O" || s === "S"; });
      if (!isCN) return;

      const ringEdges = [];
      let ok = true;
      for (let i = 0; i < 6; i++) {
        const a = r[i], b = r[(i + 1) % 6];
        const found = adj[a].find(function (l) { return l.to === b; });
        if (!found) { ok = false; break; }
        ringEdges.push(found);
      }
      if (!ok) return;

      // 已经是芳香键
      const allAromatic = ringEdges.every(function (e) { return (e.order || 1) === 1.5; });
      const singleCount = ringEdges.filter(function (e) { return (e.order || 1) === 1; }).length;
      const doubleCount = ringEdges.filter(function (e) { return (e.order || 1) === 2; }).length;
      const alternating = (singleCount === 3 && doubleCount === 3);

      if (allAromatic || alternating) {
        r.forEach(function (idx) {
          atoms[idx].aromatic = true;
        });
        ringEdges.forEach(function (e) {
          edges[e.id].order = 1.5;
        });
      }
    });

    return expanded;
  }
  function graphToSmiles(graph) {
    const expanded = expandGraphToHeavyAtoms(graph);
    const atoms = expanded.atoms, edges = expanded.edges;
    const n = atoms.length;
    if (!n) return "";

    const adj = Array.from({ length: n }, function () { return []; });
    edges.forEach(function (e, id) {
      if (e.from < 0 || e.from >= n || e.to < 0 || e.to >= n) return;
      const order = e.order || 1;
      adj[e.from].push({ to: e.to, order: order, id: id });
      adj[e.to].push({ to: e.from, order: order, id: id });
    });

    function bondText(order) {
      if (order === 2) return "=";
      if (order === 3) return "#";
      return "";
    }
    function atomText(a) {
      return a.aromatic ? String(a.symbol).toLowerCase() : String(a.symbol);
    }
    function ringNumText(num) {
      return num > 9 ? "%" + num : String(num);
    }

    const compVisited = new Array(n).fill(false);
    const parts = [];

    for (let start = 0; start < n; start++) {
      if (compVisited[start]) continue;

      const comp = [];
      const stack = [start];
      compVisited[start] = true;
      while (stack.length) {
        const u = stack.pop();
        comp.push(u);
        adj[u].forEach(function (l) {
          if (!compVisited[l.to]) { compVisited[l.to] = true; stack.push(l.to); }
        });
      }

      // 选根：优先度为1的杂原子，其次度为1的碳，最后任意
      let root = -1;
      for (let i = 0; i < comp.length; i++) {
        const u = comp[i];
        const sym = String(atoms[u].symbol).toUpperCase();
        if (adj[u].length === 1 && sym !== "C" && sym !== "H") { root = u; break; }
      }
      if (root === -1) {
        for (let i = 0; i < comp.length; i++) {
          const u = comp[i];
          if (String(atoms[u].symbol).toUpperCase() === "C" && adj[u].length <= 1) { root = u; break; }
        }
      }
      if (root === -1) {
        for (let i = 0; i < comp.length; i++) {
          if (String(atoms[comp[i]].symbol).toUpperCase() === "C") { root = comp[i]; break; }
        }
      }
      if (root === -1) root = comp[0];

      const visited = new Array(n).fill(false);
      const parent = new Array(n).fill(-1);
      const treeEdges = new Set();
      const backEdges = new Set();
      const discovery = new Array(n).fill(-1);
      let timer = 0;

      function dfs(u) {
        visited[u] = true;
        discovery[u] = timer++;
        const ordered = adj[u].slice().sort(function (a, b) {
          const oa = a.order || 1, ob = b.order || 1;
          if (oa !== ob) return ob - oa;
          return a.to - b.to;
        });
        ordered.forEach(function (l) {
          if (l.to === parent[u]) return;
          if (!visited[l.to]) {
            parent[l.to] = u;
            treeEdges.add(l.id);
            dfs(l.to);
          } else if (!treeEdges.has(l.id) && !backEdges.has(l.id)) {
            backEdges.add(l.id);
          }
        });
      }
      dfs(root);

      const ringByEdge = new Map();
      let ringCounter = 1;
      Array.from(backEdges).sort(function (a, b) { return a - b; }).forEach(function (eid) {
        ringByEdge.set(eid, ringCounter++);
      });

      const atomRings = Array.from({ length: n }, function () { return []; });
      edges.forEach(function (e, idx) {
        if (!ringByEdge.has(idx)) return;
        const num = ringByEdge.get(idx);
        const order = e.order || 1;
        const first = discovery[e.from] <= discovery[e.to] ? e.from : e.to;
        const second = first === e.from ? e.to : e.from;
        atomRings[first].push({ num: num, order: order });
        atomRings[second].push({ num: num, order: 1 });
      });

      function build(u) {
        let str = atomText(atoms[u]);
        if (atomRings[u].length) {
          atomRings[u].sort(function (a, b) { return a.num - b.num; }).forEach(function (r) {
            str += bondText(r.order) + ringNumText(r.num);
          });
        }
        const children = adj[u].filter(function (l) { return parent[l.to] === u; });
        children.sort(function (a, b) {
          const oa = a.order || 1, ob = b.order || 1;
          if (oa !== ob) return ob - oa;
          if (adj[a.to].length !== adj[b.to].length) return adj[a.to].length - adj[b.to].length;
          return a.to - b.to;
        });
        children.forEach(function (l, idx) {
          const sub = bondText(l.order) + build(l.to);
          str += idx < children.length - 1 ? "(" + sub + ")" : sub;
        });
        return str;
      }

      parts.push(build(root));
    }

    return parts.join(".");
  }
  function graphTopology(graph) {
    if (!graph || !Array.isArray(graph.nodes) || !graph.nodes.length) return null;
    const atoms = [], edges = [], anchors = new Map(), cursors = new Map();
    graph.nodes.forEach(function (node) {
      if (node.type === "atom") { anchors.set(node.id, [atoms.push(node.symbol) - 1]); return; }
      const template = getGroupTemplate(node.groupId), offset = atoms.length;
      template.atoms.forEach(function (atom) { atoms.push(atom.symbol); });
      template.edges.forEach(function (edge) { edges.push({ from: offset + edge.from, to: offset + edge.to, type: edge.type }); });
      anchors.set(node.id, template.connectionAtoms.map(function (index) { return offset + index; }));
      cursors.set(node.id, 0);
    });
    graph.edges.forEach(function (edge) {
      function anchor(id) {
        const node = graph.nodes.find(function (item) { return item.id === id; });
        if (node.type !== "group") return anchors.get(id)[0];
        const index = cursors.get(id) || 0;
        cursors.set(id, index + 1);
        return anchors.get(id)[index];
      }
      edges.push({ from: anchor(edge.from), to: anchor(edge.to), type: edge.type });
    });
    const degrees = atoms.map(function () { return 0; });
    const adjacency = atoms.map(function () { return []; });
    edges.forEach(function (edge) {
      degrees[edge.from]++; degrees[edge.to]++;
      adjacency[edge.from].push({ to: edge.to, type: edge.type });
      adjacency[edge.to].push({ to: edge.from, type: edge.type });
    });
    return { atoms: atoms, degrees: degrees, adjacency: adjacency };
  }

  function isTricyanomethaneTopology(molecule) {
    if (molecule.formula !== "C4HN3") return false;
    const topology = graphTopology(molecule.graph);
    if (!topology || topology.atoms.length !== 7 ||
      topology.atoms.filter(function (symbol) { return symbol === "C"; }).length !== 4 ||
      topology.atoms.filter(function (symbol) { return symbol === "N"; }).length !== 3) return false;
    return topology.atoms.some(function (symbol, center) {
      if (symbol !== "C" || topology.degrees[center] !== 3) return false;
      return topology.adjacency[center].every(function (link) {
        if (link.type !== "single" || topology.atoms[link.to] !== "C") return false;
        const nitrileNitrogen = topology.adjacency[link.to].find(function (other) {
          return other.to !== center && topology.atoms[other.to] === "N" && other.type === "triple";
        });
        return topology.degrees[link.to] === 2 && !!nitrileNitrogen;
      });
    });
  }

  function isTricyanoamineTopology(molecule) {
    if (molecule.formula !== "C3N4") return false;
    const topology = graphTopology(molecule.graph);
    if (!topology || topology.atoms.length !== 7 ||
      topology.atoms.filter(function (symbol) { return symbol === "C"; }).length !== 3 ||
      topology.atoms.filter(function (symbol) { return symbol === "N"; }).length !== 4) return false;
    return topology.atoms.some(function (symbol, center) {
      if (symbol !== "N" || topology.degrees[center] !== 3) return false;
      return topology.adjacency[center].every(function (link) {
        if (link.type !== "single" || topology.atoms[link.to] !== "C") return false;
        const nitrileNitrogen = topology.adjacency[link.to].find(function (other) {
          return other.to !== center && topology.atoms[other.to] === "N" && other.type === "triple";
        });
        return topology.degrees[link.to] === 2 && !!nitrileNitrogen;
      });
    });
  }
  function identifySixMemberHeteroRing(expanded) {
    if (!expanded || !expanded.atoms || expanded.atoms.length !== 6 || expanded.edges.length !== 6) return null;

    const atoms = expanded.atoms;
    const c = atoms.filter(function (a) { return String(a.symbol).toUpperCase() === "C"; }).length;
    const n = atoms.filter(function (a) { return String(a.symbol).toUpperCase() === "N"; }).length;

    const deg = new Array(6).fill(0);
    expanded.edges.forEach(function (e) { deg[e.from]++; deg[e.to]++; });
    const allDeg2 = deg.every(function (d) { return d === 2; });
    if (!allDeg2) return null;

    if (c === 5 && n === 1) return "吡啶";
    if (c === 4 && n === 2) return "嘧啶";
    if (c === 3 && n === 3) return "1,3,5-三嗪";
    return null;
  }
  function isTriazineTriamineTopology(molecule) {
    if (!molecule || molecule.formula !== "C3H6N6") return false;
    const g = molecule.graph;
    if (!g || !Array.isArray(g.nodes) || !Array.isArray(g.edges)) return false;

    const expanded = expandGraphToHeavyAtoms(g);
    if (!expanded || expanded.atoms.length !== 9 || expanded.edges.length !== 9) return false;

    const atoms = expanded.atoms;
    const c = atoms.filter(function (a) { return String(a.symbol).toUpperCase() === "C"; }).length;
    const n = atoms.filter(function (a) { return String(a.symbol).toUpperCase() === "N"; }).length;
    if (c !== 3 || n !== 6) return false;

    const deg = new Array(9).fill(0);
    const dbl = new Array(9).fill(0);
    expanded.edges.forEach(function (e) {
      deg[e.from]++; deg[e.to]++;
      if ((e.order || 1) === 2) { dbl[e.from]++; dbl[e.to]++; }
    });

    const ringC = atoms.filter(function (a, i) { return String(a.symbol).toUpperCase() === "C" && deg[i] === 3; }).length;
    const ringN = atoms.filter(function (a, i) { return String(a.symbol).toUpperCase() === "N" && deg[i] === 2; }).length;
    const exoN = atoms.filter(function (a, i) { return String(a.symbol).toUpperCase() === "N" && deg[i] === 1; }).length;

    return ringC === 3 && ringN === 3 && exoN === 3;
  }
  function isTriazineTriamineTopology(molecule) {
    if (!molecule || molecule.formula !== "C3H6N6") return false;
    const g = molecule.graph;
    if (!g || !Array.isArray(g.nodes) || !Array.isArray(g.edges)) return false;

    const expanded = expandGraphToHeavyAtoms(g);
    if (!expanded || expanded.atoms.length !== 9 || expanded.edges.length !== 9) return false;

    const atoms = expanded.atoms;
    const c = atoms.filter(function (a) { return String(a.symbol).toUpperCase() === "C"; }).length;
    const n = atoms.filter(function (a) { return String(a.symbol).toUpperCase() === "N"; }).length;
    if (c !== 3 || n !== 6) return false;

    const deg = new Array(9).fill(0);
    const dbl = new Array(9).fill(0);
    expanded.edges.forEach(function (e) {
      deg[e.from]++; deg[e.to]++;
      if ((e.order || 1) === 2) { dbl[e.from]++; dbl[e.to]++; }
    });

    const ringC = atoms.filter(function (a, i) { return String(a.symbol).toUpperCase() === "C" && deg[i] === 3; }).length;
    const ringN = atoms.filter(function (a, i) { return String(a.symbol).toUpperCase() === "N" && deg[i] === 2; }).length;
    const exoN = atoms.filter(function (a, i) { return String(a.symbol).toUpperCase() === "N" && deg[i] === 1; }).length;

    return ringC === 3 && ringN === 3 && exoN === 3;
  }
  function knownIsomerName(molecule) {
    const det = identifyDeterministicTopology(molecule);
    if (det) return det.systematicName;
    if (!molecule) return "";
    const formula = molecule.formula || "";
    const text = ((molecule.smiles || "") + " " + (molecule.condensedFormula || "")).replace(/\s+/g, "");
    if (formula === "C6H6" && (/c1ccccc1/i.test(text) || /C1=CC=CC=C1/i.test(text))) return "苯";
    if (formula === "C2H4O2") {
      if (/COC=O|HCOOCH3/.test(text)) return "甲酸甲酯";
      if (/CC\(=O\)O|CH3COOH/.test(text)) return "乙酸";
    }
    if (formula === "C3H6O2") {
      if (/CC\(=O\)OC|CH3COOCH3/.test(text)) return "乙酸甲酯";
      if (/CCOC=O|HCOOCH2CH3/.test(text)) return "甲酸乙酯";
      if (/CCC\(=O\)O|CH3CH2COOH/.test(text)) return "丙酸";
    }
    return "";
  }

  function getFunctionalGroups() {
    const result = GROUP_TEMPLATES.map(function (item) { return Object.assign({}, item, { source: "builtin" }); });
    if (window.ChemDataImporters && typeof window.ChemDataImporters.getFunctionalGroups === "function") {
      const extra = window.ChemDataImporters.getFunctionalGroups() || [];
      extra.forEach(function (item) { if (!result.some(function (g) { return g.id === item.id; })) result.push(item); });
    }
    const slot = StorageAdapter.getActiveSlot();
    const unlocked = slot && slot.externalDataUnlocked && slot.externalDataUnlocked.groups || {};
    Object.keys(unlocked).forEach(function (id) {
      if (!result.some(function (g) { return g.id === id; })) result.push(unlocked[id]);
    });
    return result;
  }

  function isGroupOwned(groupId, slotId) {
    if (FREE_ATOM_GROUPS.indexOf(groupId) !== -1) return true;
    const slot = StorageAdapter.getSlot(slotId);
    return !!(slot && slot.fixedInventory && slot.fixedInventory.groups && Number(slot.fixedInventory.groups[groupId]) > 0);
  }

  function getTools() { return TOOLS.map(function (tool) { return Object.assign({}, tool); }); }
  function isToolOwned(toolId, slotId) {
    const slot = StorageAdapter.getSlot(slotId);
    return !!(slot && Number(slot.toolInventory && slot.toolInventory[toolId]) > 0);
  }

  function getRadicals() {
    const result = [];
    const builtinDefs = [
      { id: "methyl", name: "甲基自由基", formula: "CH3·", effectId: "methyl", price: 65, description: "目标分解温度-20°C" },
      { id: "hydroxyl", name: "羟基自由基", formula: "·OH", effectId: "hydroxyl", price: 65, description: "目标稳定性-2、氧化性+2" },
      { id: "chlorine", name: "氯自由基", formula: "Cl·", effectId: "chlorine", price: 60, description: "目标毒性+2、易燃性-1" },
      { id: "phenyl", name: "苯基自由基", formula: "C6H5·", effectId: "phenyl", price: 75, description: "下一发冷却-30%，8秒" },
      { id: "allyl", name: "烯丙基自由基", formula: "C3H5·", effectId: "allyl", price: 70, description: "移动速度+15%，8秒" },
      { id: "amino", name: "氨基自由基", formula: "·NH2", effectId: "amino", price: 65, description: "目标碱性+2、酸性-1" },
      { id: "carboxyl", name: "羧基自由基", formula: "·COOH", effectId: "carboxyl", price: 75, description: "目标酸性+2" },
      { id: "peroxy", name: "过氧自由基", formula: "ROO·", effectId: "peroxy", price: 70, description: "目标氧化性+2、稳定性-1" },
      { id: "benzyl", name: "苄基自由基", formula: "C6H5CH2·", effectId: "benzyl", price: 80, description: "目标稳定性-1" },
      { id: "phenoxy", name: "苯氧自由基", formula: "C6H5O·", effectId: "phenoxy", price: 80, description: "目标氧化性+2" },
      { id: "diazomethyl", name: "二氮甲基自由基", formula: "CHN2·", effectId: "diazomethyl", price: 85, description: "目标稳定性-1、氧化性+1" }
    ];
    builtinDefs.forEach(function (r) { result.push(Object.assign({ source: "builtin" }, r)); });
    if (window.ChemDataImporters && typeof window.ChemDataImporters.getRadicals === "function") {
      const extra = window.ChemDataImporters.getRadicals() || [];
      extra.forEach(function (item) { if (!result.some(function (r) { return r.id === item.id; })) result.push(item); });
    }
    const slot = StorageAdapter.getActiveSlot();
    const unlocked = slot && slot.externalDataUnlocked && slot.externalDataUnlocked.radicals || {};
    Object.keys(unlocked).forEach(function (id) { if (!result.some(function (r) { return r.id === id; })) result.push(unlocked[id]); });
    return result;
  }

  function getFragments() {
    const groups = getFunctionalGroups();
    const byId = new Map(FRAGMENTS.map(function (item) { return [item.id, Object.assign({}, item)]; }));
    groups.forEach(function (group) {
      if (group.source !== "builtin" && !group.onSale) return;
      const current = byId.get(group.id);
      if (current) {
        current.name = group.name || current.name;
        current.nameEn = group.nameEn || current.nameEn;
        current.formulaContribution = group.formulaContribution || current.formulaContribution;
        current.category = group.category || current.category;
        current.source = group.source;
        current.price = Number(group.price);
        current.connectionPoints = group.connectionPoints;
      } else {
        byId.set(group.id, {
          id: group.id,
          name: group.name,
          nameEn: group.nameEn,
          formulaContribution: group.formulaContribution,
          category: group.category,
          price: Number(group.price),
          source: group.source,
          smarts: group.smarts,
          connectionPoints: group.connectionPoints
        });
      }
    });
    return Array.from(byId.values()).filter(function (item) {
      return !!getGroupTemplate(item.id);
    });
  }

  function getAmmunition() {
    const result = AMMUNITION.map(function (ammo) { return Object.assign({}, ammo); });
    const knownIds = new Set(result.map(function (ammo) { return ammo.id; }));
    const effectsPresent = new Set(result.filter(function (ammo) { return ammo.type === "radical"; }).map(function (ammo) { return ammo.effectId; }));
    getRadicals().forEach(function (radical) {
      if (radical.source !== "builtin" && !radical.onSale) return;
      const id = radical.source === "builtin" ? radical.id + "-radical" : radical.id;
      if (knownIds.has(id)) return;
      if (radical.source === "builtin" && effectsPresent.has(radical.effectId)) return;
      result.push({
        id: id, name: radical.name, formula: radical.formula, type: "radical",
        effectId: radical.effectId, price: radical.price, color: "#fbbf24", cooldownMs: 1350,
        source: radical.source,
        sourceName: radical.source === "builtin" ? "内置" :
          ({ radlogk: "RadLogk", nist: "NIST", smarts: "SMARTS", rdkit: "RDKit", zenodo: "Zenodo" }[radical.source] || "外部导入"),
        description: radical.description
      });
      knownIds.add(id); effectsPresent.add(radical.effectId);
    });
    return result;
  }

  function matchLocalGroups(molecule, fragmentIds) {
    if (window.ChemCore && window.ChemCore.ready && molecule && molecule.smiles) {
      const info = window.ChemCore.analyzeSmiles(molecule.smiles);
      if (info && info.functionalGroups && info.functionalGroups.length) {
        return info.functionalGroups.slice();
      }
    }
    const det = identifyDeterministicTopology(molecule);
    if (det) return det.functionalGroups.slice();

    const result = [];
    const add = function (name) { if (name && result.indexOf(name) < 0) result.push(name); };

    const graph = molecule && molecule.graph;
    const f = (graph && Array.isArray(graph.nodes) && graph.nodes.length)
      ? analyzeExpandedFeatures(expandGraphToHeavyAtoms(graph))
      : null;

    if (f) {
      if (f.etherO > 0 && f.esterO === 0) add("醚键");
      if (f.alcoholO > 0) add("羟基");
      if (f.phenolO > 0) add("酚羟基");
      if (f.carboxylC > 0) add("羧基");
      if (f.esterO > 0) add("酯基");
      if (f.carbonylO > 0 && f.carboxylC === 0 && f.esterO === 0) add("羰基");
      if (f.cyanoN > 0) add("氰基");
      if (f.primaryN > 0) add("氨基");
      if (f.secondaryN > 0) add("仲胺基");
      if (f.tertiaryN > 0) add("叔胺基");
      if (f.quaternaryN > 0) add("季铵基");
      if (f.ringN > 0) add("含氮杂环");
      if (f.rings.some(function (r) { return r.length === 6; }) && f.elementCounts && (f.elementCounts.C || 0) === 6 && !f.elementCounts.N) add("苯环");
      if (f.rings.some(function (r) { return r.length === 5 || r.length === 6; }) && f.elementCounts && (f.elementCounts.C || 0) >= 5 && !f.elementCounts.N) add("环烷烃");
    }

    if (Array.isArray(fragmentIds)) {
      fragmentIds.forEach(function (id) {
        const tpl = getGroupTemplate(id);
        if (tpl && tpl.category) add(tpl.category);
      });
    }

    if (!result.length) {
      const hasHetero = f && f.syms && f.syms.some(function (s) { return s !== "C" && s !== "H"; });
      if (hasHetero) add("含杂原子化合物");
      else if (f && f.hasCycle) add("环烷烃");
      else add("烷烃");
    }
    return Array.from(new Set(result));
  }

  function getMoleculeRadius(molecule) {
    const mass = molecule ? (Number(molecule.molarMass) || calcMolarMass(molecule.formula) || 16) : 16;
    return Math.max(28, Math.min(64, 26 + Math.sqrt(mass) * 1.6));
  }

  function sanitizeSkeletalSvg(svgString) {
    if (typeof svgString !== "string" || !svgString.trim() || typeof DOMParser === "undefined") return "";
    const cleaned = svgString.replace(/<\?xml[^>]*\?>/gi, "").trim();

    const doc = new DOMParser().parseFromString(cleaned, "image/svg+xml");
    const root = doc.documentElement;
    if (!root || root.localName.toLowerCase() !== "svg" || doc.querySelector("parsererror")) {
      console.warn("[sanitizeSkeletalSvg] SVG 解析失败");
      return "";
    }

    const allowed = new Set([
      "svg", "g", "path", "line", "polyline", "polygon", "circle", "rect",
      "ellipse", "text", "tspan", "defs", "clippath", "use", "symbol",
      "style", "metadata", "title", "desc"
    ]);

    const safeAttributes = new Set([
      "xmlns", "viewbox", "width", "height", "version", "baseprofile",
      "x", "y", "x1", "x2", "y1", "y2", "cx", "cy", "r", "rx", "ry",
      "d", "points", "fill", "stroke", "stroke-width", "stroke-linecap",
      "stroke-linejoin", "stroke-dasharray", "stroke-dashoffset",
      "stroke-miterlimit", "opacity", "fill-opacity", "stroke-opacity",
      "fill-rule", "clip-rule", "transform", "text-anchor", "font-size",
      "font-family", "font-weight", "font-style", "class", "style",
      "role", "aria-label", "id", "clip-path", "href", "xlink:href",
      "shape-rendering", "text-rendering", "alignment-baseline",
      "dominant-baseline", "letter-spacing"
    ]);

    const nodes = Array.from(root.querySelectorAll("*")).concat([root]);
    for (const node of nodes) {
      const tag = node.localName.toLowerCase();
      if (!allowed.has(tag)) {
        console.warn("[sanitizeSkeletalSvg] 拦截标签:", tag);
        return "";
      }
      for (const attr of Array.from(node.attributes)) {
        const name = attr.name.toLowerCase();
        const value = attr.value.trim().toLowerCase();

        if (name === "xmlns" || name.startsWith("xmlns:") || name.startsWith("xml:")) continue;
        if (name.startsWith("on")) {
          console.warn("[sanitizeSkeletalSvg] 拦截事件属性:", name);
          return "";
        }
        if (!safeAttributes.has(name)) {
          console.warn("[sanitizeSkeletalSvg] 拦截属性:", name, "值:", value.slice(0, 60));
          return "";
        }
        if (value.indexOf("javascript:") !== -1 || value.indexOf("data:") !== -1) {
          console.warn("[sanitizeSkeletalSvg] 拦截危险值:", name, value.slice(0, 60));
          return "";
        }
        // 只拦外部 url，放行内部 url(#id)
        if (/url\(\s*['"]?(?:https?:|\/\/)/i.test(value)) {
          console.warn("[sanitizeSkeletalSvg] 拦截外部 url:", name, value.slice(0, 60));
          return "";
        }
      }
    }

    if (!root.getAttribute("viewBox")) root.setAttribute("viewBox", "0 0 240 140");
    root.setAttribute("role", "img");
    root.setAttribute("aria-label", "分子键线式");
    return new XMLSerializer().serializeToString(root);
  }

  function renderSmilesToSkeletalSvg(smiles) {
    if (typeof smiles !== "string" || !smiles.trim()) return "";

    // 0. 词法预检：拦截把结构简式（C6H5、CH3 等）混入 SMILES 的非法串，
    //    避免 OpenChemLib 抛 "unknown element label" 异常并刷屏。
    if (window.ChemCore && typeof window.ChemCore.validateSmilesSyntax === "function") {
      const syntax = window.ChemCore.validateSmilesSyntax(smiles);
      if (!syntax.ok) {
        console.warn("[ChemGame] SMILES 语法非法，跳过键线式渲染:", syntax.reason, smiles);
        return "";
      }
    }

    // 1. OpenChemLib is the primary local structure renderer.
    if (window.ChemCore && window.ChemCore.ready) {
      const raw = window.ChemCore.getSvg(smiles);
      const safe = sanitizeSkeletalSvg(raw);
      if (safe) return safe;
      if (raw) console.warn("[ChemGame] OpenChemLib SVG 被 sanitize 拦截，SMILES=", smiles, "rawLen=", raw && raw.length);
    }

    // 2. Local line drawing fallback while OpenChemLib is unavailable.
    const tokens = smiles.match(/Cl|Br|[A-Z][a-z]?|[cnops]|=|#|\(|\)|\d/g);
    if (!tokens) return "";
    const atoms = [], bonds = [], stack = [];
    let prev = -1, pendingBond = 1, ring = {};
    tokens.forEach(function (tok) {
      if (tok === "(") { stack.push(prev); return; }
      if (tok === ")") { prev = stack.pop(); return; }
      if (tok === "=") { pendingBond = 2; return; }
      if (tok === "#") { pendingBond = 3; return; }
      if (/^\d$/.test(tok)) {
        if (ring[tok] !== undefined) { bonds.push({ from: ring[tok], to: prev, order: pendingBond }); delete ring[tok]; }
        else ring[tok] = prev;
        pendingBond = 1; return;
      }
      if (/^[A-Za-z]/.test(tok)) {
        const index = atoms.push(tok) - 1;
        if (prev >= 0) bonds.push({ from: prev, to: index, order: pendingBond });
        pendingBond = 1; prev = index;
      }
    });
    if (atoms.length < 2) return "";
    const coords = atoms.map(function (_, i) {
      return { x: 28 + i * Math.min(40, 180 / Math.max(1, atoms.length - 1)), y: i % 2 ? 68 : 32 };
    });
    let svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 100">';
    bonds.forEach(function (b) {
      const p1 = coords[b.from], p2 = coords[b.to];
      if (!p1 || !p2) return;
      svg += '<line x1="' + p1.x + '" y1="' + p1.y + '" x2="' + p2.x + '" y2="' + p2.y + '" stroke="currentColor" stroke-width="3"/>';
      if (b.order === 2) svg += '<line x1="' + p1.x + '" y1="' + (p1.y + 5) + '" x2="' + p2.x + '" y2="' + (p2.y + 5) + '" stroke="currentColor" stroke-width="2"/>';
      else if (b.order === 3) {
        svg += '<line x1="' + p1.x + '" y1="' + (p1.y - 4) + '" x2="' + p2.x + '" y2="' + (p2.y - 4) + '" stroke="currentColor" stroke-width="2"/>';
        svg += '<line x1="' + p1.x + '" y1="' + (p1.y + 4) + '" x2="' + p2.x + '" y2="' + (p2.y + 4) + '" stroke="currentColor" stroke-width="2"/>';
      }
    });
    atoms.forEach(function (atom, i) {
      const p = coords[i], label = /^[cn]$/.test(atom) ? "" : atom.replace(/[&<>"]/g, "");
      if (label && label !== "C") svg += '<text x="' + p.x + '" y="' + (p.y - 8) + '" text-anchor="middle" fill="currentColor" font-size="15">' + label + '</text>';
    });
    svg += "</svg>";
    return sanitizeSkeletalSvg(svg);
  }

  /* ===== 战斗产物识别：统一由 openchemlib_full.js 解析、命名与绘制 =====
     战斗中的反应与热裂解产物不再交给 LLM 命名或 inferMolecule，
     而是直接用本地 OpenChemLib（ChemCore）校验结构、生成规范 SMILES、
     中文系统命名、IUPAC 英文命名、结构简式、性质与键线式 SVG。 */

  function condensedToSmiles(text) {
    const s = String(text || "").replace(/\s+/g, "").replace(/[-–—·]/g, "");
    if (!s) return "";
    const map = {
      COOH: "C(=O)O", COO: "C(=O)O", CONH2: "C(=O)N", CHO: "C=O",
      NO2: "N(=O)=O", NH2: "N", OH: "O", CN: "C#N", Cl: "Cl", Br: "Br",
      CH3: "C", CH2: "C", CH: "C", C: "C", "=": "=", "#": "#", "(": "(", ")": ")"
    };
    const token = /^(COOH|COO|CONH2|CHO|NO2|NH2|OH|CN|Cl|Br|CH3|CH2|CH|C|=|#|\(|\)|\d)/;
    let out = "", rest = s;
    while (rest) {
      const m = token.exec(rest);
      if (!m || !Object.prototype.hasOwnProperty.call(map, m[1])) return "";
      out += map[m[1]];
      rest = rest.slice(m[1].length);
    }
    return out;
  }

  /* 修复 LLM 把结构简式片段混入 SMILES 的产物（如 "……C6H5"、"CH3OH"）。
     思路：仅当原串词法非法时，把常见结构简式 token 替换为合法 SMILES 片段
     （苯基 C6H5 → 新环号的苯环、CH3/CH2 → C、COOH → C(=O)O、OH → O、NH2 → N），
     替换后必须再次通过词法预检才算修复成功，结构/分子式最终仍由 OpenChemLib 校验兜底。 */
  function repairCondensedTokensInSmiles(smiles) {
    const core = window.ChemCore;
    if (!core || typeof core.validateSmilesSyntax !== "function") return "";
    const raw = String(smiles || "").trim();
    if (!raw || raw.indexOf("[") !== -1 || raw.indexOf(".") !== -1) return "";
    if (core.validateSmilesSyntax(raw).ok) return ""; // 本身合法，无需修复
    // 收集原串已占用的环编号，避免替换出的苯环与之冲突
    const used = new Set();
    (raw.match(/\d+/g) || []).forEach(function (d) { used.add(parseInt(d, 10)); });
    let next = 1;
    while (used.has(next)) next++;
    let repaired = raw.replace(/COOH|C6H5|C6H4|CH3|CH2|NH2|OH/g, function (token) {
      if (token === "COOH") return "C(=O)O";
      if (token === "C6H5" || token === "C6H4") {
        const ring = "C" + next + "=CC=CC=C" + next;
        next++;
        return ring;
      }
      if (token === "CH3" || token === "CH2") return "C";
      if (token === "NH2") return "N";
      if (token === "OH") return "O";
      return token;
    });
    // 2) 悬空环号闭合：AI 常漏写环闭合数字（如 "OC1…C" 缺末尾 1）。
    //    出现奇数次的环号视为悬空，追加到最后一个原子后交给 OCL 校验。
    if (core.validateSmilesSyntax(repaired).ok && /[A-Za-z0-9]$/.test(repaired)) {
      const counts = {};
      (repaired.replace(/%\d\d/g, "").match(/\d/g) || []).forEach(function (d) { counts[d] = (counts[d] || 0) + 1; });
      const dangling = Object.keys(counts).filter(function (d) { return counts[d] % 2 === 1; });
      if (dangling.length) repaired += dangling.join("");
    }
    return core.validateSmilesSyntax(repaired).ok ? repaired : "";
  }

  function ensureOpenChemCore() {
    const core = window.ChemCore;
    if (core && !core.ready && typeof core.init === "function") {
      return Promise.resolve(core.init()).catch(function () { return null; });
    }
    return Promise.resolve(core || null);
  }

  function normalizeProductWithOpenChemLib(productData) {
    const data = productData && typeof productData === "object" ? productData : {};
    const expectedFormula = String(data.formula || "").trim();
    const base = {
      systematicName: String(data.systematicName || data.iupacName || "").trim(),
      iupacName: String(data.iupacName || "").trim(),
      formula: expectedFormula,
      smiles: String(data.smiles || data.canonicalSmiles || "").trim(),
      condensedFormula: String(data.condensedFormula || data.condensed_formula || "").trim(),
      skeletalSvg: sanitizeSkeletalSvg(data.skeletalSvg || ""),
      isOrganic: typeof data.isOrganic === "boolean" ? data.isOrganic : (expectedFormula ? isOrganicFormula(expectedFormula) : true),
      isRadical: !!data.isRadical,
      namingSource: "local",
      properties: data.properties || null,
      functionalGroups: Array.isArray(data.functionalGroups) ? data.functionalGroups.slice() : []
    };
    const core = window.ChemCore;
    if (!core || !core.ready || typeof core.analyzeSmiles !== "function") return base;

    const candidates = [];
    const add = function (value) {
      const v = String(value || "").trim();
      if (v && candidates.indexOf(v) === -1) candidates.push(v);
    };
    add(base.smiles);
    add(repairCondensedTokensInSmiles(base.smiles));
    add(condensedToSmiles(base.condensedFormula));
    if (typeof core.findSmilesByName === "function") {
      add(core.findSmilesByName(data.systematicName, expectedFormula));
      add(core.findSmilesByName(data.iupacName, expectedFormula));
      add(core.findSmilesByName(data.condensedFormula, expectedFormula));
    }

    let exactInfo = null, anyInfo = null;
    for (let i = 0; i < candidates.length; i++) {
      let info = null;
      try { info = core.analyzeSmiles(candidates[i], { silent: true }); } catch (_) { info = null; }
      if (!info || !info.ok) continue;
      if (!anyInfo && !info.inorganic) anyInfo = info;
      if ((!expectedFormula || info.formula === expectedFormula) && !info.inorganic) {
        exactInfo = info; break;
      }
    }
    const info = exactInfo || anyInfo;
    if (!info || !info.ok) {
      // 所有候选都无法被 OpenChemLib 解析：AI 返回的 smiles 多半是非法串
      // （如把结构简式 C6H5 混入 SMILES），原样保留会污染后续渲染与查询，
      // 这里直接丢弃，产物回退到结构简式展示。
      if (base.smiles) console.warn("[ChemGame] 产物 smiles 无法解析，已丢弃:", base.smiles);
      return Object.assign({}, base, { smiles: "", skeletalSvg: "" });
    }

    const named = typeof core.nameWithOpenChemLib === "function" ? core.nameWithOpenChemLib(info) : null;
    const resolvedFormula = info.formula || expectedFormula;
    const resolvedSmiles = info.canonicalSmiles || candidates[0];
    const localName = (named && named.ok && named.chineseName)
      || (typeof core.deriveSystematicName === "function" ? core.deriveSystematicName(info) : "");
    const chinese = (localName && validateNameFormulaConsistency(localName, resolvedFormula, resolvedSmiles).valid)
      ? localName
      : ((base.systematicName && validateNameFormulaConsistency(base.systematicName, resolvedFormula, resolvedSmiles).valid)
        ? base.systematicName
        : resolvedFormula);
    const english = (named && named.iupacEnglish)
      || (typeof core.deriveIupacEnglish === "function" ? core.deriveIupacEnglish(info) : "")
      || base.iupacName;
    const svg = sanitizeSkeletalSvg(info.svg || "") || renderSmilesToSkeletalSvg(info.canonicalSmiles);
    return Object.assign({}, base, {
      systematicName: chinese,
      iupacName: english,
      formula: info.formula || expectedFormula,
      smiles: info.canonicalSmiles || candidates[0],
      condensedFormula: (typeof core.deriveCondensedFormula === "function" ? core.deriveCondensedFormula(info) : "")
        || base.condensedFormula || info.formula,
      skeletalSvg: svg,
      isOrganic: !info.inorganic && isOrganicFormula(info.formula || expectedFormula),
      namingSource: "OpenChemLib",
      properties: typeof core.computeProperties === "function" ? core.computeProperties(info) : (base.properties || DEFAULT_PROPERTIES),
      functionalGroups: info.functionalGroups || base.functionalGroups
    });
  }

  function normalizeProductsWithOpenChemLib(products) {
    return (Array.isArray(products) ? products : []).map(function (product) {
      return normalizeProductWithOpenChemLib(product);
    });
  }

  /* 用 PubChem 增强已规范化的产物命名（英文 IUPAC 与中文名），失败时保持 OCL 结果。 */
  async function enrichProductWithPubChem(product) {
    const item = product && typeof product === "object" ? product : {};
    const smiles = String(item.smiles || "").trim();
    const formula = String(item.formula || "").trim();
    if (!smiles || !formula) return item;
    const core = window.ChemCore;
    let oclInfo = null;
    try {
      oclInfo = core && core.ready && typeof core.analyzeSmiles === "function"
        ? core.analyzeSmiles(smiles) : null;
    } catch (_) { oclInfo = null; }
    const localExactChinese = resolveLocalChineseNameForIupac(smiles, formula, "", oclInfo);
    let pubchem = null;
    try {
      pubchem = await lookupPubChemNaming(smiles, formula, { wantChinese: !localExactChinese });
    } catch (_) { pubchem = null; }
    if (!pubchem || !pubchem.ok || !pubchem.iupacName) return item;
    const localChinese = localExactChinese ||
      resolveLocalChineseNameForIupac(smiles, formula, pubchem.iupacName, oclInfo);
    let chinese = localChinese || "";
    if (!chinese && pubchem.chineseName &&
        validateNameFormulaConsistency(pubchem.chineseName, formula, smiles).valid) {
      chinese = pubchem.chineseName;
    }
    return Object.assign({}, item, {
      iupacName: pubchem.iupacName,
      systematicName: chinese || item.systematicName,
      namingSource: "PubChem"
    });
  }

  async function buildReactionProduct(productData, options) {
    await ensureOpenChemCore();
    let normalized = normalizeProductWithOpenChemLib(productData);
    try { normalized = await enrichProductWithPubChem(normalized); } catch (_) { }
    const formula = normalized.formula || "";
    const mass = calcMolarMass(formula);
    if (mass === null) throw new Error("产物化学式无效：" + formula);
    const groups = normalized.functionalGroups || [];
    return {
      id: "battle-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 6),
      systematicName: String(normalized.systematicName || formula).trim(),
      iupacName: normalized.iupacName || "",
      namingSource: normalized.namingSource,
      formula: formula,
      molarMass: mass,
      smiles: normalized.smiles || "",
      condensedFormula: normalized.condensedFormula || formula,
      skeletalSvg: normalized.skeletalSvg || "",
      displayModeFallback: "condensed",
      graph: { nodes: [], edges: [] },
      buildMethod: "react",
      isOrganic: isOrganicFormula(formula) && normalized.isOrganic !== false,
      fragments: groups.slice(),
      functionalGroups: groups.slice(),
      properties: normalized.properties || DEFAULT_PROPERTIES,
      favorite: false,
      createdAt: Date.now(),
      sourceStage: options && options.stageId || 0
    };
  }

  function pickBattleProduct(products, targetMolecule, options) {
    const maxCarbon = options && Number.isFinite(options.maxCarbon) ? options.maxCarbon : Infinity;
    const normalized = normalizeProductsWithOpenChemLib(products);
    const organic = normalized.filter(function (p) {
      if (!p || p.isRadical === true) return false;
      const formula = p.formula || "";
      const mass = calcMolarMass(formula);
      if (mass === null || mass > 1000 || !isOrganicFormula(formula) || p.isOrganic === false) return false;
      return carbonCount(formula) <= maxCarbon;
    }).map(function (p) {
      return Object.assign({}, p, { molarMass: calcMolarMass(p.formula) });
    });
    organic.sort(function (a, b) {
      const rank = function (p) {
        if (p.namingSource === "PubChem") return 2;
        if (p.namingSource === "OpenChemLib") return 1;
        return 0;
      };
      const ao = rank(a), bo = rank(b);
      if (ao !== bo) return bo - ao;
      return b.molarMass - a.molarMass;
    });
    return organic.length ? { product: organic[0], failed: false } : { product: null, failed: true };
  }

  function renderPropertyPanel(molecule, container, options) {
    if (!container) return "";
    if (!molecule) { container.innerHTML = '<p class="muted">尚无分子信息</p>'; return ""; }
    const props = molecule.properties || DEFAULT_PROPERTIES;
    const keys = ["acidity", "basicity", "oxidizability", "reducibility", "stability", "flammability", "toxicity", "corrosiveness"];
    const labels = { acidity: "酸性", basicity: "碱性", oxidizability: "氧化性", reducibility: "还原性", stability: "稳定性", flammability: "易燃性", toxicity: "毒性", corrosiveness: "腐蚀性" };
    const effects = options && Array.isArray(options.effects) ? options.effects : [];
    const currentTemperature = options && Number.isFinite(options.temperature) ? options.temperature : null;
        const markup = '<div class="property-panel-content"><div class="property-molecule">' + MoleculeDisplay.render(molecule) +
      '</div><h3>' + escapeHtml(molecule.systematicName || "未命名分子") + '</h3>' +
      (molecule.iupacName
        ? '<p class="iupac-line"><strong>IUPAC 命名：</strong>' + escapeHtml(molecule.iupacName) + '</p>'
        : "") +
      '<p>' + escapeHtml(molecule.formula || "") +
      ' · ' + Number(molecule.molarMass || calcMolarMass(molecule.formula) || 0).toFixed(2) + ' g/mol</p>' +
      '<p><strong>官能团：</strong>' + escapeHtml((molecule.functionalGroups || []).join("、") || "无") + '</p><div class="property-grid">' +
      keys.map(function (key) {
        const value = Math.max(0, Math.min(10, Number(props[key]) || 0));
        return '<div class="property-meter"><span>' + labels[key] + '</span><b>' + value + '/10</b><i style="--value:' + (value * 10) + '%"></i></div>';
      }).join("") + '</div><p class="decomposition-line">分解温度 ' + Number(props.decompositionTemperature || 400) +
      '°C' + (currentTemperature === null ? "" : ' · 当前 ' + Math.round(currentTemperature) + '°C') + '</p>' +
      (effects.length ? '<p class="effect-summary">效果：' + escapeHtml(effects.join("、")) + '</p>' : "") +
      (props.notes ? '<p class="muted">' + escapeHtml(props.notes) + '</p>' : "") + '</div>';
    container.innerHTML = markup;
    return markup;
  }

  function validateMolecule(molecule) {
    if (!molecule || typeof molecule !== "object") return { valid: false, error: "分子数据无效" };
    const mass = calcMolarMass(molecule.formula);
    if (mass === null) return { valid: false, error: "化学式无法解析" };
    if (mass > 1000) return { valid: false, error: "相对分子质量不能超过 1000" };
    if (!isOrganicFormula(molecule.formula) || molecule.isOrganic === false) return { valid: false, error: "必须是有机物" };
    if (!String(molecule.systematicName || "").trim()) return { valid: false, error: "系统命名不能为空" };
    if (!String(molecule.condensedFormula || "").trim()) return { valid: false, error: "结构简式不能为空" };
    return { valid: true, molarMass: mass };
  }

  function getMaxStableProduct(products) {
    const stable = (Array.isArray(products) ? products : []).filter(function (p) {
      return p && p.isRadical !== true && p.formula && calcMolarMass(p.formula) !== null && calcMolarMass(p.formula) <= 1000;
    }).map(function (p) { return Object.assign({}, p, { molarMass: calcMolarMass(p.formula) }); });
    stable.sort(function (a, b) { return b.molarMass - a.molarMass; });
    if (!stable.length) return { product: null, failed: false };
    const product = stable[0];
    return { product: product, failed: !isOrganicFormula(product.formula) || product.isOrganic === false };
  }

  function getMaxOrganicProduct(products, options) {
    const maxCarbon = options && Number.isFinite(options.maxCarbon) ? options.maxCarbon : Infinity;
    const organic = (Array.isArray(products) ? products : []).filter(function (p) {
      if (!p || p.isRadical === true) return false;
      const mass = calcMolarMass(p.formula);
      if (mass === null || mass > 1000) return false;
      const c = carbonCount(p.formula || "");
      if (c > maxCarbon) return false;
      const consistency = validateNameFormulaConsistency(p.systematicName, p.formula, p.smiles);
      if (!consistency.valid) return false;
      return isOrganicFormula(p.formula) && p.isOrganic !== false;
    }).map(function (p) { return Object.assign({}, p, { molarMass: calcMolarMass(p.formula) }); });

    organic.sort(function (a, b) { return b.molarMass - a.molarMass; });
    if (!organic.length) return { product: null, failed: true };
    return { product: organic[0], failed: false };
  }

  function validateUniqueName(slot, systematicName, ignoreMoleculeId) {
    return !(slot.molecules || []).some(function (m) { return m.systematicName === systematicName && m.id !== ignoreMoleculeId; });
  }

  function makeMethane() {
    return {
      id: "methane", systematicName: "甲烷", formula: "CH4", molarMass: 16.04,
      smiles: "C", condensedFormula: "CH4", skeletalSvg: "", displayModeFallback: "condensed",
      graph: { nodes: [{ id: "initial-carbon", type: "atom", symbol: "C", x: 120, y: 120, bondsUsed: 0 }], edges: [] },
      buildMethod: "initial", isOrganic: true, fragments: [], functionalGroups: ["烷烃"],
      properties: Object.assign({}, DEFAULT_PROPERTIES, { stability: 9, flammability: 8, decompositionTemperature: 600 }),
      favorite: false, createdAt: Date.now(), sourceStage: 0
    };
  }

  function makeSlot(id, name) {
    const inventory = { groups: { hydroxyl: 1, carboxyl: 1 } };
    const methane = makeMethane();
    return {
      id: id, name: name || ("存档 " + String(id).slice(-1)),
      username: "玩家",
      createdAt: Date.now(), updatedAt: Date.now(), currency: INITIAL_CURRENCY,
      fixedInventory: deepClone(inventory), inventory: deepClone(inventory),
      ammoInventory: {}, ammoSlots: [null, null, null],
      toolInventory: { alcohol_lamp: 1 }, toolSlots: [null, null, null, null],
      molecules: [methane], activeMoleculeId: methane.id,
      maxMoleculeSlots: MAX_MOLECULES, unlockedStages: [1], stageStars: {},
      settings: { sound: true, displayMode: "skeletal" }
    };
  }

  function migrateGroupCounts(inventory) {
    const result = {};
    if (inventory && inventory.groups && typeof inventory.groups === "object" && !Array.isArray(inventory.groups)) {
      Object.keys(inventory.groups).forEach(function (id) {
        const count = Math.floor(Number(inventory.groups[id]) || 0);
        if (count > 0) result[id] = count;
      });
      return result;
    }
    result.hydroxyl = 1; result.carboxyl = 1;
    return result;
  }

  // 工具为一次性永久解锁，不堆叠数量；旧存档中大于 1 的计数一律归一化为 1
  function normalizeToolInventory(raw) {
    const result = { alcohol_lamp: 1 };
    if (raw && typeof raw === "object" && !Array.isArray(raw)) {
      Object.keys(raw).forEach(function (id) {
        if (Number(raw[id]) > 0) result[id] = 1;
      });
    }
    return result;
  }

  function normalizeSlot(slot, id) {
    const base = makeSlot(id, slot && slot.name);
    const s = Object.assign(base, slot || {});
    s.id = id;
    s.username = Array.from(String(s.username || "玩家").trim()).slice(0, 24).join("") || "玩家";
    s.fixedInventory = s.fixedInventory && typeof s.fixedInventory === "object" ? s.fixedInventory : {};
    s.fixedInventory.groups = migrateGroupCounts(s.fixedInventory);
    /* 原子已改为免费无限使用；清理旧存档残留的原子储备字段 */
    delete s.fixedInventory.atoms;
    s.inventory = deepClone(s.fixedInventory);
    s.ammoInventory = s.ammoInventory && typeof s.ammoInventory === "object" ? s.ammoInventory : {};
    s.ammoSlots = Array.isArray(s.ammoSlots) && s.ammoSlots.length === 3 ? s.ammoSlots : [null, null, null];
    s.toolInventory = normalizeToolInventory(s.toolInventory);
    s.toolSlots = Array.isArray(s.toolSlots) && s.toolSlots.length === 4 ? s.toolSlots : [null, null, null, null];
    s.molecules = Array.isArray(s.molecules) ? s.molecules : [];
    s.molecules = s.molecules.map(function (molecule) {
      const m = Object.assign({}, molecule);
      if (!m.graph || !Array.isArray(m.graph.nodes) || !Array.isArray(m.graph.edges)) m.graph = { nodes: [], edges: [] };
      if (!["assemble", "react", "initial"].includes(m.buildMethod)) {
        m.buildMethod = m.id === "methane" ? "initial" : (m.graph.nodes.length ? "assemble" : "initial");
      }
      return m;
    });
    if (!s.molecules.length) s.molecules = [makeMethane()];
    s.maxMoleculeSlots = Math.max(1, Math.min(MAX_MOLECULES, Number(s.maxMoleculeSlots) || MAX_MOLECULES));
    s.settings = Object.assign({ sound: true, displayMode: "skeletal" }, s.settings || {});
    if (!["skeletal", "condensed", "formula"].includes(s.settings.displayMode)) s.settings.displayMode = "skeletal";
    if (!s.molecules.some(function (m) { return m.id === s.activeMoleculeId; })) s.activeMoleculeId = s.molecules[0] ? s.molecules[0].id : null;
    return s;
  }

  function migrateV2ToV3(oldData) {
    if (!oldData || typeof oldData !== "object") return null;
    const oldSlot = oldData.slot || oldData;
    return { version: 3, activeSlotId: "slot_1", slots: { slot_1: normalizeSlot(oldSlot, "slot_1") } };
  }

  const StorageAdapter = {
    read: function () {
      let data = null;
      try { data = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null"); } catch (e) { console.error("存档读取失败", e); }
      if (data && data.version === 3 && data.slots && Object.keys(data.slots).length) {
        Object.keys(data.slots).forEach(function (id) { data.slots[id] = normalizeSlot(data.slots[id], id); });
        if (!data.slots[data.activeSlotId]) data.activeSlotId = Object.keys(data.slots)[0];
      } else {
        const migrated = data ? migrateV2ToV3(data) : null;
        data = migrated || { version: 3, activeSlotId: "slot_1", slots: {} };
        if (!migrated) {
          data.slots.slot_1 = makeSlot("slot_1", "存档 1");
          data.slots.slot_2 = makeSlot("slot_2", "存档 2");
          data.slots.slot_3 = makeSlot("slot_3", "存档 3");
        }
        this.write(data);
      }
      return data;
    },
    write: function (data) {
      data.version = 3;
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(data)); }
      catch (e) { toast("存档写入失败：" + e.message, "error"); throw e; }
      window.dispatchEvent(new CustomEvent("chemgame:updated"));
    },
    getState: function () { return this.read(); },
    getSlot: function (id) { const state = this.read(); return state.slots[id || state.activeSlotId] || null; },
    getActiveSlot: function () { return this.getSlot(); },
    updateSlot: function (id, updater) {
      const state = this.read(), slot = state.slots[id || state.activeSlotId];
      if (!slot) throw new Error("找不到存档槽");
      updater(slot, state); slot.updatedAt = Date.now();
      this.write(state); return slot;
    },
    setActiveSlot: function (id) {
      const state = this.read();
      if (!state.slots[id]) throw new Error("找不到存档槽");
      state.activeSlotId = id;
      state.slots[id].inventory = deepClone(state.slots[id].fixedInventory);
      this.write(state);
    },
    createSlot: function () {
      const state = this.read();
      let n = 1; while (state.slots["slot_" + n]) n++;
      const id = "slot_" + n;
      state.slots[id] = makeSlot(id, "存档 " + n);
      this.write(state); return id;
    },
    deleteSlot: function (id) {
      const state = this.read();
      if (Object.keys(state.slots).length <= 1) throw new Error("至少保留一个存档槽");
      if (!state.slots[id]) throw new Error("找不到存档槽");
      delete state.slots[id];
      if (state.activeSlotId === id) state.activeSlotId = Object.keys(state.slots)[0];
      state.slots[state.activeSlotId].inventory = deepClone(state.slots[state.activeSlotId].fixedInventory);
      this.write(state);
    },
    exportSlot: function (id) {
      const slot = this.getSlot(id);
      if (!slot) throw new Error("找不到存档槽");
      const clean = deepClone(slot); delete clean.apiKey;
      return JSON.stringify({ version: 3, slot: clean }, null, 2);
    },
    importSlot: function (text) {
      let parsed;
      try { parsed = JSON.parse(text); } catch (_) { throw new Error("JSON 文件无法解析"); }
      if (!parsed || parsed.version !== 3 || !parsed.slot || typeof parsed.slot !== "object") throw new Error("存档版本或结构无效");
      const candidate = parsed.slot;
      if (!Array.isArray(candidate.molecules) || candidate.molecules.length > MAX_MOLECULES) throw new Error("分子数量超出上限");
      if (!Array.isArray(candidate.ammoSlots) || candidate.ammoSlots.length !== 3) throw new Error("弹槽数据无效");
      if (candidate.toolSlots !== undefined && (!Array.isArray(candidate.toolSlots) || candidate.toolSlots.length !== 4)) throw new Error("工具槽数据无效");
      candidate.molecules.forEach(function (m) {
        if (!m || calcMolarMass(m.formula) === null || calcMolarMass(m.formula) > 1000) throw new Error("分子化学式或质量无效");
      });
      const state = this.read();
      const id = state.slots[state.activeSlotId] ? state.activeSlotId : "slot_1";
      state.slots[id] = normalizeSlot(candidate, id);
      this.write(state);
    },
    getApiKey: function () { return localStorage.getItem(API_KEY_STORAGE) || ""; },
    setApiKey: function (key) {
      if (key) localStorage.setItem(API_KEY_STORAGE, key.trim());
      else localStorage.removeItem(API_KEY_STORAGE);
      resetAiStatus();
    },
    getApiBaseUrl: function () { return localStorage.getItem(API_BASE_URL_STORAGE) || ""; },
    setApiBaseUrl: function (url) {
      if (url) localStorage.setItem(API_BASE_URL_STORAGE, url.trim());
      else localStorage.removeItem(API_BASE_URL_STORAGE);
    }
  };

  function restoreFixedInventory(slotId) {
    return StorageAdapter.updateSlot(slotId, function (slot) {
      slot.fixedInventory.groups = slot.fixedInventory.groups || {};
      slot.inventory = deepClone(slot.fixedInventory);
    });
  }

  function toast(message, type) {
    const host = document.getElementById("toast");
    if (!host) { console[type === "error" ? "error" : "log"](message); return; }
    host.textContent = message;
    host.className = "toast show " + (type || "info");
    clearTimeout(host._timer);
    host._timer = setTimeout(function () { host.classList.remove("show"); }, 4200);
  }

  /* ================= 本地化学引擎 ================= */
  function formulaCounts(formula) { return parseFormula(formula) || {}; }
  function formulaCarbons(formula) { return formulaCounts(formula).C || 0; }

  function computeLocalProperties(molecule, groups, formula, smiles) {
    const counts = formulaCounts(formula), c = counts.C || 0;
    const props = {
      acidity: 0, basicity: 0, oxidizability: 1, reducibility: 1,
      stability: 6, flammability: 4, toxicity: 1, corrosiveness: 1,
      decompositionTemperature: 450, notes: "本地化学引擎估算"
    };
    const det = identifyDeterministicTopology(molecule);
    const gset = new Set((groups || []).map(String));
    const has = function (re) { return Array.from(gset).some(function (g) { return re.test(g); }); };

    if (formula === "CH4") { props.stability = 9; props.flammability = 8; props.decompositionTemperature = 600; }
    else if (c > 0) {
      props.flammability = Math.min(9, 3 + c);
      props.stability = Math.max(3, 8 - Math.floor(c / 2));
      props.decompositionTemperature = Math.max(260, 520 - c * 35);
    }

    if (has(/羧基/)) { props.acidity = Math.max(props.acidity, 8); props.corrosiveness += 4; props.stability += 2; props.decompositionTemperature = Math.min(props.decompositionTemperature, 350); }
    if (has(/磺酸/)) { props.acidity = 9; props.corrosiveness += 6; props.decompositionTemperature = Math.min(props.decompositionTemperature, 320); }
    if (has(/羟基/)) { props.acidity += 1; props.flammability += 2; props.stability += 1; props.decompositionTemperature = Math.min(props.decompositionTemperature, 340); }
    if (has(/酚羟基/)) { props.acidity += 4; props.toxicity += 2; props.decompositionTemperature = Math.min(props.decompositionTemperature, 380); }
    if (has(/醛基/)) { props.oxidizability += 5; props.reducibility += 4; props.flammability += 2; props.toxicity += 2; props.stability -= 1; props.decompositionTemperature = Math.min(props.decompositionTemperature, 270); }
    if (has(/酮|羰基/)) { props.oxidizability += 3; props.reducibility += 3; props.flammability += 2; props.decompositionTemperature = Math.min(props.decompositionTemperature, 300); }
    if (has(/氨基/)) { props.basicity = Math.max(props.basicity, 7); props.toxicity += 2; props.decompositionTemperature = Math.min(props.decompositionTemperature, 310); }
    if (has(/仲胺基/)) { props.basicity = Math.max(props.basicity, 7); props.toxicity += 2; props.decompositionTemperature = Math.min(props.decompositionTemperature, 300); }
    if (has(/叔胺基/)) { props.basicity = Math.max(props.basicity, 8); props.toxicity += 2; props.flammability += 3; props.decompositionTemperature = Math.min(props.decompositionTemperature, 280); }
    if (has(/季铵基/)) { props.basicity = Math.max(props.basicity, 6); props.toxicity += 1; props.decompositionTemperature = Math.min(props.decompositionTemperature, 250); }
    if (has(/硝基/)) { props.oxidizability += 7; props.toxicity += 4; props.corrosiveness += 2; props.stability -= 1; props.decompositionTemperature = Math.min(props.decompositionTemperature, 240); }
    if (has(/巯基/)) { props.acidity += 2; props.toxicity += 3; props.flammability += 3; props.decompositionTemperature = Math.min(props.decompositionTemperature, 250); }
    if (has(/氰基/)) { props.toxicity += 5; props.stability += 2; props.decompositionTemperature = Math.min(props.decompositionTemperature, 400); }
    if (has(/酯基/)) { props.flammability += 3; props.stability += 2; props.decompositionTemperature = Math.min(props.decompositionTemperature, 300); }
    if (has(/酰胺/)) { props.stability += 4; props.decompositionTemperature = Math.min(props.decompositionTemperature, 340); }
    if (has(/酰卤/)) { props.corrosiveness += 6; props.toxicity += 3; props.reducibility += 2; props.decompositionTemperature = Math.min(props.decompositionTemperature, 220); }
    if (has(/醚键/)) { props.flammability += 5; props.oxidizability += 2; props.stability += 2; props.decompositionTemperature = Math.min(props.decompositionTemperature, 220); }
    if (has(/烯基|烯烃/)) { props.oxidizability += 3; props.flammability += 5; props.stability -= 1; props.decompositionTemperature = Math.min(props.decompositionTemperature, 380); }
    if (has(/炔基|炔烃/)) { props.flammability += 5; props.oxidizability += 2; props.stability -= 1; props.decompositionTemperature = Math.min(props.decompositionTemperature, 450); }
    if (has(/苯环|芳香/)) { props.stability += 4; props.flammability += 4; props.toxicity += 2; props.decompositionTemperature = Math.max(props.decompositionTemperature, 550); }
    if (has(/卤代|氯|溴|氟|碘/)) { props.corrosiveness += 3; props.toxicity += 2; props.flammability -= 1; }

    if (det) {
      switch (det.id) {
        case "dimethyl_ether":
          props.acidity = 0; props.basicity = 0; props.oxidizability = 1; props.reducibility = 1;
          props.stability = 6; props.flammability = 9; props.toxicity = 1; props.corrosiveness = 0;
          props.decompositionTemperature = 350; props.notes = "二甲醚：甲氧基甲烷，醚键，易燃。"; break;
        case "ethanol":
          props.acidity = 1; props.basicity = 0; props.flammability = 8; props.stability = 6;
          props.toxicity = 1; props.decompositionTemperature = 340; props.notes = "乙醇：C-C-O 伯醇。"; break;
        case "pyridine":
          props.acidity = 0; props.basicity = 4; props.oxidizability = 2; props.reducibility = 1;
          props.stability = 7; props.flammability = 6; props.toxicity = 3; props.corrosiveness = 2;
          props.decompositionTemperature = 500; props.notes = "吡啶：六元芳香氮杂环，弱碱性。"; break;
        case "triazine":
          props.acidity = 0; props.basicity = 2; props.oxidizability = 2; props.reducibility = 1;
          props.stability = 6; props.flammability = 4; props.toxicity = 3; props.corrosiveness = 1;
          props.decompositionTemperature = 380; props.notes = "1,3,5-三嗪：交替 C/N 六元芳杂环。"; break;
        case "triazine_triamine":
          props.acidity = 0; props.basicity = 3; props.oxidizability = 2; props.reducibility = 1;
          props.stability = 6; props.flammability = 2; props.toxicity = 3; props.corrosiveness = 1;
          props.decompositionTemperature = 320; props.notes = "1,3,5-三嗪-2,4,6-三胺：三嗪环 + 三个氨基。"; break;
        case "diazine_triamine":
          props.acidity = 0; props.basicity = 4; props.oxidizability = 2; props.reducibility = 1;
          props.stability = 6; props.flammability = 3; props.toxicity = 2; props.corrosiveness = 1;
          props.decompositionTemperature = 350; props.notes = det.systematicName + "：二嗪环 + 三个氨基。"; break;
        case "naphthalene":
          props.acidity = 0; props.basicity = 0; props.oxidizability = 2; props.reducibility = 1;
          props.stability = 8; props.flammability = 6; props.toxicity = 4; props.corrosiveness = 1;
          props.decompositionTemperature = 520; props.notes = "萘：双六元稠环芳烃（C10H8）。"; break;
        case "quinoline":
        case "isoquinoline":
          props.acidity = 0; props.basicity = 4; props.oxidizability = 2; props.reducibility = 1;
          props.stability = 8; props.flammability = 6; props.toxicity = 4; props.corrosiveness = 2;
          props.decompositionTemperature = 480; props.notes = det.systematicName + "：苯并吡啶稠杂环（C9H7N）。"; break;
        case "tricyanoamine":
          props.acidity = 0; props.basicity = 1; props.oxidizability = 7; props.reducibility = 1;
          props.stability = 2; props.flammability = 3; props.toxicity = 6; props.corrosiveness = 3;
          props.decompositionTemperature = 160; props.notes = "三氰基胺：高氮共价氰化物，受热易分解。"; break;
        case "tricyanomethane":
          props.acidity = 0; props.basicity = 0; props.oxidizability = 6; props.reducibility = 1;
          props.stability = 3; props.flammability = 3; props.toxicity = 6; props.corrosiveness = 2;
          props.decompositionTemperature = 180; props.notes = "三氰基甲烷：中心 C 连三个氰基。"; break;
        case "trimethylamine":
          props.acidity = 0; props.basicity = 8; props.flammability = 8; props.stability = 5;
          props.toxicity = 3; props.decompositionTemperature = 300; props.notes = "三甲胺：叔胺，强碱性、易燃。"; break;
        case "dimethylamine":
          props.acidity = 0; props.basicity = 8; props.flammability = 8; props.toxicity = 2;
          props.decompositionTemperature = 300; props.notes = "二甲胺：仲胺。"; break;
        case "methylamine":
        case "ethylamine":
          props.acidity = 0; props.basicity = 8; props.flammability = 8; props.toxicity = 2;
          props.decompositionTemperature = 310; props.notes = det.systematicName + "：伯胺。"; break;
        case "diazetidine":
          props.acidity = 0; props.basicity = 7; props.oxidizability = 1; props.reducibility = 2;
          props.stability = 5; props.flammability = 3; props.toxicity = 2; props.decompositionTemperature = 300;
          props.notes = det.systematicName + "：四元环状仲胺，环张力较大。"; break;
        case "linear_carboxylic_acid":
          props.acidity = 8; props.basicity = 0; props.corrosiveness = 5; props.stability = 7;
          props.flammability = 4; props.toxicity = 2; props.decompositionTemperature = 300;
          props.notes = det.systematicName + "：直链饱和一元羧酸。"; break;
        case "linear_alkane":
          props.acidity = 0; props.basicity = 0; props.stability = 8; props.flammability = 8;
          props.toxicity = 1; props.corrosiveness = 0; props.decompositionTemperature = 500;
          props.notes = det.systematicName + "：直链饱和烷烃。"; break;
      }
    }

    Object.keys(props).forEach(function (k) {
      if (k === "decompositionTemperature" || k === "notes") return;
      props[k] = Math.max(0, Math.min(10, Math.round(props[k])));
    });
    props.decompositionTemperature = Math.max(50, Math.min(2000, Math.round(props.decompositionTemperature)));
    if (props.decompositionTemperature === 50) props.decompositionTemperature = 200;
    return props;
  }

  function localCondensedFrom(molecule, graph, groups, formula) {
    const det = identifyDeterministicTopology(molecule);
    if (det) return det.condensedFormula;
    if (molecule.condensedFormula && molecule.condensedFormula.trim() && molecule.condensedFormula.trim() !== formula) {
      return molecule.condensedFormula.trim();
    }
    const smiles = (molecule.smiles || (graph && graph.nodes && graph.nodes.length ? graphToSmiles(graph) : "") || "").trim();
    const map = {
      "C": "CH4", "CC": "CH3CH3", "CCC": "CH3CH2CH3", "CCCC": "CH3CH2CH2CH3",
      "CC(C)C": "CH3CH(CH3)CH3", "CCO": "CH3CH2OH", "COC": "CH3OCH3",
      "CC=O": "CH3CHO", "CC(=O)O": "CH3COOH", "C=C": "CH2=CH2", "C#C": "CH≡CH",
      "c1ccccc1": "C6H6"
    };
    if (map[smiles]) return map[smiles];
    if (formula === "C3N4") return "N(CN)3";
    if (formula === "C4HN3") return "HC(CN)3";
    if (smiles) return smiles.replace(/C\(=O\)O/g, "COOH").replace(/C=O/g, "CHO");
    return formula || "";
  }

  function localSystematicName(molecule, groups, formula, smiles, condensed) {
    const det = identifyDeterministicTopology(molecule);
    if (det) return det.systematicName;

    const known = knownIsomerName(Object.assign({}, molecule, { smiles: smiles, condensedFormula: condensed }));
    if (known) return known;

    const c = formulaCarbons(formula);
    const gset = (groups || []).map(String);
    const has = function (re) { return gset.some(function (g) { return re.test(g); }); };

    if (formula === "C3N4") return "三氰基胺";
    if (formula === "C4HN3") return "三氰基甲烷";
    if (c === 0) return molecule.systematicName || "无机物";

    if (has(/羧基/)) {
      const names = { 1: "甲酸", 2: "乙酸", 3: "丙酸", 4: "丁酸", 5: "戊酸", 6: "己酸" };
      return names[c] || (c + "碳羧酸");
    }
    if (has(/醛基/)) {
      const names = { 1: "甲醛", 2: "乙醛", 3: "丙醛", 4: "丁醛" };
      return names[c] || (c + "碳醛");
    }
    if (has(/酮|羰基/)) {
      const names = { 3: "丙酮", 4: "丁酮", 5: "戊酮" };
      return names[c] || (c + "碳酮");
    }
    if (has(/羟基/)) {
      if (has(/苯环/)) return "苯酚";
      const names = { 1: "甲醇", 2: "乙醇", 3: "丙-1-醇", 4: "丁-1-醇" };
      return names[c] || (c + "碳醇");
    }
    if (has(/醚键/)) {
      const names = { 2: "二甲醚", 3: "甲乙醚", 4: "乙醚" };
      return names[c] || (c + "碳醚");
    }
    if (has(/氨基|仲胺基|叔胺基|季铵基/)) {
      const names = { 1: "甲胺", 2: "乙胺", 3: "丙胺", 4: "丁胺" };
      return names[c] || (c + "碳胺");
    }
    if (has(/氰基/)) {
      if (has(/苯环/)) return "苯甲腈";
      const names = { 1: "甲腈", 2: "乙腈", 3: "丙腈", 4: "丁腈" };
      return names[c] || (c + "碳腈");
    }
    if (has(/硝基/)) return "硝基" + (c + "碳烷");
    if (has(/烯基|烯烃/)) return c === 2 ? "乙烯" : (c + "碳烯");
    if (has(/炔基|炔烃/)) return c === 2 ? "乙炔" : (c + "碳炔");
    if (has(/苯环|芳香/)) return c === 6 ? "苯" : "苯系物";
    if (has(/卤代|氯|溴|氟|碘/)) return c === 1 ? "氯甲烷" : (c === 2 ? "氯乙烷" : "氯代烷");
    const alkane = { 1: "甲烷", 2: "乙烷", 3: "丙烷", 4: "丁烷", 5: "戊烷", 6: "己烷", 7: "庚烷", 8: "辛烷" };
    return alkane[c] || (c + "碳烷");
  }

  function localInferMolecule(molecule, fragments) {
    const graph = molecule.graph && Array.isArray(molecule.graph.nodes) && Array.isArray(molecule.graph.edges) && molecule.graph.nodes.length
      ? molecule.graph : { nodes: [], edges: [] };
    let formula = molecule.formula, smiles = molecule.smiles || "";
    if (graph.nodes.length) {
      const gv = validateGraph(graph);
      if (!gv.valid) throw new Error(gv.error);
      formula = graphToFormula(graph);
      if (!smiles) smiles = graphToSmiles(graph);
    }
    if (!formula || calcMolarMass(formula) === null) throw new Error("化学式无法解析或缺失");
    if (calcMolarMass(formula) > 1000) throw new Error("相对分子质量不能超过 1000");
    if (!isOrganicFormula(formula)) throw new Error("必须是有机物");

    const det = identifyDeterministicTopology(Object.assign({}, molecule, { formula: formula, smiles: smiles, graph: graph }));
    const localGroups = det ? det.functionalGroups.slice()
      : matchLocalGroups(Object.assign({}, molecule, { formula: formula, smiles: smiles, condensedFormula: localCondensedFrom(molecule, graph, [], formula) }), fragments || molecule.fragments || []);
    const condensed = det ? det.condensedFormula
      : localCondensedFrom(molecule, graph, localGroups, formula);
    const systematicName = det ? det.systematicName
      : localSystematicName(molecule, localGroups, formula, smiles, condensed);
    const properties = computeLocalProperties(Object.assign({}, molecule, { graph: graph, formula: formula }), localGroups, formula, smiles);
    const isOrganic = isOrganicFormula(formula);
    const skeletalSvg = renderSmilesToSkeletalSvg(smiles);
    return Object.assign({}, molecule, {
      systematicName: systematicName,
      formula: formula,
      molarMass: calcMolarMass(formula),
      smiles: (det && det.canonicalSmiles) || smiles,
      condensedFormula: condensed,
      skeletalSvg: skeletalSvg,
      displayModeFallback: "condensed",
      isOrganic: isOrganic,
      graph: deepClone(graph),
      fragments: Array.from(new Set((fragments || molecule.fragments || []).concat(localGroups))),
      functionalGroups: localGroups,
      properties: properties
    });
  }

  function makeLocalProduct(systematicName, formula, smiles, condensedFormula, isOrganic, isRadical) {
    if (!formula || calcMolarMass(formula) === null) return null;
    return {
      systematicName: systematicName, formula: formula, smiles: smiles || "", condensedFormula: condensedFormula || formula,
      skeletalSvg: renderSmilesToSkeletalSvg(smiles || ""),
      isOrganic: typeof isOrganic === "boolean" ? isOrganic : isOrganicFormula(formula),
      isRadical: !!isRadical
    };
  }

  function localJudgeReaction(target, projectile, temperature, context) {
    const pType = projectile.type || "", pFormula = (projectile.formula || "").toUpperCase();
    const gset = new Set((target.functionalGroups || []).map(String));
    const text = ((target.smiles || "") + " " + (target.condensedFormula || "") + " " + (target.systematicName || "")).replace(/\s+/g, "");
    const has = function (re) { return Array.from(gset).some(function (g) { return re.test(g); }) || re.test(text); };
    const formula = target.formula || "", c = formulaCarbons(formula), temp = Number(temperature) || 25;
    const flammable = Number(target.properties && target.properties.flammability) || 4;
    const feasible = function (reason, products) { return { feasible: true, reason: reason || "本地化学引擎判定可行", products: (products || []).filter(Boolean) }; };
    const infeasible = function (reason) { return { feasible: false, reason: reason || "本地化学引擎判定不可行", products: [] }; };

    if (pType === "catalyst") return infeasible("催化剂单独不构成反应");

    if (pType === "radical") {
      const eff = projectile.effectId || "";
      if (formula === "CH4") {
        const stable = eff === "chlorine" ? makeLocalProduct("氯甲烷", "CH3Cl", "CCl", "CH3Cl", true, false)
          : makeLocalProduct("甲醇", "CH3OH", "CO", "CH3OH", true, false);
        return feasible("自由基夺氢/取代", [stable, makeLocalProduct("甲基自由基", "CH3", "[CH3]", "·CH3", true, true)]);
      }
      if (c >= 2) {
        const rad = makeLocalProduct("乙基自由基", "C2H5", "CC[CH2]", "CH3CH2·", true, true);
        if (eff === "methyl") return feasible("甲基自由基夺氢", [makeLocalProduct("甲烷", "CH4", "C", "CH4", true, false), rad]);
        if (eff === "hydroxyl") return feasible("羟基自由基夺氢生成水", [makeLocalProduct("水", "H2O", "O", "H2O", false, false), rad]);
        return feasible("自由基加成/氧化", [makeLocalProduct("乙醇", "C2H6O", "CCO", "CH3CH2OH", true, false), rad]);
      }
      return feasible("自由基反应", [makeLocalProduct("甲醇", "CH3OH", "CO", "CH3OH", true, false), makeLocalProduct("自由基中间体", "CH3", "[CH3]", "·CH3", true, true)]);
    }

    if (pFormula === "F2") {
      if (c === 1) return feasible("氟气与甲烷剧烈取代", [makeLocalProduct("氟甲烷", "CH3F", "CF", "CH3F", true, false), makeLocalProduct("氟化氢", "HF", "F", "HF", false, false)]);
      if (c === 2) return feasible("氟气与乙烷剧烈取代", [makeLocalProduct("氟乙烷", "C2H5F", "CCF", "CH3CH2F", true, false), makeLocalProduct("氟化氢", "HF", "F", "HF", false, false)]);
      return feasible("氟气剧烈氟代", [makeLocalProduct(c + "氟代烷", "C" + c + "H" + Math.max(1, 2 * c + 1) + "F", "C".repeat(c) + "F", "C" + c + "F", true, false), makeLocalProduct("氟化氢", "HF", "F", "HF", false, false)]);
    }

    if (pFormula === "CL2" || (pType === "oxidizer" && pFormula === "CL2")) {
      if (c === 1) return feasible("氯气与甲烷取代", [makeLocalProduct("氯甲烷", "CH3Cl", "CCl", "CH3Cl", true, false), makeLocalProduct("氯化氢", "HCl", "Cl", "HCl", false, false)]);
      if (c === 2) return feasible("氯气与乙烷取代", [makeLocalProduct("氯乙烷", "C2H5Cl", "CCCl", "CH3CH2Cl", true, false), makeLocalProduct("氯化氢", "HCl", "Cl", "HCl", false, false)]);
      if (has(/烯基|烯烃/)) return feasible("氯气与烯烃加成", [makeLocalProduct("1,2-二氯乙烷", "C2H4Cl2", "ClCCCl", "CH2ClCH2Cl", true, false)]);
      if (c >= 2) return feasible("氯气卤代", [makeLocalProduct("氯代烷", "C2H5Cl", "CCCl", "CH3CH2Cl", true, false), makeLocalProduct("氯化氢", "HCl", "Cl", "HCl", false, false)]);
    }

    if (pType === "active_gas") {
      if (pFormula === "O2") {
        if (temp >= 300 || flammable >= 8) return feasible("高温燃烧氧化", [makeLocalProduct("二氧化碳", "CO2", "O=C=O", "CO2", false, false), makeLocalProduct("水", "H2O", "O", "H2O", false, false)]);
        return infeasible("常温氧气不反应，需≥300°C或点燃");
      }
      if (pFormula === "O3") {
        if (temp >= 300 || flammable >= 8) return feasible("高温/强氧化燃烧", [makeLocalProduct("二氧化碳", "CO2", "O=C=O", "CO2", false, false), makeLocalProduct("水", "H2O", "O", "H2O", false, false)]);
        if (c === 2 && !has(/氧|醇|羧|醛|酮/)) return feasible("臭氧强氧化为乙酸", [makeLocalProduct("乙酸", "C2H4O2", "CC(=O)O", "CH3COOH", true, false)]);
      }
      if (pFormula === "H2") return localJudgeReaction(target, { type: "reducer", formula: "H2", name: "氢气" }, temperature, context);
      if (pFormula === "NH3") {
        if (has(/羧基/) || has(/酯基/) || has(/酰卤/)) return feasible("氨与羧酸衍生物成酰胺", [makeLocalProduct("乙酰胺", "C2H5NO", "CC(N)=O", "CH3CONH2", true, false)]);
        return infeasible("氨气对该结构无有效反应");
      }
      if (pFormula === "SO2") return infeasible("二氧化硫对该结构无有效反应");
    }

    if (pType === "acid") {
      if (has(/氨基/)) return feasible("胺与酸成盐", [makeLocalProduct("甲胺盐酸盐", "CH6ClN", "CN.[Cl-]", "CH3NH3Cl", true, false)]);
      if (has(/烯基|烯烃/)) {
        if (formula === "C2H4") return feasible("烯烃亲电加成", [makeLocalProduct("氯乙烷", "C2H5Cl", "CCCl", "CH3CH2Cl", true, false)]);
        return feasible("烯烃加成", [makeLocalProduct("卤代烷", "C2H5Cl", "CCCl", "CH3CH2Cl", true, false)]);
      }
      if (has(/炔基|炔烃/)) return feasible("炔烃加成", [makeLocalProduct("氯乙烯", "C2H3Cl", "C=CCl", "CH2=CHCl", true, false)]);
      if (has(/羟基/) && !has(/羧基/) && !has(/酚羟基/)) {
        if (formula === "C2H6O") return feasible("醇与HX取代", [makeLocalProduct("氯乙烷", "C2H5Cl", "CCCl", "CH3CH2Cl", true, false), makeLocalProduct("水", "H2O", "O", "H2O", false, false)]);
        if (formula === "CH4O") return feasible("甲醇与HX取代", [makeLocalProduct("氯甲烷", "CH3Cl", "CCl", "CH3Cl", true, false), makeLocalProduct("水", "H2O", "O", "H2O", false, false)]);
        return feasible("醇与HX取代", [makeLocalProduct("卤代烃", "C2H5Cl", "CCCl", "CH3CH2Cl", true, false), makeLocalProduct("水", "H2O", "O", "H2O", false, false)]);
      }
      return infeasible("该强酸对饱和烷烃/羧酸/芳环无室温反应");
    }

    if (pType === "base") {
      if (has(/羧基/)) {
        if (formula === "C2H4O2") return feasible("羧酸中和", [makeLocalProduct("乙酸钠", "C2H3NaO2", "CC(=O)[O-].[Na+]", "CH3COONa", true, false), makeLocalProduct("水", "H2O", "O", "H2O", false, false)]);
        return feasible("羧酸中和", [makeLocalProduct("羧酸钠", "C2H3NaO2", "CC(=O)[O-].[Na+]", "RCOONa", true, false), makeLocalProduct("水", "H2O", "O", "H2O", false, false)]);
      }
      if (has(/酯基/)) return feasible("酯碱性水解", [makeLocalProduct("乙酸钠", "C2H3NaO2", "CC(=O)[O-].[Na+]", "CH3COONa", true, false), makeLocalProduct("甲醇", "CH4O", "CO", "CH3OH", true, false)]);
      if (has(/卤代|氯|溴/)) {
        if (formula === "C2H5Cl") return feasible("卤代烃水解", [makeLocalProduct("乙醇", "C2H6O", "CCO", "CH3CH2OH", true, false), makeLocalProduct("氯化钠", "NaCl", "[Na+].[Cl-]", "NaCl", false, false)]);
        if (formula === "CH3Cl") return feasible("卤代烃水解", [makeLocalProduct("甲醇", "CH4O", "CO", "CH3OH", true, false), makeLocalProduct("氯化钠", "NaCl", "[Na+].[Cl-]", "NaCl", false, false)]);
      }
      if (has(/酚羟基/)) return feasible("酚中和", [makeLocalProduct("苯酚钠", "C6H5NaO", "[O-]c1ccccc1.[Na+]", "C6H5ONa", true, false), makeLocalProduct("水", "H2O", "O", "H2O", false, false)]);
      return infeasible("强碱对饱和烷烃无有效反应");
    }

    if (pType === "oxidizer") {
      if (has(/醛基/)) {
        if (formula === "C2H4O") return feasible("醛氧化为羧酸", [makeLocalProduct("乙酸", "C2H4O2", "CC(=O)O", "CH3COOH", true, false)]);
        return feasible("醛氧化为羧酸", [makeLocalProduct("羧酸", "C2H4O2", "CC(=O)O", "RCOOH", true, false)]);
      }
      if (has(/羟基/) && !has(/羧基/) && !has(/酚羟基/)) {
        if (formula === "C2H6O") return feasible("伯醇强氧化", [makeLocalProduct("乙酸", "C2H4O2", "CC(=O)O", "CH3COOH", true, false)]);
        if (formula === "C3H8O") return feasible("仲醇氧化", [makeLocalProduct("丙酮", "C3H6O", "CC(=O)C", "CH3COCH3", true, false)]);
        return feasible("醇氧化", [makeLocalProduct("羧酸/酮", "C2H4O2", "CC(=O)O", "CH3COOH", true, false)]);
      }
      if (has(/烯基|烯烃|炔基|炔烃/)) {
        if (formula === "C2H4" || formula === "C2H2") return feasible("不饱和键强氧化", [makeLocalProduct("乙二酸", "C2H2O4", "OC(=O)C(=O)O", "HOOCCOOH", true, false)]);
        return feasible("不饱和键氧化", [makeLocalProduct("乙二酸", "C2H2O4", "OC(=O)C(=O)O", "HOOCCOOH", true, false)]);
      }
      if (has(/苯环/)) return infeasible("无侧链芳环耐氧化");
      if (c >= 1) {
        if (temp >= 300 || (pFormula === "O3" && flammable >= 6)) return feasible("高温/强氧化燃烧生成无机物", [makeLocalProduct("二氧化碳", "CO2", "O=C=O", "CO2", false, false), makeLocalProduct("水", "H2O", "O", "H2O", false, false)]);
        if (pFormula === "O3" && c === 2) return feasible("臭氧部分氧化为乙酸", [makeLocalProduct("乙酸", "C2H4O2", "CC(=O)O", "CH3COOH", true, false)]);
        return infeasible("常温下该氧化剂对饱和烷烃不可行，需≥300°C");
      }
      return infeasible("常温下该氧化剂不可行");
    }

    if (pType === "reducer") {
      if (has(/醛基|酮|羰基|羧基|酯基/)) {
        if (formula === "C2H4O" || formula === "C2H4O2") return feasible("羰基/羧基还原为醇", [makeLocalProduct("乙醇", "C2H6O", "CCO", "CH3CH2OH", true, false)]);
        if (formula === "C3H6O") return feasible("酮还原为醇", [makeLocalProduct("2-丙醇", "C3H8O", "CC(C)O", "CH3CH(OH)CH3", true, false)]);
        return feasible("羰基还原为醇", [makeLocalProduct("醇", "C2H6O", "CCO", "CH3CH2OH", true, false)]);
      }
      if (has(/烯基|烯烃|炔基|炔烃/)) {
        if (formula === "C2H4" || formula === "C2H2") return feasible("加氢还原", [makeLocalProduct("乙烷", "C2H6", "CC", "CH3CH3", true, false)]);
      }
      if (has(/硝基/)) return feasible("硝基还原为氨基", [makeLocalProduct("苯胺", "C6H7N", "Nc1ccccc1", "C6H5NH2", true, false)]);
      return infeasible("还原剂对饱和结构无有效反应");
    }

    if (pType === "neutral") {
      if (has(/酯基|酰胺基|酰卤/)) return feasible("水解反应", [makeLocalProduct("乙酸", "C2H4O2", "CC(=O)O", "CH3COOH", true, false), makeLocalProduct("甲醇", "CH4O", "CO", "CH3OH", true, false)]);
      return infeasible("水对该结构不可行");
    }
    return infeasible("本地引擎：未知弹丸类型");
  }

  function localJudgePyrolysis(molecule, temperature, context) {
    const temp = Number(temperature) || 25;
    const decomp = Number(molecule && molecule.properties && molecule.properties.decompositionTemperature || 400);
    if (temp < decomp) return { feasible: false, reason: "未达到分解温度", products: [] };
    const formula = molecule.formula || "", c = formulaCarbons(formula), groups = (molecule.functionalGroups || []).join(" ");
    const p = function (name, form, condensed, smiles, org) {
      return { systematicName: name, formula: form, smiles: smiles || "", condensedFormula: condensed || form, skeletalSvg: renderSmilesToSkeletalSvg(smiles || ""), isOrganic: typeof org === "boolean" ? org : isOrganicFormula(form), isRadical: false };
    };
    if (formula === "CH4") return { feasible: true, reason: "甲烷高温裂解为炭黑和氢气", products: [p("碳", "C", "C", "[C]", false), p("氢气", "H2", "H2", "[H][H]", false)] };
    if (formula === "C2H6") return { feasible: true, reason: "乙烷裂解", products: [p("乙烯", "C2H4", "CH2=CH2", "C=C", true), p("氢气", "H2", "H2", "[H][H]", false)] };
    if (formula === "C3H8") return { feasible: true, reason: "丙烷裂解", products: [p("乙烯", "C2H4", "CH2=CH2", "C=C", true), p("甲烷", "CH4", "CH4", "C", true)] };
    if (formula === "C4H10") return { feasible: true, reason: "丁烷裂解", products: [p("乙烷", "C2H6", "CH3CH3", "CC", true), p("乙烯", "C2H4", "CH2=CH2", "C=C", true)] };
    if (formula === "C2H6O") {
      if (/醚/.test(groups) || /COC/.test((molecule.smiles || "") + (molecule.condensedFormula || ""))) return { feasible: true, reason: "甲醚裂解", products: [p("甲醛", "CH2O", "HCHO", "C=O", true), p("甲烷", "CH4", "CH4", "C", true)] };
      return { feasible: true, reason: "乙醇裂解脱水", products: [p("乙烯", "C2H4", "CH2=CH2", "C=C", true), p("水", "H2O", "H2O", "O", false)] };
    }
    if (formula === "C2H4O") return { feasible: true, reason: "乙醛裂解", products: [p("甲烷", "CH4", "CH4", "C", true), p("一氧化碳", "CO", "CO", "[C-]#[O+]", false)] };
    if (formula === "C2H4O2") return { feasible: true, reason: "乙酸脱羧裂解", products: [p("甲烷", "CH4", "CH4", "C", true), p("二氧化碳", "CO2", "CO2", "O=C=O", false)] };
    if (formula === "C3H6O2") return { feasible: true, reason: "丙酸脱羧裂解", products: [p("乙烷", "C2H6", "CH3CH3", "CC", true), p("二氧化碳", "CO2", "CO2", "O=C=O", false)] };
    if (formula === "C2H4") return { feasible: true, reason: "乙烯高温裂解", products: [p("乙炔", "C2H2", "CH≡CH", "C#C", true), p("氢气", "H2", "H2", "[H][H]", false)] };
    if (formula === "C2H2") return { feasible: true, reason: "乙炔完全裂解", products: [p("碳", "C", "C", "[C]", false), p("氢气", "H2", "H2", "[H][H]", false)] };
    if (formula === "C6H6") return { feasible: true, reason: "苯高温裂解", products: [p("乙炔", "C2H2", "CH≡CH", "C#C", true), p("碳", "C", "C", "[C]", false)] };
    if (formula === "C7H8") return { feasible: true, reason: "甲苯裂解", products: [p("苯", "C6H6", "C6H6", "c1ccccc1", true), p("甲烷", "CH4", "CH4", "C", true)] };
    if (c === 2) {
      return {
        feasible: true, reason: "乙烷裂解", products: [
          p("乙烯", "C2H4", "CH2=CH2", "C=C", true),
          p("氢气", "H2", "H2", "[H][H]", false)
        ]
      };
    }
    if (c === 3) {
      return {
        feasible: true, reason: "丙烷裂解", products: [
          p("乙烯", "C2H4", "CH2=CH2", "C=C", true),
          p("甲烷", "CH4", "CH4", "C", true)
        ]
      };
    }
    if (c >= 4) {
      const alkaneC = c - 2;
      const alkaneNames = {
        1: "甲烷", 2: "乙烷", 3: "丙烷", 4: "丁烷", 5: "戊烷", 6: "己烷",
        7: "庚烷", 8: "辛烷", 9: "壬烷", 10: "癸烷", 11: "十一烷", 12: "十二烷"
      };
      const name = alkaneNames[alkaneC] || (alkaneC + "碳烷");
      const formulaA = "C" + alkaneC + "H" + (2 * alkaneC + 2);
      const condensedA = alkaneC === 1 ? "CH4" :
        ("CH3" + "CH2".repeat(Math.max(0, alkaneC - 2)) + "CH3");
      const smilesA = "C".repeat(alkaneC);
      return {
        feasible: true, reason: "通用热裂解为较小烷烃与乙烯", products: [
          p(name, formulaA, condensedA, smilesA, true),
          p("乙烯", "C2H4", "CH2=CH2", "C=C", true)
        ]
      };
    }
    return {
      feasible: true, reason: "单碳有机物高温裂解为无机物", products: [
        p("碳", "C", "C", "[C]", false),
        p("氢气", "H2", "H2", "[H][H]", false),
        p("一氧化碳", "CO", "CO", "[C-]#[O+]", false)
      ]
    };
  }

  /* ================= AI 调用与缓存 ================= */
  let aiDisabledUntil = 0;
  function resetAiStatus() { aiDisabledUntil = 0; }
  function isAiDisabled() { return Date.now() < aiDisabledUntil; }
  const analysisCache = new Map(), reactionCache = new Map(), pyrolysisCache = new Map();

  function parseAIJson(content) {
    if (typeof content !== "string") throw new Error("智谱响应缺少文本内容");
    const cleaned = content.replace(/^\uFEFF/, "").trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();
    try { return JSON.parse(cleaned); } catch (_) {
      const start = cleaned.indexOf("{");
      if (start < 0) throw new Error("AI 响应中没有 JSON 对象");
      let depth = 0, quoted = false, escaped = false;
      for (let i = start; i < cleaned.length; i++) {
        const char = cleaned[i];
        if (quoted) { if (escaped) escaped = false; else if (char === "\\") escaped = true; else if (char === '"') quoted = false; continue; }
        if (char === '"') quoted = true;
        else if (char === "{") depth++;
        else if (char === "}" && --depth === 0) {
          try { return JSON.parse(cleaned.slice(start, i + 1)); } catch (_) { throw new Error("AI 返回的 JSON 格式无效"); }
        }
      }
      throw new Error("AI 返回的 JSON 不完整");
    }
  }
  function unwrapAIObject(value) {
    let result = value;
    for (let i = 0; i < 2 && result && typeof result === "object" && !Array.isArray(result); i++) {
      if (result.result && typeof result.result === "object") result = result.result;
      else if (result.data && typeof result.data === "object" && !Array.isArray(result.data)) result = result.data;
      else break;
    }
    return result;
  }
  const AI_SYSTEM_PROMPT = "你是化学解析引擎。只输出严格JSON，禁Markdown/解释。中文系统命名优先名，禁俗名；数值为number；不确定返回valid=false。";

  function getAITask(messages) {
    for (const message of messages || []) {
      if (message.role !== "user" || typeof message.content !== "string") continue;
      try { const request = JSON.parse(message.content); if (typeof request.task === "string") return request.task; } catch (_) { }
    }
    return "unknown";
  }

  function resolveAIEndpoint() {
    const explicit = (
      (typeof window !== "undefined" && window.CHEM_AI_ENDPOINT) ||
      localStorage.getItem("chemgame.aiEndpoint") ||
      ""
    ).trim();
    if (explicit) return { endpoint: explicit, mode: "proxy" };

    const host = (location.hostname || "").toLowerCase();
    const isLocalFile = location.protocol === "file:";

    if (isLocalFile) {
      return { endpoint: "https://open.bigmodel.cn/api/paas/v4/chat/completions", mode: "direct" };
    }
    // start-local.ps1 / Cloudflare Pages 都是同源 /api/chat
    return { endpoint: "/api/chat", mode: "proxy" };
  }

  async function callAI(messages, options) {
    const opts = options || {};
    const task = getAITask(messages);
    const { endpoint, mode } = resolveAIEndpoint();

    let key = "";
    if (mode === "direct") {
      key = StorageAdapter.getApiKey();
      if (!key) throw new Error("本地直连模式需要设置智谱 API Key；使用 start-local.ps1 时请在该窗口输入 Key");
    }

    if (isAiDisabled()) {
      const e = new Error("AI 接口暂不可用，已使用本地化学引擎");
      e.isLocalFallback = true;
      throw e;
    }

    let lastError;

    for (let attempt = 0; attempt < 2; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(function () { controller.abort(); }, 25000);

      try {
        const requestMessages = [{
          role: "system",
          content: AI_SYSTEM_PROMPT + (opts.responseInstructions ? "\n" + opts.responseInstructions : "")
        }].concat(messages);

        if (attempt > 0 && lastError && opts.validate) {
          const shortErr = String(lastError.message || "").split("\n")[0].slice(0, 160);
          requestMessages.push({
            role: "user",
            content: "上次JSON未通过校验：" + shortErr + "。请只返回修正后的JSON。"
          });
        }

        const requestBody = {
          model: "glm-4-flash",
          messages: requestMessages,
          temperature: 0.1,
          top_p: 0.7,
          max_tokens: 2000,
          response_format: { type: "json_object" }
        };

        const headers = { "Content-Type": "application/json" };
        if (mode === "direct") headers["Authorization"] = "Bearer " + key;

        const response = await fetch(endpoint, {
          method: "POST",
          headers: headers,
          body: JSON.stringify(requestBody),
          signal: controller.signal
        });

        if (!response.ok) {
          let detail = "";
          try { detail = await response.text(); } catch (_) { }

          if (response.status === 401 || response.status === 403) {
            aiDisabledUntil = Date.now() + AI_BACKOFF_MS;
            const e = new Error("API Key 无效、无权限或未配置（HTTP " + response.status + "）；请检查 start-local.ps1 / _worker.js 中的 ZHIPU_API_KEY");
            e.isLocalFallback = true;
            throw e;
          }
          if (response.status === 429) {
            if (attempt === 0) {
              lastError = new Error("请求过于频繁（429 限流）");
              await new Promise(function (resolve) { setTimeout(resolve, 1500); });
              continue;
            }
            const e = new Error("请求过于频繁（429 限流），已回退本地化学引擎");
            e.isLocalFallback = true;
            throw e;
          }
          if (response.status === 500 && /ZHIPU_API_KEY/i.test(detail)) {
            const e = new Error("本地/线上代理未配置 ZHIPU_API_KEY；请在 start-local.ps1 启动窗口输入 Key 或配置 Pages 环境变量");
            e.isLocalFallback = true;
            throw e;
          }

          throw new Error("AI 接口返回 HTTP " + response.status + (detail ? "：" + detail.slice(0, 160) : ""));
        }

        const text = await response.text();
        let body;
        try {
          body = JSON.parse(text);
        } catch (_) {
          throw new Error("AI 接口返回的不是 JSON（可能是代理未启动或返回了 HTML）");
        }

        if (body && body.error) {
          throw new Error("AI 接口错误：" + (body.error.message || body.error));
        }

        const content = body && body.choices && body.choices[0] && body.choices[0].message && body.choices[0].message.content;
        if (typeof content !== "string") throw new Error("AI 响应缺少 JSON 内容");

        const parsed = parseAIJson(content);
        const normalized = opts.normalize ? opts.normalize(parsed) : parsed;
        if (opts.validate && !opts.validate(normalized)) throw new Error("AI 返回数据不符合约定结构");
        return normalized;
      } catch (error) {
        lastError = error.name === "AbortError"
          ? new Error("AI 请求超时（60 秒）")
          : (error instanceof Error ? error : new Error(String(error)));
        if (lastError.isLocalFallback) throw lastError;
        if (attempt === 0) continue;
      } finally {
        clearTimeout(timer);
      }
    }

    throw lastError;
  }

  function validProperties(p) {
    return p && ["acidity", "basicity", "oxidizability", "reducibility", "stability", "flammability", "toxicity", "corrosiveness", "decompositionTemperature"].every(function (key) { return Number.isFinite(Number(p[key])); });
  }
  function normalizeInferredMolecule(value, expectedFormula) {
    const raw = unwrapAIObject(value);
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("性质分析响应必须是 JSON 对象");
    if (raw.valid !== true) throw new Error(String(raw.error || raw.message || "AI 判定该分子无效"));
    const systematicName = raw.systematicName || raw.systematic_name || raw.iupacName || raw.iupac_name;
    const formula = raw.formula || raw.molecularFormula || raw.molecular_formula || expectedFormula;
    const condensedFormula = raw.condensedFormula || raw.condensed_formula || raw.condensed;
    const smiles = raw.smiles === undefined ? (raw.canonicalSmiles || raw.canonical_smiles || "") : raw.smiles;
    if (typeof systematicName !== "string" || !systematicName.trim()) throw new Error("AI 响应缺少系统命名 systematicName");
    if (!/[\u3400-\u9fff]/.test(systematicName)) throw new Error("有机物系统命名必须使用中文系统命名法");
    if (formula !== expectedFormula) throw new Error("AI 返回的化学式与组装结构不一致（期望 " + expectedFormula + "，收到 " + formula + "）");
    if (typeof condensedFormula !== "string" || !condensedFormula.trim()) throw new Error("AI 响应缺少结构简式 condensedFormula");
    if (typeof smiles !== "string" || !smiles.trim()) throw new Error("AI 响应中的 smiles 必须是非空字符串");
    const reportedMass = raw.molarMass === undefined ? raw.molecularWeight : raw.molarMass;
    if (reportedMass !== undefined && (!Number.isFinite(Number(reportedMass)) || Math.abs(Number(reportedMass) - calcMolarMass(expectedFormula)) > 0.5)) throw new Error("AI 返回的摩尔质量与化学式不符");
    const rawGroups = raw.functionalGroups || raw.functional_groups || raw.groups || [];
    if (!Array.isArray(rawGroups) || rawGroups.some(function (group) { return typeof group !== "string"; }) || (raw.functionalGroups === undefined && raw.functional_groups === undefined && raw.groups === undefined)) throw new Error("AI 响应中的 functionalGroups 必须是字符串数组");
    const properties = raw.properties || raw.moleculeProperties || raw.molecule_properties;
    if (!properties || typeof properties !== "object" || Array.isArray(properties)) throw new Error("AI 响应缺少 properties 属性对象");
    const aliases = {
      acidity: ["acidity", "acidic", "acidityLevel"], basicity: ["basicity", "basic", "basicityLevel"],
      oxidizability: ["oxidizability", "oxidisability", "oxidation"], reducibility: ["reducibility", "reductivity", "reducibilityLevel"],
      stability: ["stability", "stabilityLevel"], flammability: ["flammability", "flammable"],
      toxicity: ["toxicity", "toxic"], corrosiveness: ["corrosiveness", "corrosivity"],
      decompositionTemperature: ["decompositionTemperature", "decomposition_temperature", "decompositionTemp"]
    };
    const normalizedProperties = {}, missing = [];
    Object.keys(aliases).forEach(function (key) {
      const alias = aliases[key].find(function (name) { return properties[name] !== undefined && properties[name] !== null && properties[name] !== ""; });
      const number = alias ? Number(properties[alias]) : NaN;
      if (!Number.isFinite(number)) { missing.push(key); return; }
      if (key === "decompositionTemperature") normalizedProperties[key] = Math.max(50, number);
      else normalizedProperties[key] = Math.max(0, Math.min(10, number));
    });
    if (missing.length) throw new Error("properties 缺少有效数值：" + missing.join("、"));
    const propertyKeys = ["acidity", "basicity", "oxidizability", "reducibility", "stability", "flammability", "toxicity", "corrosiveness"];
    const placeholder = normalizedProperties.decompositionTemperature === 50 && propertyKeys.every(function (key) { return normalizedProperties[key] === 0; });
    if (placeholder) normalizedProperties._placeholder = true;
    normalizedProperties.notes = typeof properties.notes === "string" ? properties.notes : (typeof raw.notes === "string" ? raw.notes : "");
    const isOrganic = typeof raw.isOrganic === "boolean" ? raw.isOrganic : raw.is_organic;
    if (typeof isOrganic !== "boolean") throw new Error("AI 响应缺少布尔值 isOrganic");
    let finalName = systematicName.trim();
    if (expectedFormula === "C6H6" && /环己三烯/.test(finalName)) {
      finalName = "苯";
    }
    const consistency = validateNameFormulaConsistency(finalName, expectedFormula, smiles);
    if (!consistency.valid) throw new Error(consistency.error);
    return {
      valid: true,
      systematicName: finalName,
      formula: expectedFormula,
      smiles: smiles.trim(),
      condensedFormula: condensedFormula.trim(),
      skeletalSvg: typeof raw.skeletalSvg === "string" ? raw.skeletalSvg :
        (typeof raw.skeletal_svg === "string" ? raw.skeletal_svg : ""),
      isOrganic: isOrganic,
      functionalGroups: rawGroups,
      properties: normalizedProperties,
      error: typeof raw.error === "string" ? raw.error : ""
    };
  }
  // v4：三嗪/胍基命名规则升级后作废旧缓存，避免历史错名（如胍基三嗪→三嗪三氨基）继续命中
  const IUPAC_TRANSLATION_CACHE_KEY = "chemgame.iupacTranslation.v4";
  let iupacTranslationCache = null;
  // 页面脚本加载时立即清理历史版本缓存键（含 v3 旧错名缓存）
  try {
    [
      "chemgame.iupacTranslation.v1", "chemgame.iupacTranslation.v2", "chemgame.iupacTranslation.v3",
      "chemgame.pubchemNames.v1", "chemgame.compoundSearch.v1", "chemgame.compoundSearch.v2"
    ].forEach(function (legacyKey) {
      try { localStorage.removeItem(legacyKey); } catch (_) { }
    });
  } catch (_) { }

  function loadIupacCache() {
    if (iupacTranslationCache) return iupacTranslationCache;
    try {
      // 旧版缓存可能保存过"结构/名称不符"的错误命名，升级键版本时清理。
      ["chemgame.iupacTranslation.v1", "chemgame.iupacTranslation.v2", "chemgame.iupacTranslation.v3"].forEach(function (oldKey) {
        try { localStorage.removeItem(oldKey); } catch (_) { }
      });
      const raw = localStorage.getItem(IUPAC_TRANSLATION_CACHE_KEY);
      iupacTranslationCache = raw ? JSON.parse(raw) : {};
    } catch (_) {
      iupacTranslationCache = {};
    }
    return iupacTranslationCache;
  }

  function saveIupacCache() {
    if (!iupacTranslationCache) return;
    try {
      localStorage.setItem(IUPAC_TRANSLATION_CACHE_KEY, JSON.stringify(iupacTranslationCache));
    } catch (_) { }
  }

  function getCachedChineseName(canonicalSmiles) {
    if (!canonicalSmiles) return "";
    const cache = loadIupacCache();
    return cache[canonicalSmiles] || "";
  }

  function setCachedChineseName(canonicalSmiles, englishIupac, chineseName) {
    if (!canonicalSmiles || !chineseName) return;
    const cache = loadIupacCache();
    cache[canonicalSmiles] = { englishIupac: englishIupac || "", chineseName: chineseName };
    saveIupacCache();
  }

  const BANNED_COMMON_NAMES = ["三聚氰胺", "酒精", "醋酸", "冰醋酸", "甘油", "福尔马林", "阿司匹林", "氯仿", "蚁酸", "双酚A", "苦味酸"];

  /* ================= PubChem PUG REST 命名客户端 =================
     命名策略：PubChem 的 IUPACName 作为权威英文名；中文名优先本地精确映射，
     其次 PubChem 中文同义词，再由 LLM 按 PubChem IUPAC 名翻译，最后回退
     OpenChemLib 本地确定性命名。PubChem 未收录或网络不可用时整体回退 OCL。
     所有请求经串行队列限流（PubChem 建议 ≤5 次/秒），结果写入 localStorage 缓存。 */
  const PUBCHEM_BASE = "https://pubchem.ncbi.nlm.nih.gov/rest/pug";
  const PUBCHEM_CACHE_KEY = "chemgame.pubchemNames.v2";
  const PUBCHEM_CACHE_TTL = 30 * 24 * 60 * 60 * 1000;
  const PUBCHEM_MISS_TTL = 24 * 60 * 60 * 1000;
  const PUBCHEM_MIN_INTERVAL = 320;
  const PUBCHEM_TIMEOUT_MS = 4500;
  const PUBCHEM_SYNONYM_TIMEOUT_MS = 3500;
  const PUBCHEM_COOLDOWN_MS = 30000;
  let pubchemCache = null;
  let pubchemQueue = Promise.resolve();
  let pubchemLastRequestAt = 0;
  let pubchemCooldownUntil = 0;

  function loadPubChemCache() {
    if (pubchemCache) return pubchemCache;
    try {
      ["chemgame.pubchemNames.v1"].forEach(function (oldKey) {
        try { localStorage.removeItem(oldKey); } catch (_) { }
      });
      const raw = localStorage.getItem(PUBCHEM_CACHE_KEY);
      pubchemCache = raw ? JSON.parse(raw) : {};
    } catch (_) { pubchemCache = {}; }
    return pubchemCache;
  }
  function savePubChemCache() {
    if (!pubchemCache) return;
    try { localStorage.setItem(PUBCHEM_CACHE_KEY, JSON.stringify(pubchemCache)); } catch (_) { }
  }
  function clearPubChemCache() {
    pubchemCache = {};
    pubchemCooldownUntil = 0;
    cactusCooldownUntil = 0;
    try { localStorage.removeItem(PUBCHEM_CACHE_KEY); } catch (_) { }
  }
  /* 英文 IUPAC 名与分子式的逻辑校验：防止三聚氰胺的英文名/同义名被套到
     胍基三嗪等三嗪衍生物上（旧缓存或 PubChem 匹配异常时拦截）。 */
  function validateEnglishIupacFormula(englishName, formula) {
    const text = String(englishName || "").toLowerCase();
    if (!text || !formula) return true;
    if (/melamine/.test(text) && formula !== "C3H6N6") return false;
    if (/triazin/.test(text) && /triamine/.test(text) && formula !== "C3H6N6") return false;
    if (formula === "C4H8N8" && /triazin/.test(text) && !/guanidin/.test(text)) return false;
    if (formula === "C4H7N7O" && /triazin/.test(text) && !/urea/.test(text)) return false;
    return true;
  }

  function pubchemCacheGet(canonicalSmiles) {
    const cache = loadPubChemCache();
    const entry = cache[canonicalSmiles];
    if (!entry || typeof entry !== "object") return null;
    const ttl = entry.miss ? PUBCHEM_MISS_TTL : PUBCHEM_CACHE_TTL;
    if (Date.now() - Number(entry.fetchedAt || 0) > ttl) return null;
    if (!entry.miss && entry.iupacName &&
        !validateEnglishIupacFormula(entry.iupacName, entry.formula || "")) return null;
    return entry;
  }
  function pubchemCacheSet(canonicalSmiles, entry) {
    const cache = loadPubChemCache();
    cache[canonicalSmiles] = entry;
    savePubChemCache();
  }

  /* 单次 JSON GET：若配置了外部数据代理则优先走代理，其次直连 PubChem；
     线上（Cloudflare Pages）直连失败时再回退同源 /api/pubchem 代理。 */
  function pubchemFetchJson(targetUrl, timeoutMs) {
    const attempts = [];
    const base = StorageAdapter.getApiBaseUrl();
    if (base) {
      attempts.push(base + (base.indexOf("?") >= 0 ? "&" : "?") + "url=" + encodeURIComponent(targetUrl));
    }
    attempts.push(targetUrl);
    try {
      const origin = (typeof location !== "undefined" && location.origin) || "";
      if (/^https:\/\//.test(origin) && !/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)) {
        attempts.push(origin + "/api/pubchem?url=" + encodeURIComponent(targetUrl));
      }
    } catch (_) { }
    const timeout = Math.max(1200, Number(timeoutMs) || PUBCHEM_TIMEOUT_MS);

    function tryAt(index) {
      if (index >= attempts.length) return Promise.reject(new Error("PubChem 请求失败"));
      const controller = new AbortController();
      const timer = setTimeout(function () { controller.abort(); }, timeout);
      return fetch(attempts[index], {
        method: "GET",
        headers: { "Accept": "application/json" },
        signal: controller.signal
      }).then(function (res) {
        if (res.status === 404) {
          const e = new Error("PubChem 未收录");
          e.status = 404;
          throw e;
        }
        if (!res.ok) {
          const e = new Error("PubChem HTTP " + res.status);
          e.status = res.status;
          throw e;
        }
        return res.text();
      }).then(function (text) {
        try { return JSON.parse(text); }
        catch (_) { throw new Error("PubChem 返回非 JSON"); }
      }).catch(function (err) {
        // 只有最后一次尝试（直连 PubChem）的 404 才视为"未收录"；
        // 代理返回的 404 可能只是代理不支持，继续尝试下一种方式
        if (err && err.status === 404 && index === attempts.length - 1) throw err;
        return tryAt(index + 1);
      }).finally(function () { clearTimeout(timer); });
    }
    return tryAt(0);
  }

  /* 串行队列 + 最小请求间隔，避免触发 PubChem 限流（HTTP 503/429）。 */
  function pubchemEnqueue(task) {
    const run = pubchemQueue.then(function () {
      const wait = PUBCHEM_MIN_INTERVAL - (Date.now() - pubchemLastRequestAt);
      return (wait > 0 ? new Promise(function (resolve) { setTimeout(resolve, wait); }) : Promise.resolve())
        .then(function () {
          pubchemLastRequestAt = Date.now();
          return task();
        });
    });
    pubchemQueue = run.catch(function () { });
    return run;
  }

  /* ===== NCI/CADD CACTUS Chemical Identifier Resolver（备用结构/命名服务）=====
     PubChem 503/限流/网络不稳时自动切换：https://cactus.nci.nih.gov/chemical/structure/{id}/{op}
     常用 op：smiles / iupac_name / formula / names。
     注意：未知结构返回 HTTP 500 且 body 为 HTML，需按内容判断视为"未收录"。 */
  const CACTUS_BASE = "https://cactus.nci.nih.gov/chemical/structure";
  const CACTUS_MIN_INTERVAL = 400;
  const CACTUS_TIMEOUT_MS = 6000;
  const CACTUS_COOLDOWN_MS = 30000;
  let cactusQueue = Promise.resolve();
  let cactusLastRequestAt = 0;
  let cactusCooldownUntil = 0;

  function cactusEnqueue(task) {
    const run = cactusQueue.then(function () {
      const wait = CACTUS_MIN_INTERVAL - (Date.now() - cactusLastRequestAt);
      return (wait > 0 ? new Promise(function (resolve) { setTimeout(resolve, wait); }) : Promise.resolve())
        .then(function () {
          cactusLastRequestAt = Date.now();
          return task();
        });
    });
    cactusQueue = run.catch(function () { });
    return run;
  }

  /* CACTUS 文本请求：与 PubChem 相同的尝试顺序（外部数据代理 → 直连 → 同源 /api/cactus）。
     返回非空纯文本；HTML（404 页面）或空响应视为"未收录"（err.status = 404）。 */
  function cactusFetchText(identifier, op, timeoutMs) {
    const target = CACTUS_BASE + "/" + encodeURIComponent(identifier) + "/" + op;
    const attempts = [];
    const base = StorageAdapter.getApiBaseUrl();
    if (base) {
      attempts.push(base + (base.indexOf("?") >= 0 ? "&" : "?") + "url=" + encodeURIComponent(target));
    }
    attempts.push(target);
    try {
      const origin = (typeof location !== "undefined" && location.origin) || "";
      if (/^https:\/\//.test(origin) && !/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)) {
        attempts.push(origin + "/api/cactus?url=" + encodeURIComponent(target));
      }
    } catch (_) { }
    const timeout = Math.max(1200, Number(timeoutMs) || CACTUS_TIMEOUT_MS);

    function tryAt(index) {
      if (index >= attempts.length) return Promise.reject(new Error("CACTUS 请求失败"));
      const controller = new AbortController();
      const timer = setTimeout(function () { controller.abort(); }, timeout);
      return fetch(attempts[index], {
        method: "GET",
        headers: { "Accept": "text/plain" },
        signal: controller.signal
      }).then(function (res) {
        if (!res.ok) {
          const e = new Error("CACTUS HTTP " + res.status);
          e.status = res.status;
          throw e;
        }
        return res.text();
      }).then(function (text) {
        const trimmed = String(text || "").trim();
        if (!trimmed || /^<(!DOCTYPE|html|h1|\?xml)/i.test(trimmed)) {
          const e = new Error("CACTUS 未收录该结构");
          e.status = 404;
          throw e;
        }
        return trimmed;
      }).catch(function (err) {
        // 与 PubChem 相同：只有最后一次尝试（直连）的 404 才视为"未收录"
        if (err && err.status === 404 && index === attempts.length - 1) throw err;
        return tryAt(index + 1);
      }).finally(function () { clearTimeout(timer); });
    }
    return tryAt(0);
  }

  function cactusFirstLine(text) {
    const line = String(text || "").trim().split("\n")[0].trim();
    return line;
  }

  /* 比较本地 OCL 分子式与 PubChem MolecularFormula 的元素计数（忽略末尾电荷）。 */
  function pubchemFormulaMatches(localFormula, remoteFormula) {
    const clean = function (value) {
      return String(value || "").trim().replace(/[+\-]\d*$/, "").replace(/\s+/g, "");
    };
    const a = parseFormula(clean(localFormula));
    const b = parseFormula(clean(remoteFormula));
    if (!a || !b) return false;
    const keys = {};
    Object.keys(a).forEach(function (k) { if (a[k]) keys[k] = 1; });
    Object.keys(b).forEach(function (k) { if (b[k]) keys[k] = 1; });
    const all = Object.keys(keys);
    if (!all.length) return false;
    return all.every(function (k) { return (Number(a[k]) || 0) === (Number(b[k]) || 0); });
  }

  /* 用 OpenChemLib 重新解析 PubChem 返回的 ConnectivitySMILES，确认是同一结构，
     防止 PubChem 的 SMILES 匹配返回同分异构体或互变异构体。 */
  function pubchemStructureMatches(canonicalSmiles, remoteSmiles) {
    if (!remoteSmiles) return true;
    if (remoteSmiles === canonicalSmiles) return true;
    const core = window.ChemCore;
    if (!core || !core.ready || typeof core.analyzeSmiles !== "function") return true;
    try {
      const info = core.analyzeSmiles(remoteSmiles, { noSvg: true, silent: true });
      if (!info || !info.ok) return true;
      return info.canonicalSmiles === canonicalSmiles;
    } catch (_) { return true; }
  }

  /* 从 PubChem 同义词中挑选可用中文系统名：过滤俗名、试剂/溶液等杂项，
     并通过分子式兼容性校验。 */
  function pickPubChemChineseName(synonyms, formula) {
    if (!Array.isArray(synonyms)) return "";
    const systemWords = /烷|烯|炔|醇|醛|酮|酸|酯|酰胺|胺|腈|醚|酚|苯|环|氯|溴|氟|碘|硝|磺|胍|肼|唑|啶|嗪|嘌|嘧|呋|噻|羰|羟|氨|酰|酐|脲/;
    const noise = /溶液|试剂|标准|药品|原料|工业|食品|牌|纯|固体|液体|气体|粉末|晶体|钠盐|钾盐|盐酸盐|硫酸盐|水合物|同位素|标记|CAS|EINECS|分析|对照|级别/;
    // 俗名前缀（如醋酰胺、蚁酸、木醇、草酸、酒精等），不得作为系统名采用
    const commonName = /^(醋|蚁|木|草|酒|甘|福|氯仿|阿司匹林|双酚|苦味|石炭|来苏|漂白|烧碱|纯碱|小苏打|熟石灰|生石灰|火棉|硝化甘|TNT)/;
    const candidates = [];
    for (let i = 0; i < synonyms.length; i++) {
      const raw = String(synonyms[i] || "").trim();
      if (!raw || raw.length < 2 || raw.length > 20) continue;
      if (!/[\u3400-\u9fff]/.test(raw)) continue;
      if (!/^[\u3400-\u9fff0-9A-Za-z()（）\-\[\]·,，]+$/.test(raw)) continue;
      if (noise.test(raw) || commonName.test(raw)) continue;
      let blocked = false;
      for (let b = 0; b < BANNED_COMMON_NAMES.length; b++) {
        if (raw.indexOf(BANNED_COMMON_NAMES[b]) !== -1) { blocked = true; break; }
      }
      if (blocked) continue;
      if (window.ChemCore && typeof window.ChemCore.validateChineseNameFormula === "function") {
        if (!window.ChemCore.validateChineseNameFormula(raw, formula).valid) continue;
      }
      let score = 0;
      if (systemWords.test(raw)) score += 2;
      if (!/[·,，]/.test(raw)) score += 1;
      if (raw.length <= 12) score += 1;
      candidates.push({ name: raw, score: score, length: raw.length });
    }
    candidates.sort(function (a, b) {
      if (b.score !== a.score) return b.score - a.score;
      return a.length - b.length;
    });
    return candidates.length ? candidates[0].name : "";
  }

  async function fetchPubChemChineseName(cid, formula) {
    if (!cid) return "";
    const path = "/compound/cid/" + encodeURIComponent(String(cid)) + "/synonyms/JSON";
    let data;
    try {
      data = await pubchemEnqueue(function () {
        return pubchemFetchJson(PUBCHEM_BASE + path, PUBCHEM_SYNONYM_TIMEOUT_MS);
      });
    } catch (_) { return ""; }
    const info = data && data.InformationList && Array.isArray(data.InformationList.Information)
      ? data.InformationList.Information[0] : null;
    const synonyms = info && Array.isArray(info.Synonym) ? info.Synonym : [];
    return pickPubChemChineseName(synonyms, formula);
  }

  /* 按 canonical SMILES 查询 PubChem 命名。
     返回 { ok, source:"PubChem", cid, iupacName, formula, chineseName, cached } 或 { ok:false, reason }。 */
  async function lookupPubChemNaming(canonicalSmiles, formula, options) {
    const opts = options || {};
    const smi = String(canonicalSmiles || "").trim();
    if (!smi) return { ok: false, reason: "缺少 SMILES" };
    // 缓存与来源无关，PubChem 冷却期间仍可命中
    const cached = pubchemCacheGet(smi);
    if (cached) {
      if (cached.miss) return { ok: false, reason: "PubChem 未收录", cached: true };
      const cachedFormulaOk = !formula || !cached.formula || pubchemFormulaMatches(formula, cached.formula);
      if (cached.iupacName && cachedFormulaOk) {
        let chineseName = cached.chineseName || "";
        if (!chineseName && opts.wantChinese && cached.cid) {
          chineseName = await fetchPubChemChineseName(cached.cid, formula).catch(function () { return ""; });
          if (chineseName) {
            cached.chineseName = chineseName;
            pubchemCacheSet(smi, cached);
          }
        }
        return {
          ok: true, source: cached.source || "PubChem", cid: cached.cid || 0,
          iupacName: cached.iupacName, formula: cached.formula || formula || "",
          chineseName: chineseName, cached: true
        };
      }
    }

    // PubChem 冷却期间：直接切换 NCI/CADD CACTUS 备用源
    if (Date.now() < pubchemCooldownUntil) {
      const cactus = await lookupCactusNaming(smi, formula).catch(function () { return null; });
      if (cactus && cactus.ok) return cactus;
      return { ok: false, reason: "PubChem 暂时不可用", cached: false };
    }

    const path = "/compound/smiles/" + encodeURIComponent(smi) +
      "/property/IUPACName,MolecularFormula,ConnectivitySMILES,Title/JSON";
    let data;
    try {
      data = await pubchemEnqueue(function () {
        return pubchemFetchJson(PUBCHEM_BASE + path, PUBCHEM_TIMEOUT_MS);
      });
    } catch (err) {
      if (err && err.status === 404) {
        pubchemCacheSet(smi, { miss: true, fetchedAt: Date.now() });
        return { ok: false, reason: "PubChem 未收录该结构" };
      }
      // PubChem 请求失败（503/限流/网络不稳）：切换 NCI/CADD CACTUS 备用源
      pubchemCooldownUntil = Date.now() + PUBCHEM_COOLDOWN_MS;
      const cactus = await lookupCactusNaming(smi, formula).catch(function () { return null; });
      if (cactus && cactus.ok) return cactus;
      return { ok: false, reason: "PubChem 请求失败：" + (err && err.message || err) };
    }

    const props = data && data.PropertyTable && Array.isArray(data.PropertyTable.Properties)
      ? data.PropertyTable.Properties[0] : null;
    if (!props) return { ok: false, reason: "PubChem 响应缺少属性" };
    const cid = Number(props.CID) || 0;
    const iupacName = String(props.IUPACName || "").trim();
    const remoteFormula = String(props.MolecularFormula || "").trim();
    const remoteSmiles = String(props.ConnectivitySMILES || props.CanonicalSMILES || "").trim();

    if (formula && remoteFormula && !pubchemFormulaMatches(formula, remoteFormula)) {
      return { ok: false, reason: "PubChem 命中结构分子式不符：" + remoteFormula };
    }
    if (!pubchemStructureMatches(smi, remoteSmiles)) {
      return { ok: false, reason: "PubChem 命中结构与本地结构不一致" };
    }
    if (!iupacName) return { ok: false, reason: "PubChem 未提供 IUPAC 名" };
    if (!validateEnglishIupacFormula(iupacName, remoteFormula || formula || "")) {
      return { ok: false, reason: "PubChem 返回的 IUPAC 名与分子式不符：" + iupacName };
    }

    let chineseName = "";
    if (opts.wantChinese && cid) {
      chineseName = await fetchPubChemChineseName(cid, formula).catch(function () { return ""; });
    }
    const entry = {
      cid: cid, iupacName: iupacName, formula: remoteFormula || formula || "",
      chineseName: chineseName, title: String(props.Title || "").trim(), fetchedAt: Date.now()
    };
    pubchemCacheSet(smi, entry);
    return {
      ok: true, source: "PubChem", cid: cid, iupacName: iupacName,
      formula: entry.formula, chineseName: chineseName, cached: false
    };
  }

  /* CACTUS 备用命名：PubChem 不可用（503/限流/冷却）时按 SMILES 取英文 IUPAC 名与分子式。
     CACTUS 无中文数据，中文名由本地映射规则 / 英文翻译规则生成，其余交由调用方 AI 翻译兜底。 */
  async function lookupCactusNaming(canonicalSmiles, formula) {
    const smi = String(canonicalSmiles || "").trim();
    if (!smi) return { ok: false, reason: "缺少 SMILES" };
    if (Date.now() < cactusCooldownUntil) return { ok: false, reason: "CACTUS 暂时不可用" };

    let iupacName = "", remoteFormula = "";
    try {
      iupacName = await cactusEnqueue(function () {
        return cactusFetchText(smi, "iupac_name", CACTUS_TIMEOUT_MS);
      });
    } catch (err) {
      if (err && err.status === 404) return { ok: false, reason: "CACTUS 未收录该结构" };
      cactusCooldownUntil = Date.now() + CACTUS_COOLDOWN_MS;
      return { ok: false, reason: "CACTUS 请求失败：" + (err && err.message || err) };
    }
    try {
      remoteFormula = await cactusEnqueue(function () {
        return cactusFetchText(smi, "formula", CACTUS_TIMEOUT_MS);
      });
    } catch (_) { remoteFormula = ""; }

    const name = cactusFirstLine(iupacName);
    if (!name) return { ok: false, reason: "CACTUS 未返回名称" };
    const f = String(remoteFormula || "").trim().replace(/[+\-]\d*$/, "");
    if (f && formula && !pubchemFormulaMatches(formula, f)) {
      return { ok: false, reason: "CACTUS 命中结构分子式不符：" + f };
    }
    const effectiveFormula = f || formula || "";

    const core = window.ChemCore;
    let chineseName = "";
    if (core && typeof core.findChineseNameByIupac === "function") {
      chineseName = core.findChineseNameByIupac(name, effectiveFormula) || "";
    }
    if (!chineseName && core && typeof core.translateEnglishIupacToChinese === "function") {
      const translated = core.translateEnglishIupacToChinese(name, effectiveFormula);
      if (translated && validateNameFormulaConsistency(translated, effectiveFormula, smi).valid) {
        chineseName = translated;
      }
    }
    if (chineseName && !validateNameFormulaConsistency(chineseName, effectiveFormula, smi).valid) {
      chineseName = "";
    }

    // 复用 PubChem 命名缓存（同键按 SMILES），下次直接命中
    pubchemCacheSet(smi, {
      cid: 0, iupacName: name, formula: effectiveFormula,
      chineseName: chineseName, title: "", fetchedAt: Date.now(), source: "CACTUS"
    });
    return {
      ok: true, source: "CACTUS", cid: 0, iupacName: name,
      formula: effectiveFormula, chineseName: chineseName, cached: false
    };
  }

  /* CACTUS 名称 → SMILES（不支持中文）：供名称搜索在 PubChem 失败时兜底，
     得到的 SMILES 再走 searchCompoundsBySmiles 的完整过滤与命名链。 */
  async function lookupCactusSmilesForName(name) {
    const q = String(name || "").trim();
    if (!q || /[\u3400-\u9fff]/.test(q)) return "";
    if (Date.now() < cactusCooldownUntil) return "";
    try {
      const smiles = await cactusEnqueue(function () {
        return cactusFetchText(q, "smiles", CACTUS_TIMEOUT_MS);
      });
      return cactusFirstLine(smiles);
    } catch (err) {
      if (!(err && err.status === 404)) {
        cactusCooldownUntil = Date.now() + CACTUS_COOLDOWN_MS;
      }
      return "";
    }
  }

  /* ================= 化合物搜索 =================
     支持 SMILES、英文 IUPAC 名、中文系统名/结构简式，以及分子式（常见同分异构体，最多 30 个）。
     本地精确表优先（零延迟、离线可用），PubChem PUG REST 补充未收录结构与同分异构体。 */
  const SEARCH_CACHE_KEY = "chemgame.compoundSearch.v3";
  const SEARCH_CACHE_TTL = 24 * 60 * 60 * 1000;
  const SEARCH_CACHE_MAX = 40;
  const SEARCH_MAX_ISOMERS = 30;
  let compoundSearchCache = null;
  let localCompoundIndex = null;
  let localCompoundBySmiles = null;

  function loadCompoundSearchCache() {
    if (compoundSearchCache) return compoundSearchCache;
    try {
      ["chemgame.compoundSearch.v1", "chemgame.compoundSearch.v2"].forEach(function (oldKey) {
        try { localStorage.removeItem(oldKey); } catch (_) { }
      });
      const raw = localStorage.getItem(SEARCH_CACHE_KEY);
      compoundSearchCache = raw ? JSON.parse(raw) : {};
    } catch (_) { compoundSearchCache = {}; }
    return compoundSearchCache;
  }
  function saveCompoundSearchCache() {
    if (!compoundSearchCache) return;
    const keys = Object.keys(compoundSearchCache);
    if (keys.length > SEARCH_CACHE_MAX) {
      keys.sort(function (a, b) {
        return Number(compoundSearchCache[a] && compoundSearchCache[a].fetchedAt || 0) -
          Number(compoundSearchCache[b] && compoundSearchCache[b].fetchedAt || 0);
      });
      keys.slice(0, keys.length - SEARCH_CACHE_MAX).forEach(function (k) { delete compoundSearchCache[k]; });
    }
    try { localStorage.setItem(SEARCH_CACHE_KEY, JSON.stringify(compoundSearchCache)); } catch (_) { }
  }
  function compoundSearchCacheGet(key) {
    const cache = loadCompoundSearchCache();
    const entry = cache[key];
    if (!entry || typeof entry !== "object") return null;
    if (Date.now() - Number(entry.fetchedAt || 0) > SEARCH_CACHE_TTL) return null;
    return entry.value || null;
  }
  function compoundSearchCacheSet(key, value) {
    const cache = loadCompoundSearchCache();
    cache[key] = { value: value, fetchedAt: Date.now() };
    saveCompoundSearchCache();
  }
  function clearCompoundSearchCache() {
    compoundSearchCache = {};
    try { localStorage.removeItem(SEARCH_CACHE_KEY); } catch (_) { }
  }
  /* 一键清空全部命名/搜索缓存（含历史版本键），用于排查旧错名缓存。 */
  function clearNamingCache() {
    iupacTranslationCache = {};
    pubchemCache = {};
    pubchemCooldownUntil = 0;
    cactusCooldownUntil = 0;
    compoundSearchCache = {};
    [
      "chemgame.iupacTranslation.v1", "chemgame.iupacTranslation.v2",
      "chemgame.iupacTranslation.v3", "chemgame.iupacTranslation.v4",
      "chemgame.pubchemNames.v1", "chemgame.pubchemNames.v2",
      "chemgame.compoundSearch.v1", "chemgame.compoundSearch.v2", "chemgame.compoundSearch.v3"
    ].forEach(function (key) {
      try { localStorage.removeItem(key); } catch (_) { }
    });
  }

  function normalizeSearchText(input) {
    return String(input || "")
      .replace(/[\uFF01-\uFF5E]/g, function (ch) {
        return String.fromCharCode(ch.charCodeAt(0) - 0xFEE0);
      })
      .replace(/\u3000/g, " ")
      .trim();
  }
  function normalizeCompoundName(input) {
    return normalizeSearchText(input).toLowerCase()
      .replace(/[\s\-‐–—_()（）\[\]·,，.]/g, "");
  }

  /* 分子式判定：元素符号不重复、数字紧跟元素；"CO"/"CN"/"C" 等短串优先按 SMILES 处理。 */
  function looksLikeMolecularFormula(text) {
    const s = normalizeSearchText(text).replace(/\s+/g, "");
    if (!s || !/^(?:[A-Z][a-z]?\d*)+$/.test(s)) return false;
    const symbols = s.match(/[A-Z][a-z]?/g) || [];
    const seen = {};
    for (let i = 0; i < symbols.length; i++) {
      if (seen[symbols[i]]) return false;
      seen[symbols[i]] = true;
    }
    if (!parseFormula(s)) return false;
    if (!/\d/.test(s) && s.length <= 2) return false;
    return true;
  }

  /* 本地精确表索引：把 EXACT_NAMES / EXACT_IUPAC / EXACT_CONDENSED 按 canonical SMILES 合并。 */
  function getLocalCompoundIndex() {
    const core = window.ChemCore;
    if (!core || !core.ready || typeof core.inspectSmiles !== "function") return [];
    if (localCompoundIndex) return localCompoundIndex;
    const names = core.EXACT_NAMES || {};
    const iupac = core.EXACT_IUPAC || {};
    const condensed = core.EXACT_CONDENSED || {};
    const bySmiles = {};
    Object.keys(names).forEach(function (smi) {
      const info = core.inspectSmiles(smi);
      if (!info || !info.canonicalSmiles) return;
      const key = info.canonicalSmiles;
      let entry = bySmiles[key];
      if (!entry) {
        entry = { smiles: key, formula: info.formula, chineseName: "", iupacName: "", condensed: "" };
        bySmiles[key] = entry;
      }
      if (!entry.chineseName && names[smi]) entry.chineseName = names[smi];
      if (!entry.iupacName && iupac[smi]) entry.iupacName = iupac[smi];
      if (!entry.condensed && condensed[smi]) entry.condensed = condensed[smi];
    });
    localCompoundBySmiles = bySmiles;
    localCompoundIndex = Object.keys(bySmiles).map(function (k) { return bySmiles[k]; });
    return localCompoundIndex;
  }

  function findLocalCompoundsByName(query, allowPartial) {
    const index = getLocalCompoundIndex();
    const target = normalizeCompoundName(query);
    const exact = [], partial = [];
    if (!target) return { exact: exact, partial: partial };
    index.forEach(function (entry) {
      const fields = [entry.chineseName, entry.iupacName, entry.condensed];
      let hitExact = false, hitPartial = false;
      for (let i = 0; i < fields.length; i++) {
        const nf = normalizeCompoundName(fields[i]);
        if (!nf) continue;
        if (nf === target) { hitExact = true; break; }
        if (allowPartial && nf.indexOf(target) !== -1) hitPartial = true;
      }
      if (hitExact) exact.push(entry);
      else if (hitPartial) partial.push(entry);
    });
    partial.sort(function (a, b) {
      const an = a.chineseName || a.iupacName || "", bn = b.chineseName || b.iupacName || "";
      return an.length - bn.length;
    });
    return { exact: exact, partial: partial };
  }

  function compoundEntryFromLocal(entry) {
    return {
      smiles: entry.smiles,
      formula: entry.formula,
      chineseName: entry.chineseName || "",
      iupacName: entry.iupacName || "",
      title: "",
      cid: 0,
      source: "本地精确表"
    };
  }
  function findLocalChineseNameForSmiles(canonicalSmiles, formula) {
    if (!localCompoundBySmiles) getLocalCompoundIndex();
    const entry = localCompoundBySmiles && localCompoundBySmiles[canonicalSmiles];
    if (entry && entry.chineseName &&
        validateNameFormulaConsistency(entry.chineseName, formula || entry.formula, canonicalSmiles).valid) {
      return entry.chineseName;
    }
    return "";
  }

  function dedupeCompoundResults(list) {
    const seen = {}, seenNames = {}, out = [];
    for (let i = 0; i < list.length; i++) {
      const item = list[i];
      if (!item || !item.smiles) continue;
      const exist = seen[item.smiles];
      if (exist) {
        if (!exist.chineseName && item.chineseName) exist.chineseName = item.chineseName;
        if (!exist.iupacName && item.iupacName) exist.iupacName = item.iupacName;
        if (!exist.title && item.title) exist.title = item.title;
        if (!exist.cid && item.cid) exist.cid = item.cid;
        continue;
      }
      // 同一化合物的不同互变异构写法在 OCL 中 canonical SMILES 可能不同，
      // 再按中文/英文系统名去重，避免结果列表出现重复名称。
      const nameKey = normalizeCompoundName(item.chineseName || item.iupacName || "");
      const sameName = nameKey ? seenNames[nameKey] : null;
      if (sameName) {
        if (!sameName.cid && item.cid) sameName.cid = item.cid;
        if (!sameName.title && item.title) sameName.title = item.title;
        continue;
      }
      seen[item.smiles] = item;
      if (nameKey) seenNames[nameKey] = item;
      out.push(item);
    }
    return out;
  }

  function compoundFromPubChemProps(props) {
    if (!props) return null;
    const core = window.ChemCore;
    if (!core || !core.ready || typeof core.inspectSmiles !== "function") return null;
    const remoteSmiles = String(props.ConnectivitySMILES || props.CanonicalSMILES || "").trim();
    const remoteFormula = String(props.MolecularFormula || "").trim().replace(/[+\-]\d*$/, "");
    if (!remoteSmiles) return null;
    // 过滤盐、水合物等多组分结构（SMILES 含 "."），它们不算单一同分异构体
    if (remoteSmiles.indexOf(".") >= 0) return null;
    const info = core.inspectSmiles(remoteSmiles);
    if (!info || !info.canonicalSmiles) return null;
    // 过滤自由基（未成对电子）、离子与含金属的结构
    if (info.isRadical || info.isIon || info.hasMetal) return null;
    if (!isOrganicFormula(info.formula)) return null;
    if (remoteFormula && !pubchemFormulaMatches(info.formula, remoteFormula)) return null;
    const mass = calcMolarMass(info.formula);
    if (mass === null || mass > 1000) return null;
    const iupacName = String(props.IUPACName || "").trim();
    const title = String(props.Title || "").trim();
    // 过滤同位素标记、氘代、水合物、多组分名称等“奇怪”条目
    const nameText = (iupacName + " " + title).toLowerCase();
    if (/deuter|triti|isotop|\(1[0-9]?c\)|\(2h\)|\(3h\)|hydrate|;/i.test(nameText)) return null;
    let chineseName = findLocalChineseNameForSmiles(info.canonicalSmiles, info.formula);
    if (!chineseName && iupacName && typeof core.findChineseNameByIupac === "function") {
      const mapped = core.findChineseNameByIupac(iupacName, info.formula);
      if (mapped && validateNameFormulaConsistency(mapped, info.formula, info.canonicalSmiles).valid) {
        chineseName = mapped;
      }
    }
    if (!chineseName && iupacName && typeof core.translateEnglishIupacToChinese === "function") {
      const translated = core.translateEnglishIupacToChinese(iupacName, info.formula);
      if (translated && validateNameFormulaConsistency(translated, info.formula, info.canonicalSmiles).valid) {
        chineseName = translated;
      }
    }
    return {
      smiles: info.canonicalSmiles,
      formula: info.formula,
      chineseName: chineseName || "",
      iupacName: iupacName,
      title: title,
      cid: Number(props.CID) || 0,
      source: "PubChem"
    };
  }

  async function fetchPubChemFormulaCids(formula, limit) {
    const path = "/compound/fastformula/" + encodeURIComponent(formula) + "/cids/JSON";
    const data = await pubchemEnqueue(function () {
      return pubchemFetchJson(PUBCHEM_BASE + path, PUBCHEM_TIMEOUT_MS);
    });
    const list = data && data.IdentifierList && Array.isArray(data.IdentifierList.CID)
      ? data.IdentifierList.CID : [];
    return list.slice(0, Math.max(1, limit || SEARCH_MAX_ISOMERS));
  }
  async function fetchPubChemPropertiesByCids(cids) {
    const list = (cids || []).filter(Boolean).slice(0, SEARCH_MAX_ISOMERS * 2);
    const out = [];
    for (let i = 0; i < list.length; i += SEARCH_MAX_ISOMERS) {
      const chunk = list.slice(i, i + SEARCH_MAX_ISOMERS);
      const path = "/compound/cid/" + chunk.join(",") +
        "/property/IUPACName,MolecularFormula,ConnectivitySMILES,Title/JSON";
      try {
        const data = await pubchemEnqueue(function () {
          return pubchemFetchJson(PUBCHEM_BASE + path, PUBCHEM_TIMEOUT_MS);
        });
        if (data && data.PropertyTable && Array.isArray(data.PropertyTable.Properties)) {
          Array.prototype.push.apply(out, data.PropertyTable.Properties);
        }
      } catch (err) {
        if (i === 0) throw err;
        break;
      }
    }
    return out;
  }
  async function fetchPubChemPropertiesByName(name) {
    const path = "/compound/name/" + encodeURIComponent(name) +
      "/property/IUPACName,MolecularFormula,ConnectivitySMILES,Title/JSON";
    const data = await pubchemEnqueue(function () {
      return pubchemFetchJson(PUBCHEM_BASE + path, PUBCHEM_TIMEOUT_MS);
    });
    return data && data.PropertyTable && Array.isArray(data.PropertyTable.Properties)
      ? data.PropertyTable.Properties : [];
  }

  /* 批量把英文 IUPAC 名翻译为中文系统名（单次 AI 请求，逐条校验分子式与结构）。 */
  async function translateIupacNamesBatchWithAI(items) {
    const pending = (items || []).filter(function (it) {
      return it && !it.chineseName && it.iupacName && it.formula && it.smiles;
    });
    if (!pending.length || isAiDisabled()) return;
    const batch = pending.slice(0, 30);
    try {
      const result = await callAI([{
        role: "user",
        content: JSON.stringify({
          task: "translate_iupac_batch",
          compounds: batch.map(function (it, idx) {
            return { index: idx, iupac: it.iupacName, formula: it.formula };
          })
        })
      }], {
        responseInstructions: [
          "任务 translate_iupac_batch：把每条英文 IUPAC 名翻译为中文系统命名法名称（不是俗名）。",
          "每条必须与给出的分子式一致，保留位次、取代基与立体描述符（E/Z、R/S）；不能确定时该条 chineseName 留空。",
          "只返回 JSON：{\"translations\":[{\"index\":0,\"chineseName\":\"...\"}]}，不要输出解释。"
        ].join("\n"),
        normalize: function (resp) {
          const raw = unwrapAIObject(resp);
          const list = raw && (raw.translations || raw.items || raw.results);
          if (!Array.isArray(list)) throw new Error("缺少 translations 数组");
          return list;
        },
        validate: function (r) { return Array.isArray(r); }
      });
      const list = Array.isArray(result) ? result : [];
      list.forEach(function (entry) {
        if (!entry || typeof entry !== "object") return;
        const idx = Number(entry.index !== undefined ? entry.index : entry.id);
        if (!(idx >= 0 && idx < batch.length)) return;
        const item = batch[idx];
        const cn = String(entry.chineseName || entry.chinese || entry.name || "").trim();
        if (!cn || !/[\u3400-\u9fff]/.test(cn)) return;
        if (BANNED_COMMON_NAMES.some(function (b) { return cn.indexOf(b) !== -1; })) return;
        if (!validateNameFormulaConsistency(cn, item.formula, item.smiles).valid) return;
        item.chineseName = cn;
        setCachedChineseName(item.smiles, item.iupacName, cn);
      });
    } catch (_) { }
  }

  /* 名称解析结构：本地规则与 PubChem 都未命中时，请 AI 给出 SMILES，再经 OCL 严格校验。 */
  async function resolveCompoundByNameWithAI(query) {
    if (isAiDisabled()) return null;
    const core = window.ChemCore;
    if (!core || !core.ready || typeof core.analyzeSmiles !== "function") return null;
    try {
      const result = await callAI([{
        role: "user",
        content: JSON.stringify({ task: "name_to_structure", name: query })
      }], {
        responseInstructions: [
          "任务 name_to_structure：根据给定的中文系统命名 / 英文 IUPAC 名 / 常用名，给出该化合物唯一正确的结构。",
          "只返回 JSON：{\"valid\":true,\"smiles\":\"...\",\"iupacEnglish\":\"...\",\"chineseName\":\"...\"}",
          "smiles 必须是电中性闭壳层的单一含碳有机分子（不含盐、水合物、自由基、同位素标记）；不确定时返回 valid:false。",
          "chineseName 必须是中文系统命名法名称，不得使用俗名。"
        ].join("\n"),
        normalize: function (resp) {
          const raw = unwrapAIObject(resp);
          if (!raw || typeof raw !== "object") throw new Error("结构解析响应不是对象");
          if (raw.valid === false) throw new Error("AI 无法确定结构");
          const smi = String(raw.smiles || "").trim();
          if (!smi) throw new Error("缺少 smiles");
          const info = core.analyzeSmiles(smi, { noSvg: true, silent: true });
          if (!info || !info.ok || !info.canonicalSmiles) throw new Error("SMILES 无效：" + smi);
          if (info.isRadical || info.isIon || info.hasMetal) throw new Error("仅支持电中性有机分子");
          if (!isOrganicFormula(info.formula)) throw new Error("不是含碳有机物");
          const mass = calcMolarMass(info.formula);
          if (mass === null || mass > 1000) throw new Error("相对分子质量超限");
          return {
            smiles: info.canonicalSmiles,
            formula: info.formula,
            iupacEnglish: String(raw.iupacEnglish || "").trim(),
            chineseName: String(raw.chineseName || "").trim()
          };
        },
        validate: function (r) { return !!(r && r.smiles); }
      });
      return result;
    } catch (_) { return null; }
  }

  async function searchCompoundsBySmiles(query) {
    const core = window.ChemCore;
    if (!core || !core.ready || typeof core.analyzeSmiles !== "function") return null;
    const info = core.analyzeSmiles(query, { noSvg: true, silent: true });
    if (!info || !info.ok || !info.canonicalSmiles) return null;
    if (info.inorganic || !isOrganicFormula(info.formula)) {
      return {
        ok: false, type: "smiles", query: query, results: [],
        message: "该 SMILES 对应无机物，仅支持含碳有机物"
      };
    }
    if (info.isRadical || info.isIon || info.hasMetal) {
      return {
        ok: false, type: "smiles", query: query, results: [],
        message: "该结构含未成对电子（自由基）、净电荷或金属原子，仅支持电中性闭壳层有机分子"
      };
    }
    const mass = calcMolarMass(info.formula);
    if (mass === null || mass > 1000) {
      return {
        ok: false, type: "smiles", query: query, results: [],
        message: "相对分子质量超过 1000，暂不支持查询"
      };
    }
    const named = typeof core.nameWithOpenChemLib === "function" ? core.nameWithOpenChemLib(info) : null;
    let chineseName = (named && named.ok && named.chineseName) || "";
    let iupacName = (named && named.iupacEnglish) || "";
    let cid = 0, title = "", source = "OpenChemLib";
    // 本地确定性命名可能较粗（如把 2-甲基丙酸叫成丁酸），此时仍查询 PubChem 权威英文名并映射中文
    const needPubChem = !chineseName || !iupacName || (named && named.confidence === "deterministic");
    if (needPubChem) {
      try {
        const pc = await lookupPubChemNaming(info.canonicalSmiles, info.formula, { wantChinese: !chineseName });
        if (pc && pc.ok) {
          if (pc.iupacName) {
            iupacName = pc.iupacName;
            cid = pc.cid || 0;
            let mapped = "";
            if (core.findChineseNameByIupac) mapped = core.findChineseNameByIupac(iupacName, info.formula) || "";
            if (!mapped && core.translateEnglishIupacToChinese) {
              mapped = core.translateEnglishIupacToChinese(iupacName, info.formula) || "";
            }
            if (mapped && validateNameFormulaConsistency(mapped, info.formula, info.canonicalSmiles).valid) {
              chineseName = mapped;
            } else if (!chineseName) {
              chineseName = pc.chineseName || "";
            }
          }
          source = pc.source || "PubChem";
        }
      } catch (_) { }
    }
    if (!chineseName) chineseName = findLocalChineseNameForSmiles(info.canonicalSmiles, info.formula) || "";
    if (!chineseName && iupacName && core.translateEnglishIupacToChinese) {
      const translated = core.translateEnglishIupacToChinese(iupacName, info.formula);
      if (translated && validateNameFormulaConsistency(translated, info.formula, info.canonicalSmiles).valid) {
        chineseName = translated;
      }
    }
    if (chineseName && !validateNameFormulaConsistency(chineseName, info.formula, info.canonicalSmiles).valid) chineseName = "";
    return {
      ok: true, type: "smiles", query: query,
      results: [{
        smiles: info.canonicalSmiles, formula: info.formula,
        chineseName: chineseName, iupacName: iupacName, title: title,
        cid: cid, source: source
      }],
      message: "已按 SMILES 解析结构"
    };
  }

  async function searchCompoundsByName(query) {
    const name = normalizeSearchText(query);
    const results = [];
    let networkError = "";
    const hasChinese = /[\u3400-\u9fff]/.test(name);
    if (!hasChinese && Date.now() >= pubchemCooldownUntil) {
      try {
        const props = await fetchPubChemPropertiesByName(name);
        props.forEach(function (p) {
          const item = compoundFromPubChemProps(p);
          if (item) results.push(item);
        });
      } catch (err) {
        if (err && err.status === 404) {
          /* PubChem 未收录该名称，继续本地模糊匹配 */
        } else {
          networkError = err && err.message || String(err);
          pubchemCooldownUntil = Date.now() + PUBCHEM_COOLDOWN_MS;
        }
      }
    }
    // PubChem 失败/未收录时切换 NCI/CADD CACTUS：名称 → SMILES，再走完整过滤与命名链
    if (!results.length && !hasChinese) {
      const cactusSmiles = await lookupCactusSmilesForName(name).catch(function () { return ""; });
      if (cactusSmiles) {
        const via = await searchCompoundsBySmiles(cactusSmiles);
        if (via && via.ok && via.results && via.results.length) {
          await translateIupacNamesBatchWithAI(via.results);
          if (!via.results[0].chineseName) {
            const local = findLocalCompoundsByName(name, false);
            const hit = (local.exact.length ? local.exact : local.partial)[0];
            if (hit && hit.chineseName &&
                validateNameFormulaConsistency(hit.chineseName, via.results[0].formula, via.results[0].smiles).valid) {
              via.results[0].chineseName = hit.chineseName;
            }
          }
          via.message = "已按名称查询到化合物（CACTUS 解析）";
          via.cactusFallback = true;
          return via;
        }
      }
    }
    if (results.length) {
      const first = results[0];
      if (!first.chineseName && first.cid) {
        try {
          const cn = await fetchPubChemChineseName(first.cid, first.formula);
          if (cn && validateNameFormulaConsistency(cn, first.formula, first.smiles).valid) first.chineseName = cn;
        } catch (_) { }
      }
      const list = results.slice(0, SEARCH_MAX_ISOMERS);
      await translateIupacNamesBatchWithAI(list);
      return {
        ok: true, type: "name", query: query,
        results: list,
        message: "已按名称查询到化合物"
      };
    }
    const local = findLocalCompoundsByName(name, true);
    if (local.partial.length) {
      return {
        ok: true, type: "name", query: query,
        results: dedupeCompoundResults(local.partial.map(compoundEntryFromLocal)).slice(0, SEARCH_MAX_ISOMERS),
        message: networkError ? "PubChem 暂不可用，显示本地匹配结果" : "未找到精确名称，显示本地相近结果",
        partial: !!networkError
      };
    }
    // 本地规则与 PubChem 都未命中：尝试由 AI 解析名称并校验结构
    const aiStruct = await resolveCompoundByNameWithAI(query);
    if (aiStruct && aiStruct.smiles) {
      const resolved = await searchCompoundsBySmiles(aiStruct.smiles);
      if (resolved && resolved.ok && resolved.results && resolved.results.length) {
        const item = resolved.results[0];
        if (!item.chineseName && aiStruct.chineseName &&
            validateNameFormulaConsistency(aiStruct.chineseName, item.formula, item.smiles).valid) {
          item.chineseName = aiStruct.chineseName;
        }
        if (!item.iupacName && aiStruct.iupacEnglish) item.iupacName = aiStruct.iupacEnglish;
        resolved.message = "已按名称解析结构（AI 辅助）";
        return resolved;
      }
    }
    let message = "未找到化合物「" + query + "」";
    if (hasChinese) message += "；可尝试系统命名、SMILES、英文 IUPAC 名或分子式";
    else if (networkError) message += "（PubChem 请求失败：" + networkError + "）";
    else message += "；可尝试 SMILES、英文 IUPAC 名或分子式";
    return { ok: false, type: "name", query: query, results: [], message: message, partial: !!networkError };
  }

  async function searchCompoundsByFormula(query) {
    const raw = normalizeSearchText(query).replace(/\s+/g, "");
    const counts = parseFormula(raw);
    if (!counts) {
      return { ok: false, type: "formula", query: raw, results: [], message: "分子式格式不正确：" + raw };
    }
    const formula = orderFormula(counts);
    if (!counts.C) {
      return { ok: false, type: "formula", query: formula, results: [], message: "仅支持含碳有机物的分子式（" + formula + " 不含碳）" };
    }
    if (!isOrganicFormula(formula)) {
      return { ok: false, type: "formula", query: formula, results: [], message: "该分子式属于无机物，仅支持含碳有机物" };
    }
    const mass = calcMolarMass(formula);
    if (mass === null || mass > 1000) {
      return { ok: false, type: "formula", query: formula, results: [], message: "相对分子质量超过 1000，暂不支持查询" };
    }
    const results = getLocalCompoundIndex()
      .filter(function (entry) { return entry.formula === formula; })
      .map(compoundEntryFromLocal);
    let note = "";
    if (Date.now() < pubchemCooldownUntil) {
      note = "PubChem 暂时不可用，仅显示本地已收录的同分异构体";
    } else {
      try {
        // 多取一倍候选 CID：过滤盐/水合物/多组分后仍尽量凑足 30 个同分异构体
        const cids = await fetchPubChemFormulaCids(formula, SEARCH_MAX_ISOMERS * 2);
        if (cids.length) {
          const props = await fetchPubChemPropertiesByCids(cids);
          props.forEach(function (p) {
            const item = compoundFromPubChemProps(p);
            if (item) results.push(item);
          });
        }
      } catch (err) {
        if (err && err.status !== 404) {
          pubchemCooldownUntil = Date.now() + PUBCHEM_COOLDOWN_MS;
          note = "PubChem 请求失败，仅显示本地已收录的同分异构体";
        }
      }
    }
    const merged = dedupeCompoundResults(results).slice(0, SEARCH_MAX_ISOMERS);
    if (!merged.length) {
      return { ok: false, type: "formula", query: formula, results: [], message: "未找到分子式 " + formula + " 的常见同分异构体" };
    }
    // 对仍缺中文名的结果做一次批量翻译（单次 AI 请求，逐条校验）
    await translateIupacNamesBatchWithAI(merged);
    return {
      ok: true, type: "formula", query: formula, formula: formula, results: merged,
      message: "分子式 " + formula + " 找到 " + merged.length + " 个常见同分异构体" +
        (merged.length >= SEARCH_MAX_ISOMERS ? "（最多显示 30 个）" : "") + (note ? "；" + note : ""),
      partial: !!note
    };
  }

  /* 化合物搜索统一入口：返回 { ok, type, query, results, message }。
     type 为 "smiles" | "name" | "formula" | "empty"。 */
  async function searchCompounds(rawQuery, options) {
    const opts = options || {};
    const query = normalizeSearchText(rawQuery);
    if (!query) {
      return { ok: false, type: "empty", query: "", results: [], message: "请输入 SMILES、IUPAC 名、系统名或分子式" };
    }
    if (window.ChemCore && !window.ChemCore.ready) {
      try { await window.ChemCore.init(); } catch (_) { }
    }
    const cacheKey = query.toLowerCase();
    if (!opts.force) {
      const cached = compoundSearchCacheGet(cacheKey);
      if (cached) {
        if (cached.results && cached.results.some(function (r) { return r && !r.chineseName && r.iupacName; })) {
          await translateIupacNamesBatchWithAI(cached.results);
          compoundSearchCacheSet(cacheKey, cached);
        }
        return Object.assign({}, cached, { cached: true });
      }
    }
    let response;
    if (looksLikeMolecularFormula(query)) {
      response = await searchCompoundsByFormula(query);
    } else {
      const local = findLocalCompoundsByName(query, false);
      if (local.exact.length) {
        response = {
          ok: true, type: "name", query: query,
          results: dedupeCompoundResults(local.exact.map(compoundEntryFromLocal)).slice(0, SEARCH_MAX_ISOMERS),
          message: "已按本地系统命名表匹配"
        };
      } else {
        const hasChinese = /[\u3400-\u9fff]/.test(query);
        let parsedSmiles = "";
        if (hasChinese && window.ChemCore && typeof window.ChemCore.parseChineseSystematicName === "function") {
          parsedSmiles = window.ChemCore.parseChineseSystematicName(query) || "";
        }
        if (parsedSmiles) {
          const parsed = await searchCompoundsBySmiles(parsedSmiles);
          if (parsed && parsed.ok) {
            parsed.message = "已按中文系统命名解析结构";
            response = parsed;
          }
        }
        if (!response) {
          const smilesResult = hasChinese ? null : await searchCompoundsBySmiles(query);
          if (smilesResult) response = smilesResult;
          else response = await searchCompoundsByName(query);
        }
      }
    }
    if (response && response.ok && !response.partial) compoundSearchCacheSet(cacheKey, response);
    return response;
  }

  /* 用本地精确表把已确定的英文 IUPAC 名映射为中文系统名（零延迟、免翻译）。 */
  function resolveLocalChineseNameForIupac(canonicalSmiles, formula, iupacEnglish, oclInfo) {
    const core = window.ChemCore;
    if (!core) return "";
    if (iupacEnglish && typeof core.findChineseNameByIupac === "function") {
      const mapped = core.findChineseNameByIupac(iupacEnglish, formula);
      if (mapped && validateNameFormulaConsistency(mapped, formula, canonicalSmiles).valid) return mapped;
    }
    if (iupacEnglish && typeof core.translateEnglishIupacToChinese === "function") {
      const translated = core.translateEnglishIupacToChinese(iupacEnglish, formula);
      if (translated && validateNameFormulaConsistency(translated, formula, canonicalSmiles).valid) return translated;
    }
    if (oclInfo && typeof core.nameWithOpenChemLib === "function") {
      const oclName = core.nameWithOpenChemLib(oclInfo);
      if (oclName && oclName.ok && oclName.chineseName &&
          (oclName.confidence === "exact" || oclName.confidence === "structural" || oclName.structural)) {
        if (validateNameFormulaConsistency(oclName.chineseName, formula, canonicalSmiles).valid) return oclName.chineseName;
      }
    }
    return "";
  }

  async function generateChineseSystematicName(context) {
    const ctx = context || {};
    const canonicalSmiles = ctx.canonicalSmiles || "";
    const hint = ctx.iupacHint || null;
    const pubchemIupac = String(ctx.pubchemIupac || ctx.iupacEnglish || "").trim();
    // 命名来源优先级由调用方决定（PubChem 优先，OpenChemLib 回退）。
    // 本函数只负责把已确定的英文 IUPAC 名翻译为中文系统名，不重新猜测结构。
    const cached = getCachedChineseName(canonicalSmiles);
    if (cached && typeof cached === "object" && cached.chineseName) {
      const cacheValid = validateNameFormulaConsistency(cached.chineseName, ctx.formula || "", canonicalSmiles).valid;
      if (cacheValid && (!pubchemIupac || !cached.englishIupac ||
          String(cached.englishIupac).toLowerCase() === pubchemIupac.toLowerCase())) {
        return cached.chineseName;
      }
    }

    const translationPrompt = pubchemIupac
      ? [
          "任务 systematic_name：将 PubChem PUG REST 提供的英文 IUPAC 名翻译为中文系统命名法优先名称。",
          "PubChem 已确定结构与分子式；你的职责只是翻译与规范化，禁止重新从 SMILES 猜测结构或改动碳骨架、环系、官能团与位次。",
          "以 iupacEnglish（PubChem IUPACName）为唯一翻译依据，逐项对应其母体、位次与取代基。",
          "只输出中文系统名称，不要输出英文名或说明。",
          "官能团术语对照：urea=脲（-NH-C(=O)-NH2，含 O）；guanidine=胍（-NH-C(=NH)-NH2，不含 O）；amidine=脒（-C(=NH)-NH2，不含 O）；thiourea=硫脲（含 S，不含 O）。按英文名逐词对应，不得把脲译成胍或把胍译成脲。",
          "禁止用俗名替代系统命名（如酒精、醋酸、甘油、阿司匹林等）。",
          "若官能团含三嗪环/杂芳环，必须保留芳香含氮杂环骨架（如 1,3,5-三嗪），禁止把含 C=N 双键的芳香杂环降级命名为饱和的'氮杂环己烷/环己烷'衍生物。",
          "只返回 JSON：{\"systematicName\":\"中文系统命名\",\"iupacEnglish\":\"English IUPAC name\",\"notes\":\"\"}"
        ].join("\n")
      : [
          "任务 systematic_name：将 OpenChemLib 已解析的确定性结构骨架翻译/规范为中文系统命名法优先名称。",
          "OpenChemLib 已确定 canonical SMILES、分子式、环系与官能团；你的职责是翻译与规范化，禁止重新从 SMILES 猜测结构或改动碳骨架、环系、官能团与位次。",
          "若提供了英文 IUPAC 名（iupacEnglish），以它为主要翻译依据；若提供了中文候选名（chineseCandidate）且与结构一致，请直接沿用。",
          "保留正确位次、取代基和主官能团；只输出中文系统名称，不要输出英文名或说明。",
          "官能团术语对照：urea=脲（-NH-C(=O)-NH2，含 O）；guanidine=胍（-NH-C(=NH)-NH2，不含 O）；amidine=脒（-C(=NH)-NH2，不含 O）；thiourea=硫脲（含 S，不含 O）。按英文名逐词对应，不得把脲译成胍或把胍译成脲。",
          "禁止用俗名替代系统命名（如酒精、醋酸、甘油、阿司匹林等）。",
          "若官能团含三嗪环/杂芳环，必须保留芳香含氮杂环骨架（如 1,3,5-三嗪），禁止把含 C=N 双键的芳香杂环降级命名为饱和的'氮杂环己烷/环己烷'衍生物。",
          "只返回 JSON：{\"systematicName\":\"中文系统命名\",\"iupacEnglish\":\"English IUPAC name\",\"notes\":\"\"}"
        ].join("\n");

    try {
      const result = await callAI([{
        role: "user",
        content: JSON.stringify({
          task: "systematic_name",
          smiles: canonicalSmiles,
          formula: ctx.formula || "",
          condensedFormula: ctx.condensedFormula || "",
          functionalGroups: ctx.functionalGroups || [],
          graph: ctx.graph || { nodes: [], edges: [] },
          iupacHint: hint || null,
          pubchemIupac: pubchemIupac || null,
          iupacEnglish: pubchemIupac || null
        })
      }], {
        responseInstructions: translationPrompt,
        normalize: function (resp) {
          const raw = unwrapAIObject(resp);
          if (!raw || typeof raw !== "object") throw new Error("命名响应不是对象");
          const cn = String(raw.systematicName || raw.chineseName || raw.name || "").trim();
          if (!cn) throw new Error("命名响应缺少 systematicName");
          for (let i = 0; i < BANNED_COMMON_NAMES.length; i++) {
            if (cn.indexOf(BANNED_COMMON_NAMES[i]) !== -1) {
              throw new Error("命名结果包含禁用俗名：" + BANNED_COMMON_NAMES[i]);
            }
          }
          if (!/[\u3400-\u9fff]/.test(cn)) throw new Error("命名结果不是中文：" + cn);
          const en = pubchemIupac || String(raw.iupacEnglish || raw.iupac_name || "").trim();
          if ((ctx.functionalGroups || []).some(function (g) { return /三嗪|杂芳/.test(g); }) &&
              /氮杂环己烷|环己烷|triazacyclohexane/i.test(cn + " " + en)) {
            throw new Error("芳香含氮杂环不能命名为饱和氮杂环己烷：" + cn);
          }
          const consistency = validateNameFormulaConsistency(cn, ctx.formula || "", canonicalSmiles);
          if (!consistency.valid) throw new Error(consistency.error);
          return {
            systematicName: cn,
            iupacEnglish: en,
            notes: typeof raw.notes === "string" ? raw.notes : ""
          };
        },
        validate: function (r) {
          return !!(r && typeof r.systematicName === "string" && r.systematicName.trim() && /[\u3400-\u9fff]/.test(r.systematicName));
        }
      });

      const cn = result.systematicName.trim();
      setCachedChineseName(canonicalSmiles, result.iupacEnglish || pubchemIupac || "", cn);
      return cn;
    } catch (err) {
      console.info("[ChemGame] GLM 中文系统命名失败，回退本地规则：", err && err.message);
      return "";
    }
  }

  async function inferMolecule(molecule, fragments) {
    const initialFragments = (fragments || molecule.fragments || []).slice();
    const graph = molecule.graph && Array.isArray(molecule.graph.nodes) && Array.isArray(molecule.graph.edges)
      ? molecule.graph : { nodes: [], edges: [] };

    if (graph.nodes.length) {
      const graphValidation = validateGraph(graph);
      if (!graphValidation.valid) throw new Error(graphValidation.error);
      const graphFormula = graphToFormula(graph);
      if (graphFormula !== molecule.formula) throw new Error("本地图结构化学式不一致：" + graphFormula + " ≠ " + molecule.formula);
    }
    initialFragments.forEach(function (id) {
      if (getGroupTemplate(id) && !isGroupOwned(id)) {
        throw new Error("尚未拥有官能团积木：" + id + "，请先前往商店购买");
      }
    });

    // 1. 图 -> 初始 SMILES
    let initialSmiles = "";
    if (graph.nodes.length) initialSmiles = graphToSmiles(graph);
    if (!initialSmiles) initialSmiles = String(molecule.smiles || "");
    if (!initialSmiles) throw new Error("无法生成分子 SMILES");

    // 2. 等待本地 OpenChemLib 就绪
    if (window.ChemCore && !window.ChemCore.ready) {
      try { await window.ChemCore.init(); } catch (_) { }
    }

    // 3. OpenChemLib 解析并规范化结构
    let oclInfo = null;
    if (window.ChemCore && window.ChemCore.ready) {
      oclInfo = window.ChemCore.analyzeSmiles(initialSmiles);
    }

    if (oclInfo && oclInfo.ok) {
      if (oclInfo.inorganic || !isOrganicFormula(oclInfo.formula)) {
        throw new Error("该结构为无机物（如碳酸），不能作为有机物分析或保存");
      }

      const canonicalSmiles = oclInfo.canonicalSmiles || initialSmiles;
      const formula = oclInfo.formula;
      const mass = calcMolarMass(formula);
      if (mass === null || mass > 1000) throw new Error("相对分子质量必须不超过 1000");

      const functionalGroups = oclInfo.functionalGroups || [];
      const properties = window.ChemCore.computeProperties(oclInfo);
      const condensedFormula = window.ChemCore.deriveCondensedFormula(oclInfo);

      // 4. 命名优先级：PubChem PUG REST（IUPACName 为权威英文名）优先；
      //    未收录或网络不可用时回退 OpenChemLib 本地确定性命名。
      const iupacHint = window.ChemCore.deriveIupacHint
        ? window.ChemCore.deriveIupacHint(oclInfo) : null;
      const oclName = window.ChemCore.nameWithOpenChemLib
        ? window.ChemCore.nameWithOpenChemLib(oclInfo) : null;
      let englishIupac = "";
      let systematicName = "";
      let namingSource = "OpenChemLib";

      // 本地精确表命中时中文名可零延迟映射，无需再请求 PubChem 中文同义词
      const localExactChinese = resolveLocalChineseNameForIupac(canonicalSmiles, formula, "", oclInfo);
      let pubchemName = null;
      try {
        pubchemName = await lookupPubChemNaming(canonicalSmiles, formula, { wantChinese: !localExactChinese });
      } catch (_) { pubchemName = null; }

      if (pubchemName && pubchemName.ok && pubchemName.iupacName) {
        namingSource = "PubChem";
        englishIupac = pubchemName.iupacName;
        const localChinese = localExactChinese ||
          resolveLocalChineseNameForIupac(canonicalSmiles, formula, pubchemName.iupacName, oclInfo);
        if (localChinese) {
          systematicName = localChinese;
        } else if (pubchemName.chineseName &&
                   validateNameFormulaConsistency(pubchemName.chineseName, formula, canonicalSmiles).valid) {
          systematicName = pubchemName.chineseName;
        } else {
          systematicName = await generateChineseSystematicName({
            canonicalSmiles: canonicalSmiles,
            formula: formula,
            condensedFormula: condensedFormula,
            functionalGroups: functionalGroups,
            graph: graph,
            iupacHint: iupacHint,
            oclInfo: oclInfo,
            pubchemIupac: pubchemName.iupacName
          });
        }
        if (!systematicName && oclName && oclName.ok && oclName.chineseName) {
          if (validateNameFormulaConsistency(oclName.chineseName, formula, canonicalSmiles).valid) {
            systematicName = oclName.chineseName;
          }
        }
        if (!systematicName) systematicName = window.ChemCore.deriveSystematicName(oclInfo) || "";
      } else {
        // PubChem 未命中/不可用：回退 OpenChemLib 本地命名管线
        if (oclName && oclName.ok && oclName.chineseName) {
          const localCheck = validateNameFormulaConsistency(oclName.chineseName, formula, canonicalSmiles);
          if (localCheck.valid) systematicName = oclName.chineseName;
        }
        if (!systematicName) {
          const cached = loadIupacCache()[canonicalSmiles];
          if (cached && typeof cached === "object" && cached.chineseName &&
              validateNameFormulaConsistency(cached.chineseName, formula, canonicalSmiles).valid) {
            systematicName = cached.chineseName;
          }
          if (!systematicName) {
            systematicName = await generateChineseSystematicName({
              canonicalSmiles: canonicalSmiles,
              formula: formula,
              condensedFormula: condensedFormula,
              functionalGroups: functionalGroups,
              graph: graph,
              iupacHint: iupacHint,
              oclInfo: oclInfo
            });
          }
          if (!systematicName) systematicName = window.ChemCore.deriveSystematicName(oclInfo);
          if (!englishIupac && cached && cached.englishIupac) englishIupac = cached.englishIupac;
        }
        englishIupac = englishIupac || (oclName && oclName.iupacEnglish)
          || (iupacHint && iupacHint.iupacEnglish) || "";
      }

      if (systematicName && !validateNameFormulaConsistency(systematicName, formula, canonicalSmiles).valid) {
        const strictLocal = window.ChemCore.deriveSystematicName(oclInfo) || "";
        systematicName = strictLocal && validateNameFormulaConsistency(strictLocal, formula, canonicalSmiles).valid
          ? strictLocal : "";
      }

      if (!systematicName || !String(systematicName).trim()) {
        systematicName = formula;
      }

      const skeletalSvg = sanitizeSkeletalSvg(oclInfo.svg || "");

      const inferred = {
        systematicName: systematicName,
        iupacName: englishIupac,
        namingSource: namingSource,
        formula: formula,
        molarMass: mass,
        smiles: canonicalSmiles,
        condensedFormula: condensedFormula,
        skeletalSvg: skeletalSvg,
        displayModeFallback: "condensed",
        isOrganic: true,
        graph: deepClone(graph),
        buildMethod: molecule.buildMethod || "assemble",
        fragments: Array.from(new Set(initialFragments.concat(functionalGroups))),
        functionalGroups: functionalGroups,
        properties: properties
      };

      return Object.assign({}, molecule, inferred);
    }

    // 5. OpenChemLib failure uses the existing local fallback.
    const local = localInferMolecule(molecule, initialFragments);
    return Object.assign({}, molecule, local);
  }

  function localJudgeReactionMulti(target, reactants, temperature, context) {
    const list = (Array.isArray(reactants) ? reactants : []).filter(Boolean);
    if (!list.length) return { feasible: false, reason: "没有反应物", products: [] };
    if (list.length === 1) return localJudgeReaction(target, list[0], temperature, context);
    const results = list.map(function (reagent) {
      return localJudgeReaction(target, reagent, temperature, context);
    });
    const feasible = results.filter(function (r) { return r && r.feasible; });
    if (!feasible.length) {
      return { feasible: false, reason: results.map(function (r) { return r && r.reason; }).filter(Boolean).join("；"), products: [] };
    }
    const seen = new Set(), products = [];
    feasible.forEach(function (r) {
      (r.products || []).forEach(function (p) {
        const sig = (p && p.formula || "") + "|" + (p && p.smiles || "");
        if (!p || seen.has(sig)) return;
        seen.add(sig); products.push(p);
      });
    });
    const reagents = list.map(function (r) { return r.name || r.formula || "试剂"; }).join(" + ");
    return {
      feasible: true,
      reason: "多反应物混合反应（" + reagents + "）：" + feasible.map(function (r) { return r.reason; }).filter(Boolean).join("；"),
      products: products
    };
  }

  async function judgeReactionMulti(target, reactants, temperature, context) {
    const conditions = context && typeof context === "object" ? context : {};
    const list = (Array.isArray(reactants) ? reactants : []).filter(Boolean);
    const projectile = list[0] || {};
    const reagentList = list.map(function (r) { return { name: r.name || "", formula: r.formula || "", type: r.type || "" }; });
    const key = [target.formula, JSON.stringify(reagentList), Math.round(Number(temperature) || 25), JSON.stringify(conditions)].join("|");
    if (reactionCache.has(key)) return deepClone(reactionCache.get(key));
    const localPreview = localJudgeReactionMulti(target, list, temperature, conditions);
    try {
      const result = await callAI([{
        role: "user", content: JSON.stringify({
          task: "reaction_feasibility", temperature: temperature,
          reactants: reagentList,
          projectile: reagentList[0] || {},
          target: { systematicName: target.systematicName, formula: target.formula, smiles: target.smiles || "", condensedFormula: target.condensedFormula || "", functionalGroups: target.functionalGroups || [], properties: target.properties || {} },
          conditions: conditions
        })
      }], {
        responseInstructions: [
          "任务 reaction_feasibility：这是有机化学格斗游戏的反应判定。根据当前温度 temperature、反应物列表 reactants（可能含多个同时发射的成分）、目标分子 target 及 conditions 判断反应是否可行，并给出主要产物。",
          "【多反应物规则】reactants 中的所有成分同时作为反应物参与判断，不是只考虑第一个；可发生协同反应、串联反应或组分间反应，但主产物必须来自 target 与反应物的合理化学转化；产物碳数上限为 target 与全部 reactants 的碳数之和。",
          "projectile 字段仅为兼容旧格式，等价于 reactants[0]；当 reactants 长度大于 1 时以 reactants 为准。",
          "【判定优先级】",
          "1. 强活泼试剂优先：projectile 为氟气 F2 时，与烷烃、烯烃、醇、醛、羧酸等绝大多数有机物在室温甚至低温下即可剧烈反应，必须判 feasible=true，不得因“乙烷/甲烷稳定”判不可行。",
          "2. 自由基弹丸 type=radical：与烷烃、烯烃、芳环等通常发生夺氢或加成，必须判 feasible=true；产物包含有机主产物和 isRadical=true 的自由基产物。",
          "3. 活泼气体 type=active_gas：Cl2 在室温光照或加热下与烷烃/烯烃/芳烃反应；F2、O3 反应性更强；O2 在温度≥300°C 或目标易燃性高时燃烧/氧化；NH3 与羧酸成酰胺；SO2 仅特定条件可行。",
          "4. 强酸 type=acid：与氨基成盐、与烯烃/炔烃加成、与醇取代可行；与饱和烷烃、羧酸、苯通常不可行。",
          "5. 强碱 type=base：与羧基/酚羟基中和、酯/酰胺/卤代烃水解可行；与饱和烷烃通常不可行。",
          "6. 氧化剂 type=oxidizer：醛→羧酸、伯醇→羧酸、仲醇→酮、烯烃/炔烃氧化可行；饱和烷烃仅在高温（≥300°C）、点燃，或使用 F2/O3 等极强氧化剂时可行，生成 CO2+H2O 等无机物或部分氧化产物。",
          "7. 还原剂 type=reducer：醛/酮/羧酸/酯→醇、烯烃/炔烃加氢、硝基→氨基可行；饱和烷烃通常不可行。",
          "8. 催化剂 type=catalyst 单独不构成反应；中性水 type=neutral：酯/酰胺水解可行，烷烃不可行。",
          "【自洽性硬约束】",
          "- reason 与 feasible 必须一致。",
          "- 如果 reason 中出现“剧烈反应、极易反应、强烈反应、可以反应、发生反应”等肯定词，feasible 必须为 true。",
          "- 禁止出现“氟气很活泼但乙烷稳定所以不反应”这种自相矛盾推理。",
          "- 若判不可行，reason 只能说明明确缺少什么条件或该试剂对该官能团确实无反应，并且 products=[]。",
          "【产物规则】",
          "- feasible=true 时 products 必须非空；列出主要稳定产物和必要副产物，尽量原子守恒。",
          "- 每个产物必须包含 systematicName、formula、smiles、condensedFormula、skeletalSvg、isOrganic、isRadical。",
          "- smiles 必须是可被 OpenChemLib 解析的标准 SMILES 字符串且与 formula 严格一致，严禁省略或留空；命名与结构识别将由本地 OpenChemLib 重新校验。",
          "- 有机物 systematicName 必须用中文系统命名法优先名称；condensedFormula 必须非空。",
          "- 自由基产物必须 isRadical=true；无机产物如 CO2、H2O、HF、HCl、NaCl 等 isOrganic=false。",
          "只返回严格 JSON，不要 Markdown、代码块或解释。",
          '{"feasible":false,"reason":"","products":[]}',
          '可行示例：{"feasible":true,"reason":"氟气与乙烷剧烈取代","products":[{"systematicName":"氟乙烷","formula":"C2H5F","smiles":"CCF","condensedFormula":"CH3CH2F","skeletalSvg":"","isOrganic":true,"isRadical":false},{"systematicName":"氟化氢","formula":"HF","smiles":"F","condensedFormula":"HF","skeletalSvg":"","isOrganic":false,"isRadical":false}]}'
        ].join("\n"),
        normalize: function (response) {
          const raw = unwrapAIObject(response);
          if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("反应判定响应必须是 JSON 对象");
          if (typeof raw.feasible !== "boolean") throw new Error("反应判定响应缺少布尔值 feasible");
          if (!Array.isArray(raw.products)) throw new Error("反应判定响应缺少 products 数组");
          return {
            feasible: raw.feasible, reason: typeof raw.reason === "string" ? raw.reason : "",
            products: raw.products.map(function (product, index) {
              if (!product || typeof product !== "object" || Array.isArray(product)) throw new Error("反应产物第 " + (index + 1) + " 项必须是对象");
              const formula = product.formula || "", mass = calcMolarMass(formula);
              return Object.assign({}, product, {
                systematicName: product.systematicName || product.iupacName || "", formula: formula, molarMass: mass,
                smiles: product.smiles || product.canonicalSmiles || "", condensedFormula: product.condensedFormula || product.condensed_formula || formula,
                skeletalSvg: product.skeletalSvg || product.skeletal_svg || "",
                isOrganic: typeof product.isOrganic === "boolean" ? product.isOrganic : isOrganicFormula(formula),
                isRadical: typeof product.isRadical === "boolean" ? product.isRadical : !!product.is_radical
              });
            })
          };
        },
        validate: function (r) {
          return r && typeof r.feasible === "boolean" && Array.isArray(r.products) &&
            (!r.feasible ? r.products.length === 0 : r.products.every(function (p) {
              return typeof p.systematicName === "string" && p.systematicName.length > 0 &&
                typeof p.formula === "string" && calcMolarMass(p.formula) !== null &&
                typeof p.smiles === "string" && p.smiles.trim().length > 0 &&
                typeof p.condensedFormula === "string" &&
                typeof p.skeletalSvg === "string" && typeof p.isOrganic === "boolean" &&
                typeof p.isRadical === "boolean" && (p.isRadical || p.condensedFormula.length > 0) &&
                (!p.isOrganic || /[\u3400-\u9fff]/.test(p.systematicName));
            }));
        }
      });
      const targetC = carbonCount(target.formula || "");
      const reagentC = list.reduce(function (sum, reagent) { return sum + carbonCount(reagent.formula || ""); }, 0);
      const maxAllowedC = targetC + reagentC;

      // 先用 OpenChemLib 重新识别、命名全部产物，再按碳数与命名自洽性过滤
      result.products = normalizeProductsWithOpenChemLib(result.products).filter(function (p) {
        if (!p) return false;
        const c = carbonCount(p.formula || "");
        if (c > maxAllowedC) return false;
        const consistency = validateNameFormulaConsistency(p.systematicName, p.formula, p.smiles);
        return consistency.valid;
      });

      const totalC = result.products.reduce(function (sum, p) {
        return sum + carbonCount(p.formula || "");
      }, 0);
      if (result.feasible && result.products.length && totalC > maxAllowedC) {
        result.feasible = false;
        result.products = [];
        result.reason = "反应产物碳数不守恒";
      }
      if (result.feasible && !result.products.length && localPreview && localPreview.feasible && localPreview.products.length) {
        localPreview.reason = (localPreview.reason || "本地规则判定可行") + "（AI 产物结构不可解析，已采用本地产物）";
        reactionCache.set(key, localPreview); return deepClone(localPreview);
      }
      if (!result.feasible && localPreview && localPreview.feasible) {
        localPreview.reason = (localPreview.reason || "本地规则判定可行") + "（AI 判不可行，已按本地规则覆盖）";
        reactionCache.set(key, localPreview); return deepClone(localPreview);
      }
      reactionCache.set(key, result); return result;
    } catch (err) {
      reactionCache.set(key, localPreview); return deepClone(localPreview);
    }
  }

  function judgeReaction(target, projectile, temperature, context) {
    return judgeReactionMulti(target, [projectile], temperature, context);
  }

  async function judgePyrolysis(molecule, temperature, context) {
    const conditions = context && typeof context === "object" ? context : {};
    const decomp = Number(molecule && molecule.properties && molecule.properties.decompositionTemperature || 400);
    const temp = Number(temperature) || 25;
    const key = [molecule.formula || "", molecule.smiles || "", Math.round(temp), JSON.stringify(conditions)].join("|");
    if (pyrolysisCache.has(key)) return deepClone(pyrolysisCache.get(key));
    if (temp < decomp) return { feasible: false, reason: "未达到分解温度", products: [] };
    const local = localJudgePyrolysis(molecule, temp, conditions);
    try {
      const result = await callAI([{
        role: "user", content: JSON.stringify({
          task: "pyrolysis", temperature: temp, threshold: decomp,
          molecule: { systematicName: molecule.systematicName, formula: molecule.formula, smiles: molecule.smiles || "", condensedFormula: molecule.condensedFormula || "", functionalGroups: molecule.functionalGroups || [], properties: molecule.properties || {} },
          conditions: conditions
        })
      }], {
        responseInstructions: [
          "任务 pyrolysis：输入分子温度已超过分解温度，必须判断其热裂解产物。",
          "必须基于元素守恒给出主要裂解产物；不要把完整原分子当作唯一产物。",
          "每个产物必须包含 systematicName、formula、smiles、condensedFormula、skeletalSvg、isOrganic、isRadical。",
          "有机物使用中文系统命名法优先名称；condensedFormula 必须非空；自由基 isRadical=true。",
          "至少给出一个产物；若只能无机化，也要返回无机产物并令 isOrganic=false。",
          "热裂解必须保持或减少碳原子数，禁止生成比原分子更多碳的产物；1,3,5-环己三烯即苯，分子式必须是 C6H6，不是 C6H10。",
          "只返回 JSON：",
          '{"feasible":true,"reason":"热裂解","products":[{"systematicName":"乙烯","formula":"C2H4","smiles":"C=C","condensedFormula":"CH2=CH2","skeletalSvg":"","isOrganic":true,"isRadical":false}]}'
        ].join("\n"),
        normalize: function (response) {
          const raw = unwrapAIObject(response);
          if (!raw || typeof raw !== "object" || typeof raw.feasible !== "boolean" || !Array.isArray(raw.products)) throw new Error("热裂解响应结构无效");
          return {
            feasible: raw.feasible, reason: typeof raw.reason === "string" ? raw.reason : "",
            products: raw.products.map(function (product) {
              const formula = product.formula || "";
              return Object.assign({}, product, {
                systematicName: product.systematicName || product.iupacName || "", formula: formula, molarMass: calcMolarMass(formula),
                smiles: product.smiles || product.canonicalSmiles || "", condensedFormula: product.condensedFormula || product.condensed_formula || formula,
                skeletalSvg: product.skeletalSvg || product.skeletal_svg || "",
                isOrganic: typeof product.isOrganic === "boolean" ? product.isOrganic : isOrganicFormula(formula),
                isRadical: typeof product.isRadical === "boolean" ? product.isRadical : !!product.is_radical
              });
            })
          };
        },
        validate: function (response) {
          return response && typeof response.feasible === "boolean" && Array.isArray(response.products) &&
            (!response.feasible ? response.products.length === 0 : response.products.every(function (product) {
              return typeof product.systematicName === "string" && !!product.systematicName &&
                typeof product.formula === "string" && calcMolarMass(product.formula) !== null &&
                typeof product.smiles === "string" && typeof product.condensedFormula === "string" &&
                typeof product.skeletalSvg === "string" && typeof product.isOrganic === "boolean" &&
                typeof product.isRadical === "boolean" && (!product.isOrganic || /[\u3400-\u9fff]/.test(product.systematicName));
            }));
        }
      });
      const targetC = carbonCount(molecule.formula || "");
      const filtered = normalizeProductsWithOpenChemLib(result.products).filter(function (p) {
        if (!p) return false;
        if (p.isRadical) return true;
        if (carbonCount(p.formula || "") > targetC) return false;
        return validateNameFormulaConsistency(p.systematicName, p.formula, p.smiles).valid;
      });

      const totalC = filtered.reduce(function (sum, p) {
        return sum + carbonCount(p.formula || "");
      }, 0);

      if (!result.feasible || !filtered.length || totalC > targetC) {
        local.reason = (local.reason || "") + "（AI 裂解产物碳数/命名不守恒，已改用本地裂解）";
        pyrolysisCache.set(key, local);
        return deepClone(local);
      }
      result.products = filtered;
      if (!result.feasible || !result.products || !result.products.length) {
        local.reason = (local.reason || "") + "（AI判不可行，已按分解温度规则强制裂解）";
        pyrolysisCache.set(key, local); return deepClone(local);
      }
      pyrolysisCache.set(key, result); return result;
    } catch (err) {
      pyrolysisCache.set(key, local); return deepClone(local);
    }
  }

  function applyRadicalEffect(effectId, context) {
    const effect = RADICAL_EFFECTS.find(function (item) { return item.id === effectId; });
    if (!effect) return false;
    effect.apply(context || {}); return true;
  }

  function makeStageMolecule(name, formula, smiles, condensed, groups, props) {
    return {
      id: "enemy-" + formula, systematicName: name, formula: formula, molarMass: calcMolarMass(formula),
      smiles: smiles, condensedFormula: condensed, skeletalSvg: renderSmilesToSkeletalSvg(smiles),
      displayModeFallback: "condensed", graph: { nodes: [], edges: [] }, buildMethod: "initial",
      isOrganic: true, fragments: [], functionalGroups: groups,
      properties: Object.assign({}, DEFAULT_PROPERTIES, props || {}), favorite: false, createdAt: 0, sourceStage: 0
    };
  }

  const STAGES = [
    { stageId: 1, name: "初识烷烃", enemyMolecule: makeStageMolecule("乙烷", "C2H6", "CC", "CH3CH3", ["烷烃"], { stability: 8, flammability: 7, decompositionTemperature: 400 }), enemyAmmoSlots: ["hcl", "gas-cl2", "methyl-radical"], enemyToolSlots: ["alcohol_lamp", "heat_pack", null, null], difficulty: { aimError: 0.2, reactionDelay: 1400, cooldownMultiplier: 1.2, slotWeights: ["acid", "active_gas", "radical"] }, reward: 120, unlockRequirement: 0 },
    { stageId: 2, name: "含氧挑战", enemyMolecule: makeStageMolecule("乙醇", "C2H6O", "CCO", "CH3CH2OH", ["羟基", "醇"], { stability: 6, flammability: 8, decompositionTemperature: 340 }), enemyAmmoSlots: ["naoh", "kmno4", "hydroxyl-radical"], enemyToolSlots: ["alcohol_lamp", "bunsen_burner", null, null], difficulty: { aimError: 0.16, reactionDelay: 1200, cooldownMultiplier: 1, slotWeights: ["base", "oxidizer", "radical"] }, reward: 160, unlockRequirement: 1 },
    { stageId: 3, name: "不饱和键", enemyMolecule: makeStageMolecule("乙烯", "C2H4", "C=C", "CH2=CH2", ["烯烃"], { stability: 5, flammability: 9, decompositionTemperature: 380 }), enemyAmmoSlots: ["h2so4", "h2", "chlorine-radical"], enemyToolSlots: ["heat_pack", "ice_bath", null, null], difficulty: { aimError: 0.13, reactionDelay: 1000, cooldownMultiplier: 0.95, slotWeights: ["acid", "reducer", "radical"] }, reward: 190, unlockRequirement: 2 },
    { stageId: 4, name: "羰基反应", enemyMolecule: makeStageMolecule("乙醛", "C2H4O", "CC=O", "CH3CHO", ["醛基"], { stability: 5, oxidizability: 5, flammability: 7, decompositionTemperature: 270 }), enemyAmmoSlots: ["hno3", "zn", "amino-radical"], enemyToolSlots: ["bunsen_burner", "ice_bath", null, null], difficulty: { aimError: 0.11, reactionDelay: 850, cooldownMultiplier: 0.9, slotWeights: ["acid", "reducer", "radical"] }, reward: 220, unlockRequirement: 3 },
    { stageId: 5, name: "羧基试炼", enemyMolecule: makeStageMolecule("丙酸", "C3H6O2", "CCC(=O)O", "CH3CH2COOH", ["羧基"], { stability: 7, acidity: 4, decompositionTemperature: 350 }), enemyAmmoSlots: ["koh", "k2cr2o7", "peroxy-radical"], enemyToolSlots: ["heating_mantle", "ice_bath", null, null], difficulty: { aimError: 0.09, reactionDelay: 700, cooldownMultiplier: 0.85, slotWeights: ["base", "oxidizer", "radical"] }, reward: 260, unlockRequirement: 4 },
    { stageId: 6, name: "Boss：芳香环", enemyMolecule: makeStageMolecule("苯", "C6H6", "c1ccccc1", "C6H6", ["芳香环"], { stability: 9, flammability: 7, decompositionTemperature: 650 }), enemyAmmoSlots: ["h2so4", "gas-cl2", "phenyl-radical"], enemyToolSlots: ["bunsen_burner", "heating_mantle", null, null], difficulty: { aimError: 0.06, reactionDelay: 600, cooldownMultiplier: 0.78, slotWeights: ["acid", "active_gas", "radical"] }, reward: 500, unlockRequirement: 5, boss: true },
    { stageId: 7, name: "卤代芳烃", enemyMolecule: makeStageMolecule("氯苯", "C6H5Cl", "Clc1ccccc1", "C6H5Cl", ["卤代", "苯环"], { stability: 8, toxicity: 4, decompositionTemperature: 600 }), enemyAmmoSlots: ["gas-cl2", "h2so4", "chlorine-radical"], enemyToolSlots: ["heating_mantle", "ice_bath", null, null], difficulty: { aimError: 0.055, reactionDelay: 550, cooldownMultiplier: 0.75, slotWeights: ["active_gas", "acid", "radical"] }, reward: 320, unlockRequirement: 6 },
    { stageId: 8, name: "硝基芳环", enemyMolecule: makeStageMolecule("硝基苯", "C6H5NO2", "O=[N+]([O-])c1ccccc1", "C6H5NO2", ["硝基", "苯环"], { stability: 7, oxidizability: 6, toxicity: 5, decompositionTemperature: 480 }), enemyAmmoSlots: ["hno3", "nanh2", "amino-radical"], enemyToolSlots: ["bunsen_burner", "ice_bath", null, null], difficulty: { aimError: 0.05, reactionDelay: 520, cooldownMultiplier: 0.72, slotWeights: ["acid", "base", "radical"] }, reward: 360, unlockRequirement: 7 },
    { stageId: 9, name: "芳香胺", enemyMolecule: makeStageMolecule("苯胺", "C6H7N", "Nc1ccccc1", "C6H5NH2", ["氨基", "苯环"], { stability: 6, basicity: 6, toxicity: 5, decompositionTemperature: 460 }), enemyAmmoSlots: ["kmno4", "hcl", "phenyl-radical"], enemyToolSlots: ["heat_pack", "nitrogen_shield", null, null], difficulty: { aimError: 0.045, reactionDelay: 480, cooldownMultiplier: 0.7, slotWeights: ["oxidizer", "acid", "radical"] }, reward: 400, unlockRequirement: 8 },
    { stageId: 10, name: "酯化试炼", enemyMolecule: makeStageMolecule("乙酸乙酯", "C4H8O2", "CCOC(=O)C", "CH3COOC2H5", ["酯基"], { stability: 7, flammability: 8, decompositionTemperature: 420 }), enemyAmmoSlots: ["naoh", "h2so4", "peroxy-radical"], enemyToolSlots: ["heating_mantle", "ice_bath", null, null], difficulty: { aimError: 0.04, reactionDelay: 440, cooldownMultiplier: 0.68, slotWeights: ["base", "acid", "radical"] }, reward: 450, unlockRequirement: 9 },
    { stageId: 11, name: "多官能团交错", enemyMolecule: makeStageMolecule("2-羟基丙酸", "C3H6O3", "CC(O)C(=O)O", "CH3CH(OH)COOH", ["羟基", "羧基"], { stability: 6, acidity: 5, decompositionTemperature: 330 }), enemyAmmoSlots: ["k2cr2o7", "naoh", "hydroxyl-radical"], enemyToolSlots: ["bunsen_burner", "dry_ice", null, null], difficulty: { aimError: 0.035, reactionDelay: 400, cooldownMultiplier: 0.65, slotWeights: ["oxidizer", "base", "radical"] }, reward: 500, unlockRequirement: 10 },
    { stageId: 12, name: "Boss：三嗪核心", enemyMolecule: makeStageMolecule("1,3,5-三嗪-2,4,6-三胺", "C3H6N6", "Nc1nc(N)nc(N)n1", "C3N3(NH2)3", ["氨基", "三嗪环", "杂芳环"], { stability: 9, basicity: 7, decompositionTemperature: 700 }), enemyAmmoSlots: ["h2so4", "kmno4", "methyl-radical"], enemyToolSlots: ["heating_mantle", "argon_shield", null, null], difficulty: { aimError: 0.03, reactionDelay: 360, cooldownMultiplier: 0.62, slotWeights: ["acid", "oxidizer", "radical"] }, reward: 900, unlockRequirement: 11, boss: true }
  ];

  /* ================= 随机挑战生成 ================= */
  function randomInt(min, max) { return Math.floor(Math.random() * (max - min + 1)) + min; }
  function pick(arr) { return arr[randomInt(0, arr.length - 1)]; }
  function pickMany(arr, count) {
    const copy = arr.slice(), out = [];
    while (copy.length && out.length < count) out.push(copy.splice(randomInt(0, copy.length - 1), 1)[0]);
    return out;
  }
  function addCounts(target, src) { Object.keys(src || {}).forEach(function (k) { target[k] = (target[k] || 0) + src[k]; }); }

  const RANDOM_SUBSTITUENTS = [
    { id: "hydroxyl", prefix: "羟基", short: "OH", smiles: "O", formula: { O: 1, H: 1 }, group: "羟基", priority: 5, weight: 10 },
    { id: "carboxyl", prefix: "羧基", short: "COOH", smiles: "C(=O)O", formula: { C: 1, O: 2, H: 1 }, group: "羧基", priority: 1, weight: 9 },
    { id: "sulfonic", prefix: "磺酸基", short: "SO3H", smiles: "S(=O)(=O)O", formula: { S: 1, O: 3, H: 1 }, group: "磺酸基", priority: 2, weight: 5 },
    { id: "cyano", prefix: "氰基", short: "CN", smiles: "C#N", formula: { C: 1, N: 1 }, group: "氰基", priority: 3, weight: 6 },
    { id: "aldehyde", prefix: "醛基", short: "CHO", smiles: "C=O", formula: { C: 1, O: 1, H: 1 }, group: "醛基", priority: 4, weight: 7 },
    { id: "amino", prefix: "氨基", short: "NH2", smiles: "N", formula: { N: 1, H: 2 }, group: "氨基", priority: 6, weight: 9 },
    { id: "nitro", prefix: "硝基", short: "NO2", smiles: "[N+](=O)[O-]", formula: { N: 1, O: 2 }, group: "硝基", priority: 7, weight: 9 },
    { id: "chloro", prefix: "氯", short: "Cl", smiles: "Cl", formula: { Cl: 1 }, group: "卤代", priority: 8, weight: 8 },
    { id: "bromo", prefix: "溴", short: "Br", smiles: "Br", formula: { Br: 1 }, group: "卤代", priority: 8, weight: 7 },
    { id: "fluoro", prefix: "氟", short: "F", smiles: "F", formula: { F: 1 }, group: "卤代", priority: 8, weight: 6 },
    { id: "methyl", prefix: "甲基", short: "CH3", smiles: "C", formula: { C: 1, H: 3 }, group: "烷烃", priority: 9, weight: 8 },
    { id: "ethyl", prefix: "乙基", short: "C2H5", smiles: "CC", formula: { C: 2, H: 5 }, group: "烷烃", priority: 9, weight: 7 },
    { id: "methoxy", prefix: "甲氧基", short: "OCH3", smiles: "OC", formula: { C: 1, O: 1, H: 3 }, group: "醚键", priority: 7, weight: 7 },
    { id: "esterMethyl", prefix: "甲酯基", short: "COOCH3", smiles: "C(=O)OC", formula: { C: 2, O: 2, H: 3 }, group: "酯基", priority: 3, weight: 7 },
    { id: "amide", prefix: "酰胺基", short: "CONH2", smiles: "C(=O)N", formula: { C: 1, O: 1, N: 1, H: 2 }, group: "酰胺基", priority: 3, weight: 6 }
  ];

  function randomPickSubstituents(count) {
    const pool = [];
    RANDOM_SUBSTITUENTS.forEach(function (s) { for (let i = 0; i < s.weight; i++) pool.push(s); });
    const picked = [], usedIds = {};
    while (picked.length < count && pool.length) {
      const item = pick(pool);
      usedIds[item.id] = (usedIds[item.id] || 0) + 1;
      if (usedIds[item.id] > 2) continue;
      picked.push(item);
    }
    return picked;
  }
  function buildChineseSubstituentPrefix(picked) {
    const counts = {}, order = [];
    picked.forEach(function (s) { if (!counts[s.prefix]) { counts[s.prefix] = 0; order.push(s); } counts[s.prefix]++; });
    const multi = { 1: "", 2: "二", 3: "三", 4: "四" };
    return order.map(function (s) { return (multi[counts[s.prefix]] || "") + s.prefix; }).join("");
  }

  function generateRandomAromaticMolecule() {
    const subs = randomPickSubstituents(randomInt(2, 5));
    const counts = { C: 6, H: 6 }; counts.H -= subs.length;
    subs.forEach(function (s) { addCounts(counts, s.formula); });
    const formula = orderFormula(counts), mass = calcMolarMass(formula);
    if (mass === null || mass > 1000) return null;
    const sorted = subs.slice().sort(function (a, b) { return a.priority - b.priority; });
    const primary = sorted[0], others = sorted.slice(1);
    const parentMap = { carboxyl: "苯甲酸", sulfonic: "苯磺酸", cyano: "苯甲腈", aldehyde: "苯甲醛", hydroxyl: "苯酚", amino: "苯胺", nitro: "硝基苯", chloro: "氯苯", bromo: "溴苯", fluoro: "氟苯", methyl: "甲苯", ethyl: "乙苯", methoxy: "苯甲醚", esterMethyl: "苯甲酸甲酯", amide: "苯甲酰胺" };
    const parentName = parentMap[primary.id] || "苯";
    const prefix = buildChineseSubstituentPrefix(others);
    const systematicName = prefix ? (prefix + parentName) : parentName;
    const groupsSet = new Set(["苯环"]); subs.forEach(function (s) { groupsSet.add(s.group); });
    const condensedParts = ["C6H" + Math.max(1, 6 - subs.length)];
    subs.forEach(function (s) { condensedParts.push("(" + s.short + ")"); });
    const smiles = "c1ccccc1" + subs.map(function (s) { return "(" + s.smiles + ")"; }).join("");
    return { formula: formula, molarMass: mass, systematicName: systematicName, condensedFormula: condensedParts.join(""), smiles: smiles, functionalGroups: Array.from(groupsSet), subs: subs, isAromatic: true };
  }

  function generateRandomChainMolecule() {
    const len = randomInt(4, 7), subs = randomPickSubstituents(randomInt(2, 4));
    const counts = { C: len, H: 2 * len + 2 }; counts.H -= subs.length;
    subs.forEach(function (s) { addCounts(counts, s.formula); });
    const formula = orderFormula(counts), mass = calcMolarMass(formula);
    if (mass === null || mass > 1000) return null;
    const sorted = subs.slice().sort(function (a, b) { return a.priority - b.priority; });
    const primary = sorted[0], others = sorted.slice(1);
    const parentMap = { carboxyl: "戊酸", sulfonic: "戊磺酸", cyano: "戊腈", aldehyde: "戊醛", hydroxyl: "戊醇", amino: "戊胺", nitro: "硝基戊烷", chloro: "氯戊烷", bromo: "溴戊烷", fluoro: "氟戊烷", methyl: "戊烷", ethyl: "庚烷", methoxy: "甲氧基戊烷", esterMethyl: "戊酸甲酯", amide: "戊酰胺" };
    const parentName = parentMap[primary.id] || "戊烷";
    const prefix = buildChineseSubstituentPrefix(others);
    const systematicName = prefix ? (prefix + parentName) : parentName;
    const groupsSet = new Set(); subs.forEach(function (s) { groupsSet.add(s.group); });
    if (!groupsSet.size) groupsSet.add("烷烃");
    const condensedFormula = "CH3" + "CH2".repeat(Math.max(0, len - 2)) + "CH3";
    const smiles = "C".repeat(len) + subs.map(function (s) { return "(" + s.smiles + ")"; }).join("");
    return { formula: formula, molarMass: mass, systematicName: systematicName, condensedFormula: condensedFormula, smiles: smiles, functionalGroups: Array.from(groupsSet), subs: subs, isAromatic: false };
  }

  function generateRandomEsterAmideMolecule() {
    const mode = pick(["ester", "amide", "ether"]);
    const arSubs = randomPickSubstituents(randomInt(1, 2)).filter(function (s) { return s.id !== "carboxyl" && s.id !== "amide" && s.id !== "esterMethyl"; });
    const chainLen = randomInt(1, 4);
    const counts = { C: 6 + chainLen + 1, H: 6 - arSubs.length + 2 * chainLen + 1, O: 2, N: 0 };
    if (mode === "amide") { counts.N += 1; counts.H += 1; }
    if (mode === "ether") { counts.O = 1; counts.H += 1; }
    arSubs.forEach(function (s) { addCounts(counts, s.formula); });
    const formula = orderFormula(counts), mass = calcMolarMass(formula);
    if (mass === null || mass > 1000) return null;
    const chainNames = { 1: "甲", 2: "乙", 3: "丙", 4: "丁" };
    const chainName = chainNames[chainLen] || (chainLen + "碳烷");
    let parentName;
    if (mode === "ester") parentName = "苯甲酸" + chainName + "酯";
    else if (mode === "amide") parentName = "N-" + chainName + "基苯甲酰胺";
    else parentName = "苯氧基" + chainName + "烷";
    const prefix = buildChineseSubstituentPrefix(arSubs);
    const systematicName = prefix ? (prefix + parentName) : parentName;
    const groupsSet = new Set(["苯环"]);
    groupsSet.add(mode === "ester" ? "酯基" : (mode === "amide" ? "酰胺基" : "醚键"));
    arSubs.forEach(function (s) { groupsSet.add(s.group); });
    const condensedFormula = mode === "ester" ? ("C6H" + (5 - arSubs.length) + "COOC" + (chainLen > 1 ? ("H" + (2 * chainLen + 1)) : "H3"))
      : mode === "amide" ? ("C6H" + (5 - arSubs.length) + "CONHC" + (chainLen > 1 ? ("H" + (2 * chainLen + 1)) : "H3"))
        : ("C6H" + (5 - arSubs.length) + "OC" + (chainLen > 1 ? ("H" + (2 * chainLen + 1)) : "H3"));
    const smiles = mode === "ester" ? ("c1ccccc1C(=O)OC".repeat(1) + "C".repeat(Math.max(0, chainLen - 1)))
      : mode === "amide" ? ("c1ccccc1C(=O)NC".repeat(1) + "C".repeat(Math.max(0, chainLen - 1)))
        : ("c1ccccc1OC".repeat(1) + "C".repeat(Math.max(0, chainLen - 1)));
    return { formula: formula, molarMass: mass, systematicName: systematicName, condensedFormula: condensedFormula, smiles: smiles, functionalGroups: Array.from(groupsSet), subs: arSubs, isAromatic: true };
  }

  function generateRandomMolecule() {
    const builders = [generateRandomAromaticMolecule, generateRandomAromaticMolecule, generateRandomChainMolecule, generateRandomEsterAmideMolecule];
    let candidate = null;
    for (let attempt = 0; attempt < 10 && !candidate; attempt++) {
      candidate = pick(builders)();
      if (candidate && candidate.molarMass > 500) candidate = null;
    }
    if (!candidate) candidate = generateRandomAromaticMolecule();
    if (!candidate) return makeStageMolecule("乙烷", "C2H6", "CC", "CH3CH3", ["烷烃"], { decompositionTemperature: 400 });
    const props = computeLocalProperties(candidate, candidate.functionalGroups, candidate.formula, candidate.smiles);
    props.stability = Math.max(2, Math.min(9, props.stability + randomInt(-1, 1)));
    props.decompositionTemperature = Math.max(220, Math.min(650, props.decompositionTemperature + randomInt(-30, 30)));
    props.flammability = Math.max(1, Math.min(9, props.flammability + randomInt(0, 2)));
    props.notes = "随机挑战生成的复杂结构；" + (props.notes || "");
    return {
      id: "rand-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 6),
      systematicName: candidate.systematicName, formula: candidate.formula, molarMass: candidate.molarMass,
      smiles: candidate.smiles, condensedFormula: candidate.condensedFormula,
      skeletalSvg: renderSmilesToSkeletalSvg(candidate.smiles), displayModeFallback: "condensed",
      graph: { nodes: [], edges: [] }, buildMethod: "initial", isOrganic: true, fragments: [],
      functionalGroups: candidate.functionalGroups, properties: props, favorite: false, createdAt: Date.now(), sourceStage: 0
    };
  }

  function fillRandomLoadout(enemyMolecule) {
    const groups = enemyMolecule.functionalGroups || [];
    const has = function (re) { return groups.some(function (g) { return re.test(g); }); };
    const ammoPool = ["hcl", "naoh", "kmno4", "h2o2", "h2", "o3-oxidizer"];
    if (has(/羧基|酚|酸性/)) ammoPool.push("koh", "naoh");
    if (has(/氨基|碱性/)) ammoPool.push("hcl", "h2so4");
    if (has(/烯|炔|醛|醇/)) ammoPool.push("kmno4", "k2cr2o7", "h2");
    if (has(/卤代/)) ammoPool.push("naoh", "zn");
    ammoPool.push("gas-cl2", "gas-f2", "gas-o3", "methyl-radical", "hydroxyl-radical");
    const enemyAmmoSlots = pickMany(ammoPool, 3);
    const toolPool = ["alcohol_lamp", "heat_pack", "bunsen_burner", "ice_bath", "nitrogen_shield", "argon_shield"];
    const enemyToolSlots = pickMany(toolPool, 2).concat([null, null]);
    return { enemyAmmoSlots: enemyAmmoSlots, enemyToolSlots: enemyToolSlots };
  }

  function generateRandomChallengeStage() {
    const enemyMolecule = generateRandomMolecule();
    const loadout = fillRandomLoadout(enemyMolecule);
    const difficulty = {
      aimError: 0.06 + Math.random() * 0.14,
      reactionDelay: 600 + randomInt(0, 500),
      cooldownMultiplier: 0.75 + Math.random() * 0.4,
      slotWeights: ["acid", "base", "oxidizer", "reducer", "active_gas", "radical"]
    };
    const reward = Math.round(120 + enemyMolecule.molarMass / 2 + (enemyMolecule.functionalGroups || []).length * 15);
    return {
      stageId: "random", random: true, generatedBy: "local",
      name: "随机挑战（本地） · " + enemyMolecule.systematicName,
      enemyMolecule: enemyMolecule, enemyAmmoSlots: loadout.enemyAmmoSlots,
      enemyToolSlots: loadout.enemyToolSlots, difficulty: difficulty,
      reward: reward, unlockRequirement: 0
    };
  }

  async function generateRandomChallengeStageLLM(options) {
    const opts = options || {};
    const ammoIds = getAmmunition().map(function (a) { return a.id; });
    const toolIds = TOOLS.map(function (t) { return t.id; });
    const responseInstructions = [
      "任务 generate_random_challenge：为有机化学格斗游戏生成一个随机挑战对手分子。",
      "要求：",
      "1. 必须是有机物，相对分子质量在 150 到 850 之间，且不超过 1000。",
      "2. 结构应较复杂：例如多取代苯环、多官能团脂肪链、芳香酯/酰胺/醚、含支链或不饱和键等；至少包含 2 个官能团或一个芳环加一个官能团。",
      "3. 必须元素守恒，formula、condensedFormula、smiles 描述同一结构；smiles 必须是合法简化 SMILES。",
      "4. systematicName 必须是中文系统命名法优先名称，禁止俗名和英文名；名称必须与结构一致，不能把 C3N4 命名为三氰基甲烷。",
      "5. functionalGroups 是中文官能团名数组。",
      "6. properties 必须包含 acidity、basicity、oxidizability、reducibility、stability、flammability、toxicity、corrosiveness、decompositionTemperature、notes；前八项 0-10 数字，分解温度 200-700°C，禁止全 0 且 50°C 的占位值。",
      "7. enemyAmmoSlots 从下列 id 中选 3 个（可重复，需克制该分子）：" + ammoIds.join(", ") + "。",
      "8. enemyToolSlots 从下列 id 中选 2 个再补两个 null，长度 4：" + toolIds.join(", ") + "。",
      "9. reward 为 150-400 的整数。",
      "10. 只返回严格 JSON：",
      '{"valid":true,"systematicName":"中文系统命名","formula":"C8H8O2","molarMass":136.15,"smiles":"COc1ccccc1C(=O)O","condensedFormula":"CH3OC6H4COOH","skeletalSvg":"","isOrganic":true,"functionalGroups":["醚键","羧基","苯环"],"properties":{"acidity":6,"basicity":0,"oxidizability":2,"reducibility":1,"stability":6,"flammability":4,"toxicity":2,"corrosiveness":3,"decompositionTemperature":320,"notes":"随机挑战生成"},"enemyAmmoSlots":["naoh","kmno4","gas-cl2"],"enemyToolSlots":["bunsen_burner","ice_bath",null,null],"reward":220}'
    ].join("\n");
    try {
      const result = await callAI([{
        role: "user", content: JSON.stringify({
          task: "generate_random_challenge", difficulty: opts.difficulty || "normal",
          allowedAmmoIds: ammoIds, allowedToolIds: toolIds,
          constraints: { minMolarMass: 150, maxMolarMass: 850, minFunctionalGroups: 2, systematicNameChinese: true, nonPlaceholderProperties: true }
        })
      }], {
        responseInstructions: responseInstructions,
        normalize: function (response) {
          const raw = unwrapAIObject(response);
          if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("随机挑战响应必须是 JSON 对象");
          if (raw.valid === false) throw new Error(String(raw.error || "AI 拒绝生成随机分子"));
          const systematicName = String(raw.systematicName || raw.iupacName || "").trim();
          const formula = String(raw.formula || "").trim();
          const smiles = String(raw.smiles || raw.canonicalSmiles || "").trim();
          const condensedFormula = String(raw.condensedFormula || raw.condensed_formula || "").trim();
          if (!systematicName || !/[\u3400-\u9fff]/.test(systematicName)) throw new Error("随机对手系统命名必须是中文");
          if (!formula || calcMolarMass(formula) === null) throw new Error("随机对手化学式无法解析");
          if (calcMolarMass(formula) > 1000) throw new Error("随机对手相对分子质量超过 1000");
          if (calcMolarMass(formula) < 120) throw new Error("随机对手过于简单（分子量过小）");
          if (!isOrganicFormula(formula) || raw.isOrganic === false) throw new Error("随机对手必须是有机物");
          if (!smiles || !condensedFormula) throw new Error("随机对手缺少 smiles 或 condensedFormula");
          if (formula === "C3N4" && /三氰基甲烷/.test(systematicName)) throw new Error("C3N4 不能命名为三氰基甲烷");
          const propertiesRaw = raw.properties || {};
          const propertyKeys = ["acidity", "basicity", "oxidizability", "reducibility", "stability", "flammability", "toxicity", "corrosiveness"];
          const properties = {};
          propertyKeys.forEach(function (key) {
            const v = Number(propertiesRaw[key]);
            if (!Number.isFinite(v)) throw new Error("properties 缺少有效数值：" + key);
            properties[key] = Math.max(0, Math.min(10, v));
          });
          const decomp = Number(propertiesRaw.decompositionTemperature);
          if (!Number.isFinite(decomp)) throw new Error("properties 缺少分解温度");
          properties.decompositionTemperature = Math.max(180, Math.min(800, decomp));
          properties.notes = String(propertiesRaw.notes || "AI 随机挑战生成");
          if (properties.decompositionTemperature === 50 && propertyKeys.every(function (k) { return properties[k] === 0; })) throw new Error("随机对手性质为占位值");
          const groups = Array.isArray(raw.functionalGroups) ? raw.functionalGroups.filter(function (g) { return typeof g === "string"; }) : [];
          if (groups.length < 1) throw new Error("随机对手至少需要 1 个官能团描述");
          const validAmmoSet = new Set(ammoIds);
          let enemyAmmoSlots = Array.isArray(raw.enemyAmmoSlots) ? raw.enemyAmmoSlots.map(function (id) { return validAmmoSet.has(id) ? id : null; }).slice(0, 3) : [];
          while (enemyAmmoSlots.length < 3) enemyAmmoSlots.push(null);
          const validToolSet = new Set(toolIds);
          let enemyToolSlots = Array.isArray(raw.enemyToolSlots) ? raw.enemyToolSlots.map(function (id) { return (id && validToolSet.has(id)) ? id : null; }).slice(0, 4) : [];
          while (enemyToolSlots.length < 4) enemyToolSlots.push(null);
          const reward = Math.max(150, Math.min(400, Math.round(Number(raw.reward) || 200)));
          return {
            systematicName: systematicName, formula: formula, molarMass: calcMolarMass(formula),
            smiles: smiles, condensedFormula: condensedFormula,
            skeletalSvg: sanitizeSkeletalSvg(raw.skeletalSvg || "") || renderSmilesToSkeletalSvg(smiles),
            isOrganic: true, functionalGroups: groups, properties: properties,
            enemyAmmoSlots: enemyAmmoSlots, enemyToolSlots: enemyToolSlots, reward: reward
          };
        },
        validate: function (r) {
          return r && r.formula && calcMolarMass(r.formula) !== null && calcMolarMass(r.formula) <= 1000 &&
            isOrganicFormula(r.formula) && /[\u3400-\u9fff]/.test(r.systematicName) && r.smiles && r.condensedFormula && validProperties(r.properties);
        }
      });
      const enemyMolecule = {
        id: "rand-llm-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 6),
        systematicName: result.systematicName, formula: result.formula, molarMass: result.molarMass,
        smiles: result.smiles, condensedFormula: result.condensedFormula, skeletalSvg: result.skeletalSvg,
        displayModeFallback: "condensed", graph: { nodes: [], edges: [] }, buildMethod: "initial",
        isOrganic: true, fragments: [], functionalGroups: result.functionalGroups,
        properties: Object.assign({}, DEFAULT_PROPERTIES, result.properties),
        favorite: false, createdAt: Date.now(), sourceStage: 0
      };
      const fallback = fillRandomLoadout(enemyMolecule);
      const enemyAmmoSlots = result.enemyAmmoSlots.filter(Boolean).length ? result.enemyAmmoSlots : fallback.enemyAmmoSlots;
      const enemyToolSlots = result.enemyToolSlots.filter(Boolean).length ? result.enemyToolSlots : fallback.enemyToolSlots;
      return {
        stageId: "random", random: true, generatedBy: "llm",
        name: "随机挑战 · " + enemyMolecule.systematicName,
        enemyMolecule: enemyMolecule, enemyAmmoSlots: enemyAmmoSlots, enemyToolSlots: enemyToolSlots,
        difficulty: { aimError: 0.06 + Math.random() * 0.14, reactionDelay: 600 + Math.floor(Math.random() * 500), cooldownMultiplier: 0.75 + Math.random() * 0.4, slotWeights: ["acid", "base", "oxidizer", "reducer", "active_gas", "radical"] },
        reward: result.reward, unlockRequirement: 0
      };
    } catch (err) {
      console.warn("[ChemGame] LLM 随机挑战生成失败，回退本地生成器：", err && err.message);
      return generateRandomChallengeStage();
    }
  }

  function setMode(mode) {
    if (!["skeletal", "condensed", "formula"].includes(mode)) throw new Error("显示模式无效");
    StorageAdapter.updateSlot(null, function (slot) { slot.settings.displayMode = mode; });
    window.dispatchEvent(new CustomEvent("chemgame:modechange", { detail: mode }));
  }
  function getMode() { return StorageAdapter.getActiveSlot().settings.displayMode; }
  function renderMolecule(molecule, options) {
    if (!molecule) return '<div class="molecule-graphic empty">尚无分子</div>';
    const mode = (options && options.mode) || getMode();
    if (mode === "skeletal") {
      const safe = renderSmilesToSkeletalSvg(molecule.smiles || "") ||
        sanitizeSkeletalSvg(molecule.skeletalSvg || "");
      if (safe) return '<div class="molecule-graphic skeletal">' + safe + "</div>";
      return '<div class="molecule-graphic condensed"><span>' +
        escapeHtml(molecule.condensedFormula || molecule.formula) +
        '</span><small>结构简式降级显示</small></div>';
    }
    const text = mode === "formula" ? molecule.formula : molecule.condensedFormula;
    return '<div class="molecule-graphic ' + mode + '"><span>' + escapeHtml(text || molecule.formula) + "</span></div>";
  }
  const MoleculeDisplay = {
    render: renderMolecule, setMode: setMode, getMode: getMode,
    onModeChange: function (callback) { window.addEventListener("chemgame:modechange", callback); }
  };

  function saveMolecule(molecule) {
    const slot = StorageAdapter.getActiveSlot();
    const validation = validateMolecule(molecule); if (!validation.valid) throw new Error(validation.error);
    if (molecule.graph && Array.isArray(molecule.graph.nodes) && molecule.graph.nodes.length) {
      const graphValidation = validateGraph(molecule.graph); if (!graphValidation.valid) throw new Error(graphValidation.error);
      if (graphToFormula(molecule.graph) !== molecule.formula) throw new Error("分子图与保存化学式不一致");
    }
    if (slot.molecules.length >= Math.min(MAX_MOLECULES, slot.maxMoleculeSlots)) throw new Error("分子库已满，请删除分子或扩容");
    if (!validateUniqueName(slot, molecule.systematicName)) throw new Error("已存在同名分子");
    const saved = Object.assign({}, deepClone(molecule), { id: "mol-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), molarMass: validation.molarMass, createdAt: Date.now() });
    StorageAdapter.updateSlot(slot.id, function (s) { s.molecules.push(saved); });
    restoreFixedInventory(slot.id); return saved;
  }
  function copyMolecule(id) {
    const slot = StorageAdapter.getActiveSlot(), molecule = slot.molecules.find(function (m) { return m.id === id; });
    if (!molecule) throw new Error("找不到分子");
    const copy = Object.assign({}, deepClone(molecule), { systematicName: molecule.systematicName + "（副本）" });
    const saved = saveMolecule(copy); restoreFixedInventory(slot.id); return saved;
  }
  function deleteMolecule(id) {
    const slot = StorageAdapter.getActiveSlot();
    if (slot.molecules.length <= 1) throw new Error("至少保留一个分子");
    return StorageAdapter.updateSlot(slot.id, function (s) {
      s.molecules = s.molecules.filter(function (m) { return m.id !== id; });
      if (s.activeMoleculeId === id) s.activeMoleculeId = s.molecules[0] ? s.molecules[0].id : null;
    });
  }
  function updateAmmoSlot(slotIndex, ammoId) {
    if (slotIndex < 0 || slotIndex > 2) throw new Error("弹槽编号无效");
    return StorageAdapter.updateSlot(null, function (slot) {
      if (ammoId && !getAmmunition().some(function (a) { return a.id === ammoId; })) throw new Error("弹药类型无效");
      if (ammoId && !(Number(slot.ammoInventory[ammoId]) > 0)) throw new Error("背包中没有该弹药");
      slot.ammoSlots[slotIndex] = ammoId || null;
    });
  }
  function updateToolSlot(slotIndex, toolId) {
    if (!Number.isInteger(slotIndex) || slotIndex < 0 || slotIndex > 3) throw new Error("工具槽编号无效");
    return StorageAdapter.updateSlot(null, function (slot) {
      if (toolId && !TOOLS.some(function (tool) { return tool.id === toolId; })) throw new Error("工具类型无效");
      if (toolId && !(Number(slot.toolInventory && slot.toolInventory[toolId]) > 0)) throw new Error("背包中没有该工具");
      slot.toolSlots[slotIndex] = toolId || null;
    });
  }
  function purchaseGroup(groupId) {
    const group = getFunctionalGroups().find(function (item) { return item.id === groupId; });
    if (!group) throw new Error("找不到该官能团商品");
    if (FREE_ATOM_GROUPS.indexOf(groupId) !== -1) throw new Error("该原子/基团默认免费且无限，无需购买");

    return StorageAdapter.updateSlot(null, function (slot) {
      const current = Number(slot.fixedInventory.groups[groupId]) || 0;
      if (current >= MAX_GROUP_COPIES) {
        throw new Error("该官能团固定库存上限已达最大值（×" + MAX_GROUP_COPIES + "）");
      }
      if (group.source !== "builtin" && !group.onSale) {
        throw new Error("外部数据需先确认上架后才能购买");
      }
      const price = Math.max(0, Number(group.price) || 0);
      if (slot.currency < price) throw new Error("研究经费不足");

      slot.currency -= price;
      slot.fixedInventory.groups[groupId] = current + 1;
      slot.inventory.groups[groupId] = current + 1;

      if (group.source !== "builtin") {
        slot.externalDataUnlocked = slot.externalDataUnlocked || { groups: {}, radicals: {} };
        slot.externalDataUnlocked.groups = slot.externalDataUnlocked.groups || {};
        slot.externalDataUnlocked.groups[groupId] = Object.assign({}, group);
      }
    });
  }
  /* ============ 导入分子校验（组装页） ============ */

  /* 导入分子前的可行性校验：结构可解析（OCL），且不是自由基/离子/金属/无机物。
     原子与官能团材料已改为免费无限使用，不再做材料储备校验。 */
  function checkImportRequirements(smiles) {
    const core = window.ChemCore;
    if (!core || !core.ready) {
      if (core && typeof core.init === "function") { try { core.init(); } catch (_) { } }
      if (!core || !core.ready) return { ok: false, reason: "化学引擎尚未就绪，请稍后重试" };
    }
    const info = core.analyzeSmiles(String(smiles || "").trim(), { noSvg: true, silent: true });
    if (!info || !info.ok) return { ok: false, reason: "无法解析该结构（SMILES 不合法或引擎未就绪）" };
    if (info.inorganic) return { ok: false, reason: "该结构是无机物，组装页仅支持有机分子" };
    if (info.isRadical || info.isIon || info.hasMetal) {
      return { ok: false, reason: "该结构含未成对电子（自由基）、净电荷或金属原子，仅支持电中性闭壳层有机分子" };
    }
    const formulaCounts = parseFormula(info.formula) || {};
    if (!formulaCounts.C) {
      return { ok: false, reason: "该结构不含碳原子，不是有机分子" };
    }
    return { ok: true, formula: info.formula, canonicalSmiles: info.canonicalSmiles, reason: "" };
  }

  // 工具统一走一次性永久解锁入口：已拥有则不再发放，也不会累加数量
  function grantTool(toolId) {
    if (!TOOLS.some(function (item) { return item.id === toolId; })) throw new Error("工具类型无效");
    let granted = false;
    StorageAdapter.updateSlot(null, function (slot) {
      if (Number(slot.toolInventory[toolId]) > 0) return;
      slot.toolInventory[toolId] = 1;
      granted = true;
    });
    return granted;
  }
  function purchaseTool(toolId) {
    const tool = TOOLS.find(function (item) { return item.id === toolId; });
    if (!tool) throw new Error("工具类型无效");
    return StorageAdapter.updateSlot(null, function (slot) {
      if (Number(slot.toolInventory[toolId]) > 0) throw new Error("已经拥有该工具，不可重复购买");
      if (slot.currency < tool.price) throw new Error("研究经费不足");
      slot.currency -= tool.price; slot.toolInventory[toolId] = 1;
    });
  }
  function purchaseAmmo(ammoId) {
    const ammo = getAmmunition().find(function (item) { return item.id === ammoId; });
    if (!ammo) throw new Error("弹药类型无效");
    return StorageAdapter.updateSlot(null, function (slot) {
      if (Number(slot.ammoInventory[ammoId]) > 0) throw new Error("已经拥有该弹药");
      if (ammo.source && ammo.source !== "builtin" && !ammo.onSale) throw new Error("外部数据需先确认上架后才能购买");
      if (slot.currency < ammo.price) throw new Error("研究经费不足");
      slot.currency -= ammo.price; slot.ammoInventory[ammoId] = 1;
      const emptyIndex = slot.ammoSlots.findIndex(function (x) { return !x; });
      if (emptyIndex >= 0) slot.ammoSlots[emptyIndex] = ammoId;
    });
  }
  function purchaseSlotExpansion() {
    return StorageAdapter.updateSlot(null, function (slot) {
      if (slot.maxMoleculeSlots >= MAX_MOLECULES) throw new Error("分子槽位已达上限");
      const price = 80 + (slot.maxMoleculeSlots - 12) * 20;
      if (slot.currency < price) throw new Error("研究经费不足");
      slot.currency -= price; slot.maxMoleculeSlots += 1;
    });
  }
  function callExternalProxy(targetUrl) {
    const base = StorageAdapter.getApiBaseUrl();
    if (!base) return Promise.reject(new Error("未配置 API_BASE_URL"));
    const url = base + (base.indexOf("?") >= 0 ? "&" : "?") + "url=" + encodeURIComponent(targetUrl);
    const controller = new AbortController();
    const timer = setTimeout(function () { controller.abort(); }, 60000);
    return fetch(url, { method: "GET", signal: controller.signal })
      .then(function (res) { if (!res.ok) throw new Error("外部数据代理 HTTP " + res.status); return res.text(); })
      .then(function (text) { if (/^\s*<!DOCTYPE|^\s*<html/i.test(text)) throw new Error("该链接不是 JSON/CSV/SMARTS 原始数据"); return text; })
      .finally(function () { clearTimeout(timer); });
  }

  window.ChemGame = {
    INITIAL_CURRENCY: INITIAL_CURRENCY, LOOT_SAVE_COST: LOOT_SAVE_COST, MAX_MOLECULES: MAX_MOLECULES,
    PYROLYSIS_SHIELD_MS: PYROLYSIS_SHIELD_MS, GAS_FIELD_DURATION: GAS_FIELD_DURATION,
    ELEMENTS: ELEMENTS, VALENCE_TABLE: VALENCE_TABLE, DEFAULT_PROPERTIES: DEFAULT_PROPERTIES,
    FRAGMENTS: FRAGMENTS, AMMUNITION: AMMUNITION, TOOLS: TOOLS, RADICAL_EFFECTS: RADICAL_EFFECTS,
    STAGES: STAGES, GROUP_TEMPLATES: GROUP_TEMPLATES, FREE_ATOM_GROUPS: FREE_ATOM_GROUPS, MAX_GROUP_COPIES: MAX_GROUP_COPIES,
    getFunctionalGroups: getFunctionalGroups, getRadicals: getRadicals, getTools: getTools,
    isGroupOwned: isGroupOwned, isToolOwned: isToolOwned, getFragments: getFragments,
    getAmmunition: getAmmunition, matchLocalGroups: matchLocalGroups, DataImporters: window.ChemDataImporters,
    parseFormula: parseFormula, calcMolarMass: calcMolarMass, isOrganicFormula: isOrganicFormula,
    validateGraph: validateGraph, graphToFormula: graphToFormula, expandGraphToHeavyAtoms: expandGraphToHeavyAtoms,
    graphToStructureCode: graphToStructureCode, parseSmilesToGraph: parseSmilesToGraph,
    validateAIStructureConsistency: validateAIStructureConsistency, graphToSmiles: graphToSmiles,
    renderPropertyPanel: renderPropertyPanel, validateMolecule: validateMolecule,
    getMaxStableProduct: getMaxStableProduct, getMaxOrganicProduct: getMaxOrganicProduct,
    validateUniqueName: validateUniqueName, sanitizeSkeletalSvg: sanitizeSkeletalSvg,
    renderSmilesToSkeletalSvg: renderSmilesToSkeletalSvg, getMoleculeRadius: getMoleculeRadius,
    condensedToSmiles: condensedToSmiles, ensureOpenChemCore: ensureOpenChemCore,
    checkImportRequirements: checkImportRequirements,
    repairCondensedTokensInSmiles: repairCondensedTokensInSmiles,
    normalizeProductWithOpenChemLib: normalizeProductWithOpenChemLib,
    normalizeProductsWithOpenChemLib: normalizeProductsWithOpenChemLib,
    buildReactionProduct: buildReactionProduct, pickBattleProduct: pickBattleProduct,
    enrichProductWithPubChem: enrichProductWithPubChem,
    lookupPubChemNaming: lookupPubChemNaming, clearPubChemCache: clearPubChemCache,
    clearNamingCache: clearNamingCache,
    searchCompounds: searchCompounds, clearCompoundSearchCache: clearCompoundSearchCache,
    MoleculeDisplay: MoleculeDisplay, StorageAdapter: StorageAdapter,
    restoreFixedInventory: restoreFixedInventory, callAI: callAI, callZhipu: callAI,
    analyzeExpandedFeatures: analyzeExpandedFeatures,
    identifyDeterministicTopology: identifyDeterministicTopology,
    inferMolecule: inferMolecule, judgeReaction: judgeReaction, judgeReactionMulti: judgeReactionMulti,
    localJudgeReactionMulti: localJudgeReactionMulti, judgePyrolysis: judgePyrolysis,
    localInferMolecule: localInferMolecule, localJudgeReaction: localJudgeReaction,
    localJudgePyrolysis: localJudgePyrolysis, resetAiStatus: resetAiStatus, isAiDisabled: isAiDisabled,
    applyRadicalEffect: applyRadicalEffect, saveMolecule: saveMolecule, copyMolecule: copyMolecule,
    deleteMolecule: deleteMolecule, updateAmmoSlot: updateAmmoSlot, updateToolSlot: updateToolSlot,
    purchaseGroup: purchaseGroup, purchaseTool: purchaseTool, grantTool: grantTool, purchaseAmmo: purchaseAmmo,
    purchaseSlotExpansion: purchaseSlotExpansion, callExternalProxy: callExternalProxy,
    toast: toast, escapeHtml: escapeHtml, deepClone: deepClone, makeStageMolecule: makeStageMolecule,
    generateRandomMolecule: generateRandomMolecule,
    generateRandomChallengeStage: generateRandomChallengeStage,
    generateRandomChallengeStageLLM: generateRandomChallengeStageLLM
  };
  // 页面加载即升级命名缓存版本，清理历史错名缓存（如把三嗪脒类误存为三聚氰胺）
  try { loadIupacCache(); } catch (_) { }
  if (window.ChemCore && typeof window.ChemCore.init === "function") {
    window.ChemCore.init().then(function () {
      window.dispatchEvent(new CustomEvent("chemgame:updated"));
    }).catch(function (err) {
      console.warn("[ChemGame] OpenChemLib 初始化失败，继续使用纯 JS 回退：", err && err.message);
    });
  }
  window.addEventListener("chemcore:ready", function () {
    window.dispatchEvent(new CustomEvent("chemgame:updated"));
  });
}());