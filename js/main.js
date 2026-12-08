import * as api from "./api.js";
import * as ui from "./ui.js";
import { createScene } from "./scene.js";
import * as sound from "./sound.js";

const $ = (id) => document.getElementById(id);
const FAST = new URLSearchParams(location.search).has("fast");   // 測試用：縮短演出等待
const wait = (ms) => new Promise((r) => setTimeout(r, FAST ? 15 : ms));
const HOVER = window.matchMedia("(hover: hover)").matches;
const POLL_MS = FAST ? 150 : 1000;
const REVEAL_MS = FAST ? 300 : 3000;      // 裝彈揭示停留時間（不可跳過）

let meta = null, state = null, scene = null;
let mode = "beginner", tab = "create";
let busy = false, playing = false, skip = false, pollBusy = false, selected = -1;
let seq = 0;                    // 已處理到的事件序號
let timerBase = null, fxOn = true, pollId = null;
let roundBase = null, roundPoked = 0, ackedKey = "", shownKey = "";

const safe = (fn) => { try { fn(); } catch (e) { console.warn("scene error", e); } };
const opp = () => (state && state.players[1] ? state.players[1].name : "對手");

// ---------------------------------------------------------------- 啟動
async function init() {
  meta = await api.getMeta();
  $("mode-desc-beginner").textContent = meta.modes.beginner.desc;
  $("mode-desc-pro").textContent = meta.modes.pro.desc;
  ui.buildKeypad((ch) => { const i = $("name-input"); if (i.value.length < 12) i.value += ch; });
  $("key-back").addEventListener("click", () => { const i = $("name-input"); i.value = i.value.slice(0, -1); });
  document.querySelectorAll(".mode").forEach((b) => b.addEventListener("click", () => setMode(b.dataset.mode)));
  document.querySelectorAll(".tab").forEach((b) => b.addEventListener("click", () => setTab(b.dataset.tab)));
  $("sign-btn").addEventListener("click", submit);
  $("name-input").addEventListener("keydown", (e) => { if (e.key === "Enter") submit(); });
  $("room-input").addEventListener("keydown", (e) => { if (e.key === "Enter") submit(); });
  $("room-input").addEventListener("input", (e) => { e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""); });
  $("resume-btn").addEventListener("click", resume);
  $("wait-copy").addEventListener("click", copyInvite);
  $("wait-cancel").addEventListener("click", () => leaveRoom(false));
  $("shoot-opp").addEventListener("click", () => shoot("opp"));
  $("shoot-self").addEventListener("click", () => shoot("self"));
  $("shoot-opp").addEventListener("pointerenter", () => scene && safe(() => scene.fx("aim", { target: "opp" })));
  $("shoot-self").addEventListener("pointerenter", () => scene && safe(() => scene.fx("aim", { target: "self" })));
  $("steal-cancel").addEventListener("click", () => act({ type: "cancel_steal" }));
  $("btn-log").addEventListener("click", () => { const b = $("logbox"); b.hidden = !b.hidden; });
  $("btn-fx").addEventListener("click", () => {
    fxOn = !fxOn;
    $("btn-fx").textContent = `鏡頭效果：${fxOn ? "開" : "關"}`;
    $("btn-fx").setAttribute("aria-pressed", String(fxOn));
    if (scene) safe(() => scene.setFx(fxOn));
  });
  const btnAudio = $("btn-audio");
  if (btnAudio) {
    btnAudio.addEventListener("click", () => {
      const m = sound.setMuted(!sound.isMuted());
      btnAudio.textContent = `音效：${m ? "關" : "開"}`;
      btnAudio.setAttribute("aria-pressed", String(!m));
      if (!m) sound.play("click");
    });
  }
  document.addEventListener("pointerdown", () => sound.unlockAudio(), { once: true });
  $("btn-skip").addEventListener("click", () => { skip = true; });
  $("subtitle").addEventListener("click", () => { if (playing) skip = true; });
  $("noscene").addEventListener("click", () => { $("noscene").hidden = true; });
  document.addEventListener("keydown", (e) => { if ((e.key === " " || e.key === "Escape") && playing) skip = true; });
  $("btn-quit").addEventListener("click", () => {
    const pvp = state && !state.vs_ai && state.phase !== "game_over";
    if (confirm(pvp ? "放棄會直接判對手獲勝，確定要離開嗎？" : "要離開這場賭局嗎？")) leaveRoom(true);
  });
  document.addEventListener("click", (e) => {
    if (!e.target.closest(".card") && !e.target.closest("#iteminfo")) { selected = -1; ui.hideItemInfo(); render(); }
  });
  setInterval(tickTimer, 200);
  setMode("beginner");

  const urlRoom = new URLSearchParams(location.search).get("room");
  if (urlRoom) { setTab("join"); $("room-input").value = urlRoom.toUpperCase().slice(0, 5); }
  const saved = api.loadSaved();
  if (saved && saved.room) {
    if (saved.name) $("name-input").value = saved.name;
    api.setSession({ room: saved.room, token: saved.token, seat: saved.seat });
    const r = await api.getState();
    if (r.ok && r.state.phase !== "game_over" && !urlRoom) $("resume-btn").hidden = false;
    else { api.clearSaved(); api.setSession(null); }
  }
  createScene($("scene"), { onPick: onScenePick, onHover: onSceneHover, onFatal: showSceneFail }).then((s) => {
    if (!s) { showSceneFail((window.__sceneStatus && window.__sceneStatus.reason) || "原因不明"); return; }
    scene = s; safe(() => scene.setFx(fxOn));
    if (state) render();
  }).catch((e) => showSceneFail("場景初始化錯誤：" + ((e && e.message) || e)));
}

