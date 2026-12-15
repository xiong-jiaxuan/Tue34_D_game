// 與 Flask 後端溝通。身分＝房號＋token（存在 localStorage）；所有規則由後端判定。
const KEY = "dg_session";
let sess = null;                       // {room, token, seat}

export const setSession = (s) => { sess = s; };
export const getSession = () => sess;
export function loadSaved() {
  try { return JSON.parse(localStorage.getItem(KEY) || "null"); } catch { return null; }
}
export function save(data) {
  try { localStorage.setItem(KEY, JSON.stringify(data)); } catch { /* 略過 */ }
}
export function clearSaved() {
  try { localStorage.removeItem(KEY); } catch { /* 略過 */ }
}

async function call(method, path, body) {
  const headers = { "Content-Type": "application/json" };
  if (sess) { headers["X-Room"] = sess.room; headers["X-Token"] = sess.token; }
  const res = await fetch(path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  let data = null;
  try { data = await res.json(); } catch { data = { ok: false, error: "伺服器回應格式錯誤。" }; }
  return { status: res.status, ...data };
}

export const getMeta = () => call("GET", "/api/meta");
export const createRoom = (mode, name, vsAi) => call("POST", "/api/room", { mode, name, vs_ai: vsAi });
export const joinRoom = (room, name) => call("POST", "/api/join", { room, name });
export const getState = (since) => call("GET", "/api/state" + (since === undefined || since === null ? "" : `?since=${since}`));
export const sendAction = (action, version, since) => call("POST", "/api/action", { action, version, since });
export const ack = (roundNo, gameNo, since) => call("POST", "/api/ack", { round_no: roundNo, game_no: gameNo, since });
export const box = (key, n) => call("POST", "/api/box", { key, n });
export const rematch = (gameNo, since) => call("POST", "/api/rematch", { game_no: gameNo, since });
export const leave = () => call("POST", "/api/leave", {});
