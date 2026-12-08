// 把世界描述輸出成 JSON，給 tools/preview.py（沒有 three.js 時的預覽渲染器）使用
import { cameraFor, buildWorld, itemPrims, ITEM_KEYS, slot, itemScale } from "../static/js/world.js";
const sample = { me: ["magnifier", "saw", "beer", "cigarette", "handcuffs", "medicine"], opp: ["adrenaline", "inverter", "phone", "beer"] };
const aspect = parseFloat(process.argv[2] || "1.7778");
const out = { itemScale: itemScale(process.argv[3] || "models"), world: { ...buildWorld(), camera: cameraFor(aspect) }, items: Object.fromEntries(ITEM_KEYS.map((k) => [k, itemPrims(k, process.argv[3] || "models")])), sample, slots: { me: sample.me.map((_, i) => slot("me", i)), opp: sample.opp.map((_, i) => slot("opp", i)) } };
process.stdout.write(JSON.stringify(out));
