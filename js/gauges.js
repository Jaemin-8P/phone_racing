// 차 안 화면: 계기판(속도·회전수·기어), 가운데 화면(내비 지도), 룸미러와 사이드미러
import * as THREE from 'three';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v), PI = Math.PI;
export class Gauges {
  constructor(B, p, shell, wheel, formula) {
    this.B = B; this.p = p; this.F = formula; this.on = false; this.night = false; this.t = 0; this.rpm = 0; this.root = new THREE.Group(); this.root.visible = false; (formula ? wheel : shell).add(this.root); this.shell = shell;
    const X = (s) => -(s - B.xF); this.free = [];
    // 계기판
    const c = this.cv = document.createElement('canvas'); c.width = formula ? 384 : 640; c.height = formula ? 224 : 288; this.g = c.getContext('2d'); this.tex = new THREE.CanvasTexture(c); this.tex.colorSpace = THREE.SRGBColorSpace; this.tex.generateMipmaps = false; this.tex.minFilter = THREE.LinearFilter;
    const face = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: this.tex, toneMapped: true })); this.face = face;
    if (formula) { face.scale.set(0.108, 0.063, 1); face.position.set(0, 0.022, 0.0165); this.root.add(face); }
    else { const w = B.cl[2] * 2, h = w * 0.45; face.scale.set(w, h, 1); face.position.set(X(B.cl[0]) - 0.006, B.cl[1], B.eye[2]); face.rotation.y = -PI / 2; const t = new THREE.Group(); this.root.add(face); }
    this.style = formula ? 'formula' : B.style;
    // 가운데 화면: 내비 지도를 그대로 비춘다
    if (B.scr) { const s = B.scr, nv = document.getElementById('navi'); this.nav = nv; if (nv) { const c2 = this.cv2 = document.createElement('canvas'); c2.width = 320; c2.height = 160; this.g2 = c2.getContext('2d'); this.tex2 = new THREE.CanvasTexture(c2); this.tex2.colorSpace = THREE.SRGBColorSpace; this.tex2.generateMipmaps = false; this.tex2.minFilter = THREE.LinearFilter; const m = new THREE.Mesh(new THREE.PlaneGeometry(s[3] * 2, s[4] * 2), new THREE.MeshBasicMaterial({ map: this.tex2 })); m.position.set(X(s[0]) - 0.004, s[1], s[2]); m.rotation.y = -PI / 2; this.root.add(m); } }
  }
  attach() { this.drawStatic(); this.draw(0, 0, 0, 1, true); }
  show(on) { this.on = on; this.root.visible = true; if (on) this.t = 9; }
  // 매 프레임: 초당 30번쯤만 다시 그린다
  update(dt, car, inp) {
    this.rpm += (car.rpm - this.rpm) * (1 - Math.exp(-dt * 18)); this.t += dt; if (!this.on || this.t < 0.032) return; this.t = 0;
    const kmh = Math.abs(car.speed * 3.6), gear = car.dir < 0 ? 'R' : car.speed < 0.6 && !(inp && inp.throttle > 0.02) ? 'N' : car.gear; this.draw(this.rpm, kmh, gear, inp ? inp.throttle : 0); this.tex.needsUpdate = true;
    if (this.g2) { const g = this.g2; g.fillStyle = '#0c1116'; g.fillRect(0, 0, 320, 160); if (this.nav && this.nav.width) g.drawImage(this.nav, 0, this.nav.height * 0.10, this.nav.width, this.nav.height * 0.90, 22, 0, 276, 160); g.fillStyle = 'rgba(200,215,230,0.75)'; g.font = '600 15px Pretendard, sans-serif'; g.textAlign = 'left'; g.fillText('내비', 10, 20); this.tex2.needsUpdate = true; }
  }
  // 바늘 계기의 눈금판은 한 번만 그려 둔다
  drawStatic() {
    const red = this.p.redline, top = Math.ceil(red * 1.12 / 1000), vmax = this.F ? 380 : Math.ceil((this.p.vmaxShow || 260) / 20) * 20; this.top = top; this.vmax = vmax; const s = this.style; if (s === 'ev' || s === 'race' || s === 'formula' || s === 'modern') return;
    const c = this.bg = document.createElement('canvas'); c.width = this.cv.width; c.height = this.cv.height; const g = c.getContext('2d'), W = c.width, H = c.height, old = s === 'classic'; g.fillStyle = '#07080a'; g.fillRect(0, 0, W, H);
    const dial = (x, y, r, n, step, lab, fmt, redFrom, big) => {
      g.save(); g.translate(x, y); g.beginPath(); g.arc(0, 0, r, 0, 7); g.fillStyle = old ? '#0d0e10' : '#0a0c0f'; g.fill(); g.strokeStyle = old ? '#2b2e33' : '#59616b'; g.lineWidth = 3; g.stroke();
      const A = (t) => (135 + 270 * t) * PI / 180; if (redFrom < 1) { g.beginPath(); g.arc(0, 0, r - 9, A(redFrom), A(1)); g.strokeStyle = '#e0302a'; g.lineWidth = 8; g.stroke(); }
      for (let i = 0; i <= n * 5; i++) { const t = i / (n * 5), a = A(t), m = i % 5 === 0, l = m ? 15 : 7; g.beginPath(); g.moveTo(Math.cos(a) * (r - 5), Math.sin(a) * (r - 5)); g.lineTo(Math.cos(a) * (r - 5 - l), Math.sin(a) * (r - 5 - l)); g.strokeStyle = t >= redFrom - 0.001 ? '#ff4b40' : old ? '#f0ead8' : '#e6ebf0'; g.lineWidth = m ? 4 : 2; g.stroke(); if (m && (i / 5) % step === 0) { g.fillStyle = old ? '#f0ead8' : '#e6ebf0'; g.font = `700 ${big}px Pretendard, Arial, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(fmt(i / 5), Math.cos(a) * (r - 37), Math.sin(a) * (r - 37)); } }
      g.fillStyle = old ? '#b9b3a2' : '#8d98a5'; g.font = '600 15px Pretendard, Arial, sans-serif'; g.textAlign = 'center'; g.fillText(lab, 0, r * 0.52); g.restore();
    };
    if (old) { this.d1 = [W * 0.70, H * 0.52, 122]; this.d2 = [W * 0.30, H * 0.52, 122]; dial(...this.d1, vmax / 20, 2, 'km/h', (v) => v * 20, 2, 22); dial(...this.d2, top, 1, '×1000 r/min', (v) => v, red / 1000 / top, 26); }
    else { this.d2 = [W * 0.5, H * 0.5, 138]; this.d1 = [W * 0.175, H * 0.56, 100]; dial(...this.d1, vmax / 20, 2, 'km/h', (v) => v * 20, 2, 18); dial(...this.d2, top, 1, '×1000 r/min', (v) => v, red / 1000 / top, 28); dial(W * 0.825, H * 0.56, 100, 4, 2, '연료', (v) => ['비움', '', '절반', '', '가득'][v], 2, 15); }
  }
  needle(g, [x, y, r], t, color) { const a = (135 + 270 * clamp(t, 0, 1.03)) * PI / 180; g.save(); g.translate(x, y); g.rotate(a); g.fillStyle = color; g.beginPath(); g.moveTo(-16, -4.5); g.lineTo(r - 20, -1.6); g.lineTo(r - 20, 1.6); g.lineTo(-16, 4.5); g.fill(); g.beginPath(); g.arc(0, 0, 12, 0, 7); g.fillStyle = '#17191d'; g.fill(); g.restore(); }
  draw(rpm, kmh, gear, thr, first) {
    const g = this.g, W = this.cv.width, H = this.cv.height, s = this.style, k = clamp(rpm / (this.top * 1000), 0, 1.02), red = this.p.redline, hot = rpm > red * 0.94, txt = (t, x, y, f, c, al = 'center') => { g.font = f; g.fillStyle = c; g.textAlign = al; g.textBaseline = 'middle'; g.fillText(t, x, y); }, num = (n) => `800 ${n}px Pretendard, Arial, sans-serif`;
    if (this.bg) {
      g.drawImage(this.bg, 0, 0); this.needle(g, this.d1, kmh / this.vmax, '#ff5a2a'); this.needle(g, this.d2, k, '#ff5a2a');
      if (s === 'classic') txt(String(gear), W / 2, H * 0.86, num(34), '#e8b04a'); else { txt(kmh.toFixed(0), W / 2, H * 0.70, num(46), '#f2f6fa'); txt(String(gear), W / 2, H * 0.33, num(38), hot ? '#ff4b40' : '#7fd3ff'); }
    } else if (s === 'formula') {
      g.fillStyle = '#05070a'; g.fillRect(0, 0, W, H); const n = 15, on = clamp((rpm / red - 0.62) / 0.36, 0, 1) * n, fl = hot && (performance.now() / 60 | 0) % 2; for (let i = 0; i < n; i++) { g.fillStyle = i < on ? (fl ? '#5a8cff' : i < 5 ? '#29d85a' : i < 10 ? '#ff3b30' : '#5a8cff') : '#1a1f26'; g.beginPath(); g.arc(24 + i * 24, 18, 8.5, 0, 7); g.fill(); }
      txt(String(gear), W / 2, H * 0.56, num(128), '#ffffff'); txt(kmh.toFixed(0), 72, H * 0.50, num(48), '#7fd3ff'); txt('km/h', 72, H * 0.68, '600 18px Pretendard', '#8d98a5'); txt((rpm / 1000).toFixed(1), W - 72, H * 0.50, num(48), '#ffd23a'); txt('×1000', W - 72, H * 0.68, '600 18px Pretendard', '#8d98a5');
    } else {
      const ev = s === 'ev', race = s === 'race'; g.fillStyle = '#06090d'; g.fillRect(0, 0, W, H); const x0 = 34, x1 = W - 34, y0 = 40, h = race ? 46 : 26, n = 44; for (let i = 0; i < n; i++) { const t = i / n, a = t < k, r = t * this.top * 1000 > red * 0.94; g.fillStyle = a ? (r ? '#ff3b30' : race ? (t > 0.62 ? '#ffb020' : '#36d67a') : ev ? '#5cc8ff' : '#e9eef3') : '#141a21'; g.fillRect(x0 + (x1 - x0) * t, y0, (x1 - x0) / n - 3, h); }
      if (!ev) for (let i = 0; i <= this.top; i++) txt(String(i), x0 + (x1 - x0) * i / this.top, y0 + h + 17, '600 18px Pretendard', i * 1000 >= red ? '#ff5a50' : '#8d98a5');
      txt(kmh.toFixed(0), W / 2, H * 0.60, num(104), '#ffffff'); txt('km/h', W / 2, H * 0.85, '600 22px Pretendard', '#8d98a5'); txt(ev ? (gear === 1 ? 'D' : gear) : String(gear), W * 0.83, H * 0.60, num(78), hot && !ev ? '#ff4b40' : '#7fd3ff'); txt(ev ? '출력' : '악셀', W * 0.10, H * 0.46, '600 20px Pretendard', '#8d98a5', 'left'); g.fillStyle = '#141a21'; g.fillRect(W * 0.10, H * 0.55, 116, 14); g.fillStyle = '#36d67a'; g.fillRect(W * 0.10, H * 0.55, 116 * clamp(thr || 0, 0, 1), 14);
      if (hot && race && (performance.now() / 70 | 0) % 2) { g.fillStyle = 'rgba(255,60,48,0.35)'; g.fillRect(0, 0, W, H); }
    }
    if (first) this.tex.needsUpdate = true;
  }
  dispose() { this.tex.dispose(); if (this.tex2) this.tex2.dispose(); this.root.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); o.material.dispose(); } }); }
}
