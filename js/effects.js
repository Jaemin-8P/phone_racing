// 미끄러짐을 눈으로 보이게 하는 효과
// - 스키드 마크: 바퀴가 그립 한계를 넘어 미끄러지거나 헛돌면 아스팔트에 검은 자국
// - 타이어 연기: 많이 미끄러질수록(접지면이 빠르게 끌릴수록) 하얀 연기
// - G 미터: 지금 차가 받는 힘(앞뒤·옆)을 점으로, 지금 타이어로 낼 수 있는 한계를 원으로(= 마찰원)
import * as THREE from 'three';
import { toV3, roadZ } from './world/kit.js';

const MAX_SEG = 3000;

export class SkidMarks {
  constructor(scene) {
    this.pos = new Float32Array(MAX_SEG * 4 * 3);
    this.alpha = new Float32Array(MAX_SEG * 4);
    const idx = new Uint32Array(MAX_SEG * 6);
    for (let i = 0; i < MAX_SEG; i++) {
      const v = i * 4;
      idx.set([v, v + 2, v + 1, v + 1, v + 2, v + 3], i * 6);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('alpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
      vertexShader: 'attribute float alpha; varying float vA; void main(){ vA = alpha; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: 'varying float vA; void main(){ gl_FragColor = vec4(0.04,0.04,0.045, vA); }',
    });
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
    this.next = 0;
    this.last = [null, null, null, null];   // 바퀴별 직전 점
  }

  // 바퀴 하나: 지면 좌표(x, y, 높이 z), 진행 방향 단위벡터(nx,ny 는 옆), 세기 0~1
  add(k, x, y, z, hx, hy, strength, width = 0.2) {
    const prev = this.last[k];
    if (strength <= 0.02) { this.last[k] = null; return; }
    const cur = { x, y, z, a: Math.min(0.75, strength) };
    if (prev && Math.hypot(x - prev.x, y - prev.y) < 0.25) return;   // 너무 촘촘하면 건너뜀
    if (prev && Math.hypot(x - prev.x, y - prev.y) < 3) {
      const sx = -hy * width / 2, sy = hx * width / 2;                // 옆 방향 반폭
      const i = this.next;
      const P = (px, py, pz) => toV3(px, py, pz + 0.027);   // 도로(0.02) 바로 위, 흰 선(0.03) 아래
      const pts = [P(prev.x + sx, prev.y + sy, prev.z), P(prev.x - sx, prev.y - sy, prev.z), P(x + sx, y + sy, z), P(x - sx, y - sy, z)];
      pts.forEach((v, j) => { this.pos.set([v.x, v.y, v.z], (i * 4 + j) * 3); });
      this.alpha.set([prev.a, prev.a, cur.a, cur.a], i * 4);
      this.next = (i + 1) % MAX_SEG;
      const g = this.mesh.geometry;
      g.attributes.position.needsUpdate = true;
      g.attributes.alpha.needsUpdate = true;
    }
    this.last[k] = cur;
  }

  clear() {
    this.pos.fill(0); this.alpha.fill(0); this.last = [null, null, null, null];
    this.mesh.geometry.attributes.position.needsUpdate = true;
    this.mesh.geometry.attributes.alpha.needsUpdate = true;
  }
}

export class Smoke {
  constructor(scene, count = 140) {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const g = c.getContext('2d'), grad = g.createRadialGradient(32, 32, 2, 32, 32, 32);
    grad.addColorStop(0, 'rgba(235,235,235,0.9)'); grad.addColorStop(1, 'rgba(235,235,235,0)');
    g.fillStyle = grad; g.fillRect(0, 0, 64, 64);
    const tex = new THREE.CanvasTexture(c);
    this.parts = [];
    for (let i = 0; i < count; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, opacity: 0 }));
      s.visible = false;
      scene.add(s);
      this.parts.push({ s, life: 0, max: 1, vx: 0, vy: 0, vz: 0 });
    }
    this.i = 0;
    this.acc = [0, 0, 0, 0];
  }

  // 바퀴 k에서 세기(0~1)만큼 연기. dt 동안 생길 양을 쌓았다가 뿜는다. tint: 색(타이어 연기 흰색 · 흙먼지 갈색 · 물보라)
  emit(k, x, y, z, strength, dt, carVx, carVy, tint = 0xffffff) {
    if (strength <= 0) { this.acc[k] = 0; return; }
    this.acc[k] += strength * 28 * dt;          // 초당 최대 28개
    while (this.acc[k] >= 1) {
      this.acc[k] -= 1;
      const p = this.parts[this.i];
      this.i = (this.i + 1) % this.parts.length;
      p.s.position.copy(toV3(x + (Math.random() - 0.5) * 0.3, y + (Math.random() - 0.5) * 0.3, z + 0.25));
      p.s.material.color.setHex(tint);
      const v = toV3(carVx * 0.25 + (Math.random() - 0.5), carVy * 0.25 + (Math.random() - 0.5), 0);
      p.vx = v.x; p.vz = v.z; p.vy = 0.6 + Math.random() * 0.5;
      p.life = 0; p.max = 1.2 + Math.random() * 0.8; p.a0 = 0.18 + strength * 0.3;
      p.s.visible = true;
    }
  }

  update(dt) {
    for (const p of this.parts) {
      if (!p.s.visible) continue;
      p.life += dt;
      const t = p.life / p.max;
      if (t >= 1) { p.s.visible = false; continue; }
      p.s.position.x += p.vx * dt; p.s.position.y += p.vy * dt; p.s.position.z += p.vz * dt;
      p.vx *= 1 - dt * 1.5; p.vz *= 1 - dt * 1.5;
      const size = 0.8 + t * 3.2;
      p.s.scale.set(size, size, 1);
      p.s.material.opacity = p.a0 * (1 - t);
    }
  }
}

