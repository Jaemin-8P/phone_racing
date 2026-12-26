// 미끄러짐을 눈으로 보이게 하는 효과
// - 스키드 마크: 바퀴가 그립 한계를 넘어 미끄러지거나 헛돌면 아스팔트에 검은 자국
// - 타이어 연기: 많이 미끄러질수록(접지면이 빠르게 끌릴수록) 하얀 연기
// - G 미터: 지금 차가 받는 힘(앞뒤·옆)을 점으로, 지금 타이어로 낼 수 있는 한계를 원으로(= 마찰원)
import * as THREE from 'three';
import { toV3, roadZ } from './world/kit.js';

const MAX_SEG = 4500;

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
  constructor(scene, count = 170) {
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
    this.i = 0; this.dim = 1;                                        // dim: 둘레의 밝기. 밤에는 연기도 어둡게(안 그러면 하얗게 빛나 보인다)
    this.acc = [0, 0, 0, 0];
  }

  // 바퀴 k에서 세기(0~1)만큼 연기. dt 동안 생길 양을 쌓았다가 뿜는다. tint: 색(타이어 연기 흰색 · 흙먼지 갈색 · 물보라)
  emit(k, x, y, z, strength, dt, carVx, carVy, tint = 0xffffff) {
    if (strength <= 0) { this.acc[k] = 0; return; }
    this.acc[k] = (this.acc[k] || 0) + strength * 28 * dt;          // 초당 최대 28개
    while (this.acc[k] >= 1) {
      this.acc[k] -= 1;
      const p = this.parts[this.i];
      this.i = (this.i + 1) % this.parts.length;
      p.s.position.copy(toV3(x + (Math.random() - 0.5) * 0.3, y + (Math.random() - 0.5) * 0.3, z + 0.25));
      p.s.material.color.setHex(tint).multiplyScalar(this.dim);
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
  // wide(i): 핸들을 끝까지(Shift) 꺾거나 드리프트해야 도는 곳은 굵게 그린다(34차)
  constructor(scene, track, line, wide) {
    const N = track.N, S = track.samples, pos = new Float32Array(N * 6), idx = new Uint32Array(N * 6), W = new Float32Array(N).fill(0.22); if (wide) { for (let i = 0; i < N; i++) if (wide(i)) W[i] = 0.46; for (let q = 0; q < 3; q++) { const c = Float32Array.from(W); for (let i = 0; i < N; i++) W[i] = (c[track.ix(i - 1)] + c[i] * 2 + c[track.ix(i + 1)]) / 4; } }
    this.N = N; this.line = line; this.t = track; this.col = new Float32Array(N * 8);
    for (let i = 0; i < N; i++) {
      const w = W[i], nx = -Math.sin(line.h[i]) * w, ny = Math.cos(line.h[i]) * w, z = roadZ(S[i], line.off[i]) + 0.045, j = track.ix(i + 1);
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
      const need = (v * v - plan.v[i] * plan.v[i]) / (2 * Math.max(3, brake + 9.81 * this.t.samples[i].sl) * Math.max(2, d - 2 - v * 0.1)), r = Math.min(1, Math.max(0, need));      // 1 = 지금 끝까지 밟아야 그 자리를 돌 수 있다(반응하는 0.1초를 뺀 거리로)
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

// ── 불꽃: 벽이나 다른 차에 긁히거나 부딪힐 때 튀는 쇳가루. 선(LineSegments)은 어디서나 1픽셀이라 낮에는 안 보여서, 화면을 보는 얇은 띠로 그린다
export class Sparks {
  constructor(scene, n = 300) {
    this.n = n; this.x = new Float32Array(n * 3); this.v = new Float32Array(n * 3); this.life = new Float32Array(n); this.next = 0; this.live = false;
    this.p = new Float32Array(n * 12); this.b = new Float32Array(n * 12); this.c = new Float32Array(n * 12); const ix = [];
    for (let i = 0; i < n; i++) { this.c.set([-1, 0, 0, 1, 0, 0, -1, 1, 0, 1, 1, 0], i * 12); ix.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 1, i * 4 + 3, i * 4 + 2); }
    const g = new THREE.BufferGeometry(); for (const [k, a] of [['position', this.p], ['b', this.b], ['c', this.c]]) g.setAttribute(k, new THREE.BufferAttribute(a, 3).setUsage(THREE.DynamicDrawUsage)); g.setIndex(ix);
    const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { res: { value: new THREE.Vector2(1, 1) } },
      // c: 띠의 어느 쪽(-1, 1), 머리(0)와 꼬리(1), 밝기
      vertexShader: 'attribute vec3 b, c; uniform vec2 res; varying vec3 k; void main() { vec4 p = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ), q = projectionMatrix * modelViewMatrix * vec4( b, 1.0 ); k = c; if ( p.w < 0.2 || q.w < 0.2 || c.z <= 0.0 ) { gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 ); return; } vec2 d = ( p.xy / p.w - q.xy / q.w ) * res; float l = length( d ); d = l > 0.01 ? d / l : vec2( 0.0, 1.0 ); float w = max( 1.2, 0.028 * res.y * projectionMatrix[1][1] * 0.5 / p.w ); vec4 o = c.y > 0.5 ? q : p; o.xy += ( vec2( -d.y, d.x ) * c.x * w * ( 1.0 - 0.6 * c.y ) + d * w * ( 1.0 - c.y ) ) * 2.0 / res * o.w; gl_Position = o; }',
      fragmentShader: 'varying vec3 k; void main() { float e = 1.0 - k.x * k.x, h = 1.0 - k.y; gl_FragColor = vec4( mix( vec3( 1.0, 0.42, 0.06 ), vec3( 1.0, 0.94, 0.72 ), e * h * k.z ) * 1.2, k.z * smoothstep( 0.0, 0.45, e ) * ( 0.12 + 0.88 * h ) ); }' });
    this.mesh = new THREE.Mesh(g, m); this.mesh.onBeforeRender = (r) => { const t = r.getRenderTarget(); if (t) m.uniforms.res.value.set(t.width, t.height); else r.getDrawingBufferSize(m.uniforms.res.value); m.uniformsNeedUpdate = true; };
    this.mesh.frustumCulled = false; this.mesh.visible = false; scene.add(this.mesh);
  }
  // 닿은 자리(물리 좌표), 벽 방향(nx, ny), 차 속도, 세기(m/s). both: 차와 차 사이라 양옆 틈으로 튄다(내 차 쪽으로 보내면 차체에 가려서 안 보인다)
  emit(x, y, z, nx, ny, vx, vy, k, both = false) {
    const n = Math.min(80, Math.round(3 + k * 7)), R = Math.random, up = 1.2 + Math.min(k, 14) * 0.12; this.live = true;
    for (let q = 0; q < n; q++) {
      const i = this.next, w = i * 3; this.next = (i + 1) % this.n; const s = 0.35 + R() * 0.5, o = both ? (R() - 0.5) * (1.5 + k * 0.2) : 0.3 + R() * (1 + k * 0.35), t = (R() * 2 - 1) * (both ? 2 + k * 0.6 : 1.5 + k * 0.25);
      this.life[i] = 0.3 + R() * 0.55; this.v[w] = vx * s + nx * o - ny * t; this.v[w + 1] = up + R() * (2.6 + Math.min(k, 14) * 0.32); this.v[w + 2] = -(vy * s + ny * o + nx * t); this.x[w] = x; this.x[w + 1] = z + 0.3 + R() * 0.45; this.x[w + 2] = -y;
    }
  }
  // vx, vy: 카메라가 따라가는 차의 속도. 화면에서 실제로 지나가는 쪽으로 꼬리가 늘어진다
  update(dt, vx = 0, vy = 0) {
    if (!this.live) return; let any = false; const { x, v, p, b, c } = this;
    for (let i = 0; i < this.n; i++) {
      const w = i * 3, o = i * 12; if (this.life[i] <= 0) { if (c[o + 2]) c[o + 2] = c[o + 5] = c[o + 8] = c[o + 11] = 0; continue; }
      any = true; this.life[i] -= dt; v[w + 1] -= 9.8 * dt; x[w] += v[w] * dt; x[w + 1] += v[w + 1] * dt; x[w + 2] += v[w + 2] * dt;
      const f = Math.max(0, Math.min(1, this.life[i] * 4)), hx = x[w] - (v[w] - vx * 0.8) * 0.03, hy = x[w + 1] - v[w + 1] * 0.03, hz = x[w + 2] - (v[w + 2] + vy * 0.8) * 0.03;
      for (let q = 0; q < 12; q += 3) { p[o + q] = x[w]; p[o + q + 1] = x[w + 1]; p[o + q + 2] = x[w + 2]; b[o + q] = hx; b[o + q + 1] = hy; b[o + q + 2] = hz; c[o + q + 2] = f; }
    }
    this.live = any; this.mesh.visible = any; const g = this.mesh.geometry.attributes; g.position.needsUpdate = g.b.needsUpdate = g.c.needsUpdate = true;
  }
}