function showSceneFail(reason) {
  scene = null;
  document.body.classList.add("no-3d");
  const box = $("noscene");
  box.textContent = `3D 場景沒有啟動：${reason}。遊戲仍可用簡易介面完整遊玩。（按 F12 → Console 可看詳細訊息）`;
  box.hidden = false;
}

function setMode(m) {
  mode = m;
  document.querySelectorAll(".mode").forEach((b) => b.setAttribute("aria-checked", String(b.dataset.mode === m)));
}
function setTab(t) {
  tab = t;
  document.querySelectorAll(".tab").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.tab === t)));
  $("tab-create").hidden = t !== "create";
  $("tab-join").hidden = t !== "join";
  $("sign-btn").textContent = t === "create" ? "簽署並建立房間" : "簽署並加入房間";
  $("sign-msg").textContent = "";
}

function backToSign() {
  stopPolling();
  api.clearSaved(); api.setSession(null);
  $("hud").hidden = true; $("waiting").hidden = true; ui.hideResult(); $("sign").hidden = false;
  $("resume-btn").hidden = true; state = null; seq = 0;
  ui.subtitle(""); ui.setTimer(null); ui.hideItemInfo();
}

async function leaveRoom(confirmed) {
  try { await api.leave(); } catch { /* 離線也要能離開 */ }
  backToSign();
}

function startPolling() { stopPolling(); pollId = setInterval(poll, POLL_MS); }
function stopPolling() { if (pollId) clearInterval(pollId); pollId = null; }

// ---------------------------------------------------------------- 建立／加入／續玩
async function submit() {
  if (busy) return;
  busy = true;
  $("sign-msg").textContent = "";
  try {
    const name = $("name-input").value.trim();
    let r;
    if (tab === "join") {
      const code = $("room-input").value.trim().toUpperCase();
      if (code.length !== 5) { $("sign-msg").textContent = "請輸入 5 碼房號。"; return; }
      r = await api.joinRoom(code, name);
    } else {
      r = await api.createRoom(mode, name, $("solo").checked);
    }
    if (!r.ok) { $("sign-msg").textContent = r.error || "無法開始遊戲。"; return; }
    api.setSession({ room: r.room, token: r.token, seat: r.seat });
    api.save({ room: r.room, token: r.token, seat: r.seat, name });
    seq = 0; state = null;
    $("sign").hidden = true;
    startPolling();
    if (r.state.phase === "waiting") { showWaiting(r.state); return; }
    $("hud").hidden = false;
    await absorb(r);
  } catch { $("sign-msg").textContent = "無法連線到伺服器。"; }
  finally { busy = false; render(); }
}

function showWaiting(s) {
  state = null;
  $("wait-code").textContent = s.room;
  $("waiting").hidden = false;
}

async function copyInvite() {
  const url = `${location.origin}/?room=${$("wait-code").textContent}`;
  try { await navigator.clipboard.writeText(url); ui.toast("已複製邀請連結"); }
  catch { window.prompt("複製這個連結傳給朋友：", url); }
}

