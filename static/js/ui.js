// DOM 介面：計分板、道具、字幕、結算。玩家名稱一律用 textContent，避免注入。
const $ = (id) => document.getElementById(id);
const ROMAN = ["I", "II", "III"];

export function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}

export function buildKeypad(onKey) {
  const pad = $("keypad");
  pad.replaceChildren();
  for (const ch of "ABCDEFGHIJKLMNOPQRSTUVWXYZ") {
    const b = el("button", "key", ch);
    b.type = "button";
    b.addEventListener("click", () => onKey(ch));
    pad.appendChild(b);
  }
}

export function bolts(hp, max) {
  const s = el("span", "bolts");
  s.setAttribute("aria-label", `血量 ${hp}／${max}`);
  for (let i = 0; i < max; i++) s.appendChild(el("span", i < hp ? "on" : "off", "⚡"));
  return s;
}

function playerRow(box, p, isTurn, wins, offline) {
  box.className = "row" + (isTurn ? " turn" : "");
  box.replaceChildren(el("span", "nm", p.name));
  const right = el("span");
  right.appendChild(bolts(p.hp, p.max_hp));
  const st = el("div", "st", `勝 ${wins}${p.handcuffed ? "　🔗被銬住" : ""}`);
  if (offline) st.appendChild(el("span", "off", "　⚠離線"));
  st.style.textAlign = "right";
  right.appendChild(st);
  box.appendChild(right);
}

export function renderBoard(state, hpOverride) {
  const stage = $("stage");
  const roman = el("span", "roman");
  ROMAN.forEach((r, i) => {
    const sp = el("span", i + 1 === state.round_no ? "" : (i + 1 < state.round_no ? "done" : ""), r + " ");
    if (i + 1 === state.round_no) { const b = el("b", "", r + " "); roman.appendChild(b); }
    else roman.appendChild(sp);
  });
  // 左上角精簡顯示目前回合、模式、行動者指示與對手離線／被銬狀態（血量與勝場由左側 3D 計分板呈現）
  const live = state.phase === "await_human" || state.phase === "await_steal";
  const [me, dl] = state.players.map((p, i) => hpOverride ? { ...p, hp: hpOverride[i] } : p);
  const turnText = live ? (state.current === 0 ? "▶ 你的回合" : `▶ ${dl.name}`) : "";
  const turnBadge = el("span", "turn-badge", turnText);
  stage.replaceChildren(roman, el("span", "", `${state.mode_name} ☠`), turnBadge);

  // 保留隱藏的備援血量列（僅在 3D 場景未啟動時透過 CSS 自動顯示）
  playerRow($("row-dealer"), dl, live && state.current === 1, state.players[1].wins, !state.vs_ai && !state.opp_online);
  playerRow($("row-me"), me, live && state.current === 0, state.players[0].wins, false);

  const a = $("ammo");
  a.replaceChildren();
  if (dl.handcuffed) a.appendChild(el("div", "status-tag", `🔗 ${dl.name} 被手銬銬住`));
  if (me.handcuffed) a.appendChild(el("div", "status-tag", "🔗 你被手銬銬住"));
  if (!state.vs_ai && !state.opp_online) a.appendChild(el("div", "live", `⚠ ${dl.name} 目前離線`));
  // 裝彈數量只在揭示當下顯示；新手模式才顯示槍內剩餘發數，進階模式完全不顯示
  if (state.chamber_count !== undefined) a.appendChild(el("div", "", `槍內剩 ${state.chamber_count} 發`));
  const known = state.known.map((k) => `第${k.pos}發【${k.shell === "live" ? "實彈" : "空包彈"}】`);
  if (known.length) a.appendChild(el("div", "known", "你已知：" + known.join("、")));
  if (state.saw_active) a.appendChild(el("div", "live", "🪚 鋸子啟動：下一發實彈傷害 2"));
  if (state.decap) a.appendChild(el("div", "decap", "☠ 斬首模式：回復類道具失效"));
}

