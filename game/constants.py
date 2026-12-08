"""常數與道具資料。數值皆沿用 assets/original/week2_source.py。"""

LIVE = "live"        # 實彈
BLANK = "blank"      # 空包彈
SHELL_NAME = {LIVE: "實彈", BLANK: "空包彈"}

MAX_ITEMS = 8        # 每位玩家最多持有道具數（原始碼 MAX_ITEMS）
import os

TIME_LIMIT = 50      # 進階模式限時（秒）（原始碼 TIME_LIMIT）
TIME_BUFFER = 6      # 進階模式額外緩衝（秒）：每次行動的實際期限 = 50 + 6，讓裝彈揭示與演出不吃掉思考時間
ROUND_GAP = float(os.environ.get("DG_ROUND_GAP", "5"))   # 每局結束後，提示「下一局」停留的秒數（測試可用環境變數縮短）
ROUND_ACK_CAP = float(os.environ.get("DG_ROUND_ACK_CAP", "15"))   # 等待玩家「看完本局結果」的上限（秒），超過就強制開始倒數
WINS_NEEDED = 2      # 三局兩勝
MAX_NAME_LEN = 12

HUMAN = 0            # 玩家索引
DEALER = 1           # 莊家（AI）索引
DEALER_NAME = "莊家"

ITEMS_BEGINNER = ["magnifier", "saw", "beer", "cigarette", "handcuffs"]
ITEMS_PRO = ITEMS_BEGINNER + ["medicine", "adrenaline", "inverter", "phone"]

# 前端也會讀取這份資料（/api/meta），避免兩邊文字不一致
ITEM_INFO = {
    "magnifier": {"name": "放大鏡", "img": "magnifier.png",
                  "desc": "查看目前膛內這一發子彈是實彈還是空包彈（只能看這一發）。"},
    "saw": {"name": "鋸子", "img": "saw.png",
            "desc": "鋸短槍管：下一次開槍若為實彈，傷害變成 2 點。效果會在下一次開槍後消耗；使用後仍需自行選擇目標開槍。"},
    "beer": {"name": "啤酒", "img": "beer.png",
             "desc": "退出膛內當前一發子彈並公開其種類；若槍內因此清空，會立刻重新裝填。"},
    "cigarette": {"name": "香菸", "img": "cigarette.png",
                  "desc": "回復 1 點血量。血量已滿、或雙方皆剩 1 血的斬首模式中無法使用。"},
    "handcuffs": {"name": "手銬", "img": "handcuffs.png",
                  "desc": "銬住對手：對手的下一個回合會被跳過。對手已被銬住時無法使用。"},
    "medicine": {"name": "過期藥物", "img": "medicine.png",
                 "desc": "風險道具：40% 回復 2 點血量（不超過上限），60% 損失 1 點血量。斬首模式中無法使用。"},
    "adrenaline": {"name": "腎上腺素", "img": "adrenaline.png",
                   "desc": "從對手道具欄偷取一個道具（不含腎上腺素）並立刻使用。若該道具當下無法使用則歸還對手。"},
    "inverter": {"name": "逆轉器", "img": "inverter.png",
                 "desc": "反轉膛內當前這一發子彈的種類（實彈變空包彈、空包彈變實彈），但不會告訴你結果。"},
    "phone": {"name": "一次性手機", "img": "phone.png",
              "desc": "得知槍內隨機某一發子彈（第幾發）的種類。"},
}

MODE_INFO = {
    "beginner": {"name": "新手模式",
                 "desc": "不限時、道具種類較少（5 種）。第 1 局 2 血無道具；第 2 局 4 血每輪各 2 個道具；第 3 局 6 血每輪各 1~4 個道具，並沿用上局剩餘道具。"},
    "pro": {"name": "進階模式",
            "desc": f"每次行動限時 {TIME_LIMIT} 秒（另加 {TIME_BUFFER} 秒演出緩衝，超時自動對對手開槍）、9 種道具全開。每局雙方血量 3~6 隨機，每輪各自隨機獲得 2~5 個道具。"},
}
