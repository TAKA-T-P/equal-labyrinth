// クエストモード：エンディング演出（スタッフロール）
//
// 累計ゴールドが最高称号（QUEST_TITLESの最後＝1,000,000G）に達したあと、クエストを
// クリアした（ボスを倒した）ときに一度だけ自動で流す。BGM（assets/sounds/ending-bgm.mp3）を
// 流しながら、全アイテム（QUEST_ROOMSのreward）と全敵キャラ（QUEST_ROOMSのenemy）を
// 下から上へスクロール表示し、最後に製作者のクレジットを表示する（全体で約100秒）。
//
// 一度見ると「エンディングを見た」記録（equalLabyrinth.quest.endingSeen）を保存し、
// アイテム図鑑の累計ゴールドの右に👑ボタンが出て、いつでも見返せる（js/help/help-ui.js）。
// 記録はequalLabyrinth.で始まるキーなので、ヘルプの「データ消去」で一緒に消える。

import { APP_CONFIG } from "../config.js";
import { QUEST_ROOMS } from "./quest-room-data.js";
import { QUEST_TITLES, formatGold } from "./quest-titles.js";
import { isBossRoom } from "./quest-route-manager.js";
import * as audio from "../audio.js";

const ENDING_SEEN_KEY = `${APP_CONFIG.storageKeyPrefix}.quest.endingSeen`;
const ENDING_BGM_URL = "./assets/sounds/ending-bgm.mp3";

// スクロールにかける時間と、最後のクレジットを止めて見せる時間（合計約100秒）
const SCROLL_DURATION_MS = 92000;
const FINAL_HOLD_MS = 8000;
const BGM_VOLUME = 0.8;
const BGM_FADE_OUT_MS = 3000;

// 「早送り▶」ボタンで切り替えるスクロール速度（押すたびに 2倍→3倍→5倍→等速 の順）。
// 速くなるのはスクロールだけで、BGMの速さ・最後のクレジットを見せる時間は変わらない。
export const ENDING_SPEED_STEPS = [1, 2, 3, 5];

export const ENDING_CREDIT_TEXT = "製作　T.TAKEMOTO / KEC Glows";

const STAGE_NAMES = {
  1: "STAGE 1",
  2: "STAGE 2",
  3: "STAGE 3",
  4: "STAGE 4",
  5: "STAGE 5"
};

// ============================================================
// 解放条件・視聴記録
// ============================================================

/** エンディングが流れる条件となる累計ゴールド（最高称号の必要G） */
export function getEndingRequiredGold() {
  return QUEST_TITLES[QUEST_TITLES.length - 1].minGold;
}

export function hasSeenEnding() {
  try {
    return window.localStorage.getItem(ENDING_SEEN_KEY) === "1";
  } catch (error) {
    return false;
  }
}

export function markEndingSeen() {
  try {
    window.localStorage.setItem(ENDING_SEEN_KEY, "1");
  } catch (error) {
    // 保存に失敗してもアプリは続行する
  }
}

/**
 * クエストクリア時に、エンディングを自動で流すかどうか。
 * 最高称号に達していて、まだ一度も見ていない場合だけ流す（見返すのはアイテム図鑑の👑から）。
 */
export function shouldPlayEndingOnClear(totalGold) {
  return totalGold >= getEndingRequiredGold() && !hasSeenEnding();
}

// ============================================================
// スタッフロールの内容
// ============================================================

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function groupRoomsByStage() {
  const groups = new Map();
  QUEST_ROOMS.forEach((room) => {
    if (!groups.has(room.stage)) groups.set(room.stage, []);
    groups.get(room.stage).push(room);
  });
  return [...groups.entries()].sort((a, b) => a[0] - b[0]);
}

function createItemEntry(room, item) {
  const entry = el("div", "quest-ending-entry");
  entry.appendChild(el("span", "quest-ending-entry-emoji", item.emoji));
  const body = el("div", "quest-ending-entry-body");
  body.appendChild(el("p", "quest-ending-entry-name", item.name));
  body.appendChild(el("p", "quest-ending-entry-meta", `${room.roomId}の部屋　価値 ${formatGold(item.goldValue)}`));
  if (item.description) {
    body.appendChild(el("p", "quest-ending-entry-text", item.description));
  }
  entry.appendChild(body);
  return entry;
}

function createEnemyEntry(room) {
  const entry = el("div", "quest-ending-entry quest-ending-entry--enemy");
  entry.appendChild(el("span", "quest-ending-entry-emoji", room.enemy.emoji));
  const body = el("div", "quest-ending-entry-body");
  body.appendChild(el("p", "quest-ending-entry-name", room.enemy.name));
  body.appendChild(
    el("p", "quest-ending-entry-meta", isBossRoom(room) ? `${room.roomId}の部屋の主（迷宮のボス）` : `${room.roomId}の部屋の主`)
  );
  entry.appendChild(body);
  return entry;
}

