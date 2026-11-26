// クエストモードのアイテム価値（G）・累計ゴールド・称号のロジックを検証するスクリプト（Node.js用）
//
// 使い方（equal-labyrinthフォルダで実行）：
//   node tools/check-quest-gold.mjs
//
// localStorageはメモリ上の簡易実装で置き換えるため、ブラウザの保存データには影響しない。
// 問題があれば終了コード1で終わる。

const memoryStore = new Map();
globalThis.window = {
  localStorage: {
    getItem: (key) => (memoryStore.has(key) ? memoryStore.get(key) : null),
    setItem: (key, value) => memoryStore.set(key, String(value)),
    removeItem: (key) => memoryStore.delete(key),
    clear: () => memoryStore.clear(),
    key: (i) => [...memoryStore.keys()][i] ?? null,
    get length() {
      return memoryStore.size;
    }
  }
};

const { QUEST_ROOMS, validateQuestRoomData } = await import("../js/quest/quest-room-data.js");
const storage = await import("../js/quest/quest-storage.js");
const titles = await import("../js/quest/quest-titles.js");

const INVENTORY_KEY = "equalLabyrinth.quest.inventory";
let failures = 0;
const check = (condition, message) => {
  console.log(`${condition ? "PASS" : "FAIL"} ${message}`);
  if (!condition) failures += 1;
};
const findReward = (roomId, index = 0) => QUEST_ROOMS.find((r) => r.roomId === roomId).reward[index];
const reset = () => memoryStore.clear();

// ---- 価格 ----
console.log("\n■ 価格");
check(validateQuestRoomData().length === 0, "validateQuestRoomData()が問題0件（goldValueの検証を含む）");
const ranges = { 1: [100, 150], 2: [200, 300], 3: [600, 1600], 4: [1600, 12000], 5: [13000, 50000] };
QUEST_ROOMS.forEach((room) => {
  const values = room.reward.map((r) => r.goldValue);
  const [min, max] = ranges[room.stage];
  const allValid = values.every((v) => Number.isInteger(v) && v > 0 && v >= min && v <= max);
  const sameInRoom = new Set(values).size === 1;
  check(allValid && sameInRoom, `部屋${room.roomId}（STAGE${room.stage}）：${values[0].toLocaleString("ja-JP")}G×${values.length}種類（範囲${min}〜${max}G・同じ部屋は同価格）`);
});
const maxItem = QUEST_ROOMS.flatMap((r) => r.reward).reduce((a, b) => (b.goldValue > a.goldValue ? b : a));
check(maxItem.name === "覇王の冠" && maxItem.goldValue === 50000, "最高価値は「覇王の冠」50,000G");

// ---- 累計G ----
console.log("\n■ 累計G");
reset();
[findReward("B"), findReward("F"), findReward("U"), findReward("Z")].forEach((r, i) =>
  storage.recordItemAcquisition(r, ["B", "F", "U", "Z"][i])
);
check(storage.getTotalGold() === 63750, `150G＋600G＋13,000G＋50,000G＝${storage.getTotalGold()}G（63,750G）`);
check(JSON.parse(memoryStore.get(INVENTORY_KEY)).totalGold === 63750, "保存データ（再読み込み相当）でも63,750G");

reset();
const b = findReward("B");
for (let i = 0; i < 3; i += 1) storage.recordItemAcquisition(b, "B");
const saved = JSON.parse(memoryStore.get(INVENTORY_KEY));
check(
  saved.items[b.itemId].count === 3 && saved.items[b.itemId].totalGoldEarned === 450 && saved.totalGold === 450,
  "150Gのアイテムを3回：count 3・totalGoldEarned 450・totalGold 450"
);
check(saved.version === 2 && saved.items[b.itemId].roomId === "B", "version 2で保存され、入手した部屋も記録される");