// 주행 라인: 봇이 찾은 가장 빠른 길. 지금 속도로 그 지점에 가면 괜찮은지 색으로(초록 밟기 · 노랑 준비 · 빨강 브레이크)
export class RaceLine {
  constructor(scene, track, line) {
    const N = track.N, S = track.samples, pos = new Float32Array(N * 6), idx = new Uint32Array(N * 6), w = 0.24;
    this.N = N; this.line = line; this.t = track; this.col = new Float32Array(N * 8);
    for (let i = 0; i < N; i++) {
      const nx = -Math.sin(line.h[i]) * w, ny = Math.cos(line.h[i]) * w, z = roadZ(S[i], line.off[i]) + 0.045, j = track.ix(i + 1);
      pos.set([line.x[i] + nx, z, -(line.y[i] + ny), line.x[i] - nx, z, -(line.y[i] - ny)], i * 6);
      idx.set([i * 2, i * 2 + 1, j * 2, i * 2 + 1, j * 2 + 1, j * 2], i * 6);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('rgba', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
      vertexShader: 'attribute vec4 rgba; varying vec4 c; void main(){ c = rgba; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: 'varying vec4 c; void main(){ if (c.a < 0.02) discard; gl_FragColor = c; }' }));
    this.mesh.frustumCulled = false; this.scene = scene; scene.add(this.mesh);
  }
  // mode: 'corner' 브레이크가 필요한 곳만 · 'full' 전부
  update(idx, v, plan, brake, mode) {
    const { N, col, line } = this; col.fill(0);
    let d = 0; const far = Math.min(N - 2, Math.round(Math.max(60, v * 3.2) / this.t.spacing));
    for (let n = 1; n < far; n++) {
      const i = this.t.ix(idx + n); if (this.t.open && idx + n >= N) break; d += line.len[this.t.ix(i - 1)];
      const need = (v * v - plan.v[i] * plan.v[i]) / (2 * brake * Math.max(2, d - 2)), r = Math.min(1, Math.max(0, need));
      const a = (mode === 'full' ? 0.5 + r * 0.35 : Math.min(0.85, r * 1.6)) * Math.min(1, n / 4) * Math.min(1, (far - n) / 10);
      const R = r < 0.5 ? r * 2 : 1, G = r < 0.5 ? 0.85 : 0.85 * (1 - (r - 0.5) * 1.9);
      for (const k of [0, 4]) { col[i * 8 + k] = 0.1 + R * 0.9; col[i * 8 + k + 1] = Math.max(0.08, G); col[i * 8 + k + 2] = 0.18; col[i * 8 + k + 3] = a; }
    }
    this.mesh.geometry.attributes.rgba.needsUpdate = true;
  }
  dispose() { this.scene.remove(this.mesh); this.mesh.geometry.dispose(); this.mesh.material.dispose(); }
}

// G 미터(마찰원): 가운데 = 0G. 점 = 지금 받는 힘. 점선 원 = 지금 타이어 한계. 흐린 점 = 최근 기록
export class GMeter {
  constructor(canvas) {
    this.c = canvas; this.ctx = canvas.getContext('2d');
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = 120 * dpr; canvas.height = 120 * dpr; this.dpr = dpr;
    this.trail = [];
    this.peak = 0; this.peakTimer = 0;
  }

  // full: 바깥 원의 G. 차마다 한계가 달라서 게임이 정해 준다(일반차 3 · 서킷형 4~6 · 포뮬러 8)
  draw(latG, longG, limitG, dt, full = 2) {
    const c = this.ctx, d = this.dpr, W = this.c.width, cx = W / 2, cy = W / 2, R = 48 * d;
    const s = R / full;
    c.clearRect(0, 0, W, W);
    c.lineWidth = 1 * d;
    c.strokeStyle = 'rgba(255,255,255,0.18)';
    for (let g = full > 4 ? 2 : full > 2 ? 1 : 0.5; g <= full; g += full > 4 ? 2 : full > 2 ? 1 : 0.5) { c.beginPath(); c.arc(cx, cy, g * s, 0, Math.PI * 2); c.stroke(); }
    c.beginPath(); c.moveTo(cx - R, cy); c.lineTo(cx + R, cy); c.moveTo(cx, cy - R); c.lineTo(cx, cy + R); c.stroke();
    // 타이어 한계 원
    c.setLineDash([4 * d, 3 * d]);
    c.strokeStyle = 'rgba(255,210,63,0.9)';
    c.lineWidth = 1.5 * d;
    c.beginPath(); c.arc(cx, cy, Math.min(full, limitG) * s, 0, Math.PI * 2); c.stroke();
    c.setLineDash([]);
    // 최근 기록 + 지금
    const x = cx + latG * s, y = cy - longG * s;
    this.trail.push([x, y]); if (this.trail.length > 40) this.trail.shift();
    this.trail.forEach(([tx, ty], i) => { c.fillStyle = `rgba(110,200,255,${(i / this.trail.length) * 0.35})`; c.beginPath(); c.arc(tx, ty, 2 * d, 0, Math.PI * 2); c.fill(); });
    c.fillStyle = '#6ec8ff';
    c.beginPath(); c.arc(x, y, 4.5 * d, 0, Math.PI * 2); c.fill();
    // 최대값(3초 유지)
    const g = Math.hypot(latG, longG);
    this.peakTimer -= dt;
    if (g > this.peak || this.peakTimer <= 0) { this.peak = g; this.peakTimer = 3; }
    return this.peak;
  }
}

// ── 불꽃: 벽에 긁히거나 부딪힐 때 튀는 쇳가루
export class Sparks {
  constructor(scene, n = 220) {
    this.n = n; this.p = new Float32Array(n * 6); this.a = new Float32Array(n * 2); this.v = new Float32Array(n * 3); this.life = new Float32Array(n); this.next = 0; this.live = false;
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(this.p, 3).setUsage(THREE.DynamicDrawUsage)); g.setAttribute('a', new THREE.BufferAttribute(this.a, 1).setUsage(THREE.DynamicDrawUsage));
    this.mesh = new THREE.LineSegments(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, vertexShader: 'attribute float a; varying float v; void main() { v = a; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }', fragmentShader: 'varying float v; void main() { gl_FragColor = vec4( mix( vec3( 1.0, 0.35, 0.05 ), vec3( 1.0, 0.92, 0.7 ), v ) * 1.6, v ); }' }));
    this.mesh.frustumCulled = false; this.mesh.visible = false; scene.add(this.mesh);
  }
  // 닿은 자리(물리 좌표), 벽 방향(nx, ny), 차 속도, 세기(m/s)
  emit(x, y, z, nx, ny, vx, vy, k) {
    const n = Math.min(46, Math.round(2 + k * 5)); this.live = true;
    for (let q = 0; q < n; q++) { const i = this.next; this.next = (i + 1) % this.n; const h = z + 0.25 + Math.random() * 0.45, s = 0.35 + Math.random() * 0.5, o = 0.5 + Math.random() * (1.5 + k * 0.5); this.life[i] = 0.25 + Math.random() * 0.45; this.v[i * 3] = vx * s + nx * o + (Math.random() - 0.5) * 3; this.v[i * 3 + 1] = 0.8 + Math.random() * (2 + k * 0.45); this.v[i * 3 + 2] = -(vy * s + ny * o) + (Math.random() - 0.5) * 3; this.p.set([x, h, -y, x, h, -y], i * 6); }
  }
  update(dt) {
    if (!this.live) return; let any = false;
    for (let i = 0; i < this.n; i++) { if (this.life[i] <= 0) { this.a[i * 2] = this.a[i * 2 + 1] = 0; continue; } any = true; this.life[i] -= dt; this.v[i * 3 + 1] -= 9.8 * dt; const o = i * 6, w = i * 3; for (let q = 0; q < 3; q++) { this.p[o + q] += this.v[w + q] * dt; this.p[o + 3 + q] = this.p[o + q] - this.v[w + q] * 0.028; } const f = Math.max(0, Math.min(1, this.life[i] * 3)); this.a[i * 2] = f; this.a[i * 2 + 1] = f * 0.15; }
    this.live = any; this.mesh.visible = any; this.mesh.geometry.attributes.position.needsUpdate = true; this.mesh.geometry.attributes.a.needsUpdate = true;
  }
}
