# PROGRESS — 惡魔賭局 3D 網頁版

> **目前階段：第三階段（完整演出動畫、互動反饋與沉浸式視聽體驗）已完成。**

## 更新 13：第三階段 — 動畫演出與程序化 Web Audio 音效（本次）

1. **新增程序化音效系統（`static/js/sound.js`）**：
   * 使用 Web Audio API 即時合成裝彈（`shell_in`）、護木上膛（`pump`）、實彈爆裂（`shot_live`）、空包彈撞針空響（`shot_blank`）、手鋸鋸切（`saw`）、抽菸／服藥（`heal` / `hurt`）、摺疊手機來電（`phone`）、逆轉器電流（`inverter`）、手銬上鎖（`cuffs`）與勝負和弦（`win` / `lose`），不依賴外部音訊檔案。
   * 頂部狀態列新增「音效：開／關」切換按鈕（`templates/index.html`）。
2. **完整 3D 動畫演出（`static/js/scene.js`）**：
   * **裝彈上膛動畫**：重新裝填時子彈依序由彈藥托盤飛入槍膛，隨後護木前後滑動完成上膛。
   * **開槍物理與拋殼**：擊發瞬間槍身產生後座力後退與槍口上揚，同時從拋殼口彈出旋轉的紅／黑空彈殼並於桌面反彈。
   * **莊家動態與鏡頭呼吸**：莊家受實彈或過期藥傷害時頭部後仰，使用香菸或對自己開空包彈時點頭嘲諷；加入細微呼吸晃動與使用放大鏡／手鋸時的鏡頭拉近特寫。

**修改與新增的檔案**

* `static/js/sound.js`（新增）
* `static/js/scene.js`
* `static/js/main.js`
* `templates/index.html`
* `PROGRESS.md`

（以下為先前更新紀錄）
<!-- ... existing code ... -->