/**
 * スタッフロールのDOMを組み立てる。アイテム・敵キャラはQUEST_ROOMSから毎回作るため、
 * 部屋・アイテムを追加すれば、エンディングにも自動で反映される。
 */
export function buildEndingCredits(container) {
  container.innerHTML = "";

  const opening = el("section", "quest-ending-block quest-ending-block--opening");
  opening.appendChild(el("p", "quest-ending-crown", "👑"));
  opening.appendChild(el("p", "quest-ending-game-title", "イコール・ラビリンス"));
  opening.appendChild(el("p", "quest-ending-game-subtitle", "～方程式の迷宮～"));
  opening.appendChild(el("p", "quest-ending-lead", "累計ゴールド" + formatGold(getEndingRequiredGold()) + "を達成し、"));
  opening.appendChild(el("p", "quest-ending-lead", `キミは「${QUEST_TITLES[QUEST_TITLES.length - 1].title}」となった。`));
  opening.appendChild(el("p", "quest-ending-lead", "これまでの冒険をふり返ろう――"));
  container.appendChild(opening);

  const stages = groupRoomsByStage();

  const items = el("section", "quest-ending-block");
  items.appendChild(el("h2", "quest-ending-heading", "― 迷宮の財宝 ―"));
  stages.forEach(([stage, rooms]) => {
    items.appendChild(el("h3", "quest-ending-stage", STAGE_NAMES[stage] || `STAGE ${stage}`));
    rooms.forEach((room) => {
      (room.reward || []).forEach((item) => items.appendChild(createItemEntry(room, item)));
    });
  });
  container.appendChild(items);

  const enemies = el("section", "quest-ending-block");
  enemies.appendChild(el("h2", "quest-ending-heading", "― 迷宮の住人たち ―"));
  stages.forEach(([stage, rooms]) => {
    enemies.appendChild(el("h3", "quest-ending-stage", STAGE_NAMES[stage] || `STAGE ${stage}`));
    rooms.forEach((room) => {
      if (room.enemy) enemies.appendChild(createEnemyEntry(room));
    });
  });
  container.appendChild(enemies);

  const thanks = el("section", "quest-ending-block quest-ending-block--thanks");
  thanks.appendChild(el("p", "quest-ending-lead", "そして、数々の方程式に挑んだ"));
  thanks.appendChild(el("p", "quest-ending-hero", "キミ"));
  thanks.appendChild(el("p", "quest-ending-thanks", "Thank you for playing!"));
  container.appendChild(thanks);

  const credit = el("section", "quest-ending-block quest-ending-block--credit");
  // 「製作」と名前を別々のかたまりにして、狭い画面では名前の途中ではなくその間で折り返す
  const creditLine = el("p", "quest-ending-credit");
  const [creditLabel, ...creditNames] = ENDING_CREDIT_TEXT.split("　");
  creditLine.appendChild(el("span", "quest-ending-credit-part", creditLabel));
  creditLine.appendChild(document.createTextNode("　"));
  creditLine.appendChild(el("span", "quest-ending-credit-part", creditNames.join("　")));
  credit.appendChild(creditLine);
  container.appendChild(credit);
  return credit;
}

// ============================================================
// 再生
// ============================================================

const elements = {
  get root() { return document.getElementById("quest-ending"); },
  get viewport() { return document.getElementById("quest-ending-viewport"); },
  get credits() { return document.getElementById("quest-ending-credits"); },
  get skipButton() { return document.getElementById("quest-ending-skip-button"); },
  get speedButton() { return document.getElementById("quest-ending-speed-button"); },
  get soundButton() { return document.getElementById("quest-ending-sound-button"); },
  get closeButton() { return document.getElementById("quest-ending-close-button"); }
};

let activeSession = null;

function fadeOutAndStop(bgm, durationMs) {
  if (!bgm) return;
  const startVolume = bgm.volume;
  const steps = 15;
  let step = 0;
  const timerId = window.setInterval(() => {
    step += 1;
    try {
      bgm.volume = Math.max(0, startVolume * (1 - step / steps));
    } catch (error) {
      // iOSなど音量を変えられない環境では、最後に止めるだけ
    }
    if (step >= steps) {
      window.clearInterval(timerId);
      bgm.pause();
    }
  }, durationMs / steps);
}

/**
 * エンディングを再生する。閉じる（最後の「とじる」またはスキップ）と解決するPromiseを返す。
 * BGMの再生開始（audio.play()）は、ブラウザの自動再生制限に引っかからないよう、
 * ボタン操作の直後に同期的に呼び出す（呼び出し側はawaitの前にこの関数を呼ぶこと）。
 * 再生できなかった場合は「🔊 音楽を流す」ボタンを出す。
 */
