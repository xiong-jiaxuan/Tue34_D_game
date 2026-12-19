// 前置流程狀態機：boot → rules → intro → lobby（waiting / game 沿用原本的畫面切換）
import * as sound from "./sound.js";

const RULES = {
  開槍: `<p>每輪裝入 2～8 發子彈，只公開實彈與空包彈各幾發，順序未知。</p>
    <dl><dt>對自己開槍</dt><dd>空包彈：不扣血，你繼續行動。<br><em>實彈：你扣 1 血，換對手。</em></dd>
    <dt>對對方開槍</dt><dd>空包彈：不扣血，換對手。<br><em>實彈：對方扣 1 血，換對手。</em></dd></dl>
    <p>用鋸子鋸短槍管後，下一發實彈扣 2 血。</p>`,
  新手模式: `<p>三局兩勝，不限時。</p><dl>
    <dt>第一局</dt><dd>2 點血量，沒有道具。</dd>
    <dt>第二局</dt><dd>4 點血量，每次裝彈各發 2 個道具。</dd>
    <dt>第三局</dt><dd>6 點血量，每次裝彈各發 1～4 個道具。</dd></dl>
    <p>道具最多持有 8 個。<em>第三局雙方都剩 1 血時進入斬首模式，香菸和過期藥物禁用。</em></p>`,
  進階模式: `<p>三局兩勝，9 種道具全開。</p><dl>
    <dt>血量</dt><dd>每局 3～6 隨機。</dd>
    <dt>道具</dt><dd>每次裝彈各自獲得 2～5 個，最多持有 8 個。</dd>
    <dt>限時</dt><dd>每次行動 40 秒，超時自動向對手開槍。</dd></dl>
    <p><em>任一局雙方都剩 1 血時進入斬首模式，香菸和過期藥物禁用。</em></p>`,
};

// 版畫風分鏡：鐵門 → 賭桌 → 標題
const hatch = (id, a) => `<pattern id="${id}" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(${a})"><line x1="0" y1="0" x2="0" y2="7" stroke="#d8cfbb" stroke-width="1" opacity=".16"/></pattern>`;
const STAGE = `<svg viewBox="0 0 800 450" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
<defs>${hatch("h1", 35)}${hatch("h2", -50)}<radialGradient id="lamp"><stop offset="0" stop-color="#cfdcda" stop-opacity=".55"/><stop offset="1" stop-color="#cfdcda" stop-opacity="0"/></radialGradient></defs>
<g class="s1">
  <path d="M270 410V170Q280 70 400 45Q520 70 530 170V410Z" fill="#d8cfbb" opacity=".8"/>
  <path d="M250 410V165Q260 55 400 25Q540 55 550 165V410M270 410V170Q280 70 400 45Q520 70 530 170V410" fill="none" stroke="#6d665a" stroke-width="5"/>
  <g class="door l"><path d="M270 410V170Q280 70 400 45V410Z" fill="#141211"/><path d="M270 410V170Q280 70 400 45V410Z" fill="url(#h1)"/><path d="M272 200H398M272 330H398" stroke="#524b41" stroke-width="7"/></g>
  <g class="door r"><path d="M530 410V170Q520 70 400 45V410Z" fill="#141211"/><path d="M530 410V170Q520 70 400 45V410Z" fill="url(#h2)"/><path d="M402 200H528M402 330H528" stroke="#524b41" stroke-width="7"/></g>
  <path d="M340 410L230 450H570L460 410Z" fill="#d8cfbb" opacity=".14"/>
  <g class="walker"><g class="bob" fill="#030202">
    <path class="leg a" d="M382 300h17l-3 108h-18z"/><path class="leg b" d="M401 300h17l4 108h-18z"/>
    <path d="M370 215Q400 196 430 215L440 322Q400 336 360 322Z"/><circle cx="400" cy="182" r="22"/></g></g>
</g>
<g class="s2"><g class="push">
  <ellipse cx="400" cy="230" rx="290" ry="200" fill="url(#lamp)" class="flicker"/>
  <path d="M352 265Q350 165 385 155Q365 95 400 92Q435 95 415 155Q450 165 448 265Z" fill="#020101"/>
  <g class="eyes" fill="#a3181d"><circle cx="389" cy="126" r="3.5"/><circle cx="411" cy="126" r="3.5"/></g>
  <path d="M255 265H545L650 420H150Z" fill="#1b1a17" stroke="#8d8575" stroke-width="3"/><path d="M255 265H545L650 420H150Z" fill="url(#h1)"/>
  <g fill="#050404" stroke="#b9b09c" stroke-width="1.5"><path d="M285 345L470 302l4 10-150 40-6 14-44 12-8-20 17-6Z"/><rect x="480" y="335" width="12" height="30" rx="3" transform="rotate(25 486 350)"/><rect x="505" y="345" width="12" height="30" rx="3" transform="rotate(70 511 360)"/></g>
  <path d="M365 362l80-6 14 46-90 8Z" fill="#d8cfbb" opacity=".85"/><path d="M380 374h55M383 385h60" stroke="#3b342a" stroke-width="2"/><circle cx="438" cy="395" r="7" fill="#7c1216"/>
</g></g></svg>
<div class="title"><h2>BUCKSHOT ROULETTE</h2><p class="sub">惡魔賭局</p><p>……你做好準備，賭上自己的一切了嗎？</p></div>`;