async function resume() {
  const r = await api.getState();
  if (!r.ok) { $("sign-msg").textContent = "找不到上一局，請重新開始。"; backToSign(); return; }
  $("sign").hidden = true;
  startPolling();
  if (r.state.phase === "waiting") { showWaiting(r.state); return; }
  $("hud").hidden = false;
  seq = r.seq;
  roundBase = r.state.phase === "round_over" && r.state.next_in != null ? { remaining: r.state.next_in, at: performance.now() } : null;
  await playEvents([], r.state);
  ui.subtitle("已恢復上一局（彈序保持不變）。", 2200);
}

// ---------------------------------------------------------------- 輪詢（同步對手動作）
async function poll() {
  if (!api.getSession() || busy || playing || pollBusy) return;
  pollBusy = true;
  try {
    const r = await api.getState(seq);
    if (r.status === 404 || r.status === 401) { ui.toast("房間已不存在或身分失效"); backToSign(); return; }
    if (r.ok) await absorb(r);
  } catch { /* 暫時斷線：下一輪再試 */ }
  finally { pollBusy = false; }
}

async function absorb(r) {
  if (!r.state) return;
  const s = r.state;
  if (s.phase === "waiting") return;
  const base = s.phase === "round_over" && s.next_in !== null && s.next_in !== undefined
    ? { remaining: s.next_in, at: performance.now() } : null;
  if (!$("waiting").hidden) { $("waiting").hidden = true; $("hud").hidden = false; }
  const changed = (r.events && r.events.length) || !state || s.version !== state.version ||
    s.game_no !== state.game_no || s.opp_online !== state.opp_online || s.phase !== state.phase ||
    JSON.stringify(s.rematch) !== JSON.stringify(state.rematch);
  if (!changed) { seq = r.seq; return; }
  if (r.events && r.events.length) await playEvents(r.events, s);
  else { state = s; render(); afterState(); }
  roundBase = base;
  seq = r.seq;
}

// ---------------------------------------------------------------- 渲染
function canAct() {
  return state && !busy && !playing && state.current === 0 &&
    (state.phase === "await_human" || state.phase === "await_steal");
}

function render(hpOverride) {
  if (!state) return;
  ui.renderBoard(state, hpOverride);
  ui.renderLog(state.log);
  const stealing = state.phase === "await_steal" && state.current === 0;
  const act = canAct();
  const canShoot = act && state.can.shoot;
  $("shoot-opp").textContent = `🔫 對 ${opp()} 開槍`;
  for (const id of ["shoot-opp", "shoot-self"]) {
    const b = $(id); b.disabled = !canShoot; b.classList.toggle("ready", canShoot);
  }
  $("steal-cancel").hidden = !stealing;
  $("steal-cancel").disabled = !act;

  const box = $("items");
  box.replaceChildren();
  state.players[0].items.forEach((key, i) => {
    const usable = act && !stealing && state.can.items[i];
    const b = ui.cardEl(meta, key, (usable ? "ok" : "no") + (selected === i ? " sel" : ""));
    b.addEventListener("click", (e) => { e.stopPropagation(); onItem(i); });
    if (HOVER) {
      b.addEventListener("pointerenter", () => ui.showItemInfo(meta, key, usable ? "" : reasonFor(i), false));
      b.addEventListener("pointerleave", () => ui.hideItemInfo());
    }
    box.appendChild(b);
  });
  const ob = $("opp-items");
  ob.replaceChildren(ui.el("div", "lbl2", `${opp()} 的道具`));
  state.players[1].items.forEach((key, i) => {
    const s = stealing && state.can.steal[i] && state.can.steal[i].ok;
    const b = ui.cardEl(meta, key, s ? "ok steal" : "no");
    if (!stealing) b.classList.remove("no");
    b.addEventListener("click", (e) => { e.stopPropagation(); onOppItem(i); });
    if (HOVER) {
      b.addEventListener("pointerenter", () => ui.showItemInfo(meta, key, stealing && !s ? (state.can.steal[i] || {}).why : "", false));
      b.addEventListener("pointerleave", () => ui.hideItemInfo());
    }
    ob.appendChild(b);
  });

  const live = state.phase === "await_human" || state.phase === "await_steal";
  if (stealing) ui.hint(`💉 選擇 ${opp()} 的一個道具偷取並立即使用（紅框＝可偷取），或按「取消偷取」。`);
  else if (live && state.current === 1) ui.hint(`⏳ 輪到 ${opp()} 行動……${state.opp_online || state.vs_ai ? "" : "（對手似乎離線了）"}`);
  else if (act) {
    ui.hint(state.players[0].items.length
      ? "輪到你：點擊發亮的道具使用，或點擊對手頭像／「你」／下方按鈕開槍。"
      : "輪到你：點擊對手頭像或「你」選擇開槍目標。對自己開空包彈可保留回合。");
  } else if (live) ui.hint("演出中……（點字幕或按空白鍵可跳過）");
  else ui.hint("");

  timerBase = state.seconds_left === null ? null : { remaining: state.seconds_left, at: performance.now() };
  tickTimer();
  if (scene) safe(() => scene.update(state, meta));
  $("btn-skip").hidden = !playing;
}