export function playEnding() {
  if (activeSession) return activeSession.promise;
  const { root, viewport, credits, skipButton, speedButton, soundButton, closeButton } = elements;
  if (!root || !credits) return Promise.resolve();

  markEndingSeen();

  let bgm = null;
  if (audio.isSoundEnabled()) {
    try {
      bgm = new Audio(ENDING_BGM_URL);
      bgm.preload = "auto";
      bgm.volume = BGM_VOLUME;
    } catch (error) {
      bgm = null;
    }
  }

  let resolvePromise;
  const promise = new Promise((resolve) => {
    resolvePromise = resolve;
  });
  const session = { promise, bgm, animation: null, timers: [], finished: false, speedIndex: 0 };
  activeSession = session;

  const tryPlayBgm = () => {
    if (!bgm) return;
    const result = bgm.play();
    if (result && typeof result.then === "function") {
      result
        .then(() => {
          soundButton.hidden = true;
        })
        .catch(() => {
          if (!session.finished) soundButton.hidden = false;
        });
    }
  };

  // ここまでは同期処理（ボタン操作の直後にplay()を呼ぶため）
  tryPlayBgm();

  const finalCredit = buildEndingCredits(credits);
  soundButton.hidden = true;
  closeButton.hidden = true;
  skipButton.hidden = false;
  if (speedButton) speedButton.hidden = false;
  root.hidden = false;
  root.classList.remove("is-final");
  document.body.classList.add("quest-ending-open");

  const finish = () => {
    if (session.finished) return;
    session.finished = true;
    session.timers.forEach((id) => window.clearTimeout(id));
    if (session.animation) session.animation.cancel();
    if (bgm) {
      bgm.pause();
      bgm.currentTime = 0;
    }
    root.hidden = true;
    root.classList.remove("is-final");
    credits.style.transform = "";
    credits.innerHTML = "";
    document.body.classList.remove("quest-ending-open");
    skipButton.removeEventListener("click", finish);
    speedButton?.removeEventListener("click", changeSpeed);
    closeButton.removeEventListener("click", finish);
    soundButton.removeEventListener("click", tryPlayBgm);
    document.removeEventListener("keydown", handleKeydown);
    activeSession = null;
    resolvePromise();
  };

  const handleKeydown = (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      finish();
    }
  };

  const renderSpeed = () => {
    if (!speedButton) return;
    const speed = ENDING_SPEED_STEPS[session.speedIndex];
    speedButton.textContent = speed === 1 ? "早送り▶" : `早送り▶ ${speed}倍`;
    speedButton.setAttribute("aria-label", speed === 1 ? "早送り（いまは等速）" : `早送り（いまは${speed}倍）`);
    speedButton.classList.toggle("is-active", speed !== 1);
  };

  // 押すたびに 2倍→3倍→5倍→等速 と切り替える（スクロールの再生速度だけを変える）
  const changeSpeed = () => {
    session.speedIndex = (session.speedIndex + 1) % ENDING_SPEED_STEPS.length;
    if (session.animation) {
      session.animation.updatePlaybackRate(ENDING_SPEED_STEPS[session.speedIndex]);
    }
    renderSpeed();
  };
  renderSpeed();

  skipButton.addEventListener("click", finish);
  speedButton?.addEventListener("click", changeSpeed);
  closeButton.addEventListener("click", finish);
  soundButton.addEventListener("click", tryPlayBgm);
  document.addEventListener("keydown", handleKeydown);

  // 画面の下から登場し、最後のクレジットが画面の中央に来たところで止まる
  const viewportHeight = viewport.clientHeight || window.innerHeight;
  const endOffset = finalCredit.offsetTop + finalCredit.offsetHeight / 2 - viewportHeight / 2;
  const keyframes = [
    { transform: `translateY(${viewportHeight}px)` },
    { transform: `translateY(${-endOffset}px)` }
  ];
  if (typeof credits.animate === "function") {
    session.animation = credits.animate(keyframes, {
      duration: SCROLL_DURATION_MS,
      easing: "linear",
      fill: "forwards"
    });
  } else {
    credits.style.transform = keyframes[1].transform;
  }

  // スクロールが終わったら（早送りしていれば早く終わる）、最後のクレジットを光らせ、
  // 一定時間見せてからBGMをフェードアウトして「とじる」を出す
  const handleScrollEnd = () => {
    if (session.finished) return;
    root.classList.add("is-final");
    if (speedButton) speedButton.hidden = true;
    session.timers.push(
      window.setTimeout(() => {
        fadeOutAndStop(bgm, BGM_FADE_OUT_MS);
      }, FINAL_HOLD_MS - BGM_FADE_OUT_MS)
    );
    session.timers.push(
      window.setTimeout(() => {
        skipButton.hidden = true;
        soundButton.hidden = true;
        closeButton.hidden = false;
        closeButton.focus();
      }, FINAL_HOLD_MS)
    );
  };
  if (session.animation) {
    // スキップでcancel()したときはfinishedがrejectされる（何もしない）
    session.animation.finished.then(handleScrollEnd).catch(() => {});
  } else {
    session.timers.push(window.setTimeout(handleScrollEnd, SCROLL_DURATION_MS));
  }

  skipButton.focus();
  return promise;
}

export function isEndingPlaying() {
  return activeSession !== null;
}
