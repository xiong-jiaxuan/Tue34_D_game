把 three.js 放在這裡就可以完全離線執行：

  檔名：  three.module.js
  版本：  three@0.160.0（必須是 0.160.0）
  下載：  https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js
          （用 Chrome 開啟後 Ctrl+S，儲存類型選「所有檔案」；或在 PowerShell 執行
           Invoke-WebRequest -Uri "https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js" -OutFile "three.module.js"）
  檢查：  用記事本打開，開頭應是 "/**" 註解，並且找得到 REVISION = '160'

放好後的路徑應該是：  static/vendor/three.module.js
沒有這個檔案時，程式會依序嘗試 jsDelivr、unpkg、cdnjs 三個網路來源。