function reasonFor(i) {
  if (!state || state.phase !== "await_human" || state.current !== 0) return "目前不是你的回合。";
  return state.can.reasons[i] || "";
}

const roundKey = () => `${state.game_no}:${state.round_no}`;

function tickRoundCount() {
  if (!state || state.phase !== "round_over" || $("result").hidden || shownKey !== roundKey()) return;
  if (ackedKey !== roundKey() && !busy && !playing && !pollBusy) { sendAck(); return; }
  if (!roundBase) { ui.setResultCount("⏭ 等待雙方看完本局結果……"); return; }
  const left = roundBase.remaining - (performance.now() - roundBase.at) / 1000;
  ui.setResultCount(left > 0 ? `⏭ 下一局將在 ${Math.ceil(left)} 秒後自動開始……` : "⏭ 下一局即將開始……");
  if (left <= -0.2 && !busy && !playing && performance.now() - roundPoked > 800) { roundPoked = performance.now(); poll(); }
}

async function sendAck() {
  ackedKey = roundKey();
  busy = true;
  try {
    const r = await api.ack(state.round_no, state.game_no, seq);
    await absorb(r);
  } catch { ackedKey = ""; }
  finally { busy = false; render(); }
}

function tickTimer() {
  tickRoundCount();
  if (!state || !timerBase || !state.time_limit || state.phase !== "await_human") { ui.setTimer(null); return; }
  const left = timerBase.remaining - (performance.now() - timerBase.at) / 1000;
  ui.setTimer(Math.max(0, left), state.time_limit);
  if (left <= 0 && !busy && !playing) { timerBase = null; poll(); }
}

// ---------------------------------------------------------------- 操作
async function act(action) {
  if (!state) return;
  if (busy || playing) { ui.toast("演出中，請稍候（點字幕可跳過）"); return; }
  busy = true; selected = -1; ui.hideItemInfo();
  while (pollBusy) await wait(20);
  render();
  try {
    const r = await api.sendAction(action, state.version, seq);
    if (r.status === 404 || r.status === 401) { ui.toast("房間已不存在或身分失效"); backToSign(); return; }
    if (!r.ok && r.error) ui.toast(r.error);
    await absorb(r);
  } catch { ui.toast("無法連線到伺服器"); }
  finally { busy = false; render(); }
}

function shoot(target) {
  if (!canAct() || !state.can.shoot) { ui.toast("現在不能開槍。"); return; }
  act({ type: "shoot", target });
}

function onItem(i) {
  if (!state) return;
  if (!canAct()) { ui.toast(busy || playing ? "演出中，請稍候" : "目前不是你的回合"); return; }
  if (state.phase === "await_steal") { ui.toast("請先選擇要偷取的道具，或取消。"); return; }
  const key = state.players[0].items[i];
  if (!state.can.items[i]) { ui.showItemInfo(meta, key, state.can.reasons[i], false); ui.toast(state.can.reasons[i] || "無法使用"); return; }
  if (HOVER) { act({ type: "use_item", index: i }); return; }
  if (selected === i) { act({ type: "use_item", index: i }); return; }
  selected = i; render();
  ui.showItemInfo(meta, key, "", true, () => act({ type: "use_item", index: i }));
}

function onOppItem(i) {
  if (!state || state.phase !== "await_steal" || !canAct()) return;
  const s = state.can.steal[i];
  if (!s || !s.ok) { ui.toast((s && s.why) || "這個道具無法偷取"); return; }
  act({ type: "steal", index: i });
}

function onScenePick(u) {
  if (u.kind === "gun") {
    sound.play("arm");
    ui.hint(`已拿起霰彈槍：點擊對手頭像或「你」選擇射擊目標`);
  }
  else if (u.kind === "target") shoot(u.target);
  else if (u.kind === "item" && u.side === "me") onItem(u.index);
  else if (u.kind === "item" && u.side === "dealer") onOppItem(u.index);
}
function onSceneHover(u) {
  if (!state) return;
  if (u && u.kind === "gun") ui.hint("點擊或移動游標拿起霰彈槍，選擇射擊目標");
  else if (u && u.kind === "item") ui.showItemInfo(meta, u.key, u.side === "me" && !u.ok ? reasonFor(u.index) : "", false);
  else if (u && u.kind === "target") ui.hint(u.target === "opp" ? `點擊頭像：對 ${opp()} 開槍` : "點擊：對自己開槍（空包彈可保留回合）");
  else if (selected < 0) ui.hideItemInfo();
}

