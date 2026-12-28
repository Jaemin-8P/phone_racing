// 소리: 폰에는 손맛(핸들 진동)이 없으니, 미끄러짐을 '소리'로 알려주는 게 가장 중요하다.
// - 엔진: 기통 수·터보·전기모터에 따라 음색이 다르고, rpm에 따라 음 높이, 악셀에 따라 크기가 변한다
// - 타이어 끼익: 마찰원 한계(rho)에 가까울수록 커진다. 흙길·젖은 길에서는 '사각사각' 하는 소리로 바뀐다
// - 바람(빠를수록), 노면 진동음, 벽 충돌, 터보 바람 빼는 소리
export class CarAudio {
  constructor() { this.ctx = null; this.master = null; this.kind = { cyl: 4 }; }

  start() {
    if (this.ctx) { this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = this.ctx = new AC();
    this.master = ctx.createGain();
    this.master.gain.value = 0.6;
    this.master.connect(ctx.destination);

    // 엔진: 점화 주파수 톱니파 + 한 옥타브 아래 사각파 + 살짝 어긋난 톱니파(두꺼운 소리)
    this.engFilter = ctx.createBiquadFilter();
    this.engFilter.type = 'lowpass';
    this.engGain = ctx.createGain();
    this.engGain.gain.value = 0;
    const osc = (type, vol) => { const o = ctx.createOscillator(), g = ctx.createGain(); o.type = type; g.gain.value = vol; o.connect(g).connect(this.engFilter); o.start(); return { o, g }; };
    this.o1 = osc('sawtooth', 1); this.o2 = osc('square', 0.35); this.o3 = osc('sawtooth', 0.0); this.o4 = osc('sine', 0.0);
    this.engFilter.connect(this.engGain).connect(this.master);

    // 잡음(타이어·노면·바람용)
    const buf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const noise = (type, freq, q = 1) => { const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain(); s.buffer = buf; s.loop = true; f.type = type; f.frequency.value = freq; f.Q.value = q; g.gain.value = 0; s.connect(f).connect(g).connect(this.master); s.start(0, Math.random()); return { f, g }; };
    this.squeal = noise('bandpass', 1500, 4);
    this.scrub = noise('bandpass', 900, 0.8);       // 흙·자갈 위에서 미끄러지는 소리
    this.rumble = noise('lowpass', 180);
    this.wind = noise('bandpass', 700, 0.5);
    this.turbo = noise('bandpass', 4200, 9);
    this.metal = noise('bandpass', 2600, 2.2);
    this.rainN = noise('highpass', 1700, 0.4); this.rain(this.rainAmt || 0);
    this.setCar(this.kind);
  }

  // 차마다 소리 성격: { cyl: 기통, turbo, ev, f1, rotary }. 로터리(39차)는 낮은 소리가 적고 위로 앵앵거리며, 발을 떼면 두두두 떨린다
  setCar(kind) {
    this.kind = kind || { cyl: 4 };
    if (!this.ctx) return;
    const k = this.kind;
    this.o1.o.type = k.ev ? 'triangle' : 'sawtooth'; this.o2.o.type = k.ev ? 'sine' : 'square';
    this.o2.g.gain.value = k.ev ? 0.5 : k.f1 ? 0.2 : k.rotary ? 0.10 : k.cyl >= 8 ? 0.5 : 0.35;
    this.o3.g.gain.value = k.ev ? 0 : k.f1 ? 0.8 : k.rotary ? 0.62 : k.cyl === 3 ? 0.25 : k.cyl >= 6 ? 0.55 : 0.2;
    this.o4.g.gain.value = k.ev ? 0.35 : 0;
  }

  // 빗소리: 0 없음 ~ 1.2 소나기
  rain(v) { this.rainAmt = v || 0; if (this.rainN) this.rainN.g.gain.value = this.rainAmt * 0.075; }

  // 벽에 긁히는 쇳소리(0~1)
  scrape(v) { if (this.metal) { this.metal.g.gain.setTargetAtTime(v * 0.16, this.ctx.currentTime, v > 0 ? 0.015 : 0.07); this.metal.f.frequency.setTargetAtTime(2300 + v * 1800, this.ctx.currentTime, 0.05); } }

  // 벽 충돌·착지: 세기(속도 변화 m/s)에 따라 '쿵' 소리
  hit(strength, soft = false) {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    if (this._lastHit && t - this._lastHit < 0.12) return;
    this._lastHit = t;
    const len = 0.35, buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * len), ctx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (ctx.sampleRate * 0.06));
    const src = ctx.createBufferSource(); src.buffer = buf;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = soft ? 260 : 500 + Math.min(1, strength / 8) * 1800;
    const g = ctx.createGain(); g.gain.value = Math.min(1, 0.15 + strength / 10);
    src.connect(f).connect(g).connect(this.master);
    src.start(t);
  }

  // 기어 바꾸는 소리(26차): 수동은 철컥(빠지고 들어가는 소리 두 번), 패들은 짧은 딸깍. vol: 차 안이면 크게
  gear(stick, vol = 1) {
    if (!this.ctx) return; const ctx = this.ctx, t = ctx.currentTime, rate = ctx.sampleRate;
    const knock = (at, freq, q, v, dec) => { const n = Math.floor(rate * dec * 5), b = ctx.createBuffer(1, n, rate), d = b.getChannelData(0); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (rate * dec)); const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain(); s.buffer = b; f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q; g.gain.value = v * vol; s.connect(f).connect(g).connect(this.master); s.start(t + at); };
    if (stick) { knock(0.09, 1500, 1.6, 0.30, 0.008); knock(0.17, 950, 1.4, 0.55, 0.012); knock(0.172, 170, 1.2, 0.60, 0.022); } else { knock(0, 2600, 2.2, 0.28, 0.005); knock(0.012, 420, 1.3, 0.22, 0.012); }
  }

  // 출발 신호음(28차): 1~5 = 불이 켜질 때 짧게, 0 = 꺼지는 순간(출발) 높고 길게, −1 = 부정 출발
  beep(n) {
    if (!this.ctx) return; const t = this.ctx.currentTime, o = this.ctx.createOscillator(), g = this.ctx.createGain(), len = n === 0 ? 0.55 : n < 0 ? 0.6 : 0.13; o.type = n < 0 ? 'square' : 'sine'; o.frequency.value = n === 0 ? 1320 : n < 0 ? 190 : 660;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(n < 0 ? 0.12 : 0.34, t + 0.008); g.gain.setValueAtTime(n < 0 ? 0.12 : 0.34, t + len * 0.55); g.gain.exponentialRampToValueAtTime(0.001, t + len); o.connect(g).connect(this.master); o.start(t); o.stop(t + len + 0.02);
  }

  mute(on) { if (this.ctx) this.master.gain.setTargetAtTime(on ? 0 : 0.6, this.ctx.currentTime, 0.08); }

  // slip: 네 바퀴 중 가장 큰 rho(1 = 그립 한계), rough: 거친 노면 0~1, loose: 흙·젖은 길이면 1
  update(rpm, throttle, slip, speed, rough, loose = 0) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, k = 0.05, s = this.kind;
    if (s.ev) {                                       // 전기모터: 점점 높아지는 윙 소리
      const f = 70 + speed * 11;
      this.o1.o.frequency.setTargetAtTime(f, t, 0.03); this.o2.o.frequency.setTargetAtTime(f * 2.02, t, 0.03); this.o4.o.frequency.setTargetAtTime(f * 5.1, t, 0.03);
      this.engFilter.frequency.setTargetAtTime(700 + throttle * 2600, t, k);
      this.engGain.gain.setTargetAtTime(Math.min(1, speed / 3) * (0.02 + throttle * 0.06), t, k);
    } else {
      const f = rpm / 60 * s.cyl / 2;
      this.o1.o.frequency.setTargetAtTime(f, t, 0.02); this.o2.o.frequency.setTargetAtTime(f / 2, t, 0.02); this.o3.o.frequency.setTargetAtTime(f * (s.f1 ? 1.5 : s.rotary ? 2.012 : s.cyl === 3 ? 0.75 : 1.007), t, 0.02);
      this.engFilter.frequency.setTargetAtTime(350 + throttle * (s.f1 ? 3600 : s.rotary ? 2700 : 1900) + rpm * (s.f1 ? 0.2 : s.rotary ? 0.17 : 0.12), t, k);
      const brap = s.rotary && throttle < 0.15 && rpm < 3400 ? (Math.sin(t * 52) > 0 ? 1.25 : 0.45) : 1;
      this.engGain.gain.setTargetAtTime((0.05 + throttle * 0.11) * (s.f1 ? 0.75 : s.cyl >= 6 ? 0.85 : 1) * brap, t, brap === 1 ? k : 0.012);
    }
    // 터보: 밟으면 휘파람, 떼면 '츄' 하고 바람 빼기
    const boost = s.turbo && !s.ev ? throttle * Math.min(1, rpm / 4500) : 0;
    this.boost = (this.boost || 0) + (boost - (this.boost || 0)) * 0.06;
    const blow = s.turbo && this.boost > 0.45 && throttle < 0.1 ? this.boost : 0;
    this.turbo.f.frequency.setTargetAtTime(blow ? 2600 : 3200 + this.boost * 3800, t, 0.05);
    this.turbo.g.gain.setTargetAtTime(blow ? 0.16 * blow : this.boost * 0.022, t, blow ? 0.02 : 0.08);

    const moving = Math.min(1, speed / 4), sq = Math.max(0, Math.min(1, (slip - 0.85) / 0.9)) * moving;
    this.squeal.g.gain.setTargetAtTime(sq * 0.22 * (1 - loose), t, 0.04);
    this.squeal.f.frequency.setTargetAtTime(1200 + sq * 700, t, 0.05);
    this.scrub.g.gain.setTargetAtTime(loose * (0.03 * Math.min(1, speed / 15) + sq * 0.2), t, 0.05);
    this.rumble.g.gain.setTargetAtTime(rough * Math.min(1, speed / 15) * 0.5, t, 0.05);
    this.wind.g.gain.setTargetAtTime(Math.min(0.11, (speed / 60) ** 2 * 0.055), t, 0.1);
    this.wind.f.frequency.setTargetAtTime(450 + speed * 9, t, 0.1);
  }
}
