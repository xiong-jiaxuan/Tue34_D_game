// 第三階段：Web Audio API 程序化音效合成器（免外部音檔、離線可用）
let ctx = null;
let muted = false;

function ensureCtx() {
  if (muted) return null;
  if (!ctx) {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    ctx = new AudioCtx();
  }
  if (ctx.state === "suspended") {
    ctx.resume().catch(() => {});
  }
  return ctx;
}

// 產生白噪音緩衝區
function noiseBuffer(ac, duration) {
  const len = Math.floor(ac.sampleRate * duration);
  const buf = ac.createBuffer(1, len, ac.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) {
    data[i] = Math.random() * 2 - 1;
  }
  return buf;
}

export function isMuted() {
  return muted;
}

export function setMuted(m) {
  muted = !!m;
  if (!muted) ensureCtx();
  return muted;
}

export function unlockAudio() {
  ensureCtx();
}

export function play(name) {
  const ac = ensureCtx();
  if (!ac) return;
  const now = ac.currentTime;

  try {
    if (name === "heartbeat" || name === "ring") {
      const ring = name === "ring";
      (ring ? [0.15] : [0, 0.22, 0.65, 0.87]).forEach((at) => {
        const o = ac.createOscillator(), g = ac.createGain(), t0 = ac.currentTime + at;
        o.frequency.value = ring ? 3400 : 55;
        g.gain.setValueAtTime(ring ? 0.05 : 0.5, t0);
        g.gain.exponentialRampToValueAtTime(0.001, t0 + (ring ? 1.2 : 0.18));
        o.connect(g); g.connect(ac.destination);
        o.start(t0); o.stop(t0 + (ring ? 1.25 : 0.2));
      });
    } else if (name === "click") {
      // 清脆金屬按鈕聲
      const osc = ac.createOscillator();
      const gain = ac.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(520, now);
      osc.frequency.exponentialRampToValueAtTime(180, now + 0.045);
      gain.gain.setValueAtTime(0.14, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
      osc.connect(gain).connect(ac.destination);
      osc.start(now);
      osc.stop(now + 0.05);
    } else if (name === "arm") {
      // 拿起霰彈槍：低沉金屬摩擦與保險解鎖
      const osc = ac.createOscillator();
      const gain = ac.createGain();
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(140, now);
      osc.frequency.exponentialRampToValueAtTime(290, now + 0.08);
      gain.gain.setValueAtTime(0.12, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
      osc.connect(gain).connect(ac.destination);
      osc.start(now);
      osc.stop(now + 0.095);
    } else if (name === "shell_in") {
      // 單發子彈塞入槍膛
      const osc = ac.createOscillator();
      const gain = ac.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(680, now);
      osc.frequency.exponentialRampToValueAtTime(240, now + 0.06);
      gain.gain.setValueAtTime(0.16, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.065);
      osc.connect(gain).connect(ac.destination);
      osc.start(now);
      osc.stop(now + 0.07);
    } else if (name === "pump") {
      // 拉動護木上膛（喀嚓兩段聲）
      [0, 0.11].forEach((offset, idx) => {
        const src = ac.createBufferSource();
        src.buffer = noiseBuffer(ac, 0.07);
        const filter = ac.createBiquadFilter();
        filter.type = "bandpass";
        filter.frequency.value = idx === 0 ? 1400 : 1950;
        filter.Q.value = 3.0;
        const gain = ac.createGain();
        gain.gain.setValueAtTime(0.26, now + offset);
        gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.07);
        src.connect(filter).connect(gain).connect(ac.destination);
        src.start(now + offset);
      });
    } else if (name === "shot_live") {
      // 實彈爆裂重擊 + 殘響
      const src = ac.createBufferSource();
      src.buffer = noiseBuffer(ac, 0.55);
      const filter = ac.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.setValueAtTime(2200, now);
      filter.frequency.exponentialRampToValueAtTime(160, now + 0.5);
      const gain = ac.createGain();
      gain.gain.setValueAtTime(0.65, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.55);
      src.connect(filter).connect(gain).connect(ac.destination);
      src.start(now);

      const sub = ac.createOscillator();
      const subGain = ac.createGain();
      sub.type = "sine";
      sub.frequency.setValueAtTime(135, now);
      sub.frequency.exponentialRampToValueAtTime(28, now + 0.35);
      subGain.gain.setValueAtTime(0.7, now);
      subGain.gain.exponentialRampToValueAtTime(0.001, now + 0.36);
      sub.connect(subGain).connect(ac.destination);
      sub.start(now);
      sub.stop(now + 0.38);
    } else if (name === "shot_blank") {
      // 空包彈：清脆撞針空響
      const osc = ac.createOscillator();
      const gain = ac.createGain();
      osc.type = "square";
      osc.frequency.setValueAtTime(1250, now);
      osc.frequency.exponentialRampToValueAtTime(320, now + 0.045);
      gain.gain.setValueAtTime(0.28, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
      osc.connect(gain).connect(ac.destination);
      osc.start(now);
      osc.stop(now + 0.055);
    } else if (name === "saw") {
      // 手鋸鋸切金屬
      [0, 0.14, 0.28].forEach((offset) => {
        const src = ac.createBufferSource();
        src.buffer = noiseBuffer(ac, 0.11);
        const filter = ac.createBiquadFilter();
        filter.type = "bandpass";
        filter.frequency.value = 2600;
        filter.Q.value = 4.5;
        const gain = ac.createGain();
        gain.gain.setValueAtTime(0.24, now + offset);
        gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.11);
        src.connect(filter).connect(gain).connect(ac.destination);
        src.start(now + offset);
      });
    } else if (name === "heal") {
      // 抽菸／藥效恢復溫暖和弦
      [330, 415.3, 493.88].forEach((freq, i) => {
        const osc = ac.createOscillator();
        const gain = ac.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(freq, now + i * 0.06);
        gain.gain.setValueAtTime(0.12, now + i * 0.06);
        gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.06 + 0.35);
        osc.connect(gain).connect(ac.destination);
        osc.start(now + i * 0.06);
        osc.stop(now + i * 0.06 + 0.36);
      });
    } else if (name === "hurt") {
      // 過期藥扣血不協和低音
      [145, 136].forEach((freq) => {
        const osc = ac.createOscillator();
        const gain = ac.createGain();
        osc.type = "sawtooth";
        osc.frequency.setValueAtTime(freq, now);
        osc.frequency.linearRampToValueAtTime(75, now + 0.32);
        gain.gain.setValueAtTime(0.16, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
        osc.connect(gain).connect(ac.destination);
        osc.start(now);
        osc.stop(now + 0.35);
      });
    } else if (name === "phone") {
      // 摺疊手機電子提示音
      [880, 1174.66, 880, 1318.5].forEach((freq, i) => {
        const osc = ac.createOscillator();
        const gain = ac.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(freq, now + i * 0.075);
        gain.gain.setValueAtTime(0.11, now + i * 0.075);
        gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.075 + 0.065);
        osc.connect(gain).connect(ac.destination);
        osc.start(now + i * 0.075);
        osc.stop(now + i * 0.075 + 0.07);
      });
    } else if (name === "inverter") {
      // 逆轉器電流切換聲
      const osc = ac.createOscillator();
      const gain = ac.createGain();
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(180, now);
      osc.frequency.exponentialRampToValueAtTime(920, now + 0.16);
      gain.gain.setValueAtTime(0.16, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
      osc.connect(gain).connect(ac.destination);
      osc.start(now);
      osc.stop(now + 0.19);
    } else if (name === "cuffs") {
      // 手銬金屬上鎖聲
      [1800, 2400].forEach((freq, i) => {
        const osc = ac.createOscillator();
        const gain = ac.createGain();
        osc.type = "triangle";
        osc.frequency.setValueAtTime(freq, now + i * 0.06);
        gain.gain.setValueAtTime(0.16, now + i * 0.06);
        gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.06 + 0.08);
        osc.connect(gain).connect(ac.destination);
        osc.start(now + i * 0.06);
        osc.stop(now + i * 0.06 + 0.085);
      });
    } else if (name === "win") {
      // 勝利低音銅管和弦
      [261.63, 329.63, 392.0, 523.25].forEach((freq, i) => {
        const osc = ac.createOscillator();
        const gain = ac.createGain();
        osc.type = "triangle";
        osc.frequency.setValueAtTime(freq, now + i * 0.09);
        gain.gain.setValueAtTime(0.16, now + i * 0.09);
        gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.09 + 0.65);
        osc.connect(gain).connect(ac.destination);
        osc.start(now + i * 0.09);
        osc.stop(now + i * 0.09 + 0.68);
      });
    } else if (name === "lose") {
      // 敗北低沉下降音
      [220, 196, 164.81, 130.81].forEach((freq, i) => {
        const osc = ac.createOscillator();
        const gain = ac.createGain();
        osc.type = "sawtooth";
        osc.frequency.setValueAtTime(freq, now + i * 0.14);
        gain.gain.setValueAtTime(0.14, now + i * 0.14);
        gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.14 + 0.55);
        osc.connect(gain).connect(ac.destination);
        osc.start(now + i * 0.14);
        osc.stop(now + i * 0.14 + 0.58);
      });
    } else if (name === "door") {
      // 開場：沉重鐵門的吱嘎聲（低頻鋸齒波滑音＋低通濾波＋門軸摩擦噪音）
      const osc = ac.createOscillator(), lp = ac.createBiquadFilter(), gain = ac.createGain();
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(62, now);
      osc.frequency.linearRampToValueAtTime(118, now + 0.7);
      osc.frequency.linearRampToValueAtTime(54, now + 1.7);
      lp.type = "lowpass"; lp.frequency.value = 380; lp.Q.value = 6;
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.13, now + 0.25);
      gain.gain.linearRampToValueAtTime(0.09, now + 1.2);
      gain.gain.exponentialRampToValueAtTime(0.0005, now + 1.85);
      osc.connect(lp).connect(gain).connect(ac.destination);
      osc.start(now); osc.stop(now + 1.9);
      const src = ac.createBufferSource(); src.buffer = noiseBuffer(ac, 1.8);
      const bp = ac.createBiquadFilter(); bp.type = "bandpass"; bp.frequency.value = 900; bp.Q.value = 5;
      const g2 = ac.createGain();
      g2.gain.setValueAtTime(0.0001, now); g2.gain.linearRampToValueAtTime(0.05, now + 0.5);
      g2.gain.exponentialRampToValueAtTime(0.0005, now + 1.8);
      src.connect(bp).connect(g2).connect(ac.destination); src.start(now);
    } else if (name === "step") {
      // 開場：沉悶的腳步聲
      const osc = ac.createOscillator(), gain = ac.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(95, now);
      osc.frequency.exponentialRampToValueAtTime(42, now + 0.14);
      gain.gain.setValueAtTime(0.32, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
      osc.connect(gain).connect(ac.destination); osc.start(now); osc.stop(now + 0.18);
      const src = ac.createBufferSource(); src.buffer = noiseBuffer(ac, 0.06);
      const lp = ac.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 600;
      const g2 = ac.createGain();
      g2.gain.setValueAtTime(0.12, now); g2.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
      src.connect(lp).connect(g2).connect(ac.destination); src.start(now);
    } else if (name === "bulb") {
      // 開場：燈泡接觸不良的電流嗡鳴
      const osc = ac.createOscillator(), gain = ac.createGain();
      osc.type = "square"; osc.frequency.value = 100;
      gain.gain.setValueAtTime(0.0001, now);
      [0, 0.07, 0.15, 0.2].forEach((at, i) => {
        gain.gain.setValueAtTime(i % 2 ? 0.0001 : 0.07, now + at);
      });
      gain.gain.exponentialRampToValueAtTime(0.0005, now + 0.32);
      osc.connect(gain).connect(ac.destination); osc.start(now); osc.stop(now + 0.34);
    }
  } catch {
    // 忽略瀏覽器音訊限制錯誤
  }
}