// ---------------------------------------------------------------- 事件演出
const dealerLines = ["「我按隨機順序裝入了子彈。」", "「誰都不知道子彈上膛的次序。」", "「現在小心……」"];

function eventScript(ev) {
  const lines = [];
  if (ev.t === "reload") {
    if (ev.live === undefined) return lines;
    if (state && state.vs_ai) {
      lines.push([dealerLines[0], 1100]);
      if (ev.first) { lines.push([dealerLines[1], 1100]); lines.push([dealerLines[2], 900]); }
    } else if (ev.first) lines.push(["子彈已按隨機順序裝入，誰都不知道上膛的次序。", 1200]);
  } else if (ev.t === "grant" || ev.t === "items_granted") {
    // 獲得道具的訊息僅記錄在戰況紀錄中，不在中央字幕彈出
    return lines;
  } else if (ev.t === "item" && ev.priv) {
    lines.push([ev.text, 900]);
    const k = ev.priv.shell === "live" ? "實彈" : "空包彈";
    lines.push([ev.item === "phone" ? `📱 第 ${ev.priv.pos} 發子彈是【${k}】` : `🔍 目前膛內是【${k}】`, 1500]);
  } else if (ev.t === "item" && ev.item === "cigarette" && ev.actor === 1 && state && state.vs_ai) {
    lines.push([ev.text, 800]); lines.push(["「真有意思……」", 800]);
  } else if (ev.text && !ev.text.includes("獲得") && !ev.text.includes("道具")) {
    lines.push([ev.text, ev.t === "shot" ? 1500 : 1100]);
  }
  return lines;
}

function applyFx(ev) {
  if (ev.t === "shot") {
    const toSelf = ev.target === ev.actor;
    const targetIsMe = ev.target === 0;
    const isLive = ev.shell === "live";
    sound.play(isLive ? "shot_live" : "shot_blank");
    if (isLive) ui.flash(targetIsMe ? "live" : "hurt");
    if (scene) safe(() => scene.fx("shot", { shell: ev.shell, targetPos: targetIsMe ? scene.positions.self : scene.positions.opp }));
    if (scene) safe(() => scene.fx("aim", { target: toSelf ? (ev.actor === 0 ? "self" : "opp") : (ev.actor === 0 ? "opp" : "self") }));
    if (scene && !isLive && ev.actor === 1 && toSelf) {
      safe(() => scene.fx("dealer-nod"));
    }
  } else if (ev.t === "medicine") {
    sound.play(ev.success ? "heal" : "hurt");
    ui.flash(ev.success ? "heal" : "hurt");
    if (scene && !ev.success && ev.actor === 1) safe(() => scene.fx("dealer-flinch"));
  } else if (ev.t === "item") {
    if (ev.item === "cigarette") {
      sound.play("heal");
      ui.flash("heal");
      if (scene && ev.actor === 1) safe(() => scene.fx("dealer-nod"));
    } else if (ev.item === "saw") {
      sound.play("saw");
      if (scene) safe(() => scene.fx("zoom", { on: true }));
    } else if (ev.item === "beer") {
      sound.play("pump");
      if (scene) safe(() => scene.fx("pump"));
    } else if (ev.item === "handcuffs") {
      sound.play("cuffs");
    } else if (ev.item === "phone") {
      sound.play("phone");
    } else if (ev.item === "inverter") {
      sound.play("inverter");
    } else if (ev.item === "magnifier") {
      sound.play("click");
      if (scene) safe(() => scene.fx("zoom", { on: true }));
    } else if (ev.item === "adrenaline") {
      sound.play("arm");
    }
  }
}

async function reveal(ev) {
  ui.showReveal(ev.live, ev.blank);
  if (scene) {
    safe(() => scene.reveal(ev.live, ev.blank));
    safe(() => scene.fx("load-shells", { live: ev.live, blank: ev.blank }));
  }
  const total = (ev.live || 0) + (ev.blank || 0);
  for (let i = 0; i < total; i++) {
    setTimeout(() => sound.play("shell_in"), 450 + i * 160);
  }
  setTimeout(() => sound.play("pump"), 450 + total * 160 + 120);

  ui.subtitle("🔄 重新裝填……");
  await new Promise((r) => setTimeout(r, REVEAL_MS));
  ui.hideReveal();
  if (scene) safe(() => scene.hideRack());
  ui.subtitle("");
}

