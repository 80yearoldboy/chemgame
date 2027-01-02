/* chem-core.js — OpenChemLib 结构引擎与确定性化学分析 */
(function () {
  "use strict";

  /* ===== unload 权限策略兼容垫片（Chrome 115+ / 内嵌 iframe 预览） =====
     在 Permissions-Policy 禁止 unload 的文档中注册 unload 监听会触发：
       [Violation] Permissions policy violation: unload is not allowed in this document.
     此处把本垫片之后注册的 window/document unload 监听重定向到 pagehide，
     并同步处理 removeEventListener 与 onunload 属性赋值，保留原有清理逻辑。
     注意：若违规来自更早加载的脚本（如 openchemlib_full.js）或宿主框架本身，
     需要把本垫片前置到 HTML 的第一个 <script>，或直接移除/替换该脚本中的 unload 监听。 */
  (function () {
    if (typeof window === "undefined") return;
    const EventTargetCtor = window.EventTarget ||
      (typeof EventTarget !== "undefined" ? EventTarget : null);
    if (!EventTargetCtor || !EventTargetCtor.prototype ||
        typeof EventTargetCtor.prototype.addEventListener !== "function") return;
    const nativeAdd = EventTargetCtor.prototype.addEventListener;
    const nativeRemove = EventTargetCtor.prototype.removeEventListener;
    const redirectMap = new WeakMap();

    function mapFor(target) {
      let m = redirectMap.get(target);
      if (!m) { m = new Map(); redirectMap.set(target, m); }
      return m;
    }

    EventTarget.prototype.addEventListener = function (type, listener, options) {
      if (type === "unload" && (this === window || this === document) && typeof listener === "function") {
        const m = mapFor(this);
        let entry = m.get(listener);
        if (!entry) {
          entry = {
            handler: function (event) { return listener.call(this, event); },
            options: options
          };
          m.set(listener, entry);
        }
        return nativeAdd.call(this, "pagehide", entry.handler, options);
      }
      return nativeAdd.apply(this, arguments);
    };

    EventTarget.prototype.removeEventListener = function (type, listener, options) {
      if (type === "unload" && (this === window || this === document) && typeof listener === "function") {
        const m = redirectMap.get(this);
        const entry = m && m.get(listener);
        if (entry) {
          m.delete(listener);
          return nativeRemove.call(this, "pagehide", entry.handler, options);
        }
      }
      return nativeRemove.apply(this, arguments);
    };

    let onUnloadHandler = null;
    try {
      Object.defineProperty(window, "onunload", {
        configurable: true,
        enumerable: true,
        get: function () { return onUnloadHandler; },
        set: function (fn) {
          if (onUnloadHandler) nativeRemove.call(window, "pagehide", onUnloadHandler);
          onUnloadHandler = typeof fn === "function" ? fn : null;
          if (onUnloadHandler) nativeAdd.call(window, "pagehide", onUnloadHandler);
        }
      });
    } catch (_) { /* 宿主禁止重定义 window 属性时忽略 */ }
  })();

  let OpenChemLib = null;
  let openChemReady = false;
  let openChemPromise = null;

  const ELEMENT_WEIGHTS = {
    H: 1.008, C: 12.011, N: 14.007, O: 15.999, F: 18.998,
    Na: 22.990, Mg: 24.305, Al: 26.982, Si: 28.085, P: 30.974,
    S: 32.06, Cl: 35.45, K: 39.098, Ca: 40.078, Fe: 55.845,
    Cu: 63.546, Zn: 65.38, Br: 79.904, Ag: 107.868, I: 126.904, Ba: 137.327
  };

  // 常见分子的本地精确中文系统名（零延迟、免翻译）
  const EXACT_NAMES = {
    "C": "甲烷",
    "CC": "乙烷",
    "CCC": "丙烷",
    "CCCC": "丁烷",
    "CC(C)C": "2-甲基丙烷",
    "CC(C)(C)C": "2,2-二甲基丙烷",
    "CCCCC": "戊烷",
    "CCCCCC": "己烷",
    "C=C": "乙烯",
    "CC=C": "丙烯",
    "C#C": "乙炔",
    "CC#C": "丙炔",
    "C=CC#C": "丁-1-烯-3-炔",
    "C#CC=C": "丁-1-烯-3-炔",
    "CO": "甲醇",
    "CCO": "乙醇",
    "COC": "二甲醚",
    "CCCO": "丙-1-醇",
    "CC(C)O": "丙-2-醇",
    "CCCCO": "丁-1-醇",
    "CC(C)CO": "2-甲基丙-1-醇",
    "CCC(C)O": "丁-2-醇",
    "CC(C)(C)O": "2-甲基丙-2-醇",
    "CCOCC": "乙氧基乙烷",
    "CCCOC": "1-甲氧基丙烷",
    "CC(C)OC": "2-甲氧基丙烷",
    "C=O": "甲醛",
    "CC=O": "乙醛",
    "CC(=O)C": "丙酮",
    "CC(C)=O": "丙酮",
    "CC(=O)O": "乙酸",
    "CCC(=O)O": "丙酸",
    "CCCC(=O)O": "丁酸",
    "CN": "甲胺",
    "CCN": "乙胺",
    "CNC": "二甲胺",
    "CN(C)C": "三甲胺",
    "c1ccccc1": "苯",
    "Cc1ccccc1": "甲苯",
    "Nc1ccccc1": "苯胺",
    "Oc1ccccc1": "苯酚",
    "O=C(O)c1ccccc1": "苯甲酸",
    "c1ccncc1": "吡啶",
    "c1ncncn1": "1,3,5-三嗪",
    "Nc1nc(N)nc(N)n1": "1,3,5-三嗪-2,4,6-三胺",
    "c1ccc2ccccc2c1": "萘",
    "c1ccc2ncccc2c1": "喹啉",
    "c1ccc2cnccc2c1": "异喹啉",
    "N#CC(C#N)C#N": "三氰基甲烷",
    "N#CN(C#N)C#N": "三氰基胺",
    // 腈类精确映射：避免 AI 把 CC#N（乙腈）误判为氰基乙炔（C3HN）
    "CC#N": "乙腈",
    "CCC#N": "丙腈",
    "CCCC#N": "丁腈",
    "CCCCC#N": "戊腈",
    "CC(C)C#N": "2-甲基丙腈",
    "N#CC#C": "氰基乙炔",
    "C#CC#N": "氰基乙炔",
    "c1ccccc1C#N": "苯甲腈",
    "N#Cc1ccccc1": "苯甲腈",
    // 单环环烷烃精确映射：避免环烷烃被回退命名成链状烷烃
    "C1CC1": "环丙烷",
    "C1CCC1": "环丁烷",
    "C1CCCC1": "环戊烷",
    "C1CCCCC1": "环己烷",
    "C1CCCCCC1": "环庚烷",
    "C1CCCCCCC1": "环辛烷",
    "C1CCCCCCCC1": "环壬烷",
    "C1CCCCCCCCC1": "环癸烷",
    // 苯环单取代衍生物：避免含芳环结构被链状官能团规则按总碳数误命名
    "NCc1ccccc1": "苯甲胺",
    "c1ccccc1CN": "苯甲胺",
    "OCc1ccccc1": "苯甲醇",
    "c1ccccc1CO": "苯甲醇",
    "O=Cc1ccccc1": "苯甲醛",
    "c1ccccc1C=O": "苯甲醛",
    "CC(=O)c1ccccc1": "苯乙酮",
    "C=Cc1ccccc1": "苯乙烯",
    "CCc1ccccc1": "乙苯",
    "Clc1ccccc1": "氯苯",
    "Brc1ccccc1": "溴苯",
    "Fc1ccccc1": "氟苯",
    "Ic1ccccc1": "碘苯",
    "O=[N+]([O-])c1ccccc1": "硝基苯",
    // 烷基取代环烷烃：与同分子式的"环X烷"区分（如甲基环戊烷 C6H12 ≠ 环己烷）
    "CC1CC1": "甲基环丙烷",
    "CC1CCC1": "甲基环丁烷",
    "CC1CCCC1": "甲基环戊烷",
    "CC1CCCCC1": "甲基环己烷",
    "CC1CCCCCC1": "甲基环庚烷",
    "CCC1CC1": "乙基环丙烷",
    "CCC1CCC1": "乙基环丁烷",
    "CCC1CCCC1": "乙基环戊烷",
    "CCC1CCCCC1": "乙基环己烷",
    // 胍基三聚氰胺（C4H8N8，1,3,5-三嗪芳香杂环，非饱和氮杂环己烷）
    "NC(=N)Nc1nc(N)nc(N)n1": "2-(4,6-二氨基-1,3,5-三嗪-2-基)胍",
    "N=C(N)Nc1nc(N)nc(N)n1": "2-(4,6-二氨基-1,3,5-三嗪-2-基)胍",
    "NC(N)=Nc1nc(N)nc(N)n1": "2-(4,6-二氨基-1,3,5-三嗪-2-基)胍",
    "NC(=N)NC1=NC(N)=NC(N)=N1": "2-(4,6-二氨基-1,3,5-三嗪-2-基)胍",
    "N=C(N)NC1=NC(N)=NC(N)=N1": "2-(4,6-二氨基-1,3,5-三嗪-2-基)胍",
    // 三嗪二氨基脒类：三嗪环上除两个氨基外还有脒基取代（-NH-C(=NH)-R），
    // 不能因为含三嗪环+氨基就笼统命名为 1,3,5-三嗪-2,4,6-三胺（三聚氰胺）。
    "CC(Nc1nc(N)nc(N)n1)=N": "N-(4,6-二氨基-1,3,5-三嗪-2-基)乙脒",
    "CC(=N)Nc1nc(N)nc(N)n1": "N-(4,6-二氨基-1,3,5-三嗪-2-基)乙脒",
    "CC(N)=Nc1nc(N)nc(N)n1": "N-(4,6-二氨基-1,3,5-三嗪-2-基)乙脒",
    "N=C(C)Nc1nc(N)nc(N)n1": "N-(4,6-二氨基-1,3,5-三嗪-2-基)乙脒",
    "CC(=N)NC1=NC(N)=NC(N)=N1": "N-(4,6-二氨基-1,3,5-三嗪-2-基)乙脒",
    "CC(N)=NC1=NC(N)=NC(N)=N1": "N-(4,6-二氨基-1,3,5-三嗪-2-基)乙脒",
    "N=CNc1nc(N)nc(N)n1": "N-(4,6-二氨基-1,3,5-三嗪-2-基)甲脒",
    "NC=Nc1nc(N)nc(N)n1": "N-(4,6-二氨基-1,3,5-三嗪-2-基)甲脒",
    "N=CNC1=NC(N)=NC(N)=N1": "N-(4,6-二氨基-1,3,5-三嗪-2-基)甲脒",
    "CCC(Nc1nc(N)nc(N)n1)=N": "N-(4,6-二氨基-1,3,5-三嗪-2-基)丙脒",
    "CCC(=N)Nc1nc(N)nc(N)n1": "N-(4,6-二氨基-1,3,5-三嗪-2-基)丙脒",
    "CCC(N)=Nc1nc(N)nc(N)n1": "N-(4,6-二氨基-1,3,5-三嗪-2-基)丙脒",
    // 三嗪二氨基脲类：三嗪环 + 两个氨基 + 脲基（-NH-C(=O)-NH2，含 O）。
    // PubChem 收录为 (4,6-diamino-1,3,5-triazin-2-yl)urea，中文名必须保留"脲"以体现 O。
    "NC(=O)Nc1nc(N)nc(N)n1": "(4,6-二氨基-1,3,5-三嗪-2-基)脲",
    "NC(Nc1nc(N)nc(N)n1)=O": "(4,6-二氨基-1,3,5-三嗪-2-基)脲",
    "NC(=O)NC1=NC(N)=NC(N)=N1": "(4,6-二氨基-1,3,5-三嗪-2-基)脲",
    // 酰胺类：OCL 识别为"酰胺基"，曾因缺少分支被链状末尾回退误命名为"乙烷/甲烷"
    "NC=O": "甲酰胺",
    "CC(N)=O": "乙酰胺",
    "CCC(N)=O": "丙酰胺",
    "CCCC(N)=O": "丁酰胺",
    "CNC=O": "N-甲基甲酰胺",
    "CN(C)C=O": "N,N-二甲基甲酰胺",
    "CC(=O)NC": "N-甲基乙酰胺",
    "O=C(N)c1ccccc1": "苯甲酰胺",
    "NC(=O)N": "尿素",
    // 酯类
    "COC=O": "甲酸甲酯",
    "COC(=O)C": "乙酸甲酯",
    "CC(=O)OCC": "乙酸乙酯",
    "COC(=O)CC": "丙酸甲酯",
    "CCOC(=O)CC": "丙酸乙酯",
    "O=C(OCC)c1ccccc1": "苯甲酸乙酯",
    // 卤代烃
    "CCl": "氯甲烷",
    "CCCl": "氯乙烷",
    "ClCCl": "二氯甲烷",
    "ClCCCl": "1,2-二氯乙烷",
    "ClC(Cl)Cl": "三氯甲烷",
    "ClC(Cl)(Cl)Cl": "四氯化碳",
    "CBr": "溴甲烷",
    "CCBr": "溴乙烷",
    "CF": "氟甲烷",
    "CCF": "氟乙烷",
    "CI": "碘甲烷",
    "CCI": "碘乙烷",
    "ClC=C": "氯乙烯",
    // 硝基 / 磺酸 / 肼
    "C[N+](=O)[O-]": "硝基甲烷",
    "CC[N+](=O)[O-]": "硝基乙烷",
    "CS(=O)(=O)O": "甲磺酸",
    "CCS(=O)(=O)O": "乙磺酸",
    "NN": "肼"
  };

  const EXACT_CONDENSED = {
    "C": "CH4",
    "CC": "CH3CH3",
    "CCC": "CH3CH2CH3",
    "CCCC": "CH3CH2CH2CH3",
    "CC(C)C": "CH3CH(CH3)CH3",
    "CC(C)(C)C": "C(CH3)4",
    "CCCCC": "CH3CH2CH2CH2CH3",
    "CCCCCC": "CH3CH2CH2CH2CH2CH3",
    "C=C": "CH2=CH2",
    "CC=C": "CH3CH=CH2",
    "C#C": "CH≡CH",
    "CC#C": "CH3C≡CH",
    "C=CC#C": "CH2=CHC≡CH",
    "C#CC=C": "CH2=CHC≡CH",
    "CO": "CH3OH",
    "CCO": "CH3CH2OH",
    "COC": "CH3OCH3",
    "CCCO": "CH3CH2CH2OH",
    "CC(C)O": "CH3CH(OH)CH3",
    "CCCCO": "CH3CH2CH2CH2OH",
    "CC(C)CO": "(CH3)2CHCH2OH",
    "CCC(C)O": "CH3CH2CH(OH)CH3",
    "CC(C)(C)O": "(CH3)3COH",
    "CCOCC": "CH3CH2OCH2CH3",
    "CCCOC": "CH3OCH2CH2CH3",
    "CC(C)OC": "CH3OCH(CH3)2",
    "C=O": "HCHO",
    "CC=O": "CH3CHO",
    "CC(=O)C": "CH3COCH3",
    "CC(C)=O": "CH3COCH3",
    "CC(=O)O": "CH3COOH",
    "CCC(=O)O": "CH3CH2COOH",
    "CCCC(=O)O": "CH3CH2CH2COOH",
    "CN": "CH3NH2",
    "CCN": "CH3CH2NH2",
    "CNC": "CH3NHCH3",
    "CN(C)C": "N(CH3)3",
    "c1ccccc1": "C6H6",
    "Cc1ccccc1": "C6H5CH3",
    "Nc1ccccc1": "C6H5NH2",
    "Oc1ccccc1": "C6H5OH",
    "O=C(O)c1ccccc1": "C6H5COOH",
    "c1ccncc1": "C5H5N",
    "c1ncncn1": "C3H3N3",
    "Nc1nc(N)nc(N)n1": "C3N3(NH2)3",
    "c1ccc2ccccc2c1": "C10H8",
    "c1ccc2ncccc2c1": "C9H7N",
    "c1ccc2cnccc2c1": "C9H7N",
    "N#CC(C#N)C#N": "HC(CN)3",
    "N#CN(C#N)C#N": "N(CN)3",
    "CC#N": "CH3CN",
    "CCC#N": "CH3CH2CN",
    "CCCC#N": "CH3CH2CH2CN",
    "CCCCC#N": "CH3CH2CH2CH2CN",
    "CC(C)C#N": "(CH3)2CHCN",
    "N#CC#C": "HC≡CCN",
    "C#CC#N": "HC≡CCN",
    "c1ccccc1C#N": "C6H5CN",
    "N#Cc1ccccc1": "C6H5CN",
    "C1CC1": "(CH2)3",
    "C1CCC1": "(CH2)4",
    "C1CCCC1": "(CH2)5",
    "C1CCCCC1": "(CH2)6",
    "C1CCCCCC1": "(CH2)7",
    "C1CCCCCCC1": "(CH2)8",
    "C1CCCCCCCC1": "(CH2)9",
    "C1CCCCCCCCC1": "(CH2)10",
    "NCc1ccccc1": "C6H5CH2NH2",
    "c1ccccc1CN": "C6H5CH2NH2",
    "OCc1ccccc1": "C6H5CH2OH",
    "c1ccccc1CO": "C6H5CH2OH",
    "O=Cc1ccccc1": "C6H5CHO",
    "c1ccccc1C=O": "C6H5CHO",
    "CC(=O)c1ccccc1": "C6H5COCH3",
    "C=Cc1ccccc1": "C6H5CH=CH2",
    "CCc1ccccc1": "C6H5CH2CH3",
    "CC1CC1": "CH3C3H5",
    "CC1CCC1": "CH3C4H7",
    "CC1CCCC1": "CH3C5H9",
    "CC1CCCCC1": "CH3C6H11",
    "CC1CCCCCC1": "CH3C7H13",
    "CCC1CC1": "C2H5C3H5",
    "CCC1CCC1": "C2H5C4H7",
    "CCC1CCCC1": "C2H5C5H9",
    "CCC1CCCCC1": "C2H5C6H11",
    "NC(=N)Nc1nc(N)nc(N)n1": "C3N3(NH2)2NHC(=NH)NH2",
    "N=C(N)Nc1nc(N)nc(N)n1": "C3N3(NH2)2NHC(=NH)NH2",
    "NC(N)=Nc1nc(N)nc(N)n1": "C3N3(NH2)2NHC(=NH)NH2",
    "NC(=N)NC1=NC(N)=NC(N)=N1": "C3N3(NH2)2NHC(=NH)NH2",
    "N=C(N)NC1=NC(N)=NC(N)=N1": "C3N3(NH2)2NHC(=NH)NH2",
    "CC(Nc1nc(N)nc(N)n1)=N": "C3N3(NH2)2NHC(=NH)CH3",
    "CC(=N)Nc1nc(N)nc(N)n1": "C3N3(NH2)2NHC(=NH)CH3",
    "CC(N)=Nc1nc(N)nc(N)n1": "C3N3(NH2)2NHC(=NH)CH3",
    "N=C(C)Nc1nc(N)nc(N)n1": "C3N3(NH2)2NHC(=NH)CH3",
    "CC(=N)NC1=NC(N)=NC(N)=N1": "C3N3(NH2)2NHC(=NH)CH3",
    "CC(N)=NC1=NC(N)=NC(N)=N1": "C3N3(NH2)2NHC(=NH)CH3",
    "N=CNc1nc(N)nc(N)n1": "C3N3(NH2)2NHC=NH",
    "NC=Nc1nc(N)nc(N)n1": "C3N3(NH2)2NHC=NH",
    "N=CNC1=NC(N)=NC(N)=N1": "C3N3(NH2)2NHC=NH",
    "CCC(Nc1nc(N)nc(N)n1)=N": "C3N3(NH2)2NHC(=NH)CH2CH3",
    "CCC(=N)Nc1nc(N)nc(N)n1": "C3N3(NH2)2NHC(=NH)CH2CH3",
    "CCC(N)=Nc1nc(N)nc(N)n1": "C3N3(NH2)2NHC(=NH)CH2CH3",
    "NC(=O)Nc1nc(N)nc(N)n1": "C3N3(NH2)2NHC(=O)NH2",
    "NC(Nc1nc(N)nc(N)n1)=O": "C3N3(NH2)2NHC(=O)NH2",
    "NC(=O)NC1=NC(N)=NC(N)=N1": "C3N3(NH2)2NHC(=O)NH2",
    "NC=O": "HCONH2",
    "CC(N)=O": "CH3CONH2",
    "CCC(N)=O": "CH3CH2CONH2",
    "CCCC(N)=O": "CH3CH2CH2CONH2",
    "CNC=O": "HCONHCH3",
    "CN(C)C=O": "HCON(CH3)2",
    "CC(=O)NC": "CH3CONHCH3",
    "O=C(N)c1ccccc1": "C6H5CONH2",
    "NC(=O)N": "NH2CONH2",
    "COC=O": "HCOOCH3",
    "COC(=O)C": "CH3COOCH3",
    "CC(=O)OCC": "CH3COOCH2CH3",
    "COC(=O)CC": "CH3CH2COOCH3",
    "CCOC(=O)CC": "CH3CH2COOCH2CH3",
    "O=C(OCC)c1ccccc1": "C6H5COOCH2CH3",
    "CCl": "CH3Cl",
    "CCCl": "CH3CH2Cl",
    "ClCCl": "CH2Cl2",
    "ClCCCl": "ClCH2CH2Cl",
    "ClC(Cl)Cl": "CHCl3",
    "ClC(Cl)(Cl)Cl": "CCl4",
    "CBr": "CH3Br",
    "CCBr": "CH3CH2Br",
    "CF": "CH3F",
    "CCF": "CH3CH2F",
    "CI": "CH3I",
    "CCI": "CH3CH2I",
    "ClC=C": "CH2=CHCl",
    "C[N+](=O)[O-]": "CH3NO2",
    "CC[N+](=O)[O-]": "CH3CH2NO2",
    "CS(=O)(=O)O": "CH3SO3H",
    "CCS(=O)(=O)O": "CH3CH2SO3H",
    "NN": "NH2NH2"
  };

  /* 英文 IUPAC 名称（确定性骨架 + 常见化合物） */
  const EXACT_IUPAC = {
    "C": "methane",
    "CC": "ethane",
    "CCC": "propane",
    "CCCC": "butane",
    "CC(C)C": "2-methylpropane",
    "CC(C)(C)C": "2,2-dimethylpropane",
    "CCCCC": "pentane",
    "CCCCCC": "hexane",
    "C=C": "ethene",
    "CC=C": "propene",
    "C#C": "ethyne",
    "CC#C": "propyne",
    "C=CC#C": "but-1-en-3-yne",
    "C#CC=C": "but-1-en-3-yne",
    "CO": "methanol",
    "CCO": "ethanol",
    "COC": "methoxymethane",
    "CCCO": "propan-1-ol",
    "CC(C)O": "propan-2-ol",
    "CCCCO": "butan-1-ol",
    "CC(C)CO": "2-methylpropan-1-ol",
    "CCC(C)O": "butan-2-ol",
    "CC(C)(C)O": "2-methylpropan-2-ol",
    "CCOCC": "ethoxyethane",
    "CCCOC": "1-methoxypropane",
    "CC(C)OC": "2-methoxypropane",
    "C=O": "methanal",
    "CC=O": "ethanal",
    "CC(=O)C": "propan-2-one",
    "CC(C)=O": "propan-2-one",
    "CC(=O)O": "acetic acid",
    "CCC(=O)O": "propanoic acid",
    "CCCC(=O)O": "butanoic acid",
    "CN": "methanamine",
    "CCN": "ethanamine",
    "CNC": "N-methylmethanamine",
    "CN(C)C": "N,N-dimethylmethanamine",
    "c1ccccc1": "benzene",
    "Cc1ccccc1": "methylbenzene",
    "Nc1ccccc1": "aniline",
    "Oc1ccccc1": "phenol",
    "O=C(O)c1ccccc1": "benzoic acid",
    "c1ccncc1": "pyridine",
    "c1ncncn1": "1,3,5-triazine",
    "Nc1nc(N)nc(N)n1": "1,3,5-triazine-2,4,6-triamine",
    "c1ccc2ccccc2c1": "naphthalene",
    "c1ccc2ncccc2c1": "quinoline",
    "c1ccc2cnccc2c1": "isoquinoline",
    "CC#N": "ethanenitrile",
    "CCC#N": "propanenitrile",
    "CCCC#N": "butanenitrile",
    "CCCCC#N": "pentanenitrile",
    "CC(C)C#N": "2-methylpropanenitrile",
    "N#CC#C": "prop-2-ynenitrile",
    "C#CC#N": "prop-2-ynenitrile",
    "c1ccccc1C#N": "benzonitrile",
    "N#Cc1ccccc1": "benzonitrile",
    "N#CC(C#N)C#N": "tricyanomethane",
    "N#CN(C#N)C#N": "tricyanoamine",
    "C1CC1": "cyclopropane",
    "C1CCC1": "cyclobutane",
    "C1CCCC1": "cyclopentane",
    "C1CCCCC1": "cyclohexane",
    "C1CCCCCC1": "cycloheptane",
    "C1CCCCCCC1": "cyclooctane",
    "C1CCCCCCCC1": "cyclononane",
    "C1CCCCCCCCC1": "cyclodecane",
    "NCc1ccccc1": "phenylmethanamine",
    "c1ccccc1CN": "phenylmethanamine",
    "OCc1ccccc1": "phenylmethanol",
    "c1ccccc1CO": "phenylmethanol",
    "O=Cc1ccccc1": "benzaldehyde",
    "c1ccccc1C=O": "benzaldehyde",
    "CC(=O)c1ccccc1": "1-phenylethan-1-one",
    "C=Cc1ccccc1": "ethenylbenzene",
    "CCc1ccccc1": "ethylbenzene",
    "Clc1ccccc1": "chlorobenzene",
    "Brc1ccccc1": "bromobenzene",
    "Fc1ccccc1": "fluorobenzene",
    "Ic1ccccc1": "iodobenzene",
    "O=[N+]([O-])c1ccccc1": "nitrobenzene",
    "CC1CC1": "methylcyclopropane",
    "CC1CCC1": "methylcyclobutane",
    "CC1CCCC1": "methylcyclopentane",
    "CC1CCCCC1": "methylcyclohexane",
    "CC1CCCCCC1": "methylcycloheptane",
    "CCC1CC1": "ethylcyclopropane",
    "CCC1CCC1": "ethylcyclobutane",
    "CCC1CCCC1": "ethylcyclopentane",
    "CCC1CCCCC1": "ethylcyclohexane",
    "NC(=N)Nc1nc(N)nc(N)n1": "2-(4,6-diamino-1,3,5-triazin-2-yl)guanidine",
    "N=C(N)Nc1nc(N)nc(N)n1": "2-(4,6-diamino-1,3,5-triazin-2-yl)guanidine",
    "NC(N)=Nc1nc(N)nc(N)n1": "2-(4,6-diamino-1,3,5-triazin-2-yl)guanidine",
    "NC(=N)NC1=NC(N)=NC(N)=N1": "2-(4,6-diamino-1,3,5-triazin-2-yl)guanidine",
    "N=C(N)NC1=NC(N)=NC(N)=N1": "2-(4,6-diamino-1,3,5-triazin-2-yl)guanidine",
    "CC(Nc1nc(N)nc(N)n1)=N": "N-(4,6-diamino-1,3,5-triazin-2-yl)acetimidamide",
    "CC(=N)Nc1nc(N)nc(N)n1": "N-(4,6-diamino-1,3,5-triazin-2-yl)acetimidamide",
    "CC(N)=Nc1nc(N)nc(N)n1": "N-(4,6-diamino-1,3,5-triazin-2-yl)acetimidamide",
    "N=C(C)Nc1nc(N)nc(N)n1": "N-(4,6-diamino-1,3,5-triazin-2-yl)acetimidamide",
    "CC(=N)NC1=NC(N)=NC(N)=N1": "N-(4,6-diamino-1,3,5-triazin-2-yl)acetimidamide",
    "CC(N)=NC1=NC(N)=NC(N)=N1": "N-(4,6-diamino-1,3,5-triazin-2-yl)acetimidamide",
    "N=CNc1nc(N)nc(N)n1": "N-(4,6-diamino-1,3,5-triazin-2-yl)formimidamide",
    "NC=Nc1nc(N)nc(N)n1": "N-(4,6-diamino-1,3,5-triazin-2-yl)formimidamide",
    "N=CNC1=NC(N)=NC(N)=N1": "N-(4,6-diamino-1,3,5-triazin-2-yl)formimidamide",
    "CCC(Nc1nc(N)nc(N)n1)=N": "N-(4,6-diamino-1,3,5-triazin-2-yl)propanimidamide",
    "CCC(=N)Nc1nc(N)nc(N)n1": "N-(4,6-diamino-1,3,5-triazin-2-yl)propanimidamide",
    "CCC(N)=Nc1nc(N)nc(N)n1": "N-(4,6-diamino-1,3,5-triazin-2-yl)propanimidamide",
    "NC(=O)Nc1nc(N)nc(N)n1": "(4,6-diamino-1,3,5-triazin-2-yl)urea",
    "NC(Nc1nc(N)nc(N)n1)=O": "(4,6-diamino-1,3,5-triazin-2-yl)urea",
    "NC(=O)NC1=NC(N)=NC(N)=N1": "(4,6-diamino-1,3,5-triazin-2-yl)urea",
    "NC=O": "formamide",
    "CC(N)=O": "acetamide",
    "CCC(N)=O": "propanamide",
    "CCCC(N)=O": "butanamide",
    "CNC=O": "N-methylformamide",
    "CN(C)C=O": "N,N-dimethylformamide",
    "CC(=O)NC": "N-methylacetamide",
    "O=C(N)c1ccccc1": "benzamide",
    "NC(=O)N": "urea",
    "COC=O": "methyl formate",
    "COC(=O)C": "methyl acetate",
    "CC(=O)OCC": "ethyl acetate",
    "COC(=O)CC": "methyl propanoate",
    "CCOC(=O)CC": "ethyl propanoate",
    "O=C(OCC)c1ccccc1": "ethyl benzoate",
    "CCl": "chloromethane",
    "CCCl": "chloroethane",
    "ClCCl": "dichloromethane",
    "ClCCCl": "1,2-dichloroethane",
    "ClC(Cl)Cl": "trichloromethane",
    "ClC(Cl)(Cl)Cl": "tetrachloromethane",
    "CBr": "bromomethane",
    "CCBr": "bromoethane",
    "CF": "fluoromethane",
    "CCF": "fluoroethane",
    "CI": "iodomethane",
    "CCI": "iodoethane",
    "ClC=C": "chloroethene",
    "C[N+](=O)[O-]": "nitromethane",
    "CC[N+](=O)[O-]": "nitroethane",
    "CS(=O)(=O)O": "methanesulfonic acid",
    "CCS(=O)(=O)O": "ethanesulfonic acid",
    "NN": "hydrazine"
  };

  function safeDelete(obj) {
    if (obj && typeof obj.delete === "function") {
      try { obj.delete(); } catch (_) { }
    }
  }
  function round2(x) {
    return Math.round((Number(x) + Number.EPSILON) * 100) / 100;
  }

  /* ================= 公式 / 质量本地计算 ================= */
  function formulaCounts(formula) {
    const counts = {};
    const re = /([A-Z][a-z]?)(\d*)/g;
    let m;
    while ((m = re.exec(String(formula || "")))) {
      counts[m[1]] = (counts[m[1]] || 0) + (m[2] ? Number(m[2]) : 1);
    }
    return counts;
  }

  /* 中文系统名 ↔ OCL 分子式 的通用兼容性校验。
     用于阻断"结构是乙酰胺 C2H5NO，却按碳数回退成乙烷 C2H6"这类骨架构架错名。 */
  function validateChineseNameFormula(name, formula) {
    const text = String(name || "").replace(/\s+/g, "");
    const el = formulaCounts(formula);
    if (!text || !el.C) return { valid: true, error: "" };
    const hetero = Object.keys(el).filter(function (k) { return k !== "C" && k !== "H"; });
    const c = el.C || 0, h = el.H || 0;
    const has = function (re) { return re.test(text); };
    const pureHydrocarbonName = !has(/醇|酚|醚|醛|酮|酸|酯|酰胺|胺|腈|氰|硝基|磺酸|巯|卤|氟|氯|溴|碘|脲|尿素|肼|胍|苯|吡|嘧|嗪|啶|唑|吩|萘|喹|吲|氧|氮|呋|喃|噻|氨基|酰氯|过氧/);
    // "脲"（-NH-C(=O)-NH2）含氧；硫脲/硒脲例外（分别以 S/Se 替代羰基 O）
    const ureaNeedsO = has(/脲/) && !has(/硫脲|硒脲/);

    // 纯烃名（X烷 / X烯 / X炔 / 环X烷 ...）绝不允许带 O/N/S/卤素等杂原子
    if (pureHydrocarbonName && hetero.length > 0) {
      return { valid: false, error: "纯烃名称「" + name + "」与含杂原子的分子式 " + formula + " 不符" };
    }
    // 含氧名称不得出现在无氧分子式上，含氮名称不得出现在无氮分子式上
    if ((has(/醇|酚|醚|醛|酮|酸|酯|酰胺|硝基|磺酸|氧|酰氯|过氧/) || ureaNeedsO) && !el.O) {
      return { valid: false, error: "名称「" + name + "」含氧官能团，但分子式 " + formula + " 无 O" };
    }
    if (has(/胺|酰胺|腈|氰|硝基|脲|肼|胍|氨基|氨|氮|吡|嘧|嗪|啶|唑|吲|喹/) && !el.N) {
      return { valid: false, error: "名称「" + name + "」含氮，但分子式 " + formula + " 无 N" };
    }
    if (has(/磺酸|巯|硫|噻/) && !el.S) {
      return { valid: false, error: "名称「" + name + "」含硫，但分子式 " + formula + " 无 S" };
    }
    if (has(/氟/) && !el.F) return { valid: false, error: "名称含氟但分子式无 F" };
    if (has(/氯/) && !el.Cl) return { valid: false, error: "名称含氯但分子式无 Cl" };
    if (has(/溴/) && !el.Br) return { valid: false, error: "名称含溴但分子式无 Br" };
    if (has(/碘/) && !el.I) return { valid: false, error: "名称含碘但分子式无 I" };

    // 分子式中的每一种杂原子都必须能在名称中找到对应元素表述，
    // 例如"乙醇"不能对应 C2H5NO（含未体现的 N）
    const claimed = {};
    if (has(/醇|酚|醚|醛|酮|酸|酯|酰胺|羟基|环氧|呋|吡喃|尿素|磺酸|硝基|氧|酰氯|过氧/) || ureaNeedsO) claimed.O = true;
    if (has(/胺|酰胺|腈|氰|硝基|脲|尿素|肼|胍|吡|嘧|嗪|啶|唑|吲|喹|氨基|氨|氮/)) claimed.N = true;
    if (has(/磺酸|巯|硫|噻/)) claimed.S = true;
    if (has(/氟/)) claimed.F = true;
    if (has(/氯/)) claimed.Cl = true;
    if (has(/溴/)) claimed.Br = true;
    if (has(/碘/)) claimed.I = true;
    for (let k = 0; k < hetero.length; k++) {
      if (!claimed[hetero[k]]) {
        return { valid: false, error: "名称「" + name + "」未体现分子式 " + formula + " 中的 " + hetero[k] + " 元素" };
      }
    }

    // 1,3,5-三嗪-2,4,6-三胺（三聚氰胺）只对应 C3H6N6；
    // "三氨基"是同义写法，也必须拦截。其他三嗪衍生物（如 C4H8N8 胍基三嗪、
    // C5H9N7 乙脒基三嗪）必须写出额外取代基，不能笼统套用三聚氰胺名称。
    if (has(/三嗪/) && has(/三(?:胺|氨基)/)) {
      const isMelamine = c === 3 && (el.N || 0) === 6 && h === 6;
      if (!isMelamine) {
        return { valid: false, error: "名称「" + name + "」是 1,3,5-三嗪-2,4,6-三胺（三聚氰胺，C3H6N6）的写法，与分子式 " + formula + " 不符；三嗪环上存在其他取代基时必须写出取代基名称（如胍/脒/脲）" };
      }
    }
    // 三嗪衍生物的取代基必须与分子式对应，防止旧缓存或 LLM 把胍/脒/脲基漏掉
    if (has(/三嗪/)) {
      if (c === 4 && (el.N || 0) === 8 && h === 8 && !has(/胍/)) {
        return { valid: false, error: "C4H8N8 为 2-(4,6-二氨基-1,3,5-三嗪-2-基)胍，名称必须体现胍基" };
      }
      if (c === 4 && (el.N || 0) === 7 && (el.O || 0) === 1 && h === 7 && !has(/脲/)) {
        return { valid: false, error: "C4H7N7O 为 (4,6-二氨基-1,3,5-三嗪-2-基)脲，名称必须体现脲基" };
      }
      if (c === 4 && (el.N || 0) === 7 && !el.O && h === 7 && !has(/脒/)) {
        return { valid: false, error: "C4H7N7 为 N-(4,6-二氨基-1,3,5-三嗪-2-基)甲脒，名称必须体现脒基" };
      }
      if (c === 5 && (el.N || 0) === 7 && h === 9 && !has(/脒/)) {
        return { valid: false, error: "C5H9N7 为 N-(4,6-二氨基-1,3,5-三嗪-2-基)乙脒，名称必须体现脒基" };
      }
      if (c === 6 && (el.N || 0) === 7 && h === 11 && !has(/脒/)) {
        return { valid: false, error: "C6H11N7 为 N-(4,6-二氨基-1,3,5-三嗪-2-基)丙脒，名称必须体现脒基" };
      }
    }

    // 饱和链状烷烃：CnH2n+2
    if (!has(/环|苯|烯|炔|芳|亚甲基|次甲基|亚乙基/) && /烷$/.test(text) && pureHydrocarbonName && h !== 2 * c + 2) {
      return { valid: false, error: "链状烷烃「" + name + "」的分子式应为 C" + c + "H" + (2 * c + 2) + "，实际为 " + formula };
    }
    return { valid: true, error: "" };
  }

  function calcMassFromFormula(formula) {
    if (!formula) return 0;
    const re = /([A-Z][a-z]?)(\d*)/g;
    let m, mass = 0, ok = false;
    while ((m = re.exec(formula))) {
      ok = true;
      const sym = m[1], cnt = m[2] ? Number(m[2]) : 1;
      if (ELEMENT_WEIGHTS[sym] === undefined) return 0;
      mass += ELEMENT_WEIGHTS[sym] * cnt;
    }
    return ok ? round2(mass) : 0;
  }

  function formulaFromSmiles(smiles) {
    if (!smiles) return "";
    const s = String(smiles).trim();
    const atoms = [], edges = [];
    const stack = [], rings = new Map();
    let prev = -1, pendingOrder = 1, i = 0;

    function addAtom(symbol, aromatic, explicitH, charge, bracket) {
      const idx = atoms.length;
      const raw = String(symbol || "");
      const norm = raw.length > 1
        ? raw.charAt(0).toUpperCase() + raw.slice(1).toLowerCase()
        : raw.toUpperCase();
      atoms.push({
        symbol: norm,
        aromatic: !!aromatic,
        explicitH: explicitH || 0,
        charge: charge || 0,
        bracket: !!bracket
      });
      if (prev >= 0) edges.push({ from: prev, to: idx, order: pendingOrder });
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
      if (ch === "-" || ch === "/" || ch === "\\") { pendingOrder = 1; i++; continue; }
      if (ch === ":") { pendingOrder = 1.5; i++; continue; }

      if (ch === "%" && i + 2 < s.length) {
        const num = s.substr(i + 1, 2);
        i += 3;
        if (rings.has(num)) {
          const open = rings.get(num);
          rings.delete(num);
          edges.push({ from: open.node, to: prev, order: pendingOrder !== 1 ? pendingOrder : open.order });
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
          edges.push({ from: open.node, to: prev, order: pendingOrder !== 1 ? pendingOrder : open.order });
          pendingOrder = 1;
        } else {
          rings.set(num, { node: prev, order: pendingOrder });
          pendingOrder = 1;
        }
        continue;
      }

      if (ch === "[") {
        const end = s.indexOf("]", i);
        if (end < 0) break;
        const content = s.slice(i + 1, end);
        const m = content.match(/([A-Z][a-z]?|[cnops])/);
        if (m) {
          const raw = m[1];
          const aromatic = /^[a-z]$/.test(raw);
          const hMatch = content.match(/H(\d*)/);
          const explicitH = hMatch ? (hMatch[1] ? Number(hMatch[1]) : 1) : 0;
          const cMatch = content.match(/([+-])(\d*)/);
          let charge = 0;
          if (cMatch) {
            charge = cMatch[1] === "+" ? 1 : -1;
            if (cMatch[2]) charge *= Number(cMatch[2]);
          }
          addAtom(aromatic ? raw.toUpperCase() : raw, aromatic, explicitH, charge, true);
        }
        i = end + 1;
        continue;
      }

      const two = s.slice(i, i + 2);
      if (two === "Cl" || two === "Br") { addAtom(two, false, 0, 0, false); i += 2; continue; }
      if (/[A-Za-z]/.test(ch)) {
        const aromatic = /^[cnops]$/.test(ch);
        addAtom(ch.toUpperCase(), aromatic, 0, 0, false);
        i++;
        continue;
      }
      i++;
    }

    const n = atoms.length;
    const adj = Array.from({ length: n }, function () { return []; });
    edges.forEach(function (e) {
      if (e.from >= 0 && e.from < n && e.to >= 0 && e.to < n) {
        adj[e.from].push(e.order || 1);
        adj[e.to].push(e.order || 1);
      }
    });

    const counts = {};
    for (let idx = 0; idx < n; idx++) {
      const a = atoms[idx];
      counts[a.symbol] = (counts[a.symbol] || 0) + 1;
      let h = 0;
      if (a.bracket) {
        h = a.explicitH;
      } else if (!a.aromatic) {
        const valences = { C: [4], N: [3], O: [2], S: [2, 4, 6], P: [3, 5], F: [1], Cl: [1], Br: [1], I: [1] }[a.symbol];
        if (valences) {
          const used = adj[idx].reduce(function (sum, o) { return sum + o; }, 0);
          let target = valences.find(function (v) { return v >= used; }) || valences[valences.length - 1];
          if (a.symbol === "N" && a.charge > 0 && used <= 4) target = 4;
          if (a.symbol === "O" && a.charge < 0) target = 1;
          if (a.symbol === "O" && a.charge > 0) target = 3;
          h = Math.max(0, target - used);
        }
      } else {
        if (a.symbol === "C") {
          const sum = adj[idx].reduce(function (s, o) { return s + o; }, 0);
          if (Math.abs(sum - 3) < 0.01) h = 1;
          else if (sum < 3) h = 3 - sum;
        } else if (a.symbol === "N") {
          h = a.explicitH || 0;
        }
      }
      if (h > 0) counts.H = (counts.H || 0) + h;
    }

    const keys = Object.keys(counts).filter(function (k) { return counts[k] > 0; });
    keys.sort(function (a, b) {
      if (a === "C") return -1;
      if (b === "C") return 1;
      if (a === "H") return b === "C" ? 1 : -1;
      if (b === "H") return a === "C" ? -1 : 1;
      return a.localeCompare(b);
    });
    return keys.map(function (k) { return k + (counts[k] === 1 ? "" : counts[k]); }).join("");
  }

  /* ================= OpenChemLib 初始化 ================= */
  async function initOpenChem() {
    if (openChemReady) return OpenChemLib;
    if (openChemPromise) return openChemPromise;
    openChemPromise = Promise.resolve().then(function () {
      const mod = window.OCL;
      if (!mod || !mod.Molecule || !mod.SmilesParser || !mod.StructureEditor) {
        throw new Error("openchemlib_full.js 未加载或缺少分子解析/编辑器 API");
      }
      OpenChemLib = mod;
      openChemReady = true;
      try { buildExactIndexes(); } catch (_) { }
      window.ChemCore.openChemReady = true;
      window.ChemCore.ready = true;
      window.ChemCore.OpenChemLib = mod;
      window.ChemCore.version = mod.version || "unknown";
      window.dispatchEvent(new CustomEvent("chemcore:ready"));
      console.info("[ChemCore] OpenChemLib 本地完整构建已加载:", window.ChemCore.version);
      return OpenChemLib;
    }).catch(function (err) {
      openChemPromise = null;
      console.error("[ChemCore] OpenChemLib 本地初始化失败:", err);
      throw err;
    });
    return openChemPromise;
  }

  /* ================= OpenChemLib SVG 深色主题化 ================= */
  function boostSvgLegibility(svg) {
    /* OpenChemLib 默认线宽与字号偏细，在战斗头像/属性面板等小容器内容易糊成一团。
       这里等比加粗化学键并放大原子标注，不改动任何结构与坐标。 */
    const scaleProps = function (styleText) {
      return styleText.replace(/(stroke-width|font-size)\s*:\s*(\d+(?:\.\d+)?)(px)?/gi, function (match, prop, num, unit) {
        const value = Number(num);
        const boosted = prop.toLowerCase() === "stroke-width"
          ? Math.max(1.6, value * 1.45)
          : Math.max(9, value * 1.25);
        return prop + ":" + (Math.round(boosted * 100) / 100) + (unit || "");
      });
    };
    return String(svg)
      .replace(/(stroke-width\s*=\s*["'])(\d+(?:\.\d+)?)(["'])/gi, function (_, a, num, c) {
        return a + (Math.round(Math.max(1.6, Number(num) * 1.45) * 100) / 100) + c;
      })
      .replace(/(font-size\s*=\s*["'])(\d+(?:\.\d+)?)(["'])/gi, function (_, a, num, c) {
        return a + (Math.round(Math.max(9, Number(num) * 1.25) * 100) / 100) + c;
      })
      .replace(/(style\s*=\s*["'])([^"']*)(["'])/gi, function (_, a, body, c) {
        return a + scaleProps(body) + c;
      });
  }

  function themeRdkitSvg(svg) {
    if (!svg) return "";
    let out = String(svg);

    // 去掉 XML 声明
    out = out.replace(/<\?xml[^>]*\?>/gi, "");

    // 只做颜色替换，不要在这里用正则删 <rect>，否则容易留下孤立 </rect> 破坏 XML
    out = out.replace(
      /#(?:000000|000|FFFFFF|FFF|FF0000|0000FF|00FF00|FFA500|A52A2A|808080|800080|00FFFF|FF00FF|FFC0CB|8B4513|DA70D6)\b/gi,
      function (m) {
        if (/^#(?:FFFFFF|FFF)$/i.test(m)) return "#00000000"; // 白底改透明，不删标签
        return "#7ee8d8";
      }
    );
    return boostSvgLegibility(out);
  }

  function parseOclSmiles(smiles, options) {
    if (!OpenChemLib) throw new Error("OpenChemLib 尚未初始化");
    const parser = new OpenChemLib.SmilesParser(options || {});
    return parser.parseMolecule(String(smiles || "").trim());
  }

  /* OCL 的 toIsomericSmiles() 输出 Kekulé 形式（如 C1=CC=CC=C1），
     而精确表键用小写芳香形式（如 c1ccccc1）。初始化时用 OCL 自己规范化
     所有精确表键，保证两种 SMILES 写法都能命中。 */
  const EXACT_INDEX = { names: null, iupac: null, condensed: null };
  function buildExactIndexes() {
    if (EXACT_INDEX.names) return;
    const specs = [
      ["names", EXACT_NAMES],
      ["iupac", EXACT_IUPAC],
      ["condensed", EXACT_CONDENSED]
    ];
    EXACT_INDEX.names = {};
    EXACT_INDEX.iupac = {};
    EXACT_INDEX.condensed = {};
    for (let s = 0; s < specs.length; s++) {
      const kind = specs[s][0], table = specs[s][1];
      const keys = Object.keys(table);
      for (let i = 0; i < keys.length; i++) {
        const raw = keys[i];
        let canon = raw;
        try { canon = parseOclSmiles(raw).toIsomericSmiles(); } catch (_) { }
        if (!EXACT_INDEX[kind][canon]) EXACT_INDEX[kind][canon] = table[raw];
      }
    }
  }
  function exactLookup(kind, table, smiles) {
    if (!smiles) return "";
    if (table[smiles]) return table[smiles];
    const idx = EXACT_INDEX[kind];
    return idx && idx[smiles] ? idx[smiles] : "";
  }

  function getAtomNeighbors(mol, atomIndex) {
    const neighbors = [];
    for (let i = 0; i < mol.getConnAtoms(atomIndex); i++) {
      const neighborIndex = mol.getConnAtom(atomIndex, i);
      const bondIndex = mol.getConnBond(atomIndex, i);
      neighbors.push({
        index: neighborIndex,
        atomicNo: mol.getAtomicNo(neighborIndex),
        order: mol.getBondOrder(bondIndex),
        aromaticBond: mol.isAromaticBond(bondIndex),
        aromatic: mol.isAromaticAtom(neighborIndex)
      });
    }
    return neighbors;
  }

  function getHydrogenCount(mol, atomIndex) {
    return (Number(mol.getImplicitHydrogens(atomIndex)) || 0) +
      (Number(mol.getExplicitHydrogens(atomIndex)) || 0);
  }

  // OpenChemLib's editor parser only accepts part of SMARTS; match built-ins against its molecular graph.
  /* 返回 { names: [...], counts: { 名称: 出现次数 } }。
     counts 用于组装页导入校验：化合物需要几个某官能团积木。 */
  function detectFunctionalGroups(mol, canonicalSmiles) {
    const groups = [];
    const counts = {};
    const add = function (name) {
      if (groups.indexOf(name) < 0) groups.push(name);
      counts[name] = (counts[name] || 0) + 1;
    };
    const atoms = [];
    for (let i = 0; i < mol.getAllAtoms(); i++) {
      atoms.push({
        index: i,
        atomicNo: mol.getAtomicNo(i),
        charge: mol.getAtomCharge(i),
        aromatic: mol.isAromaticAtom(i),
        hydrogens: getHydrogenCount(mol, i),
        neighbors: getAtomNeighbors(mol, i)
      });
    }
    const byIndex = function (index) { return atoms[index]; };
    const isCarbonylOxygen = function (atom) {
      return atom.atomicNo === 8 && atom.neighbors.some(function (neighbor) {
        return neighbor.atomicNo === 6 && neighbor.order === 2;
      });
    };

    atoms.forEach(function (atom) {
      if (atom.atomicNo === 6 && atom.neighbors.some(function (neighbor) {
        return [9, 17, 35, 53].indexOf(neighbor.atomicNo) >= 0;
      })) add("卤代");

      if (atom.atomicNo === 6) {
        const doubleOxygen = atom.neighbors.some(function (neighbor) {
          return neighbor.atomicNo === 8 && neighbor.order === 2;
        });
        if (doubleOxygen) {
          const singleOxygens = atom.neighbors.filter(function (neighbor) {
            return neighbor.atomicNo === 8 && neighbor.order === 1;
          });
          const singleNitrogens = atom.neighbors.filter(function (neighbor) {
            return neighbor.atomicNo === 7 && neighbor.order === 1;
          });
          const carbonNeighbors = atom.neighbors.filter(function (neighbor) {
            return neighbor.atomicNo === 6 && neighbor.order === 1;
          });
          const halogenNeighbors = atom.neighbors.filter(function (neighbor) {
            return [9, 17, 35, 53].indexOf(neighbor.atomicNo) >= 0;
          });
          const acidOxygen = singleOxygens.some(function (oxygen) {
            return byIndex(oxygen.index).hydrogens > 0;
          });
          const esterOxygen = singleOxygens.some(function (oxygen) {
            return byIndex(oxygen.index).neighbors.some(function (neighbor) {
              return neighbor.index !== atom.index && neighbor.atomicNo === 6;
            });
          });

          if (acidOxygen) add("羧基");
          else if (esterOxygen) add("酯基");
          else if (singleNitrogens.length) add("酰胺基");
          else if (halogenNeighbors.length) add("酰卤");
          else if (atom.hydrogens > 0) add("醛基");
          else if (carbonNeighbors.length >= 2) add("酮羰基");
          else add("羰基");
        }
      } else if (atom.atomicNo === 8 && atom.hydrogens > 0) {
        const carbonNeighbors = atom.neighbors.filter(function (neighbor) {
          return neighbor.atomicNo === 6 && neighbor.order === 1;
        });
        const isCarboxylicOxygen = carbonNeighbors.some(function (neighbor) {
          return byIndex(neighbor.index).neighbors.some(function (bond) {
            return bond.atomicNo === 8 && bond.order === 2;
          });
        });
        if (carbonNeighbors.some(function (neighbor) { return neighbor.aromatic; })) add("酚羟基");
        else if (carbonNeighbors.length && !isCarboxylicOxygen && !isCarbonylOxygen(atom)) add("羟基");
      } else if (atom.atomicNo === 8) {
        const carbonNeighbors = atom.neighbors.filter(function (neighbor) {
          return neighbor.atomicNo === 6 && neighbor.order === 1;
        });
        const bridgesCarbonyl = carbonNeighbors.some(function (neighbor) {
          return byIndex(neighbor.index).neighbors.some(function (bond) {
            return bond.atomicNo === 8 && bond.order === 2;
          });
        });
        if (carbonNeighbors.length === 2 && !bridgesCarbonyl) add("醚键");
      } else if (atom.atomicNo === 7) {
        if (atom.charge > 0 && atom.neighbors.length >= 4) add("季铵基");
        const amideNitrogen = atom.neighbors.some(function (neighbor) {
          return neighbor.atomicNo === 6 && byIndex(neighbor.index).neighbors.some(function (bond) {
            return bond.atomicNo === 8 && bond.order === 2;
          });
        });
        const carbonNeighbors = atom.neighbors.filter(function (neighbor) {
          return neighbor.atomicNo === 6 && neighbor.order === 1 && !neighbor.aromaticBond;
        });
        const isNitroNitrogen = atom.neighbors.some(function (neighbor) { return neighbor.atomicNo === 8; });
        if (!amideNitrogen && atom.charge === 0 && !isNitroNitrogen && carbonNeighbors.length) {
          if (atom.hydrogens >= 2) add("氨基");
          else if (atom.hydrogens === 1) add("仲胺基");
          else if (atom.hydrogens === 0) add("叔胺基");
        }
        if (atom.charge > 0 && atom.neighbors.some(function (neighbor) { return neighbor.atomicNo === 8; })) {
          add("硝基");
        }
      } else if (atom.atomicNo === 16) {
        const doubleOxygens = atom.neighbors.filter(function (neighbor) {
          return neighbor.atomicNo === 8 && neighbor.order === 2;
        });
        const acidOxygens = atom.neighbors.filter(function (neighbor) {
          return neighbor.atomicNo === 8 && neighbor.order === 1 &&
            byIndex(neighbor.index).hydrogens > 0;
        });
        if (doubleOxygens.length >= 2 && acidOxygens.length) add("磺酸基");
        else if (atom.hydrogens > 0 &&
            atom.neighbors.some(function (neighbor) { return neighbor.atomicNo === 6; })) add("巯基");
      }
    });

    for (let i = 0; i < mol.getAllBonds(); i++) {
      const order = mol.getBondOrder(i);
      const first = mol.getBondAtom(0, i), second = mol.getBondAtom(1, i);
      if (mol.getAtomicNo(first) === 6 && mol.getAtomicNo(second) === 6 && !mol.isAromaticBond(i)) {
        if (order === 2) add("烯基");
        else if (order === 3) add("炔基");
      } else if (order === 3 && [mol.getAtomicNo(first), mol.getAtomicNo(second)].indexOf(7) >= 0) {
        add("氰基");
      }
    }

    const rings = mol.getRingSet();
    let hasAromaticRing = false;
    for (let i = 0; rings && i < rings.getSize(); i++) {
      if (!rings.isAromatic(i)) continue;
      hasAromaticRing = true;
      const ringAtoms = rings.getRingAtoms(i);
      if (ringAtoms.length === 6 && ringAtoms.every(function (index) {
        return mol.getAtomicNo(index) === 6;
      })) {
        add("苯环");
        break;
      }
    }
    if (hasAromaticRing && groups.indexOf("苯环") < 0) add("芳香杂环");
    if (!groups.length) {
      if (rings && rings.getSize()) add("脂环烃");
      else add("烷烃");
    }
    return { names: groups, counts: counts };
  }

  function analyzeSmiles(smiles, options) {
    const opts = options || {};
    if (!openChemReady || !OpenChemLib || !smiles || !String(smiles).trim()) {
      if (!opts.silent) console.warn("[SMILES] analyzeSmiles skipped:", { openChemReady: openChemReady, input: smiles });
      return null;
    }
    const syntax = validateSmilesSyntax(smiles);
    if (!syntax.ok) {
      if (!opts.silent) console.warn("[SMILES] SMILES 语法预检未通过:", syntax.reason, smiles);
      return null;
    }
    try {
      const input = String(smiles).trim();
      const mol = parseOclSmiles(input);
      const canonicalSmiles = mol.toIsomericSmiles();
      const formulaInfo = mol.getMolecularFormula();
      const formula = formulaInfo && formulaInfo.formula || formulaFromSmiles(canonicalSmiles);
      const molWeight = round2(Number(formulaInfo && formulaInfo.relativeWeight) || calcMassFromFormula(formula));
      const electrons = inspectOclElectrons(mol);
      const svg = opts.noSvg ? "" : themeRdkitSvg(mol.toSVG(240, 140, "ocl-molecule", { autoCrop: true, autoCropMargin: 4 }));
      const ringSet = mol.getRingSet();
      const rings = ringSet ? ringSet.getSize() : 0;
      let aromaticRings = 0;
      const ringSizes = [];
      let ringAtomIndices = [];
      for (let i = 0; ringSet && i < rings; i++) {
        if (ringSet.isAromatic(i)) aromaticRings++;
        const atoms = ringSet.getRingAtoms(i);
        ringSizes.push(atoms ? atoms.length : 0);
        if (rings === 1) ringAtomIndices = atoms ? atoms.slice() : [];
      }
      // 单环上连出的环外碳取代基数（区分甲基环戊烷与环己烷这类同分异构体）
      let ringSubstituents = 0;
      if (rings === 1) {
        const inRing = {};
        ringAtomIndices.forEach(function (idx) { inRing[idx] = true; });
        for (let a = 0; a < mol.getAllAtoms(); a++) {
          if (!inRing[a] || mol.getAtomicNo(a) !== 6) continue;
          for (let n = 0; n < mol.getConnAtoms(a); n++) {
            const nb = mol.getConnAtom(a, n);
            if (!inRing[nb] && mol.getAtomicNo(nb) === 6) ringSubstituents++;
          }
        }
      }

      if (formula === "CH2O3" || formula === "H2CO3") {
        return {
          ok: true, inorganic: true, canonicalSmiles: canonicalSmiles, formula: formula,
          molWeight: molWeight, svg: svg, descriptors: {}, rings: rings,
          aromaticRings: aromaticRings, ringSizes: ringSizes,
          ringSubstituents: ringSubstituents, matchedSmarts: [],
          functionalGroups: ["无机物", "碳酸"]
        };
      }

      const groupDetection = detectFunctionalGroups(mol, canonicalSmiles);
      const groups = groupDetection.names;
      const groupCounts = groupDetection.counts;
      // 三嗪衍生物（含 Kekulé / 互变异构画法）补充官能团标注，便于界面展示与属性估算
      const triazineInfo = detectTriazineDerivative({
        ok: true, canonicalSmiles: canonicalSmiles, formula: formula, rings: rings, mol: mol
      });
      if (triazineInfo) {
        if (groups.indexOf("三嗪环") < 0) groups.push("三嗪环");
        if (formula === "C4H8N8" && groups.indexOf("胍基") < 0) groups.push("胍基");
        else if (formula === "C4H7N7O" && groups.indexOf("脲基") < 0) groups.push("脲基");
        else if ((formula === "C4H7N7" || formula === "C5H9N7" || formula === "C6H11N7") && groups.indexOf("脒基") < 0) groups.push("脒基");
      }

      if (!opts.silent) {
        console.info("[SMILES] OpenChemLib analysis:", {
          input: input, canonicalSmiles: canonicalSmiles, formula: formula,
          molWeight: molWeight, rings: rings, aromaticRings: aromaticRings,
          ringSizes: ringSizes, ringSubstituents: ringSubstituents,
          functionalGroups: groups, svgLength: svg.length
        });
      }
      return {
        ok: true, inorganic: false, canonicalSmiles: canonicalSmiles, formula: formula,
        molWeight: molWeight, svg: svg, descriptors: {}, rings: rings,
        aromaticRings: aromaticRings, ringSizes: ringSizes,
        ringSubstituents: ringSubstituents, matchedSmarts: groups.slice(),
        functionalGroups: groups, functionalGroupCounts: groupCounts,
        radicalElectrons: electrons.radicalElectrons, netCharge: electrons.netCharge,
        hasMetal: electrons.hasMetal,
        isRadical: electrons.radicalElectrons > 0, isIon: electrons.netCharge !== 0
      };
    } catch (err) {
      if (!opts.silent) console.warn("[ChemCore] OpenChemLib SMILES 分析失败:", smiles, err && err.message);
      return null;
    }
  }

  /* SMILES 词法预检：不依赖 OpenChemLib，纯字符串检查。
     裸原子只允许常见有机元素（B C N O P S F Cl Br I 及芳香小写 b c n o p s），
     H 只能出现在 [ ] 括号原子内；用于拦截 LLM 把结构简式片段（如 C6H5、CH3）
     混入 SMILES 的非法串，避免 OCL 抛 "unknown element label" 异常刷屏。 */
  function validateSmilesSyntax(smiles) {
    const s = String(smiles || "").trim();
    if (!s) return { ok: false, reason: "SMILES 为空" };
    const BARE_ORGANIC = { "B": 1, "C": 1, "N": 1, "O": 1, "P": 1, "S": 1, "F": 1, "I": 1 };
    const BARE_TWO = { "Cl": 1, "Br": 1 };
    const AROMATIC = { "b": 1, "c": 1, "n": 1, "o": 1, "p": 1, "s": 1 };
    let depth = 0;
    for (let i = 0; i < s.length; i++) {
      const ch = s.charAt(i);
      if (ch === "[") { depth++; continue; }
      if (ch === "]") { depth--; if (depth < 0) return { ok: false, reason: "括号原子 ] 多于 [" }; continue; }
      if (depth > 0) continue; // 括号原子内部不做细检，交给 OCL
      if (ch === "C" || ch === "N" || ch === "O" || ch === "S" || ch === "P" || ch === "B" || ch === "F" || ch === "I") {
        if (s.charAt(i + 1) === "l" && ch === "C") { i++; continue; }
        if (s.charAt(i + 1) === "r" && ch === "B") { i++; continue; }
        if (!BARE_ORGANIC[ch]) return { ok: false, reason: "未知元素 " + ch };
        continue;
      }
      if (AROMATIC[ch]) continue;
      if (ch === "H") return { ok: false, reason: "裸原子 H（氢只能写在 [ ] 内，疑似结构简式混入 SMILES）" };
      if (ch >= "0" && ch <= "9") { continue; }
      if (ch === "%") { // %nn 环编号
        if (!/\d\d/.test(s.slice(i + 1, i + 3))) return { ok: false, reason: "% 环编号格式错误" };
        i += 2; continue;
      }
      if (ch === "(" || ch === ")" || ch === "=" || ch === "#" || ch === "." ||
          ch === "/" || ch === "\\" || ch === "-" || ch === "+" || ch === "*" ||
          ch === ":" || ch === "@" || ch === "~") continue;
      return { ok: false, reason: "非法字符 " + JSON.stringify(ch) };
    }
    if (depth !== 0) return { ok: false, reason: "括号原子 [ 未闭合" };
    return { ok: true, reason: "" };
  }

  function getSvg(smiles) {
    if (!openChemReady || !OpenChemLib || !smiles) return "";
    const syntax = validateSmilesSyntax(smiles);
    if (!syntax.ok) {
      console.warn("[ChemCore] SMILES 语法预检未通过，跳过 SVG 渲染:", syntax.reason, smiles);
      return "";
    }
    try {
      const mol = parseOclSmiles(smiles);
      return themeRdkitSvg(mol.toSVG(240, 140, "ocl-molecule", { autoCrop: true, autoCropMargin: 4 }));
    } catch (err) {
      console.warn("[ChemCore] OpenChemLib SVG 渲染失败:", smiles, err && err.message);
      return "";
    }
  }

  /* 轻量解析：只取 canonical SMILES / 分子式 / 分子量，不生成 SVG、不输出日志。
     供化合物搜索批量构建本地索引与校验 PubChem 结果使用。 */
  function inspectSmiles(smiles) {
    if (!openChemReady || !OpenChemLib || !smiles || !String(smiles).trim()) return null;
    try {
      const mol = parseOclSmiles(String(smiles).trim());
      const canonicalSmiles = mol.toIsomericSmiles();
      const formulaInfo = mol.getMolecularFormula();
      const formula = formulaInfo && formulaInfo.formula || formulaFromSmiles(canonicalSmiles);
      const molWeight = round2(Number(formulaInfo && formulaInfo.relativeWeight) || calcMassFromFormula(formula));
      const electrons = inspectOclElectrons(mol);
      return {
        ok: true, canonicalSmiles: canonicalSmiles, formula: formula, molWeight: molWeight,
        radicalElectrons: electrons.radicalElectrons, netCharge: electrons.netCharge,
        hasMetal: electrons.hasMetal,
        isRadical: electrons.radicalElectrons > 0, isIon: electrons.netCharge !== 0
      };
    } catch (_) { return null; }
  }

  function canonicalizeSmiles(smiles) {
    if (!openChemReady || !OpenChemLib || !smiles) return "";
    try {
      return parseOclSmiles(smiles).toIsomericSmiles();
    } catch (err) {
      console.warn("[ChemCore] OpenChemLib SMILES 规范化失败:", smiles, err && err.message);
      return "";
    }
  }

  function deriveCondensedFormula(info) {
    if (!info) return "";
    const smi = info.canonicalSmiles;
    const exact = exactLookup("condensed", EXACT_CONDENSED, smi);
    if (exact) return exact;
    return info.formula || smi;
  }

  function deriveAlkaneName(smiles, formula) {
    const formulaMatch = String(formula || "").match(/^C(\d*)H(\d+)$/);
    if (!formulaMatch) return "";
    const carbonCount = Number(formulaMatch[1] || 1);
    const hydrogenCount = Number(formulaMatch[2]);
    if (carbonCount < 1 || carbonCount > 15 || hydrogenCount !== carbonCount * 2 + 2) return "";

    const text = String(smiles || "").trim();
    const atoms = [], adjacency = [], branches = [];
    let current = -1;
    for (let i = 0; i < text.length; i++) {
      const token = text[i];
      if (token === "C") {
        const index = atoms.length;
        atoms.push("C");
        adjacency.push([]);
        if (current >= 0) {
          adjacency[current].push(index);
          adjacency[index].push(current);
        }
        current = index;
      } else if (token === "(") {
        if (current < 0) return "";
        branches.push(current);
      } else if (token === ")") {
        if (!branches.length) return "";
        current = branches.pop();
      } else {
        return "";
      }
    }
    if (branches.length || atoms.length !== carbonCount || adjacency.length !== carbonCount ||
        adjacency.some(function (neighbors) { return neighbors.length === 0 && carbonCount > 1; })) return "";
    const edgeCount = adjacency.reduce(function (sum, neighbors) { return sum + neighbors.length; }, 0) / 2;
    if (edgeCount !== carbonCount - 1) return "";

    const prefixes = ["", "甲", "乙", "丙", "丁", "戊", "己", "庚", "辛", "壬", "癸",
      "十一", "十二", "十三", "十四", "十五"];
    const multiplicatives = ["", "", "二", "三", "四", "五", "六", "七", "八", "九", "十"];
    let bestPath = null, bestBranches = null, bestLocants = null;

    function inspectPath(path) {
      const chain = new Set(path);
      const substituents = [];
      let unsupportedBranch = false;
      for (let position = 0; position < path.length; position++) {
        const atom = path[position];
        adjacency[atom].forEach(function (neighbor) {
          if (chain.has(neighbor)) return;
          let size = 0, invalid = false;
          const seen = new Set([atom]);
          function walkBranch(node, parent) {
            if (seen.has(node)) { invalid = true; return; }
            seen.add(node);
            size++;
            const children = adjacency[node].filter(function (next) { return next !== parent && !chain.has(next); });
            if (children.length > 1) invalid = true;
            children.forEach(function (next) { walkBranch(next, node); });
          }
          walkBranch(neighbor, atom);
          if (invalid || size > 15) {
            unsupportedBranch = true;
            return;
          }
          substituents.push({ position: position + 1, size: size });
        });
      }
      if (unsupportedBranch || substituents.some(function (item) { return !item.size; })) return null;
      const locants = substituents.map(function (item) { return item.position; }).sort(function (a, b) { return a - b; });
      return { path: path.slice(), substituents: substituents, locants: locants };
    }
    function compareLocants(left, right) {
      const length = Math.min(left.length, right.length);
      for (let i = 0; i < length; i++) {
        if (left[i] !== right[i]) return left[i] - right[i];
      }
      return left.length - right.length;
    }
    function isBetter(candidate) {
      if (!bestPath || candidate.path.length > bestPath.length) return true;
      if (candidate.path.length < bestPath.length) return false;
      if (candidate.substituents.length !== bestBranches.length) {
        return candidate.substituents.length > bestBranches.length;
      }
      return compareLocants(candidate.locants, bestLocants) < 0;
    }
    function visit(start, node, parent, path) {
      const candidate = inspectPath(path);
      if (candidate && isBetter(candidate)) {
        bestPath = candidate.path;
        bestBranches = candidate.substituents;
        bestLocants = candidate.locants;
      }
      adjacency[node].forEach(function (next) {
        if (next !== parent) visit(start, next, node, path.concat(next));
      });
    }
    for (let start = 0; start < carbonCount; start++) visit(start, start, -1, [start]);
    if (!bestPath) return "";

    const reverse = inspectPath(bestPath.slice().reverse());
    if (reverse && compareLocants(reverse.locants, bestLocants) < 0) {
      bestBranches = reverse.substituents;
      bestLocants = reverse.locants;
      bestPath = reverse.path;
    }
    const parentName = prefixes[bestPath.length] + "烷";
    if (!bestBranches.length) return parentName;
    const groups = {};
    bestBranches.forEach(function (item) {
      const key = item.size;
      if (!groups[key]) groups[key] = [];
      groups[key].push(item.position);
    });
    const groupSizes = Object.keys(groups).map(Number).sort(function (a, b) { return b - a; });
    const nameParts = [];
    groupSizes.forEach(function (size) {
      const positions = groups[size].sort(function (a, b) { return a - b; });
      const multiplier = positions.length > 1 ? (multiplicatives[positions.length] || String(positions.length)) : "";
      nameParts.push(positions.join(",") + "-" + multiplier + prefixes[size] + "基");
    });
    return nameParts.join("") + parentName;
  }

  /* ===== 单环无取代纯碳氢骨架命名（严格依据 OCL 给出的环大小与取代基数） =====
     绝不能只凭分子式 CnH2n 推断"环X烷"：甲基环戊烷与环己烷同为 C6H12，
     若忽略环大小就会把前者误命名为后者。 */
  function deriveCyclicHydrocarbonName(info) {
    if (!info || !info.ok) return null;
    const rings = Number(info.rings) || 0;
    const aromaticRings = Number(info.aromaticRings) || 0;
    if (rings !== 1 || aromaticRings > 0) return null;
    const ringSizes = Array.isArray(info.ringSizes) ? info.ringSizes : [];
    if (ringSizes.length !== 1) return null;
    const ringSize = Number(ringSizes[0]) || 0;
    if (ringSize < 3 || ringSize > 15) return null;
    if ((Number(info.ringSubstituents) || 0) > 0) return null;
    const fm = String(info.formula || "").match(/^C(\d+)H(\d+)$/);
    if (!fm) return null;
    const c = Number(fm[1]), h = Number(fm[2]);
    if (ringSize !== c) return null;
    const groups = info.functionalGroups || [];
    if (groups.some(function (g) { return /苯环|芳香/.test(g); })) return null;
    const smi = String(info.canonicalSmiles || "");
    const zhPrefix = ["", "", "", "丙", "丁", "戊", "己", "庚", "辛", "壬", "癸", "十一", "十二", "十三", "十四", "十五"];
    const enPrefix = ["", "", "", "cycloprop", "cyclobut", "cyclopent", "cyclohex", "cyclohept", "cyclooct", "cyclonon", "cyclodec", "cycloundec", "cyclododec", "cyclotridec", "cyclotetradec", "cyclopentadec"];
    const hasDouble = smi.indexOf("=") >= 0 || groups.indexOf("烯基") >= 0;
    const hasTriple = smi.indexOf("#") >= 0 || groups.indexOf("炔基") >= 0;
    if (h === 2 * c) return { zh: "环" + zhPrefix[ringSize] + "烷", en: enPrefix[ringSize] + "ane" };
    if (h === 2 * c - 2) {
      if (hasTriple && !hasDouble) return { zh: "环" + zhPrefix[ringSize] + "炔", en: enPrefix[ringSize] + "yne" };
      if (hasDouble && !hasTriple) return { zh: "环" + zhPrefix[ringSize] + "烯", en: enPrefix[ringSize] + "ene" };
    }
    return null;
  }

  /* ===== 英文 IUPAC 名称（完全由 OpenChemLib 解析结果确定性推导） ===== */
  const EN_STEM = ["", "meth", "eth", "prop", "but", "pent", "hex", "hept", "oct", "non",
    "dec", "undec", "dodec", "tridec", "tetradec", "pentadec"];
  const EN_ALKANE = ["", "methane", "ethane", "propane", "butane", "pentane", "hexane",
    "heptane", "octane", "nonane", "decane", "undecane", "dodecane", "tridecane",
    "tetradecane", "pentadecane"];

  function deriveIupacEnglish(info) {
    if (!info || !info.ok) return "";
    const smi = info.canonicalSmiles || "";
    const external = externalIupacEnglish(smi);
    if (external) return external;
    const exact = exactLookup("iupac", EXACT_IUPAC, smi);
    if (exact) return exact;
    const triazineDerivative = detectTriazineDerivative(info);
    if (triazineDerivative) return triazineDerivative.en;
    const cyclic = deriveCyclicHydrocarbonName(info);
    if (cyclic) return cyclic.en;

    const formulaStr = String(info.formula || "");
    const cMatch = formulaStr.match(/C(\d*)/);
    const hMatch = formulaStr.match(/H(\d+)/);
    const c = cMatch ? Number(cMatch[1] || 1) : 0;
    const h = hMatch ? Number(hMatch[1]) : 0;
    if (c < 1 || c > 15) return "";
    if ((Number(info.rings) || 0) > 0 || (Number(info.aromaticRings) || 0) > 0) return "";

    const groups = info.functionalGroups || [];
    const has = function (name) { return groups.indexOf(name) >= 0; };
    const priorities = ["氰基", "羧基", "醛基", "酮羰基", "羟基", "氨基", "醚键", "烯基", "炔基"];
    const active = priorities.filter(has);
    // 多官能团/支链结构或无法确定性推导的类别（酯、酰胺、卤代、硝基等），
    // 交由 LLM 按 OCL 骨架翻译；绝不能套用简单链状后缀式
    if (active.length > 1) return "";
    if (groups.some(function (g) { return /酰胺基|酯基|酰卤|硝基|磺酸基|卤代|羰基/.test(g); })) return "";
    const zhName = deriveSystematicName(info) || "";
    if (/甲基|乙基|二甲基|三甲基|叔丁基/.test(zhName)) return "";
    if (!validateChineseNameFormula(zhName, info.formula).valid) return "";

    const stem = EN_STEM[c];
    const main = active[0];
    if (!main) {
      return (h === 2 * c + 2 && deriveAlkaneName(smi, info.formula)) ? EN_ALKANE[c] : "";
    }
    if (main === "氰基" && h === 2 * c - 1) return stem + "anenitrile";
    if (main === "羧基" && h === 2 * c) return c === 1 ? "methanoic acid" : stem + "anoic acid";
    if (main === "醛基" && h === 2 * c) return c === 1 ? "methanal" : stem + "anal";
    if (main === "酮羰基" && h === 2 * c) {
      if (c === 3) return "propan-2-one";
      if (c >= 4) return stem + "an-2-one";
    }
    if (main === "羟基" && h === 2 * c + 2) return c === 1 ? "methanol" : stem + "an-1-ol";
    if (main === "氨基" && h === 2 * c + 3) return stem + "anamine";
    if (main === "烯基" && h === 2 * c) return stem + "ene";
    if (main === "炔基" && h === 2 * c - 2) return stem + "yne";
    return "";
  }

  /* ===== 1,3,5-三嗪衍生物结构识别 =====
     画图编辑器可能输出 Kekulé / 互变异构形式，OCL 的 canonical SMILES 不一定
     与精确表键一致；这里直接按分子图识别 3C3N 六元环 + 三个环外 N 取代基，
     对常见三嗪衍生物给出确定性中英文名称，避免回退到 LLM 或历史缓存。 */
  const TRIAZINE_DERIVATIVE_NAMES = {
    C3H3N3: { zh: "1,3,5-三嗪", en: "1,3,5-triazine" },
    C3H6N6: { zh: "1,3,5-三嗪-2,4,6-三胺", en: "1,3,5-triazine-2,4,6-triamine" },
    C4H7N7: { zh: "N-(4,6-二氨基-1,3,5-三嗪-2-基)甲脒", en: "N-(4,6-diamino-1,3,5-triazin-2-yl)formimidamide" },
    C4H8N8: { zh: "2-(4,6-二氨基-1,3,5-三嗪-2-基)胍", en: "2-(4,6-diamino-1,3,5-triazin-2-yl)guanidine" },
    C4H7N7O: { zh: "(4,6-二氨基-1,3,5-三嗪-2-基)脲", en: "(4,6-diamino-1,3,5-triazin-2-yl)urea" },
    C5H9N7: { zh: "N-(4,6-二氨基-1,3,5-三嗪-2-基)乙脒", en: "N-(4,6-diamino-1,3,5-triazin-2-yl)acetimidamide" },
    C6H11N7: { zh: "N-(4,6-二氨基-1,3,5-三嗪-2-基)丙脒", en: "N-(4,6-diamino-1,3,5-triazin-2-yl)propanimidamide" }
  };

  function detectTriazineDerivative(info) {
    if (!info || !info.ok || !info.canonicalSmiles || !OpenChemLib) return null;
    const formula = String(info.formula || "");
    const mapped = TRIAZINE_DERIVATIVE_NAMES[formula];
    if (!mapped) return null;
    if ((Number(info.rings) || 0) !== 1) return null;
    let mol = info.mol || null;
    if (!mol) {
      try { mol = parseOclSmiles(info.canonicalSmiles); } catch (_) { return null; }
    }
    const atomCount = mol.getAllAtoms();
    if (atomCount < 6 || atomCount > 24) return null;
    const adj = [];
    for (let i = 0; i < atomCount; i++) {
      const list = [];
      for (let k = 0; k < mol.getConnAtoms(i); k++) list.push(mol.getConnAtom(i, k));
      adj.push(list);
    }
    const rings = [];
    const seen = {};
    for (let start = 0; start < atomCount; start++) {
      const path = [start];
      const used = {};
      used[start] = true;
      (function dfs(cur) {
        if (path.length === 6) {
          if (adj[cur].indexOf(start) >= 0) {
            const key = path.slice().sort(function (a, b) { return a - b; }).join(",");
            if (!seen[key]) { seen[key] = true; rings.push(path.slice()); }
          }
          return;
        }
        for (let j = 0; j < adj[cur].length; j++) {
          const nb = adj[cur][j];
          if (used[nb] || nb < start) continue;
          used[nb] = true;
          path.push(nb);
          dfs(nb);
          path.pop();
          used[nb] = false;
        }
      })(start);
    }
    for (let r = 0; r < rings.length; r++) {
      const ring = rings[r];
      const z = ring.map(function (i) { return mol.getAtomicNo(i); });
      let cCount = 0, nCount = 0, alternating = true;
      for (let i = 0; i < 6; i++) {
        if (z[i] === 6) cCount++;
        else if (z[i] === 7) nCount++;
        if (z[i] === z[(i + 1) % 6]) alternating = false;
      }
      if (cCount !== 3 || nCount !== 3 || !alternating) continue;
      // 1,3,5-三嗪母体：环上无取代基
      if (formula === "C3H3N3") return { zh: mapped.zh, en: mapped.en };
      // 2,4,6-三取代三嗪：环上每个 C 都必须连接一个环外 N 取代基
      const ringSet = {};
      ring.forEach(function (i) { ringSet[i] = true; });
      let exoN = 0, valid = true;
      for (let i = 0; i < 6; i++) {
        if (z[i] !== 6) continue;
        const exo = adj[ring[i]].filter(function (nb) {
          return !ringSet[nb] && mol.getAtomicNo(nb) === 7;
        });
        if (exo.length !== 1) { valid = false; break; }
        exoN++;
      }
      if (!valid || exoN !== 3) continue;
      return { zh: mapped.zh, en: mapped.en };
    }
    return null;
  }

  /* ================= 本地回退命名 =================
     所有链状推导都必须满足：OCL 分子式的杂原子种类与该官能团匹配。
     绝不能对含 N/O/S/卤素的结构按总碳数回退成"X烷"或套用单一后缀；
     不确定时返回 ""，交由 LLM 按 OpenChemLib 骨架翻译。 */
  function deriveSystematicName(info) {
    if (!info) return "未命名分子";
    const smi = info.canonicalSmiles;
    const formula = info.formula || "";
    const groups = info.functionalGroups || [];
    const el = formulaCounts(formula);

    const exactName = exactLookup("names", EXACT_NAMES, smi);
    if (exactName && validateChineseNameFormula(exactName, formula).valid) return exactName;
    const triazineDerivative = detectTriazineDerivative(info);
    if (triazineDerivative && validateChineseNameFormula(triazineDerivative.zh, formula).valid) return triazineDerivative.zh;
    const alkaneName = deriveAlkaneName(smi, formula);
    if (alkaneName) return alkaneName;
    const cyclic = deriveCyclicHydrocarbonName(info);
    if (cyclic) return cyclic.zh;

    // 三嗪二氨基脒类通用兜底：三嗪环 + 两个氨基 + 一个脒基（-NH-C(=NH)-R）。
    // 这类结构 PubChem 未必收录，绝不能笼统命名为三聚氰胺。
    if (/c1nc\(N\)nc\(N\)n1/.test(smi) && /=N|N=/.test(smi) &&
        el.N === 7 && el.C >= 4 && el.C <= 6 && el.H === 2 * el.C - 1) {
      const amidinePrefix = { 4: "甲", 5: "乙", 6: "丙" }[el.C];
      if (amidinePrefix) return "N-(4,6-二氨基-1,3,5-三嗪-2-基)" + amidinePrefix + "脒";
    }

    // 含环/芳香骨架时绝不能按总碳数套链状"X胺/X醇/X酸"等后缀，
    // 否则苄胺（C7H9N）会被误命名为"庚胺"；交由 LLM 按 OCL 骨架翻译
    if ((Number(info.rings) || 0) > 0 || (Number(info.aromaticRings) || 0) > 0 ||
        groups.some(function (g) { return /苯环|芳香|杂环|三嗪|嘧啶|吡啶|萘/.test(g); })) {
      return "";
    }

    const hasAlkene = groups.indexOf("烯基") >= 0;
    const hasAlkyne = groups.indexOf("炔基") >= 0;
    const has = function (name) { return groups.indexOf(name) >= 0; };
    const onlyElements = function (allowed) {
      return Object.keys(el).every(function (k) { return allowed.indexOf(k) >= 0; });
    };
    const CH = ["C", "H"], CHO = ["C", "H", "O"], CHN = ["C", "H", "N"], CHNO = ["C", "H", "N", "O"];
    const cCount = el.C || 0;
    const hCount = el.H || 0;
    const prefixes = ["", "甲", "乙", "丙", "丁", "戊", "己", "庚", "辛", "壬", "癸", "十一", "十二", "十三", "十四", "十五"];
    const stem = function () { return cCount >= 1 && cCount <= 15 ? prefixes[cCount] : ""; };

    // 一元饱和链状酰胺 CnH2n+1NO：乙酰胺 C2H5NO 曾被末尾回退误命名为"乙烷"
    if (has("酰胺基")) {
      if (onlyElements(CHNO) && el.N === 1 && el.O === 1 && hCount === 2 * cCount + 1 && stem()) {
        return stem() + "酰胺";
      }
      return "";
    }
    // 一元卤代饱和链烃 CnH2n+1X
    if (has("卤代")) {
      const halogens = ["F", "Cl", "Br", "I"].filter(function (k) { return el[k] > 0; });
      if (halogens.length === 1 && onlyElements(CH.concat(halogens)) &&
          hCount === 2 * cCount + 1 && stem()) {
        return ({ F: "氟", Cl: "氯", Br: "溴", I: "碘" })[halogens[0]] + stem() + "烷";
      }
      return "";
    }
    // 酯、酰卤、硝基、磺酸等需确定取代基分配，交由 LLM 按 OCL 骨架翻译
    if (has("酯基") || has("酰卤") || has("硝基") || has("磺酸基")) return "";

    if (hasAlkene && hasAlkyne) {
      if (!onlyElements(CH)) return "";
      if (cCount === 4) return "丁-1-烯-3-炔";
      if (stem()) return stem() + "烯炔";
      return "";
    }
    if (has("羧基")) {
      if (!onlyElements(CHO) || !stem()) return "";
      if (el.O === 4 && cCount >= 2 && hCount === 2 * cCount - 2) return stem() + "二酸";
      return stem() + "酸";
    }
    if (has("醛基")) {
      if (!onlyElements(CHO) || !stem()) return "";
      if (el.O === 2 && cCount >= 2 && hCount === 2 * cCount - 2) return stem() + "二醛";
      return stem() + "醛";
    }
    if (has("酮羰基") || has("羰基")) {
      if (!onlyElements(CHO)) return "";
      if (cCount === 3) return "丙酮";
      return stem() ? stem() + "酮" : "";
    }
    if (has("酚羟基")) return "苯酚";
    if (has("羟基")) {
      if (!onlyElements(CHO)) return "";
      if (cCount === 1) return "甲醇";
      if (cCount === 2) return "乙醇";
      if (cCount === 3) return "丙醇";
      return stem() ? stem() + "醇" : "";
    }
    if (has("醚键")) {
      if (!onlyElements(CHO)) return "";
      if (formula === "C2H6O") return "二甲醚";
      return stem() ? stem() + "碳醚" : "";
    }
    if (has("氨基") || has("仲胺基") || has("叔胺基") || has("季铵基")) {
      if (!onlyElements(CHN)) return "";
      if (cCount === 1) return "甲胺";
      if (cCount === 2) return "乙胺";
      if (formula === "C3H9N") return "三甲胺";
      return stem() ? stem() + "胺" : "";
    }
    if (has("氰基")) {
      if (formula === "C3N4") return "三氰基胺";
      if (formula === "C4HN3") return "三氰基甲烷";
      if (!onlyElements(CHN)) return "";
      if (cCount === 1) return "甲腈";
      if (cCount === 2) return "乙腈";
      return stem() ? stem() + "腈" : "";
    }
    if (hasAlkene) {
      if (!onlyElements(CH)) return "";
      if (cCount === 2) return "乙烯";
      if (cCount === 3) return "丙烯";
      return stem() ? stem() + "烯" : "";
    }
    if (hasAlkyne) {
      if (!onlyElements(CH)) return "";
      if (cCount === 2) return "乙炔";
      if (cCount === 3) return "丙炔";
      return stem() ? stem() + "炔" : "";
    }
    if (has("三嗪环")) {
      if (formula === "C3H6N6") return "1,3,5-三嗪-2,4,6-三胺";
      if (formula === "C3H3N3") return "1,3,5-三嗪";
      return "";
    }
    if (has("嘧啶环")) return has("氨基") ? "嘧啶-2,4,6-三胺" : "嘧啶";
    if (has("吡啶环")) return "吡啶";
    if (has("萘环")) return "萘";
    if (has("苯环")) {
      if (formula === "C7H8") return "甲苯";
      if (formula === "C6H7N") return "苯胺";
      if (formula === "C6H6O") return "苯酚";
      if (formula === "C7H6O2") return "苯甲酸";
      if (formula === "C8H10") return "二甲苯";
      if (formula === "C6H5Cl") return "氯苯";
      if (formula === "C6H5Br") return "溴苯";
      if (formula === "C6H5F") return "氟苯";
      if (formula === "C6H5I") return "碘苯";
      if (formula === "C6H5NO2") return "硝基苯";
    }
    // 环状结构或含杂原子的链状结构绝不能回退为链状"X烷"
    if ((info.rings || 0) > 0) return "";
    if (onlyElements(CH) && hCount === 2 * cCount + 2 && stem()) return stem() + "烷";
    return "";
  }

  /* ===== OpenChemLib 优先命名 =====
     OpenChemLib 8.9 不内置 IUPAC 命名器，但它能确定性解析 SMILES、分子式、
     环系、芳香性与官能团。这里把 OCL 的解析结果作为命名的唯一结构来源，
     由本地确定性命名器直接给出中文系统名与英文 IUPAC 名；只有本入口
     返回 ok:false 时，调用方才降级到 LLM 翻译。
     若宿主另外加载了 cheminfo 的 iupac-names（window.IUPACNames），
     会优先调用其生成英文 IUPAC 名作为翻译源。 */
  function externalIupacEnglish(smiles) {
    const lib = typeof window !== "undefined" && (window.IUPACNames || window.iupacNames);
    if (!lib || !openChemReady || !OpenChemLib || !smiles) return "";
    try {
      const mol = parseOclSmiles(smiles);
      if (typeof lib.getIupacName === "function") return String(lib.getIupacName(mol) || "");
      if (typeof lib.iupacNameFromMolecule === "function") return String(lib.iupacNameFromMolecule(mol) || "");
    } catch (_) { /* 可选引擎 API 不匹配时静默忽略 */ }
    return "";
  }

  function nameWithOpenChemLib(info) {
    const source = "OpenChemLib " + (OpenChemLib && OpenChemLib.version || "");
    if (!info || !info.ok || !info.canonicalSmiles) {
      return { ok: false, source: source, canonicalSmiles: "", formula: "",
        chineseName: "", iupacEnglish: "", confidence: "" };
    }
    const smi = info.canonicalSmiles;
    const chineseName = deriveSystematicName(info) || "";
    const vague = /有机化合物|未命名分子|碳烯|碳炔|碳烷|碳醇|碳醚|碳酮|碳胺|碳腈|苯系物/.test(chineseName);
    const exact = !!exactLookup("names", EXACT_NAMES, smi);
    const triazineDerivative = detectTriazineDerivative(info);
    const structural = !!(triazineDerivative && triazineDerivative.zh === chineseName);
    const compatible = !!chineseName && validateChineseNameFormula(chineseName, info.formula).valid;
    const deterministic = !!chineseName && !vague && compatible;
    const iupacEnglish = deriveIupacEnglish(info) || "";
    if (!chineseName || (!exact && !structural && !deterministic)) {
      return { ok: false, source: source, canonicalSmiles: smi, formula: info.formula || "",
        chineseName: "", iupacEnglish: iupacEnglish, confidence: "", structural: false };
    }
    return {
      ok: true,
      source: source,
      canonicalSmiles: smi,
      formula: info.formula || "",
      chineseName: chineseName,
      iupacEnglish: iupacEnglish,
      confidence: exact ? "exact" : (structural ? "structural" : "deterministic"),
      structural: structural
    };
  }

  function deriveIupacHint(info) {
    const named = nameWithOpenChemLib(info);
    if (!named || !named.ok) return null;
    return {
      source: named.source,
      canonicalSmiles: named.canonicalSmiles,
      formula: named.formula,
      functionalGroups: (info.functionalGroups || []).slice(),
      ringCount: info.rings || 0,
      aromaticRings: info.aromaticRings || 0,
      iupacEnglish: named.iupacEnglish,
      chineseCandidate: named.chineseName,
      highConfidence: true
    };
  }

  /* ================= 自由基 / 离子检测 ================= */
  function inspectOclElectrons(mol) {
    let radical = 0, netCharge = 0, metal = false;
    if (!mol) return { radicalElectrons: 0, netCharge: 0, hasMetal: false };
    const count = mol.getAllAtoms();
    for (let i = 0; i < count; i++) {
      try {
        radical += Number(mol.getAtomRadical(i) || 0);
        netCharge += Number(mol.getAtomCharge(i) || 0);
      } catch (_) { }
      const z = Number(mol.getAtomicNo(i) || 0);
      // 常见金属/类金属（Na、K、Mg、Ca、Fe、Cu、Zn、Al、Sn、Pb、Hg、Ag、Au、Li、Ba、Mn、Cr、Co、Ni、Ti 等）
      if (z > 0 && z !== 1 && z !== 5 && z !== 6 && z !== 7 && z !== 8 && z !== 9 &&
          z !== 14 && z !== 15 && z !== 16 && z !== 17 && z !== 34 && z !== 35 && z !== 53) {
        metal = true;
      }
    }
    return { radicalElectrons: radical, netCharge: netCharge, hasMetal: metal };
  }

  /* ================= 英文 IUPAC 名 → 中文系统名（本地规则翻译） ================= */
  const EN_CN_STEM = {
    meth: "甲", eth: "乙", prop: "丙", but: "丁", pent: "戊", hex: "己",
    hept: "庚", oct: "辛", non: "壬", dec: "癸", undec: "十一", dodec: "十二",
    tridec: "十三", tetradec: "十四", pentadec: "十五", hexadec: "十六"
  };
  const EN_STEM_RE = "(?:hexadec|pentadec|tetradec|tridec|dodec|undec|dec|non|oct|hept|hex|pent|but|prop|eth|meth)";
  const EN_CN_MULT = { di: "二", tri: "三", tetra: "四", penta: "五", hexa: "六", hepta: "七", octa: "八" };
  const EN_CN_SUB = {
    "methylidene": "亚甲基", "methyl": "甲基", "ethyl": "乙基", "propyl": "丙基", "butyl": "丁基",
    "pentyl": "戊基", "hexyl": "己基", "propan-2-yl": "丙-2-基", "isopropyl": "异丙基",
    "tert-butyl": "叔丁基", "sec-butyl": "仲丁基", "isobutyl": "异丁基", "isopropoxy": "异丙氧基",
    "propan-2-yloxy": "异丙氧基", "methoxy": "甲氧基", "ethoxy": "乙氧基", "propoxy": "丙氧基",
    "butoxy": "丁氧基", "phenoxy": "苯氧基", "ethenoxy": "乙烯氧基", "prop-2-enoxy": "烯丙氧基",
    "fluoro": "氟", "chloro": "氯", "bromo": "溴",
    "iodo": "碘", "amino": "氨基", "hydroxy": "羟基", "oxo": "氧代", "sulfanyl": "巯基",
    "mercapto": "巯基", "nitro": "硝基", "cyano": "氰基", "phenyl": "苯基", "benzyl": "苄基",
    "vinyl": "乙烯基", "ethenyl": "乙烯基", "ethynyl": "乙炔基", "allyl": "烯丙基",
    "acetyl": "乙酰基", "formyl": "甲酰基", "acetamido": "乙酰氨基", "acetylamino": "乙酰氨基",
    "carboxy": "羧基", "methoxycarbonyl": "甲氧羰基", "ethoxycarbonyl": "乙氧羰基",
    "hydroperoxy": "过氧羟基", "azido": "叠氮基", "isocyanato": "异氰酸酯基"
  };
  const EN_CN_COMMON = {
    "formic acid": "甲酸", "acetic acid": "乙酸", "propionic acid": "丙酸", "butyric acid": "丁酸",
    "oxalic acid": "乙二酸", "malonic acid": "丙二酸", "succinic acid": "丁二酸",
    "benzoic acid": "苯甲酸", "benzaldehyde": "苯甲醛", "benzamide": "苯甲酰胺", "benzonitrile": "苯甲腈",
    "phenol": "苯酚", "aniline": "苯胺", "toluene": "甲苯", "styrene": "苯乙烯",
    "acetophenone": "苯乙酮", "anisole": "苯甲醚", "benzyl alcohol": "苯甲醇",
    "benzene": "苯", "naphthalene": "萘", "pyridine": "吡啶", "furan": "呋喃",
    "thiophene": "噻吩", "pyrrole": "吡咯", "imidazole": "咪唑", "pyrimidine": "嘧啶",
    "piperidine": "哌啶", "morpholine": "吗啉", "tetrahydrofuran": "四氢呋喃",
    "oxirane": "环氧乙烷", "ethylene oxide": "环氧乙烷", "biphenyl": "联苯",
    "1,4-dioxane": "1,4-二氧六环", "1,3-dioxane": "1,3-二氧六环", "1,3-dioxolane": "1,3-二氧五环",
    "oxolane": "四氢呋喃", "oxane": "四氢吡喃", "tetrahydropyran": "四氢吡喃",
    "methylamine": "甲胺", "dimethylamine": "二甲胺", "trimethylamine": "三甲胺",
    "ethylamine": "乙胺", "diethylamine": "二乙胺", "triethylamine": "三乙胺",
    "acetone": "丙酮", "acetaldehyde": "乙醛", "formaldehyde": "甲醛",
    "acetonitrile": "乙腈", "acetamide": "乙酰胺", "formamide": "甲酰胺",
    "dimethyl ether": "二甲醚", "diethyl ether": "二乙醚",
    "ethylene": "乙烯", "propylene": "丙烯", "acetylene": "乙炔",
    "glycine": "2-氨基乙酸", "lactic acid": "2-羟基丙酸", "urea": "尿素", "thiourea": "硫脲",
    "ethanolamine": "2-氨基乙醇", "2-aminoethanol": "2-氨基乙醇",
    "acrylonitrile": "丙烯腈", "vinyl acetate": "乙酸乙烯酯", "methyl acetate": "乙酸甲酯",
    "ethyl acetate": "乙酸乙酯", "methyl formate": "甲酸甲酯", "ethyl formate": "甲酸乙酯",
    "methyl benzoate": "苯甲酸甲酯", "ethyl benzoate": "苯甲酸乙酯",
    "methyl propanoate": "丙酸甲酯", "ethyl propanoate": "丙酸乙酯",
    "methyl methanoate": "甲酸甲酯", "ethyl methanoate": "甲酸乙酯",
    "ethyl ethanoate": "乙酸乙酯", "methyl ethanoate": "乙酸甲酯",
    "dimethyl sulfoxide": "二甲基亚砜", "carbon disulfide": "二硫化碳", "urea peroxide": ""
  };
  const EN_CN_ALKYL = {
    "methyl": "甲", "ethyl": "乙", "propyl": "丙", "propan-2-yl": "异丙", "isopropyl": "异丙",
    "butyl": "丁", "tert-butyl": "叔丁", "sec-butyl": "仲丁", "isobutyl": "异丁",
    "pentyl": "戊", "hexyl": "己", "vinyl": "乙烯", "ethenyl": "乙烯", "phenyl": "苯",
    "benzyl": "苄", "allyl": "烯丙", "2-methylpropyl": "异丁", "butan-2-yl": "仲丁",
    "3-methylbutyl": "异戊", "2-methylbutyl": "2-甲基丁"
  };

  function enLocantsToCn(text) {
    return String(text || "").split(",").map(function (x) { return x; }).join(",");
  }

  /* 解析英文 IUPAC 名的取代基前缀，返回 { subs:[{locants,mult,cn}], rest } */
  function parseEnSubstituentPrefix(text) {
    const subKeys = Object.keys(EN_CN_SUB).sort(function (a, b) { return b.length - a.length; });
    const multKeys = ["hexa", "penta", "tetra", "tri", "di"];
    const subs = [];
    let pos = 0;
    while (pos < text.length) {
      const start = pos;
      let locants = [];
      const lm = /^((?:\d+(?:,\d+)*)|(?:[nos])(?:,[nos])*)-/.exec(text.slice(pos));
      if (lm) {
        locants = lm[1].split(",").map(function (x) { return /^[nos]$/.test(x) ? x.toUpperCase() : x; });
        pos += lm[0].length;
      }
      let mult = 1;
      let hit = "";
      for (let k = 0; k < subKeys.length; k++) {
        if (text.startsWith(subKeys[k], pos)) { hit = subKeys[k]; break; }
      }
      if (!hit) {
        for (let m = 0; m < multKeys.length; m++) {
          const mk = multKeys[m];
          if (text.startsWith(mk, pos)) {
            const after = text.slice(pos + mk.length);
            let hit2 = "";
            for (let k = 0; k < subKeys.length; k++) {
              if (after.startsWith(subKeys[k])) { hit2 = subKeys[k]; break; }
            }
            if (hit2) {
              mult = EN_CN_MULT[mk];
              pos += mk.length;
              hit = hit2;
              break;
            }
          }
        }
      }
      if (!hit) { pos = start; break; }
      pos += hit.length;
      if (text.charAt(pos) === "-") pos++;
      subs.push({ locants: locants, mult: mult, cn: EN_CN_SUB[hit] });
      if (pos === start) break;
    }
    return { subs: subs, rest: text.slice(pos) };
  }

  function formatEnSubsCn(subs) {
    const pieces = [];
    for (let i = 0; i < subs.length; i++) {
      const s = subs[i];
      let piece = "";
      if (s.locants && s.locants.length) piece += enLocantsToCn(s.locants.join(",")) + "-";
      piece += (s.mult && s.mult !== 1 ? s.mult : "") + s.cn;
      pieces.push(piece);
    }
    let out = "";
    for (let i = 0; i < pieces.length; i++) {
      if (i > 0 && /^[0-9N]/.test(pieces[i])) out += "-";
      out += pieces[i];
    }
    return out;
  }

  /* 解析英文母体名（如 "hex-2-ene"、"3-methylbutan-2-one" 已剥离前缀后的 "butan-2-one"） */
  function parseEnParentName(rest) {
    let s = String(rest || "").trim();
    if (!s) return "";
    // 常见母体/芳环名
    if (EN_CN_COMMON[s]) return EN_CN_COMMON[s];
    if (s === "benzene") return "苯";
    if (s === "phenol") return "苯酚";
    if (s === "aniline") return "苯胺";
    if (s === "benzoic acid") return "苯甲酸";
    if (s === "benzaldehyde") return "苯甲醛";
    if (s === "benzamide") return "苯甲酰胺";
    if (s === "benzonitrile") return "苯甲腈";
    if (s === "toluene") return "甲苯";

    let cyclo = false;
    let body = s;
    if (/^cyclo/.test(body)) { cyclo = true; body = body.slice(5); }
    const stemMatch = new RegExp("^(" + EN_STEM_RE + ")").exec(body);
    if (!stemMatch) return "";
    const stem = EN_CN_STEM[stemMatch[1]];
    let tail = body.slice(stemMatch[0].length);
    if (!tail) return "";
    // 环烷羧酸 / 环烷甲酰胺 / 环烷甲醛：cyclohexanecarboxylic acid → 环己甲酸
    if (cyclo) {
      const ringGroup = /^(?:ane|an)?(carboxylic acid|carboxamide|carbaldehyde)$/.exec(tail);
      if (ringGroup) {
        const g = { "carboxylic acid": "甲酸", "carboxamide": "甲酰胺", "carbaldehyde": "甲醛" }[ringGroup[1]];
        return "环" + stem + g;
      }
    }

    const suffixes = [
      ["tricarboxylic acid", "carboxylic3"], ["dicarboxylic acid", "carboxylic2"],
      ["carboxylic acid", "carboxylic1"],
      ["dioic acid", "acid2"], ["oic acid", "acid1"],
      ["dinitrile", "nitrile2"], ["nitrile", "nitrile1"],
      ["diamide", "amide2"], ["amide", "amide1"],
      ["diamine", "amine2"], ["amine", "amine1"],
      ["triol", "ol3"], ["diol", "ol2"], ["ol", "ol1"],
      ["dial", "al2"], ["al", "al1"],
      ["dione", "one2"], ["one", "one1"],
      ["triene", "ene3"], ["diene", "ene2"], ["ene", "ene1"],
      ["triyne", "yne3"], ["diyne", "yne2"], ["yne", "yne1"],
      ["ane", "ane"], ["an", "an"]
    ];
    let matched = null;
    for (let i = 0; i < suffixes.length; i++) {
      if (tail.endsWith(suffixes[i][0])) { matched = { suf: suffixes[i][0], code: suffixes[i][1] }; break; }
    }
    if (!matched) return "";
    if (/^carboxylic/.test(matched.code)) return "";

    let middle = tail.slice(0, tail.length - matched.suf.length).replace(/^-+|-+$/g, "");
    const tokens = middle ? middle.split("-") : [];
    const suffixLocants = [];
    const unsat = [];
    for (let i = 0; i < tokens.length; i++) {
      const t = tokens[i];
      if (!t || t === "a" || t === "an" || t === "ane") continue;
      if (/^\d+(?:,\d+)*$/.test(t)) {
        const next = tokens[i + 1];
        if (next === "en" || next === "yn" || next === "ene" || next === "yne") {
          t.split(",").forEach(function (n) { unsat.push({ pos: Number(n), order: /^e/.test(next) ? 2 : 3 }); });
        } else {
          suffixLocants.push(t);
        }
      } else if (t === "en" || t === "yn" || t === "ene" || t === "yne") {
        unsat.push({ pos: 0, order: /^e/.test(t) ? 2 : 3 });
      } else {
        return "";
      }
    }
    const locList = [];
    suffixLocants.forEach(function (t) {
      t.split(",").forEach(function (x) { locList.push(Number(x)); });
    });

    const ring = cyclo ? "环" : "";
    const countMatch = /([123])$/.exec(matched.code);
    const count = countMatch ? Number(countMatch[1]) : 1;
    const base = matched.code.replace(/[123]$/, "");
    const multCn = { 1: "", 2: "二", 3: "三", 4: "四" };
    const unsatPositions = unsat.filter(function (u) { return u.pos; }).map(function (u) { return u.pos; });
    const unsatStr = unsatPositions.length
      ? "-" + unsatPositions.join(",") + "-" + (unsat[0].order === 3 ? "炔" : "烯")
      : "";
    const stemPart = ring + stem + unsatStr;

    if (base === "ane" || base === "an") return ring + stem + "烷";
    if (base === "ene" || base === "yne") {
      const order = base === "ene" ? 2 : 3;
      let pos = [];
      if (locList.length) pos = locList.slice();
      else if (unsat.length && unsat.some(function (u) { return u.pos; })) pos = unsat.map(function (u) { return u.pos; }).filter(Boolean);
      else if (count > 1) pos = [];
      else pos = [];
      const locStr = pos.length ? pos.join(",") + "-" : "";
      return ring + stem + (locStr ? "-" + locStr : "") + (multCn[count] || "") + (order === 2 ? "烯" : "炔");
    }
    if (base === "ol") {
      if (count > 1) {
        const def = []; for (let k = 1; k <= count; k++) def.push(k);
        const isDefault = locList.length === count && locList.every(function (v, idx) { return v === def[idx]; });
        if ((!locList.length || isDefault) && !unsatStr) return ring + stem + multCn[count] + "醇";
        const locPart = locList.length ? "-" + locList.join(",") + "-" : "";
        return stemPart + locPart + multCn[count] + "醇";
      }
      return stemPart + (locList.length ? "-" + locList[0] + "-" : "") + "醇";
    }
    if (base === "al") {
      if (count > 1) return stem + multCn[count] + "醛";
      return stemPart + "醛";
    }
    if (base === "one") {
      if (count > 1) {
        if (locList.length) return stem + "-" + locList.join(",") + "-" + multCn[count] + "酮";
        return stem + multCn[count] + "酮";
      }
      if (locList.length) return stemPart + "-" + locList[0] + "-酮";
      if (cyclo) return stemPart + "酮";
      return stem === "丙" ? "丙酮" : stem + "-2-酮";
    }
    if (base === "acid") {
      if (count > 1) return stem + multCn[count] + "酸";
      return stemPart + "酸";
    }
    if (base === "amine") {
      if (count > 1) {
        if (count === 2 && !unsatStr) {
          const isDefault = locList.length === 2 && locList[0] === 1 && locList[1] === locList[1];
          if (!locList.length || isDefault) return ring + stem + "二胺";
        }
        const locPart = locList.length ? "-" + locList.join(",") + "-" : "";
        return stemPart + locPart + multCn[count] + "胺";
      }
      return stemPart + (locList.length ? "-" + locList[0] + "-" : "") + "胺";
    }
    if (base === "amide") {
      if (count > 1) return stem + multCn[count] + "酰胺";
      return stemPart + "酰胺";
    }
    if (base === "nitrile") {
      if (count > 1) return stem + multCn[count] + "腈";
      return stemPart + "腈";
    }
    return "";
  }

  /* 把英文 IUPAC 名按规则翻译为中文系统名；失败返回空串（交由 LLM 或原英文显示）。 */
  function translateEnglishIupacToChinese(name, formula) {
    let text = String(name || "").trim().toLowerCase().replace(/\s+/g, " ").replace(/[–—]/g, "-");
    if (!text || !/[a-z]/.test(text)) return "";
    let stereo = "";
    const sm = /^\(([^)]+)\)-?/.exec(text);
    if (sm) {
      const inner = sm[1];
      if (/^(?:\d*[EZRS])(?:,\d*[EZRS])*$/i.test(inner) || inner === "±" || inner === "+/-") {
        stereo = "(" + inner.toUpperCase() + ")-";
        text = text.slice(sm[0].length);
      }
    }
    const finish = function (cn) {
      if (!cn) return "";
      const out = stereo ? stereo + cn : cn;
      if (formula && typeof validateChineseNameFormula === "function") {
        if (!validateChineseNameFormula(out, formula).valid) return "";
      }
      return out;
    };
    if (EN_CN_COMMON[text]) return finish(EN_CN_COMMON[text]);
    // 二甲苯的常见写法：1,4-xylene / p-xylene
    let xm = /^(\d),?(\d)-xylene$/.exec(text);
    if (xm) return finish(xm[1] + "," + xm[2] + "-二甲基苯");
    if (/^[omp]-xylene$/.test(text)) return finish({ o: "1,2-", m: "1,3-", p: "1,4-" }[text.charAt(0)] + "二甲基苯");
    if (text === "xylene") return finish("二甲苯");

    // 酯：ethyl acetate / methyl benzoate / ethyl 2-methylpropanoate
    let em = /^([a-z0-9,\-]+) ([a-z0-9,\-]*(?:acetate|formate|benzoate|oate))$/.exec(text);
    if (em) {
      const alkylCn = EN_CN_ALKYL[em[1]];
      const acidWord = em[2];
      if (alkylCn) {
        let acidEn = "";
        if (acidWord === "acetate") acidEn = "acetic acid";
        else if (acidWord === "formate") acidEn = "formic acid";
        else if (acidWord === "benzoate") acidEn = "benzoic acid";
        else if (acidWord === "propanoate") acidEn = "propanoic acid";
        else if (acidWord === "butanoate") acidEn = "butanoic acid";
        else if (/oate$/.test(acidWord)) acidEn = acidWord.replace(/oate$/, "oic acid");
        if (acidEn) {
          const acidCn = EN_CN_COMMON[acidEn] || translateEnglishIupacToChinese(acidEn, "");
          if (acidCn) return finish(acidCn + alkylCn + "酯");
        }
      }
    }
    // 简单醚：dimethyl ether / ethyl methyl ether
    if (text === "dimethyl ether") return finish("二甲醚");
    if (text === "diethyl ether") return finish("二乙醚");

    // 取代基前缀 + 母体
    const pref = parseEnSubstituentPrefix(text);
    let rest = pref.rest;
    if (!rest) return "";
    // 处理 "acid" 被前缀分割后可能残留的连字符
    rest = rest.replace(/^-+/, "");
    let parentCn = parseEnParentName(rest);
    if (!parentCn) return "";
    return finish(formatEnSubsCn(pref.subs) + parentCn);
  }

  /* ================= 中文系统命名 → SMILES（离线规则解析） ================= */
  const CN_NUM = { "一": 1, "二": 2, "三": 3, "四": 4, "五": 5, "六": 6, "七": 7, "八": 8, "九": 9, "十": 10 };
  const CN_STEM_TABLE = [
    ["二十", 20], ["十九", 19], ["十八", 18], ["十七", 17], ["十六", 16],
    ["十五", 15], ["十四", 14], ["十三", 13], ["十二", 12], ["十一", 11],
    ["癸", 10], ["壬", 9], ["辛", 8], ["庚", 7], ["己", 6], ["戊", 5],
    ["丁", 4], ["丙", 3], ["乙", 2], ["甲", 1]
  ];
  const CN_SUBSTITUENT_TOKENS = [
    ["三氟甲基", "C(F)(F)F"], ["二氟甲基", "C(F)F"], ["三氯甲基", "C(Cl)(Cl)Cl"],
    ["二甲基氨基", "N(C)C"], ["二甲氨基", "N(C)C"], ["二乙氨基", "N(CC)CC"],
    ["甲基氨基", "NC"], ["甲氨基", "NC"], ["乙氨基", "NCC"],
    ["异丙基", "C(C)C"], ["叔丁基", "C(C)(C)C"], ["仲丁基", "C(C)CC"], ["异丁基", "CC(C)C"],
    ["环己基", "C1CCCCC1"], ["环戊基", "C1CCCC1"], ["环丁基", "C1CCC1"], ["环丙基", "C1CC1"],
    ["乙烯基", "C=C"], ["乙炔基", "C#C"], ["烯丙基", "C=CC"],
    ["甲氧基", "OC"], ["乙氧基", "OCC"], ["丙氧基", "OCCC"], ["异丙氧基", "OC(C)C"],
    ["苯氧基", "Oc1ccccc1"], ["乙酰氨基", "NC(=O)C"], ["乙酰基", "C(=O)C"], ["甲酰基", "C=O"],
    ["甲氧羰基", "C(=O)OC"], ["乙氧羰基", "C(=O)OCC"], ["氰基", "C#N"],
    ["硝基", "[N+](=O)[O-]"], ["氨基", "N"], ["羟基", "O"], ["巯基", "S"],
    ["苯基", "c1ccccc1"], ["苄基", "Cc1ccccc1"],
    ["甲基", "C"], ["乙基", "CC"], ["丙基", "CCC"], ["丁基", "CCCC"], ["戊基", "CCCCC"], ["己基", "CCCCCC"],
    ["氟", "F"], ["氯", "Cl"], ["溴", "Br"], ["碘", "I"]
  ];
  const CN_SUB_SORTED = CN_SUBSTITUENT_TOKENS.slice().sort(function (a, b) { return b[0].length - a[0].length; });
  const CN_AROMATIC_GROUPS = {
    "": "", "酚": "O", "胺": "N",
    "甲酸": "C(=O)O", "乙酸": "CC(=O)O", "丙酸": "CCC(=O)O",
    "甲醛": "C=O", "乙醛": "CC=O",
    "甲腈": "C#N", "乙腈": "CC#N",
    "甲酰胺": "C(=O)N", "甲醇": "CO", "乙醇": "CCO",
    "甲醚": "OC", "乙醚": "OCC", "乙酮": "C(=O)C",
    "乙烯": "C=C", "乙炔": "C#C", "甲酰氯": "C(=O)Cl"
  };
  const CN_ALKYL_SMILES = {
    "甲": "C", "乙": "CC", "丙": "CCC", "异丙": "C(C)C", "丁": "CCCC",
    "异丁": "CC(C)C", "仲丁": "C(C)CC", "叔丁": "C(C)(C)C", "戊": "CCCCC",
    "己": "CCCCCC", "乙烯": "C=C", "苯": "c1ccccc1", "苄": "Cc1ccccc1"
  };

  function matchCnStemAt(text, pos) {
    for (let i = 0; i < CN_STEM_TABLE.length; i++) {
      const stem = CN_STEM_TABLE[i][0];
      if (text.startsWith(stem, pos)) return { n: CN_STEM_TABLE[i][1], len: stem.length };
    }
    return null;
  }
  function endsWithCnStem(text) {
    if (!text) return false;
    for (let i = 0; i < CN_STEM_TABLE.length; i++) {
      if (text.endsWith(CN_STEM_TABLE[i][0])) return true;
    }
    return false;
  }
  function matchCnSubstituentAt(text, pos) {
    for (let i = 0; i < CN_SUB_SORTED.length; i++) {
      const name = CN_SUB_SORTED[i][0];
      if (text.startsWith(name, pos)) return { name: name, smiles: CN_SUB_SORTED[i][1], length: name.length };
    }
    return null;
  }
  function isCnParentStart(text, pos) {
    const s = text.slice(pos);
    if (!s) return true;
    if (s.charAt(0) === "苯" && !s.startsWith("苯基")) return true;
    if (s.charAt(0) === "环") {
      return /^环(?:二十|十[一二三四五六七八九]?|[甲乙丙丁戊己庚辛壬癸])(?:烷|烯|炔|醇|醛|酮|胺|酸|甲酸|甲|$|-|\d)/.test(s);
    }
    if (/^\d+(?:,\d+)*-(?:环)?(?:二十|十[一二三四五六七八九]?|[甲乙丙丁戊己庚辛壬癸])(?=$|[-0-9]|烷|烯|炔|醇|醛|酮|酸|胺|酰胺|腈)/.test(s)) return true;
    const st = matchCnStemAt(s, 0);
    if (st) {
      const next = s.slice(st.len);
      if (!next) return true;
      if (/^[-0-9]/.test(next)) return true;
      if (/^(烷|烯|炔|二烯|二炔|醇|醛|酮|酸|胺|酰胺|腈|甲酸)/.test(next)) return true;
    }
    return false;
  }
  function scanCnSubstituentsAll(text) {
    const items = [];
    let pos = 0;
    while (pos < text.length) {
      const start = pos;
      let loc = { nums: [], letters: [] };
      const lm = /^((?:\d+(?:,\d+)*|[NOS])(?:,(?:\d+|[NOS]))*)-?/.exec(text.slice(pos));
      if (lm) {
        lm[1].split(",").forEach(function (x) {
          if (/^\d+$/.test(x)) loc.nums.push(Number(x));
          else loc.letters.push(x.toUpperCase());
        });
        pos += lm[0].length;
      }
      let tok = matchCnSubstituentAt(text, pos);
      let mult = 1;
      if (!tok) {
        const mm = /^([二三四五六])/.exec(text.slice(pos));
        if (mm) {
          const t2 = matchCnSubstituentAt(text, pos + mm[0].length);
          if (t2) { mult = CN_NUM[mm[1]]; pos += mm[0].length; tok = t2; }
        }
      }
      if (!tok) return null;
      pos += tok.length;
      if (text.charAt(pos) === "-") pos++;
      items.push({ locants: loc.nums, letters: loc.letters, count: mult, smiles: tok.smiles });
      if (pos === start) return null;
    }
    return items;
  }
  function parseCnSubstituted(text) {
    const items = [];
    let pos = 0;
    while (pos < text.length && !isCnParentStart(text, pos)) {
      const start = pos;
      let loc = { nums: [], letters: [] };
      const lm = /^((?:\d+(?:,\d+)*|[NOS])(?:,(?:\d+|[NOS]))*)-?/.exec(text.slice(pos));
      if (lm) {
        lm[1].split(",").forEach(function (x) {
          if (/^\d+$/.test(x)) loc.nums.push(Number(x));
          else loc.letters.push(x.toUpperCase());
        });
        pos += lm[0].length;
      }
      let tok = matchCnSubstituentAt(text, pos);
      let mult = 1;
      if (!tok) {
        const mm = /^([二三四五六])/.exec(text.slice(pos));
        if (mm) {
          const t2 = matchCnSubstituentAt(text, pos + mm[0].length);
          if (t2) { mult = CN_NUM[mm[1]]; pos += mm[0].length; tok = t2; }
        }
      }
      if (!tok) { pos = start; break; }
      pos += tok.length;
      if (text.charAt(pos) === "-") pos++;
      items.push({ locants: loc.nums, letters: loc.letters, count: mult, smiles: tok.smiles });
      if (pos === start) break;
    }
    return { items: items, rest: text.slice(pos) };
  }
  function extractCnSuffix(s, suffix) {
    if (!s.endsWith(suffix)) return null;
    let core = s.slice(0, s.length - suffix.length);
    if (!core) return null;
    let mult = 1;
    const last = core.slice(-1);
    if (/^[二三四五六]$/.test(last) && endsWithCnStem(core.slice(0, -1))) {
      mult = CN_NUM[last];
      core = core.slice(0, -1);
    }
    return { core: core, mult: mult };
  }
  function parseCnTail(tail) {
    const t = String(tail || "").replace(/^-+|-+$/g, "");
    if (!t) return { locants: [], unsat: [] };
    const tokens = t.split("-").filter(function (x) { return x !== ""; });
    const locants = [], unsat = [];
    for (let i = 0; i < tokens.length; i++) {
      const tok = tokens[i];
      if (/^\d+(?:,\d+)*$/.test(tok)) {
        const next = tokens[i + 1];
        if (next === "烯" || next === "炔") {
          tok.split(",").forEach(function (x) { unsat.push({ pos: Number(x), order: next === "烯" ? 2 : 3 }); });
          i++;
        } else {
          tok.split(",").forEach(function (x) { locants.push(Number(x)); });
        }
      } else if (tok === "烯" || tok === "炔") {
        unsat.push({ pos: 0, order: tok === "烯" ? 2 : 3 });
      } else {
        return null;
      }
    }
    return { locants: locants, unsat: unsat };
  }
  function parseCnParentCore(core, suffixType, suffixMult) {
    let s = String(core || "").replace(/-+$/g, "");
    if (!s) return null;
    let preLocants = [];
    const lm = /^(\d+(?:,\d+)*)-(?=(?:环)?(?:二十|十[一二三四五六七八九]?|[甲乙丙丁戊己庚辛壬癸]))/.exec(s);
    if (lm) {
      preLocants = lm[1].split(",").map(Number);
      s = s.slice(lm[0].length);
    }
    let ring = false;
    if (s.charAt(0) === "环") { ring = true; s = s.slice(1); }
    const st = matchCnStemAt(s, 0);
    if (!st) return null;
    const n = st.n;
    let tail = s.slice(st.len);
    let ringCarboxyl = false;
    if (ring && suffixType === "acid" && tail === "甲") { ringCarboxyl = true; tail = ""; }
    if (ring && (suffixType === "amide" || suffixType === "al") && tail === "甲") { ringCarboxyl = true; tail = ""; }
    let locants = preLocants.slice();
    let unsat = [];
    if (tail) {
      const parsed = parseCnTail(tail);
      if (!parsed) return null;
      if (parsed.locants.length) locants = locants.concat(parsed.locants);
      unsat = parsed.unsat;
    }
    return {
      ring: ring, n: n, suffixType: suffixType, suffixMult: suffixMult || 1,
      locants: locants, unsat: unsat, ringCarboxyl: ringCarboxyl
    };
  }
  function parseCnHydrocarbon(rest) {
    let s = String(rest || "").replace(/-+$/g, "");
    if (!s) return null;
    let preLocants = [];
    const lm = /^(\d+(?:,\d+)*)-(?=(?:环)?(?:二十|十[一二三四五六七八九]?|[甲乙丙丁戊己庚辛壬癸]))/.exec(s);
    if (lm) { preLocants = lm[1].split(",").map(Number); s = s.slice(lm[0].length); }
    let ring = false;
    if (s.charAt(0) === "环") { ring = true; s = s.slice(1); }
    const st = matchCnStemAt(s, 0);
    if (!st) return null;
    const n = st.n;
    let tail = s.slice(st.len).replace(/^-+|-+$/g, "");
    if (!tail) return null;
    let locants = preLocants.slice();
    let t = tail;
    const tm = /^(\d+(?:,\d+)*)-?(.*)$/.exec(t);
    if (tm) {
      locants = locants.concat(tm[1].split(",").map(Number));
      t = tm[2];
    }
    const sm = /^([二三四五]?)(烷|烯|炔)$/.exec(t);
    if (!sm) return null;
    const mult = sm[1] ? CN_NUM[sm[1]] : 1;
    const type = sm[2];
    const unsat = [];
    if (type === "烷") {
      if (mult !== 1) return null;
    } else {
      const order = type === "烯" ? 2 : 3;
      if (!locants.length) {
        if (mult === 1) locants = [1];
        else if (mult === 2) locants = n === 3 ? [1, 2] : [1, 3];
        else return null;
      }
      if (locants.length !== mult) return null;
      for (let i = 0; i < locants.length; i++) {
        const p = locants[i];
        if (p < 1 || p >= n) return null;
        unsat.push({ pos: p, order: order });
      }
    }
    return { ring: ring, n: n, suffixType: "hc", suffixMult: 1, locants: [], unsat: unsat };
  }
  function pickRingDigit(strings) {
    const joined = strings.join("|");
    for (let d = 1; d <= 9; d++) {
      if (joined.indexOf(String(d)) < 0) return String(d);
    }
    return "%10";
  }
  function collectCnItemBranches(items, suffixType, n, locs) {
    const carbonSubs = {}, nSubs = [];
    for (let k = 0; k < items.length; k++) {
      const item = items[k];
      if (item.letters.length && item.letters.indexOf("N") >= 0) {
        if (suffixType !== "amine" && suffixType !== "amide") return null;
        for (let j = 0; j < item.count; j++) nSubs.push(item.smiles);
        continue;
      }
      if (item.letters.length) return null;
      let itemLocs = item.locants.slice();
      if (!itemLocs.length) {
        if (item.count !== 1) {
          if (n === 1) {
            itemLocs = [];
            for (let j = 0; j < item.count; j++) itemLocs.push(1);
          } else {
            return null;
          }
        } else {
          itemLocs = [1];
        }
      }
      if (itemLocs.length === 1 && item.count > 1) {
        const arr = [];
        for (let j = 0; j < item.count; j++) arr.push(itemLocs[0]);
        itemLocs = arr;
      }
      if (itemLocs.length !== item.count) return null;
      for (let j = 0; j < itemLocs.length; j++) {
        const p = itemLocs[j];
        if (p < 1 || p > n) return null;
        if (!carbonSubs[p]) carbonSubs[p] = [];
        carbonSubs[p].push(item.smiles);
      }
    }
    // 羧酸/酰胺/醛/腈的端基碳不能再挂取代基
    if (suffixType === "acid" || suffixType === "amide" || suffixType === "nitrile" || suffixType === "al") {
      for (let i = 0; i < locs.length; i++) {
        if (carbonSubs[locs[i]] && carbonSubs[locs[i]].length) return null;
      }
    }
    return { carbonSubs: carbonSubs, nSubs: nSubs };
  }
  function buildCnChain(desc, items) {
    const n = desc.n;
    const suffixType = desc.suffixType;
    const count = desc.suffixMult || 1;
    let locs = (desc.locants || []).slice();
    if (suffixType && suffixType !== "hc") {
      if (!locs.length) {
        if (suffixType === "acid" || suffixType === "amide" || suffixType === "nitrile" || suffixType === "al") {
          locs = count === 1 ? [1] : [1, n];
        } else if (suffixType === "one") {
          if (count === 1) locs = [n >= 3 ? 2 : 1];
          else locs = n >= 5 ? [2, 4] : [2, 3];
        } else if (suffixType === "ol") {
          if (count === 1) locs = [1];
          else if (count === 2) locs = [1, 2];
          else { locs = []; for (let k = 1; k <= count; k++) locs.push(k); }
        } else if (suffixType === "amine") {
          if (count === 1) locs = [1];
          else if (count === 2) locs = [1, n];
          else { locs = []; for (let k = 1; k <= count; k++) locs.push(k); }
        }
      }
      if (locs.length !== count) return null;
    } else {
      locs = [];
    }
    for (let i = 0; i < locs.length; i++) if (locs[i] < 1 || locs[i] > n) return null;
    const bondOrder = {};
    const unsat = desc.unsat || [];
    for (let i = 0; i < unsat.length; i++) {
      const u = unsat[i];
      if (!u.pos || u.pos < 1 || u.pos >= n) return null;
      bondOrder[u.pos] = u.order;
    }
    const col = collectCnItemBranches(items, suffixType, n, locs);
    if (!col) return null;
    const carbonSubs = col.carbonSubs, nSubs = col.nSubs;
    const nBranch = nSubs.map(function (s) { return "(" + s + ")"; }).join("");
    const tokens = [];
    for (let i = 1; i <= n; i++) {
      let token = "C";
      if (locs.indexOf(i) >= 0) {
        if (suffixType === "acid") {
          if (desc.acylChloride) token = "C(=O)(Cl)";
          else if (desc.esterAlkyl) token = "C(=O)(O" + desc.esterAlkyl + ")";
          else token = "C(=O)(O)";
        } else if (suffixType === "amide") {
          token = "C(=O)(N" + nBranch + ")";
        } else if (suffixType === "nitrile") {
          if (n <= 1) return null;
          if (i === 1) token = "N#C";
          else if (i === n) token = "C#N";
          else return null;
        } else if (suffixType === "al") {
          token = i === 1 ? "C(=O)" : "C=O";
        } else if (suffixType === "one") {
          token = "C(=O)";
        } else if (suffixType === "ol") {
          token = "C(O)";
        } else if (suffixType === "amine") {
          token = "C(N" + nBranch + ")";
        }
      }
      const subs = carbonSubs[i] || [];
      for (let j = 0; j < subs.length; j++) token += "(" + subs[j] + ")";
      tokens.push(token);
    }
    let smi = "";
    for (let i = 1; i <= n; i++) {
      smi += tokens[i - 1];
      if (i < n) {
        const ord = bondOrder[i] || 1;
        smi += ord === 2 ? "=" : (ord === 3 ? "#" : "");
      }
    }
    return smi;
  }
  function buildCnRing(desc, items) {
    const n = desc.n;
    const suffixType = desc.suffixType;
    const count = desc.suffixMult || 1;
    let locs = (desc.locants || []).slice();
    if (suffixType && suffixType !== "hc") {
      if (!locs.length) locs = [1];
      if (count > 1 && locs.length === 1) {
        const arr = [];
        for (let k = 0; k < count; k++) arr.push(locs[0] + k);
        locs = arr;
      }
      if (locs.length !== count) return null;
    } else {
      locs = [];
    }
    for (let i = 0; i < locs.length; i++) if (locs[i] < 1 || locs[i] > n) return null;
    const bondOrder = {};
    const unsat = desc.unsat || [];
    for (let i = 0; i < unsat.length; i++) {
      const u = unsat[i];
      if (!u.pos || u.pos < 1 || u.pos >= n) return null;
      bondOrder[u.pos] = u.order;
    }
    const col = collectCnItemBranches(items, suffixType, n, locs);
    if (!col) return null;
    const carbonSubs = col.carbonSubs, nSubs = col.nSubs;
    const nBranch = nSubs.map(function (s) { return "(" + s + ")"; }).join("");
    // 环上主官能团
    const groupAt = {};
    if (suffixType === "ol") groupAt[locs[0]] = "(O)";
    else if (suffixType === "one") groupAt[locs[0]] = "(=O)";
    else if (suffixType === "amine") groupAt[locs[0]] = "(N" + nBranch + ")";
    else if (suffixType === "acid" || desc.ringCarboxyl) {
      if (desc.acylChloride) groupAt[locs[0]] = "(C(=O)Cl)";
      else if (desc.esterAlkyl) groupAt[locs[0]] = "(C(=O)(O" + desc.esterAlkyl + "))";
      else groupAt[locs[0]] = suffixType === "amide" ? "(C(=O)N" + nBranch + ")" : (suffixType === "al" ? "(C=O)" : "(C(=O)O)");
    } else if (suffixType === "amide") {
      groupAt[locs[0]] = "(C(=O)N" + nBranch + ")";
    } else if (suffixType === "al") {
      groupAt[locs[0]] = "(C=O)";
    } else if (suffixType && suffixType !== "hc") {
      return null;
    }
    const branches = [];
    for (let i = 1; i <= n; i++) {
      const list = [];
      if (groupAt[i]) list.push(groupAt[i]);
      const subs = carbonSubs[i] || [];
      for (let j = 0; j < subs.length; j++) list.push("(" + subs[j] + ")");
      branches.push(list.join(""));
    }
    const digit = pickRingDigit(branches);
    const tokens = [];
    for (let i = 1; i <= n; i++) {
      let token = "C";
      if (i === 1 || i === n) token += digit;
      token += branches[i - 1];
      tokens.push(token);
    }
    let smi = "";
    for (let i = 1; i <= n; i++) {
      smi += tokens[i - 1];
      if (i < n) {
        const ord = bondOrder[i] || 1;
        smi += ord === 2 ? "=" : (ord === 3 ? "#" : "");
      }
    }
    return smi;
  }
  function buildCnAromatic(groupSmiles, items) {
    let group = groupSmiles || "";
    const carbonSubs = {};
    let nextPos = group ? 2 : 1;
    for (let k = 0; k < items.length; k++) {
      const item = items[k];
      if (item.letters.length && item.letters.indexOf("N") >= 0) {
        if (!/N$/.test(group) && !/N\(/.test(group)) return null;
        for (let j = 0; j < item.count; j++) group += "(" + item.smiles + ")";
        continue;
      }
      if (item.letters.length) return null;
      let itemLocs = item.locants.slice();
      if (!itemLocs.length) {
        itemLocs = [];
        for (let j = 0; j < item.count; j++) {
          itemLocs.push(nextPos);
          nextPos++;
        }
      } else if (itemLocs.length === 1 && item.count > 1) {
        const arr = [];
        for (let j = 0; j < item.count; j++) arr.push(itemLocs[0]);
        itemLocs = arr;
      }
      if (itemLocs.length !== item.count) return null;
      for (let j = 0; j < itemLocs.length; j++) {
        const p = itemLocs[j];
        if (p < 1 || p > 6) return null;
        if (!carbonSubs[p]) carbonSubs[p] = [];
        carbonSubs[p].push(item.smiles);
      }
    }
    const branches = {};
    for (let p = 1; p <= 6; p++) branches[p] = "";
    if (group) branches[1] += "(" + group + ")";
    for (let p = 1; p <= 6; p++) {
      const subs = carbonSubs[p] || [];
      for (let j = 0; j < subs.length; j++) branches[p] += "(" + subs[j] + ")";
    }
    const digit = pickRingDigit(Object.keys(branches).map(function (k) { return branches[k]; }));
    let smi = "";
    for (let p = 1; p <= 6; p++) {
      let token = "c";
      if (p === 1 || p === 6) token += digit;
      token += branches[p];
      smi += token;
    }
    return smi;
  }
  function tryParseCnAromatic(s) {
    const idx = s.indexOf("苯");
    if (idx < 0) return null;
    const prefix = s.slice(0, idx);
    const suffix = s.slice(idx + 1);
    if (!(suffix in CN_AROMATIC_GROUPS)) return null;
    let items = [];
    if (prefix) {
      // 邻/间/对 位次：邻=1,2；间=1,3；对=1,4
      const ortho = /^(邻|间|对)(.+)$/.exec(prefix);
      if (ortho) {
        const offset = ortho[1] === "邻" ? 1 : (ortho[1] === "间" ? 2 : 3);
        let inner = scanCnSubstituentsAll(ortho[2]);
        if (!inner) {
          const simple2 = /^([二三四]?)(甲|乙|丙|丁|戊|己|异丙|叔丁)$/.exec(ortho[2]);
          if (simple2 && CN_ALKYL_SMILES[simple2[2]]) {
            const cnt = simple2[1] ? CN_NUM[simple2[1]] : 1;
            inner = [{ locants: [], letters: [], count: cnt, smiles: CN_ALKYL_SMILES[simple2[2]] }];
          }
        }
        if (!inner) return null;
        if (inner.length === 1 && inner[0].count === 2) {
          inner[0].locants = [1, 1 + offset];
        } else {
          return null;
        }
        items = inner;
      } else {
        items = scanCnSubstituentsAll(prefix);
        if (!items) {
          // 甲苯 / 乙苯 / 异丙苯 / 二甲苯 这类省略“基”的写法
          const simple = /^([二三四]?)(甲|乙|丙|丁|戊|己|异丙|叔丁)$/.exec(prefix);
          if (simple && CN_ALKYL_SMILES[simple[2]]) {
            const cnt = simple[1] ? CN_NUM[simple[1]] : 1;
            items = [{ locants: [], letters: [], count: cnt, smiles: CN_ALKYL_SMILES[simple[2]] }];
          } else {
            return null;
          }
        }
      }
    }
    return buildCnAromatic(CN_AROMATIC_GROUPS[suffix], items);
  }
  function parseChineseAcidToSmiles(acidName, mode) {
    const idx = acidName.indexOf("苯");
    if (idx >= 0) {
      const prefix = acidName.slice(0, idx);
      const suffix = acidName.slice(idx + 1);
      if ((suffix in CN_AROMATIC_GROUPS) && /C\(=O\)O$/.test(CN_AROMATIC_GROUPS[suffix])) {
        let group = CN_AROMATIC_GROUPS[suffix];
        if (mode && mode.esterAlkyl) group = group.replace(/C\(=O\)O$/, "C(=O)(O" + mode.esterAlkyl + ")");
        else if (mode && mode.acylChloride) group = group.replace(/C\(=O\)O$/, "C(=O)(Cl)");
        let items = [];
        if (prefix) {
          items = scanCnSubstituentsAll(prefix);
          if (!items) return null;
        }
        return buildCnAromatic(group, items);
      }
    }
    const ext = extractCnSuffix(acidName, "酸");
    if (!ext) return null;
    const subs = parseCnSubstituted(ext.core);
    if (!subs) return null;
    const desc = parseCnParentCore(subs.rest, "acid", ext.mult);
    if (!desc) return null;
    if (mode) {
      if (mode.esterAlkyl) {
        if ((desc.suffixMult || 1) !== (mode.esterCount || 1)) return null;
        desc.esterAlkyl = mode.esterAlkyl;
      }
      if (mode.acylChloride) desc.acylChloride = true;
    }
    return desc.ring ? buildCnRing(desc, subs.items) : buildCnChain(desc, subs.items);
  }
  function parseCnFunctional(s, suffix, type) {
    const ext = extractCnSuffix(s, suffix);
    if (!ext) return null;
    const subs = parseCnSubstituted(ext.core);
    if (!subs) return null;
    const desc = parseCnParentCore(subs.rest, type, ext.mult);
    if (!desc) return null;
    return desc.ring ? buildCnRing(desc, subs.items) : buildCnChain(desc, subs.items);
  }
  function buildCnEster(acidPart, alcoholPart) {
    let mult = 1;
    let part = alcoholPart;
    if (/^[二三四]$/.test(part.charAt(0))) { mult = CN_NUM[part.charAt(0)]; part = part.slice(1); }
    const alkyl = CN_ALKYL_SMILES[part];
    if (!alkyl) return null;
    return parseChineseAcidToSmiles(acidPart, { esterAlkyl: alkyl, esterCount: mult });
  }
  function parseCnEther(s) {
    const core = s.slice(0, -1);
    if (!core) return null;
    const dm = /^二(.+)$/.exec(core);
    if (dm) {
      const part = dm[1];
      if (CN_ALKYL_SMILES[part]) {
        const a = CN_ALKYL_SMILES[part];
        return a + "O" + a;
      }
      if (part === "苯") return "c1ccccc1Oc1ccccc1";
      return null;
    }
    if (core === "甲" || core === "乙") {
      const a = CN_ALKYL_SMILES[core];
      return a + "O" + a;
    }
    const keys = Object.keys(CN_ALKYL_SMILES).sort(function (a, b) { return b.length - a.length; });
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      if (core.startsWith(k)) {
        const rest = core.slice(k.length);
        if (CN_ALKYL_SMILES[rest]) return CN_ALKYL_SMILES[k] + "O" + CN_ALKYL_SMILES[rest];
        if (rest === "苯") return CN_ALKYL_SMILES[k] + "Oc1ccccc1";
      }
    }
    if (core.endsWith("苯")) {
      const rest = core.slice(0, -1);
      if (CN_ALKYL_SMILES[rest]) return "c1ccccc1O" + CN_ALKYL_SMILES[rest];
    }
    return null;
  }

  /* 中文系统命名 → SMILES；无法解析返回空串。 */
  function parseChineseSystematicName(input) {
    let s = String(input || "").replace(/[\uFF01-\uFF5E]/g, function (ch) {
      return String.fromCharCode(ch.charCodeAt(0) - 0xFEE0);
    }).replace(/\u3000/g, " ").replace(/（/g, "(").replace(/）/g, ")")
      .replace(/[—–‐‑]/g, "-").replace(/，/g, ",").replace(/\s+/g, "").trim();
    if (!s || s.length < 2 || s.length > 40) return "";
    if (/[()\[\]]/.test(s)) return "";
    if (/[A-Za-z]/.test(s.replace(/^[NOS](?:,[NOS])*-?/, ""))) return "";
    if (/[吡嘧嗪唑吩噻喃喹吲哚萘蒽菲嘌呤胍脒脲]/.test(s)) return "";
    let smi = "";
    let m = /^(.+?酸)(.+?酯)$/.exec(s);
    if (m) {
      smi = buildCnEster(m[1], m[2].slice(0, -1));
      if (smi) return smi;
    }
    m = /^(.+)酰氯$/.exec(s);
    if (m) {
      let acidPart = m[1];
      if (!/酸$/.test(acidPart)) acidPart += "酸";
      smi = parseChineseAcidToSmiles(acidPart, { acylChloride: true });
      if (smi) return smi;
    }
    smi = tryParseCnAromatic(s);
    if (smi) return smi;
    m = /^([二三])(甲|乙|丙|丁|异丙)胺$/.exec(s);
    if (m) {
      const mult = CN_NUM[m[1]];
      const alkyl = CN_ALKYL_SMILES[m[2]];
      if (alkyl) {
        let out = "N";
        for (let k = 0; k < mult; k++) out += "(" + alkyl + ")";
        return out;
      }
    }
    if (s.endsWith("醚")) {
      smi = parseCnEther(s);
      if (smi) return smi;
    }
    if (s.endsWith("酸")) { smi = parseChineseAcidToSmiles(s, null); if (smi) return smi; }
    if (s.endsWith("醛")) { smi = parseCnFunctional(s, "醛", "al"); if (smi) return smi; }
    if (s.endsWith("酮")) { smi = parseCnFunctional(s, "酮", "one"); if (smi) return smi; }
    if (s.endsWith("酰胺")) { smi = parseCnFunctional(s, "酰胺", "amide"); if (smi) return smi; }
    if (s.endsWith("腈")) { smi = parseCnFunctional(s, "腈", "nitrile"); if (smi) return smi; }
    if (s.endsWith("醇")) { smi = parseCnFunctional(s, "醇", "ol"); if (smi) return smi; }
    if (s.endsWith("胺")) { smi = parseCnFunctional(s, "胺", "amine"); if (smi) return smi; }
    const subs = parseCnSubstituted(s);
    if (subs) {
      const desc = parseCnHydrocarbon(subs.rest);
      if (desc) {
        smi = desc.ring ? buildCnRing(desc, subs.items) : buildCnChain(desc, subs.items);
        if (smi) return smi;
      }
    }
    return "";
  }

  function computeProperties(info) {
    const props = {
      acidity: 0, basicity: 0, oxidizability: 1, reducibility: 1,
      stability: 6, flammability: 4, toxicity: 1, corrosiveness: 1,
      decompositionTemperature: 400, notes: "OpenChemLib 本地结构特征估算"
    };
    if (!info) return props;
    const g = info.functionalGroups || [];
    const has = function (name) { return g.indexOf(name) >= 0; };
    const formula = info.formula || "";
    const cMatch = (formula.match(/C(\d*)/) || []);
    const cCount = cMatch[1] ? Number(cMatch[1]) : (cMatch[0] === "C" ? 1 : 0);
    const desc = info.descriptors || {};
    const tpsa = Number(desc.tpsa || desc.TPSA || 0);
    const logp = Number(desc.logp || desc.MolLogP || 0);

    if (cCount > 0) {
      props.flammability = Math.min(9, 3 + cCount);
      props.stability = Math.max(3, 8 - Math.floor(cCount / 2));
      props.decompositionTemperature = Math.max(260, 520 - cCount * 35);
    }
    if (has("羧基")) { props.acidity = 8; props.corrosiveness += 4; props.stability += 2; props.decompositionTemperature = Math.min(props.decompositionTemperature, 350); }
    if (has("磺酸基")) { props.acidity = 9; props.corrosiveness += 6; props.decompositionTemperature = Math.min(props.decompositionTemperature, 320); }
    if (has("羟基")) { props.acidity += 1; props.flammability += 2; props.stability += 1; props.decompositionTemperature = Math.min(props.decompositionTemperature, 340); }
    if (has("酚羟基")) { props.acidity += 4; props.toxicity += 2; props.decompositionTemperature = Math.min(props.decompositionTemperature, 380); }
    if (has("醛基")) { props.oxidizability += 5; props.reducibility += 4; props.flammability += 2; props.toxicity += 2; props.stability -= 1; props.decompositionTemperature = Math.min(props.decompositionTemperature, 270); }
    if (has("酮羰基") || has("羰基")) { props.oxidizability += 3; props.reducibility += 3; props.flammability += 2; props.decompositionTemperature = Math.min(props.decompositionTemperature, 300); }
    if (has("氨基")) { props.basicity = Math.max(props.basicity, 7); props.toxicity += 2; props.decompositionTemperature = Math.min(props.decompositionTemperature, 310); }
    if (has("仲胺基")) { props.basicity = Math.max(props.basicity, 7); props.toxicity += 2; props.decompositionTemperature = Math.min(props.decompositionTemperature, 300); }
    if (has("叔胺基")) { props.basicity = Math.max(props.basicity, 8); props.toxicity += 2; props.flammability += 3; props.decompositionTemperature = Math.min(props.decompositionTemperature, 280); }
    if (has("季铵基")) { props.basicity = Math.max(props.basicity, 6); props.toxicity += 1; props.decompositionTemperature = Math.min(props.decompositionTemperature, 250); }
    if (has("硝基")) { props.oxidizability += 7; props.toxicity += 4; props.corrosiveness += 2; props.stability -= 1; props.decompositionTemperature = Math.min(props.decompositionTemperature, 240); }
    if (has("巯基")) { props.acidity += 2; props.toxicity += 3; props.flammability += 3; props.decompositionTemperature = Math.min(props.decompositionTemperature, 250); }
    if (has("氰基")) { props.toxicity += 5; props.stability += 2; props.decompositionTemperature = Math.min(props.decompositionTemperature, 400); }
    if (has("酯基")) { props.flammability += 3; props.stability += 2; props.decompositionTemperature = Math.min(props.decompositionTemperature, 300); }
    if (has("酰胺基")) { props.stability += 4; props.decompositionTemperature = Math.min(props.decompositionTemperature, 340); }
    if (has("酰卤")) { props.corrosiveness += 6; props.toxicity += 3; props.reducibility += 2; props.decompositionTemperature = Math.min(props.decompositionTemperature, 220); }
    if (has("醚键")) { props.flammability += 5; props.oxidizability += 2; props.stability += 2; props.decompositionTemperature = Math.min(props.decompositionTemperature, 220); }
    if (has("烯基")) { props.oxidizability += 3; props.flammability += 5; props.stability -= 1; props.decompositionTemperature = Math.min(props.decompositionTemperature, 380); }
    if (has("炔基")) { props.flammability += 5; props.oxidizability += 2; props.stability -= 1; props.decompositionTemperature = Math.min(props.decompositionTemperature, 450); }
    if (has("苯环") || has("萘环") || has("芳香环")) { props.stability += 4; props.flammability += 4; props.toxicity += 2; props.decompositionTemperature = Math.max(props.decompositionTemperature, 520); }
    if (has("卤代")) { props.corrosiveness += 3; props.toxicity += 2; props.flammability -= 1; }
    if (has("烯基") && has("炔基")) {
      props.flammability = 9; props.stability = 4; props.toxicity = 2;
      props.oxidizability = 4; props.reducibility = 3;
      props.decompositionTemperature = Math.min(props.decompositionTemperature, 380);
      props.notes = "烯炔：同时含 C=C 与 C#C，易燃且易聚合。";
    }

    const nMatch = formula.match(/N(\d*)/);
    const nCount = nMatch ? (nMatch[1] ? Number(nMatch[1]) : 1) : 0;
    if (nCount >= 3 && cCount <= 4) {
      props.stability = Math.max(2, props.stability - 2);
      props.toxicity += 2;
      props.decompositionTemperature = Math.min(props.decompositionTemperature, 320);
    }
    if (tpsa > 60) props.basicity = Math.max(props.basicity, 3);
    if (logp > 3) props.flammability = Math.min(10, props.flammability + 1);

    Object.keys(props).forEach(function (k) {
      if (k === "decompositionTemperature" || k === "notes") return;
      props[k] = Math.max(0, Math.min(10, Math.round(props[k])));
    });
    props.decompositionTemperature = Math.max(50, Math.min(2000, Math.round(props.decompositionTemperature)));
    return props;
  }

  /* 产物兜底：当 AI 未给出可用 SMILES 时，按中文名 / IUPAC 名 / 结构简式反查精确结构表。
     返回原始 SMILES 字符串，交由 OpenChemLib 重新解析与规范化。 */
  function findSmilesByName(name, formula) {
    const target = String(name || "").trim().replace(/\s+/g, "");
    if (!target) return "";
    buildExactIndexes();
    const tables = [EXACT_NAMES, EXACT_IUPAC, EXACT_CONDENSED];
    for (let t = 0; t < tables.length; t++) {
      const keys = Object.keys(tables[t]);
      for (let i = 0; i < keys.length; i++) {
        const val = String(tables[t][keys[i]] || "").replace(/\s+/g, "");
        if (!val || (val !== target && val.indexOf(target) === -1 && target.indexOf(val) === -1)) continue;
        if (formula) {
          let parsed = "";
          try { parsed = formulaFromSmiles(keys[i]) || ""; } catch (_) { }
          if (parsed && parsed !== formula) continue;
        }
        return keys[i];
      }
    }
    return "";
  }

  /* 根据英文 IUPAC 名（如 PubChem 返回的 IUPACName）反查本地精确表中的中文系统名。
     PubChem 命名优先时，用它把权威英文名零延迟映射成中文，避免额外翻译。 */
  function findChineseNameByIupac(englishName, formula) {
    const target = String(englishName || "").trim().toLowerCase().replace(/\s+/g, " ");
    if (!target) return "";
    const keys = Object.keys(EXACT_IUPAC);
    for (let i = 0; i < keys.length; i++) {
      const en = String(EXACT_IUPAC[keys[i]] || "").trim().toLowerCase().replace(/\s+/g, " ");
      if (!en || en !== target) continue;
      const zh = EXACT_NAMES[keys[i]];
      if (!zh) continue;
      if (formula) {
        let parsed = "";
        try { parsed = formulaFromSmiles(keys[i]) || ""; } catch (_) { }
        if (parsed && parsed !== formula) continue;
        if (!validateChineseNameFormula(zh, formula).valid) continue;
      }
      return zh;
    }
    return "";
  }

  window.ChemCore = {
    ready: false,
    openChemReady: false,
    OpenChemLib: null,
    version: "",
    init: initOpenChem,
    initOpenChem: initOpenChem,
    analyzeSmiles: analyzeSmiles,
    getSvg: getSvg,
    canonicalizeSmiles: canonicalizeSmiles,
    inspectSmiles: inspectSmiles,
    validateSmilesSyntax: validateSmilesSyntax,
    findSmilesByName: findSmilesByName,
    findChineseNameByIupac: findChineseNameByIupac,
    deriveSystematicName: deriveSystematicName,
    validateChineseNameFormula: validateChineseNameFormula,
    nameWithOpenChemLib: nameWithOpenChemLib,
    deriveIupacHint: deriveIupacHint,
    deriveIupacEnglish: deriveIupacEnglish,
    translateEnglishIupacToChinese: translateEnglishIupacToChinese,
    parseChineseSystematicName: parseChineseSystematicName,
    deriveAlkaneName: deriveAlkaneName,
    deriveCondensedFormula: deriveCondensedFormula,
    computeProperties: computeProperties,
    formulaFromSmiles: formulaFromSmiles,
    calcMassFromFormula: calcMassFromFormula,
    EXACT_NAMES: EXACT_NAMES,
    EXACT_IUPAC: EXACT_IUPAC,
    EXACT_CONDENSED: EXACT_CONDENSED
  };

  // OpenChemLib is loaded as a local classic script before this file.
  if (typeof window !== "undefined") {
    initOpenChem().catch(function (err) {
      console.error("[ChemCore] OpenChemLib 自动初始化失败:", err && (err.message || err));
    });
  }

}());