// 소리: 폰에는 손맛(핸들 진동)이 없으니, 미끄러짐을 '소리'로 알려주는 게 가장 중요하다.
// - 엔진: rpm에 따라 음 높이, 악셀에 따라 음색과 크기
// - 타이어 끼익: 마찰원 한계(rho)에 가까울수록 커진다
// - 잔디·연석 진동음
export class CarAudio {
  constructor() { this.ctx = null; this.master = null; }

  start() {
    if (this.ctx) { this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = this.ctx = new AC();
    this.master = ctx.createGain();
    this.master.gain.value = 0.6;
    this.master.connect(ctx.destination);

    // 엔진: 4기통 점화 주파수(rpm/60×2) 톱니파 + 한 옥타브 아래 사각파
    this.engFilter = ctx.createBiquadFilter();
    this.engFilter.type = 'lowpass';
    this.engGain = ctx.createGain();
    this.engGain.gain.value = 0;
    this.osc1 = ctx.createOscillator(); this.osc1.type = 'sawtooth';
    this.osc2 = ctx.createOscillator(); this.osc2.type = 'square';
    const g2 = ctx.createGain(); g2.gain.value = 0.35;
    this.osc1.connect(this.engFilter);
    this.osc2.connect(g2).connect(this.engFilter);
    this.engFilter.connect(this.engGain).connect(this.master);
    this.osc1.start(); this.osc2.start();

    // 잡음(타이어·노면용)
    const buf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const noise = () => { const s = ctx.createBufferSource(); s.buffer = buf; s.loop = true; s.start(); return s; };

    this.sqFilter = ctx.createBiquadFilter();
    this.sqFilter.type = 'bandpass'; this.sqFilter.frequency.value = 1500; this.sqFilter.Q.value = 4;
    this.sqGain = ctx.createGain(); this.sqGain.gain.value = 0;
    noise().connect(this.sqFilter).connect(this.sqGain).connect(this.master);

    this.rumbleFilter = ctx.createBiquadFilter();
    this.rumbleFilter.type = 'lowpass'; this.rumbleFilter.frequency.value = 180;
    this.rumbleGain = ctx.createGain(); this.rumbleGain.gain.value = 0;
    noise().connect(this.rumbleFilter).connect(this.rumbleGain).connect(this.master);
  }

  // 벽 충돌: 세기(속도 변화 m/s)에 따라 '쿵' 소리
  hit(strength) {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    if (this._lastHit && t - this._lastHit < 0.12) return;
    this._lastHit = t;
    const len = 0.35;
    const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * len), ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (ctx.sampleRate * 0.06));
    const src = ctx.createBufferSource(); src.buffer = buf;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 500 + Math.min(1, strength / 8) * 1800;
    const g = ctx.createGain(); g.gain.value = Math.min(1, 0.15 + strength / 10);
    src.connect(f).connect(g).connect(this.master);
    src.start(t);
  }

  // slip: 네 바퀴 중 가장 큰 rho(1 = 그립 한계), offroad: 0~1
  update(rpm, throttle, slip, speed, offroad) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, k = 0.05;
    const f = rpm / 60 * 2;
    this.osc1.frequency.setTargetAtTime(f, t, 0.02);
    this.osc2.frequency.setTargetAtTime(f / 2, t, 0.02);
    this.engFilter.frequency.setTargetAtTime(350 + throttle * 1900 + rpm * 0.12, t, k);
    this.engGain.gain.setTargetAtTime(0.05 + throttle * 0.11, t, k);

    const moving = Math.min(1, speed / 4);
    const squeal = Math.max(0, Math.min(1, (slip - 0.85) / 0.9)) * moving;
    this.sqGain.gain.setTargetAtTime(squeal * 0.22, t, 0.04);
    this.sqFilter.frequency.setTargetAtTime(1200 + squeal * 700, t, 0.05);

    this.rumbleGain.gain.setTargetAtTime(offroad * Math.min(1, speed / 15) * 0.5, t, 0.05);
  }
}