export function cardEl(meta, key, cls) {
  const info = meta.items[key];
  const b = el("button", "card " + cls);
  b.type = "button";
  b.style.backgroundImage = `url(/static/img/items/${info.img})`;
  b.setAttribute("aria-label", info.name);
  b.title = info.name;
  return b;
}

export function showItemInfo(meta, key, reason, canUse, onUse) {
  const box = $("iteminfo");
  const info = meta.items[key];
  box.replaceChildren(el("b", "", info.name), el("div", "", info.desc));
  if (reason) box.appendChild(el("div", "why", reason));
  if (onUse && canUse) {
    const u = el("button", "useit", "使用");
    u.type = "button";
    u.addEventListener("click", onUse);
    box.appendChild(u);
  }
  box.hidden = false;
}
export function hideItemInfo() { $("iteminfo").hidden = true; }

let subTimer = null;
export function subtitle(text, autoHideMs = 0) {
  const box = $("subtitle");
  box.textContent = text || "";
  clearTimeout(subTimer);
  if (text && autoHideMs > 0) {
    subTimer = setTimeout(() => { box.textContent = ""; }, autoHideMs);
  }
}
export function hint(text) { $("hint").textContent = text || ""; }

let toastTimer = null;
export function toast(text) {
  const t = $("toast");
  t.textContent = text;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 2400);
}

export function flash(kind) {
  const f = $("flash");
  f.className = kind;
  void f.offsetWidth;                 // 重新觸發 transition
  setTimeout(() => { f.className = ""; }, 120);
}

export function renderLog(lines) {
  const ol = $("log");
  ol.replaceChildren(...lines.map((t) => el("li", "", t)));
  ol.parentElement.scrollTop = ol.parentElement.scrollHeight;
}

export function setTimer(remaining, limit) {
  const t = $("timer");
  if (remaining === null || remaining === undefined) { t.hidden = true; return; }
  t.hidden = false;
  t.classList.toggle("low", remaining <= 10);
  t.querySelector("i").style.width = `${Math.max(0, Math.min(100, (remaining / limit) * 100))}%`;
  t.querySelector("span").textContent = `${Math.ceil(remaining)} 秒`;
}

export function showResult({ round, kind, title, sub, buttons, dim }) {
  const wrap = $("result");
  wrap.classList.toggle("dim", !!dim);
  const panel = wrap.querySelector(".panel");
  panel.className = "panel " + (kind || "");
  const roman = $("result-roman");
  roman.replaceChildren(...ROMAN.map((r, i) => el("span", i + 1 === round ? "on" : "", r + " ")), el("span", "", "☠"));
  $("result-title").textContent = title;
  $("result-sub").textContent = sub;
  $("result-count").textContent = "";
  const box = $("result-actions");
  box.replaceChildren();
  for (const b of buttons) {
    const btn = el("button", b.primary ? "primary" : "secondary", b.label);
    btn.type = "button";
    btn.disabled = !!b.disabled;
    btn.addEventListener("click", b.onClick);
    box.appendChild(btn);
  }
  wrap.hidden = false;
  const first = box.querySelector("button");
  if (first) first.focus();
}
export function hideResult() { $("result").hidden = true; }

export function showReveal(live, blank) {
  const box = $("reveal");
  const dots = el("div", "rv-dots");
  dots.setAttribute("aria-hidden", "true");
  for (let i = 0; i < live; i++) dots.appendChild(el("span", "l", "●"));
  for (let i = 0; i < blank; i++) dots.appendChild(el("span", "b", "○"));
  const num = el("div", "rv-num");
  num.append(el("span", "l", `實彈 ${live}`), "　", el("span", "b", `空包彈 ${blank}`));
  box.replaceChildren(el("div", "rv-title", "本輪裝彈（順序已打亂）"), num, dots);
  box.hidden = false;
}
export function hideReveal() { const b = $("reveal"); b.hidden = true; b.replaceChildren(); }

export function setResultCount(text) { $("result-count").textContent = text || ""; }