// 開場運鏡用的 3D 場景（由 main.js 在場景建立完成後交進來）
let sceneApi = null;
const sceneWaiters = [];
export function attachScene(s) { sceneApi = s; sceneWaiters.splice(0).forEach((f) => f()); }
function whenScene(ms) {
  return new Promise((res) => {
    if (sceneApi) return res(sceneApi);
    let cb;
    const t = setTimeout(() => { const k = sceneWaiters.indexOf(cb); if (k >= 0) sceneWaiters.splice(k, 1); res(null); }, ms);
    cb = () => { clearTimeout(t); res(sceneApi); };
    sceneWaiters.push(cb);
  });
}

const root = document.createElement("div");
root.id = "prelude";
document.body.append(root);
const sign = document.getElementById("sign");
let timers = [], started = false, introRun = 0;

function go(state, opts = {}) {
  timers.forEach(clearTimeout); timers = [];
  if (state !== "intro") {                    // 離開開場時一併停掉 3D 運鏡（略過、重播、直接進大廳都適用）
    introRun++;
    try { if (sceneApi && sceneApi.intro) sceneApi.intro.cancel(); } catch { /* 沒有場景就算了 */ }
  }
  document.body.dataset.screen = state;
  sign.inert = state !== "lobby";
  root.hidden = state === "lobby";
  root.className = state;
  if (state === "rules") showRules(opts.review);
  else if (state === "intro") playIntro();
  else root.innerHTML = "";
}

function showRules(review) {
  const tabs = Object.keys(RULES);
  root.innerHTML = `<div class="contract" role="dialog" aria-modal="true" aria-labelledby="rules-title">
    <h1 id="rules-title">BUCKSHOT ROULETTE<small>惡魔賭局</small></h1>
    <p class="quote">在永夜暗巷的第 n 號地下室，不收紙鈔，只賭靈魂與壽命。</p>
    <nav>${tabs.map((t, i) => `<button type="button" aria-pressed="${!i}">${t}</button>`).join("")}</nav>
    <div class="body"></div>
    <button type="button" class="go">${review ? "關閉規則" : "簽下契約，步入賭局"}</button></div>`;
  const body = root.querySelector(".body"), btns = [...root.querySelectorAll("nav button")];
  const pick = (i) => { body.innerHTML = RULES[tabs[i]]; body.scrollTop = 0; btns.forEach((b, j) => b.setAttribute("aria-pressed", String(i === j))); };
  btns.forEach((b, i) => b.addEventListener("click", () => pick(i)));
  pick(0);
  root.querySelector(".go").addEventListener("click", () => { sound.unlockAudio(); go(review ? "lobby" : "intro"); });
}

// 3D 開場：鏡頭穿過鐵門走進地下室，莊家抬頭，最後落在牌桌的遊戲鏡位（運鏡本身寫在 scene.js 的 intro）
const TITLE3D = `<div class="title"><h2>BUCKSHOT ROULETTE</h2><p class="sub">惡魔賭局</p><p>……你做好準備，賭上自己的一切了嗎？</p></div>`;
async function playIntro() {
  const run = ++introRun;
  const current = () => run === introRun && document.body.dataset.screen === "intro";
  root.innerHTML = `<div class="fade"></div><div class="bars"><i></i><i></i></div>${TITLE3D}<button type="button" class="skip">略過動畫 &gt;&gt;</button>`;
  root.classList.add("cine");
  const sc = sceneApi || await whenScene(2500);
  if (!current()) return;
  if (!sc || !sc.intro) { root.classList.remove("cine"); return playIntroSvg(); }   // 3D 沒有啟動：改播舊版版畫分鏡
  const play = (n) => { try { sound.play(n); } catch { /* 沒有音效也照常播放 */ } };
  const cues = {
    door: () => play("door"), step: () => play("step"), bulb: () => play("bulb"),
    heartbeat: () => play("heartbeat"),
    title: () => root.querySelector(".title")?.classList.add("show"),
    leave: () => root.classList.add("leaving"),
  };
  const fade = root.querySelector(".fade");
  root.querySelector(".skip").addEventListener("click", () => { sc.intro.cancel(); });
  const done = sc.intro.start((name) => { if (current() && cues[name]) cues[name](); });
  requestAnimationFrame(() => requestAnimationFrame(() => fade.classList.add("out")));   // 從黑畫面淡入
  done.then(() => { if (current()) go("lobby"); });
}

function playIntroSvg() {
  root.innerHTML = `${STAGE}<button type="button" class="skip">略過動畫 &gt;&gt;</button>`;
  root.querySelector(".skip").addEventListener("click", () => go("lobby"));
  const at = (ms, f) => timers.push(setTimeout(f, ms));
  const play = (n) => { try { sound.play(n); } catch { /* 沒有音效也照常播放 */ } };
  at(150, () => play("cuffs"));
  [700, 1250, 1850, 2600, 3500].forEach((t) => at(t, () => play("shell_in")));
  at(4600, () => play("pump"));
  at(6500, () => root.classList.add("leaving"));
  at(7100, () => go("lobby"));
}

const tools = document.createElement("div");
tools.className = "lobby-tools";
tools.innerHTML = `<button type="button">查看規則</button><button type="button">重播開場</button>`;
tools.children[0].addEventListener("click", () => go("rules", { review: true }));
tools.children[1].addEventListener("click", () => { sound.unlockAudio(); go("intro"); });
sign.append(tools);
sign.inert = true;

// 由 main.js 在確認「有沒有未結束的對局」後呼叫
export function startFlow(hasActiveGame) {
  if (started) return;
  started = true;
  const skip = hasActiveGame || navigator.webdriver || new URLSearchParams(location.search).has("skipIntro");
  go(skip ? "lobby" : "rules");
}
