(function () {
  "use strict";
  window.ChemRadicals = {
    radicals: [
      { id: "methyl", name: "甲基自由基", nameEn: "methyl radical", formula: "CH3·", smiles: "[CH3]", effectId: "methyl", description: "降低目标分解温度 20°C。", price: 65, rarity: "uncommon", source: "builtin" },
      { id: "hydroxyl", name: "羟基自由基", nameEn: "hydroxyl radical", formula: "·OH", smiles: "[OH]", effectId: "hydroxyl", description: "降低稳定性并提高氧化性。", price: 65, rarity: "uncommon", source: "builtin" },
      { id: "chlorine", name: "氯自由基", nameEn: "chlorine radical", formula: "Cl·", smiles: "[Cl]", effectId: "chlorine", description: "提高毒性并降低易燃性。", price: 60, rarity: "uncommon", source: "builtin" },
      { id: "phenyl", name: "苯基自由基", nameEn: "phenyl radical", formula: "C6H5·", smiles: "[c]1ccccc1", effectId: "phenyl", description: "触发者下一发子弹冷却缩短 30%，持续 8 秒。", price: 75, rarity: "rare", source: "builtin" },
      { id: "allyl", name: "烯丙基自由基", nameEn: "allyl radical", formula: "C3H5·", smiles: "C=CC[CH2]", effectId: "allyl", description: "触发者移动速度提高 15%，持续 8 秒。", price: 70, rarity: "rare", source: "builtin" },
      { id: "amino", name: "氨基自由基", nameEn: "aminyl radical", formula: "·NH2", smiles: "[NH2]", effectId: "amino", description: "提高目标碱性并降低酸性。", price: 65, rarity: "uncommon", source: "builtin" },
      { id: "carboxyl", name: "羧基自由基", nameEn: "carboxyl radical", formula: "·COOH", smiles: "[C](=O)O", effectId: "carboxyl", description: "提高目标酸性。", price: 75, rarity: "rare", source: "builtin" },
      { id: "peroxy", name: "过氧自由基", nameEn: "peroxy radical", formula: "ROO·", smiles: "ROO", effectId: "peroxy", description: "提高氧化性并降低稳定性。", price: 70, rarity: "rare", source: "builtin" },
      { id: "benzyl", name: "苄基自由基", nameEn: "benzyl radical", formula: "C6H5CH2·", smiles: "c1ccccc1[CH2]", effectId: "benzyl", description: "降低目标稳定性。", price: 85, rarity: "rare", source: "builtin" },
      { id: "phenoxy", name: "苯氧自由基", nameEn: "phenoxy radical", formula: "C6H5O·", smiles: "c1ccccc1[O]", effectId: "phenoxy", description: "提高目标氧化性。", price: 85, rarity: "rare", source: "builtin" },
      { id: "diazomethyl", name: "二氮甲基自由基", nameEn: "diazomethyl radical", formula: "CH2N2·", smiles: "[CH2]N=N", effectId: "diazomethyl", description: "降低目标稳定性并提高氧化性。", price: 95, rarity: "epic", source: "builtin" }
    ]
  };
}());