// 一度に複数個入手（クエストのスタンダード、ステージ1・2で2〜3個）
reset();
const cherry = findReward("A", 4);
const multi = storage.recordItemAcquisition(cherry, "A", 3);
const savedMulti = JSON.parse(memoryStore.get(INVENTORY_KEY));
check(
  multi.quantity === 3 && multi.gainedGold === 300 && savedMulti.items[cherry.itemId].count === 3 &&
    savedMulti.items[cherry.itemId].totalGoldEarned === 300 && savedMulti.totalGold === 300,
  `100Gのアイテムを一度に3個：所持数3・totalGoldEarned 300・totalGold 300（${cherry.name}）`
);
storage.recordItemAcquisition(cherry, "A", 2);
check(storage.getTotalGold() === 500 && JSON.parse(memoryStore.get(INVENTORY_KEY)).items[cherry.itemId].count === 5, "続けて2個入手：所持数5・合計500G");
// 以下の確認のため、150Gのアイテムを3回入手した状態（450G）に戻す
reset();
for (let i = 0; i < 3; i += 1) storage.recordItemAcquisition(b, "B");

// 累計Gは「所持数 × 現在の価値」で再計算する（価格を変えると、過去に獲得した分も数え直される）
const originalValue = b.goldValue;
b.goldValue = 300;
check(storage.getTotalGold() === 900, "価格を150G→300Gに変えると、過去の3個も300Gで数え直す（3×300＝900G）");
const afterChange = storage.recordItemAcquisition(b, "B");
check(afterChange.previousTotalGold === 900 && afterChange.totalGold === 1200 && storage.getTotalGold() === 1200,
  "続けて1個獲得：900G → 1,200G（4×300G）");
check(JSON.parse(memoryStore.get(INVENTORY_KEY)).items[b.itemId].totalGoldEarned === 1200, "再計算した値が保存データにも反映される");
b.goldValue = originalValue;
check(storage.getTotalGold() === 600, "価格を150Gに戻すと4×150＝600Gに戻る");

// 保存済みのtotalGoldが所持数と合わない（旧方式で積み上げた）データも、所持数 × 現在の価値に直す
reset();
memoryStore.set(INVENTORY_KEY, JSON.stringify({
  version: 2,
  totalGold: 99999,
  items: { [b.itemId]: { roomId: "B", emoji: b.emoji, name: b.name, count: 2, goldValue: 80, totalGoldEarned: 160 } }
}));
check(storage.getTotalGold() === 300, "保存済みの累計99,999G（B×2・旧価格80G）→ 2×150＝300Gに再計算");
check(JSON.parse(memoryStore.get(INVENTORY_KEY)).totalGold === 300, "再計算した累計Gを保存し直す");
reset();
memoryStore.set(INVENTORY_KEY, JSON.stringify({ version: 2, totalGold: 50000, items: {} }));
check(storage.getTotalGold() === 0, "アイテムを持っていなければ0G");