async function playEvents(events, finalState) {
  playing = true; skip = false;
  $("btn-skip").hidden = false;
  if ((events || []).length && finalState.phase !== "round_over" && finalState.phase !== "game_over") ui.hideResult();
  if (!state) state = finalState;
  try {
    for (const ev of events || []) {
      if (ev.t === "reload" && ev.live !== undefined) { render(ev.hp); await reveal(ev); }
      if (skip) continue;
      render(ev.hp);
      applyFx(ev);
      if (scene) safe(() => scene.setHp(ev.hp));
      for (const [text, ms] of eventScript(ev)) {
        if (skip) break;
        ui.subtitle(text, ms);
        await wait(ms);
      }
    }
  } finally {
    playing = false; skip = false;
    $("btn-skip").hidden = true;
  }
  state = finalState;
  selected = -1;
  // 演出結束後自動隱藏字幕，不再停留在畫面上
  ui.subtitle("");
  if (scene) safe(() => scene.fx("reset-aim"));
  render();
  afterState();
}

// ---------------------------------------------------------------- 結算
function afterState() {
  if (state.phase === "round_over") { if (shownKey !== roundKey() || $("result").hidden) showRoundOver(); }
  else if (state.phase === "game_over") showGameOver();
  else ui.hideResult();
}

function scoreLine() {
  const [me, dl] = state.players;
  return `${me.name} ${me.wins} : ${dl.wins} ${dl.name}`;
}

function showRoundOver() {
  const won = state.round_winner === 0;
  const v = state.version;
  setTimeout(() => {
    if (!state || state.phase !== "round_over" || state.version !== v) return;
    ui.showResult({
      round: state.round_no, kind: won ? "win" : "lose",
      title: won ? `第 ${state.round_no} 局　你贏了` : `第 ${state.round_no} 局　${opp()} 獲勝`,
      sub: `${scoreLine()}　（三局兩勝）`,
      buttons: [], dim: true,
    });
    shownKey = roundKey();
    tickRoundCount();
  }, FAST ? 20 : 900);
}

function showGameOver() {
  const won = state.match_winner === 0;
  const v = state.version, gn = state.game_no;
  const forfeit = state.end_reason === "forfeit";
  setTimeout(() => {
    if (!state || state.phase !== "game_over" || state.version !== v) return;
    sound.play(won ? "win" : "lose");
    const pvp = !state.vs_ai;
    const [iAgreed, oppAgreed] = state.rematch || [false, false];
    ui.showResult({
      round: state.round_no, kind: won ? "win" : "lose",
      title: won ? "💼 洗清罪孽，重獲新生" : "你的靈魂留在了賭桌上……",
      sub: (forfeit ? (won ? `${opp()} 離開了賭局，你直接獲勝。` : "你離開了賭局。") : `最終比分 ${scoreLine()}。`) +
        (won ? "公事包裡的鈔票是你的了——" : "") + "要再賭一場嗎？" +
        (pvp && oppAgreed && !iAgreed ? `　👉 ${opp()} 想再賭一場！` : "") +
        (pvp && iAgreed ? `　⏳ 已同意，等待 ${opp()} 也按下「再賭一場」……` : ""),
      buttons: [
        { label: pvp ? (iAgreed ? "等待對手同意…" : "再賭一場（雙方同意才開）") : "再賭一場（同模式）", primary: true,
          disabled: pvp && iAgreed, onClick: () => playAgain(gn) },
        { label: "離開房間", onClick: () => leaveRoom(true) },
      ],
    });
  }, FAST ? 20 : 1200);
}

async function playAgain(gameNo) {
  if (busy) return;
  if (state && !state.vs_ai && !state.opp_online) { ui.toast("對手已離線，無法再賭一場。"); return; }
  busy = true;
  while (pollBusy) await wait(20);
  try {
    const r = await api.rematch(gameNo, seq);
    ui.hideResult();
    if (!r.ok && r.error) ui.toast(r.error);
    await absorb(r);
  } finally { busy = false; render(); }
}

window.__dg = { get state() { return state; }, get busy() { return busy || playing || pollBusy; }, get seq() { return seq; }, get scene() { return scene; } };
init();