// ---- version 1 → 2 移行 ----
console.log("\n■ version 1 → 2 移行");
reset();
const a = findReward("D"); // 250G
const c = findReward("H"); // 1,000G
memoryStore.set(
  INVENTORY_KEY,
  JSON.stringify({
    version: 1,
    items: {
      [a.itemId]: { roomId: "D", emoji: a.emoji, name: a.name, count: 2, firstObtainedAt: "2026-07-01T00:00:00.000Z", lastObtainedAt: "2026-07-02T00:00:00.000Z" },
      [c.itemId]: { roomId: "H", emoji: c.emoji, name: c.name, count: 3, firstObtainedAt: "2026-07-03T00:00:00.000Z", lastObtainedAt: "2026-07-04T00:00:00.000Z" },
      "item-old": { emoji: "🧪", name: "旧アイテム", count: 4, firstObtainedAt: "2026-06-01T00:00:00.000Z", lastObtainedAt: "2026-06-01T00:00:00.000Z" }
    }
  })
);
const expected = a.goldValue * 2 + c.goldValue * 3;
const originalWarn = console.warn;
let warned = 0;
console.warn = () => { warned += 1; };
check(storage.getTotalGold() === expected, `移行後のtotalGold＝250G×2＋1,000G×3＝${expected}G`);
console.warn = originalWarn;
const migrated = JSON.parse(memoryStore.get(INVENTORY_KEY));
check(migrated.version === 2, "移行後はversion 2として保存される");
check(migrated.items[a.itemId].totalGoldEarned === 500 && migrated.items[c.itemId].totalGoldEarned === 3000, "アイテムごとのtotalGoldEarnedも設定される");
check(migrated.items["item-old"] && migrated.items["item-old"].totalGoldEarned === 0 && warned > 0, "部屋データにない旧アイテムは削除せず0G（コンソール警告）");
// 部屋データにない旧アイテムでも、保存済みのgoldValueがあれば所持数 × goldValueで数える
reset();
memoryStore.set(INVENTORY_KEY, JSON.stringify({ version: 2, totalGold: 0, items: { "item-old": { name: "旧アイテム", count: 3, goldValue: 70, totalGoldEarned: 10 } } }));
check(storage.getTotalGold() === 210, "旧アイテム（保存済み70G）×3＝210G");
memoryStore.set(INVENTORY_KEY, JSON.stringify(migrated));
check(migrated.items[a.itemId].count === 2 && migrated.items[a.itemId].firstObtainedAt === "2026-07-01T00:00:00.000Z", "所持数・獲得日時は保たれる");
storage.getTotalGold();
storage.getTotalGold();
check(storage.getTotalGold() === expected, "何度読み込んでも再加算されない");
storage.recordItemAcquisition(a, "D");
check(storage.getTotalGold() === expected + 250, "移行後の獲得は通常どおり加算される");

// ---- 称号 ----
console.log("\n■ 称号");
check(titles.QUEST_TITLES.length === 20 && titles.QUEST_TITLES[19].minGold === 1000000, "称号は20種類、最高は1,000,000G");
const boundaries = [
  [0, "はじめての冒険者"],
  [14999, "はじめての冒険者"],
  [15000, "駆け出しトレジャーハンター"],
  [94999, "宝箱ハンター"],
  [95000, "お宝コレクター"],
  [999999, "イコール・レジェンド"],
  [1000000, "イコール・ラビリンスの覇王"],
  [1234500, "イコール・ラビリンスの覇王"]
];
boundaries.forEach(([gold, title]) =>
  check(titles.getQuestTitle(gold).title === title, `${gold.toLocaleString("ja-JP")}G → ${title}`)
);
const next = titles.getNextQuestTitle(387000);
check(
  titles.getQuestTitle(387000).title === "財宝の達人" && next.title === "黄金の冒険王" && next.requiredGold === 420000 && next.remainingGold === 33000,
  "387,000G：財宝の達人／次「黄金の冒険王」420,000G・あと33,000G"
);
check(titles.getQuestTitleProgressPercent(387000) === 45, "387,000Gの進捗率は45%（(387,000−360,000)÷(420,000−360,000)）");
check(titles.getNextQuestTitle(1000000) === null && titles.getQuestTitleProgressPercent(1500000) === 100, "最高称号では次の称号なし・進捗100%");
const rankUp = titles.getTitleRankUp(14000, 44000);
check(rankUp && rankUp.title === "財宝さがしの見習い", "14,000G＋30,000G＝44,000G：複数の称号を飛び越えても最終到達の「財宝さがしの見習い」だけ");
check(titles.getTitleRankUp(15000, 29999) === null, "同じ称号の範囲内ではランクアップしない");
const expectedThresholds = [0, 15000, 30000, 50000, 70000, 95000, 125000, 160000, 200000, 250000, 300000, 360000, 420000, 490000, 560000, 640000, 720000, 800000, 900000, 1000000];
check(titles.QUEST_TITLES.map((t) => t.minGold).join(",") === expectedThresholds.join(","), "必要ゴールドが指定どおり（0／15,000／30,000／…／900,000／1,000,000）");
check(titles.formatGold(1000000) === "1,000,000G" && titles.formatGold(100) === "100G", "3桁区切りの表示（1,000,000G）");

console.log(failures === 0 ? "\nすべて成功" : `\n失敗：${failures}件`);
if (failures > 0) process.exitCode = 1;
