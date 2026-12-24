// 차 모델 조립: 구워 둔 차체·실내·바퀴(assets/cars/*.bin)를 불러와서, 돌고 꺾이는 바퀴 · 핸들을 잡은 손과 팔 · 계기판 · 거울을 붙인다.
// 실제 차의 크기와 종류별 특징을 살려 직접 만든 차체라서 진짜 모델과 똑같지는 않다. 엠블럼과 서킷차 그림(livery.js)도 직접 만든 것이다.
// assets/cars/<차 키>.glb 를 넣으면 그 3D 모델이 차체 대신 나온다(loadCarModel).
//
// 좌표: 앞 = +X, 위 = +Y, 오른쪽 = +Z. 파일 안의 x = 0은 앞바퀴 축
import * as THREE from 'three';
import { BODIES } from './data/bodies.js';
import { carMaterials } from './carmats.js';
import { carFile } from './carfile.js';
import { Gauges } from './gauges.js';
import { Mirrors } from './mirrors.js';
import { liveryOf } from './livery.js';
import { Shifter } from './controls.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z), clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const SEE = new Set(['glass', 'glassF', 'lens', 'tailLens', 'amberL']);                         // 비치는 재질: 나중에 그리고 그림자를 안 만든다
const CAST = new Set(['paint', 'paint2', 'paintD', 'paintW', 'canvas', 'carbon', 'gloss', 'trim', 'liner', 'tire', 'cover', 'helm']);      // 그림자는 겉모양을 이루는 큰 조각만(그리기 명령 줄이기)
function put(parent, group, M, { cast = true, scale } = {}) {
  const out = []; for (const m in group || {}) { const mat = M[m]; if (!mat) { console.warn('차 재질 없음:', m); continue; } const o = new THREE.Mesh(group[m], mat), see = SEE.has(m); o.name = m; o.castShadow = cast && CAST.has(m); o.receiveShadow = !see; if (see) o.renderOrder = 3; if (scale) o.scale.copy(scale); parent.add(o); out.push(o); }
  return out;
}

// 장갑 색 [바탕, 손등]: 검은 핸들 위에서 손이 또렷이 보이게 밝은 색. 옛날 차는 갈색 가죽, 나머지는 회색 바탕에 색 손등
const GLOVES = { ae86: [0x94694a, 0x5a3a24], mx5: [0x9c6f4c, 0x5f3d26], s15: [0xa4a9af, 0x1f6fc0], gryaris: [0xa4a9af, 0xc22026], evox: [0xa4a9af, 0xc22026], ioniq5n: [0xb3babf, 0xd8502e], gt3rs: [0xa4a9af, 0xc22026], '720s': [0xa4a9af, 0xe8731c], m4: [0xa4a9af, 0x1f8a4c] };
const ROOM = ['dashT', 'dashK', 'leather', 'grip', 'doorM', 'cloth', 'cloth2', 'alcan', 'linerL', 'linerD', 'pillar', 'spoke', 'hubp', 'btn', 'suit', 'glove', 'gloveC', 'cuff'];
export function buildCar(p, key, color, color2) {
  const B = BODIES[key], F = !!B.formula, live = liveryOf(key, p, B, color ?? p.color), M = carMaterials({ live, liveAll: F, color: color ?? p.color, color2: color2 ?? p.color2, metal: B.metal || 0, tyre: [p.wheelRadius, p.tireWidth], tape: B.tape, caliper: B.caliper, helmet: B.helmet, glove: GLOVES[key] });
  const car = new THREE.Group(), body = new THREE.Group(), shell = new THREE.Group(), a = p.wheelbase * (1 - p.frontWeight), b = p.wheelbase * p.frontWeight;
  shell.position.x = a; body.add(shell); car.add(body);
  const eyeS = V(-(B.eye[0] - B.xF), B.eye[1], B.eye[2]), driver = new THREE.Group(), head = new THREE.Group(); driver.position.copy(eyeS); shell.add(driver); driver.add(head);
  // 핸들: 바깥 묶음은 자리와 기울기, spin이 돌아간다
  const col = new THREE.Group(), tilt = new THREE.Group(), spin = new THREE.Group(); col.position.set(-(B.steer[0] - B.xF), B.steer[1], B.steer[2]); col.rotation.y = -Math.PI / 2; tilt.rotation.x = -(B.steer[3] ?? 0.38); col.add(tilt); tilt.add(spin); shell.add(col);
  const hands = new THREE.Group(); tilt.add(hands);

  // 그림자를 끈 때만 보이는 가짜 그림자: 가장자리가 흐린 원형
  const sc = document.createElement('canvas'); sc.width = sc.height = 64; const sg = sc.getContext('2d'), gr = sg.createRadialGradient(32, 32, 4, 32, 32, 32); gr.addColorStop(0, 'rgba(0,0,0,1)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); sg.fillStyle = gr; sg.fillRect(0, 0, 64, 64);
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(p.length * 1.25, p.width * 1.4), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(sc), transparent: true, opacity: 0.45, depthWrite: false })); shadow.rotation.x = -Math.PI / 2; shadow.position.y = 0.05; car.add(shadow);

  // 바퀴: pivot은 좌우로 꺾이고 spin이 돈다. 왼쪽은 z를 뒤집어 거울 모양
  const wheels = []; for (const [x, z, w] of [[a, -p.trackF / 2, p.tireWidth], [a, p.trackF / 2, p.tireWidth], [-b, -p.trackR / 2, p.tireWidthR ?? p.tireWidth], [-b, p.trackR / 2, p.tireWidthR ?? p.tireWidth]]) { const pivot = new THREE.Group(), side = new THREE.Group(), sp = new THREE.Group(); pivot.position.set(x, p.wheelRadius, z); side.scale.z = Math.sign(z) * w / p.tireWidth; pivot.add(side); side.add(sp); car.add(pivot); wheels.push({ pivot, side, spin: sp }); }

  const popup = B.popup ? new Popups(B, M, shell) : null, gauges = new Gauges(B, p, shell, spin, F), mirrors = new Mirrors({ shell }, B);
  const view = {
    group: car, body, wheels, shell, driver, head, hands, exterior: head, procedural: shell, fakeShadow: shadow, steering: spin, eye: V(a + eyeS.x, eyeS.y, eyeS.z), mats: M, popup, gauges, mirrors, B, inside: false, dead: false,
    angle: 0, arms: null,
    // 핸들 각도(rad, 오른쪽 +). 손은 테두리를 잡고 같이 돌다가 많이 꺾으면 테두리가 손 안에서 미끄러진다
    steer(rad) { this.angle = rad; spin.rotation.z = -rad; const h = Math.abs(rad) < 1.75 ? rad : Math.sign(rad) * (1.75 + 0.25 * (1 - Math.exp(-(Math.abs(rad) - 1.75) * 2))); hands.rotation.z = -h; if (this.arms) this.arms.solve(); },
    // 기어·사이드·패들 움직임(팔은 steer에서 다시 계산한다)
    drive(dt, gear, back, hand) { if (this.shifter) this.shifter.update(dt, gear, back, hand); },
    // 차 안 시점이면 머리를 숨기고 유리를 맑게
    setInside(on) { if (this.inside === on) return; this.inside = on; if (this.model) { this.model.visible = !on; shell.visible = on; } head.visible = !on; if (this.pillar) this.pillar.visible = !on; M.glassF.opacity = on ? 0.05 : M.glassF.userData.op; M.glass.opacity = on ? 0.16 : M.glass.userData.op; M.glass.userData.uGr.value = on ? 0 : 1; gauges.show(on); mirrors.setInside(on); },
    setLights(night, braking, reverse = false) {
      if (popup && popup.night !== night) { popup.night = night; popup.up = night; }
      M.head.emissiveIntensity = night ? 9 : 0.25; M.projector.emissiveIntensity = night ? 7 : 0; M.drl.emissiveIntensity = night ? 3.2 : 1.5; M.tail.emissiveIntensity = braking ? 6 : night ? 1.7 : 0.9; M.tailIn.emissiveIntensity = braking ? 0.7 : night ? 0.12 : 0; M.rev.emissiveIntensity = reverse ? 3 : 0; if (this.night !== night) { this.night = night; for (const k of ROOM) { M[k].emissive.copy(M[k].color); const c = M[k].color, l = 0.21 * c.r + 0.72 * c.g + 0.07 * c.b; M[k].emissiveIntensity = night ? 0.055 + 0.008 / Math.max(l, 0.004) : 0; } }      // 밤에는 계기판 불빛에 실내가 어렴풋이 보인다
    },
    dispose() { this.dead = true; gauges.dispose(); mirrors.dispose(); for (const k in M) M[k].dispose(); if (live) live.tex.dispose(); shadow.geometry.dispose(); shadow.material.map.dispose(); shadow.material.dispose(); },
  };
  view.ready = Promise.all([carFile(key), carFile('driver')]).then(([f, d]) => {
    if (view.dead) return view; const G = f.groups;
    put(shell, G.body, M); put(shell, G.badge, M, { cast: false }); put(shell, G.cabin, M, { cast: false }); put(shell, G.dash, M, { cast: false }); if (G.pillar) { const pl = new THREE.Group(); shell.add(pl); put(pl, G.pillar, M); view.pillar = pl; pl.visible = !view.inside; } for (const w of wheels) { put(w.spin, G.wheel, M); put(w.side, G.caliper, M); }
    put(spin, G.steer, M, { cast: false }); if (popup) popup.fill(G.pod, M);
    if (!F) put(driver, d.groups.torso, M); put(head, d.groups.helmet, M);
    view.arms = new Arms(B, M, d, { shell, driver, hands, tilt, eye: eyeS, F }); view.shifter = new Shifter(B, { shell, spin }, view.arms, G, put, M); gauges.attach(M); plates(B, shell); view.steer(view.angle); view.loaded = true; if (view.onReady) view.onReady(); return view;
  }).catch((e) => { console.error(e); return view; });
  return view;
}

// ── 팔: 어깨는 몸에, 손은 핸들에 붙어 있고 팔꿈치 자리는 두 뼈 길이로 계산한다
// 핸들을 돌리면 손목이 덜 꺾이도록 손이 테두리를 감싼 채 굴러간다(roll). 각도마다 가장 편한 자세를 처음에 한 번 찾아 표로 둔다
const RIM = 0.182, H0 = 2.1, HN = 42;                                                                      // 손 모델이 잡은 테두리 반지름, 표 범위(rad)와 칸 수
class Arms {
  constructor(B, M, d, c) {
    this.c = c; const { hand, fore, upper } = d.meta; this.l1 = upper; this.l2 = fore; this.side = []; const off = (B.grip || RIM) - RIM;
    this.t = [V(0, 0, 0), V(0, 0, 0), V(0, 0, 0), V(0, 0, 0), V(0, 0, 0), V(0, 0, 0)]; this.x = V(1, 0, 0);
    for (const m of [1, -1]) {                                                                        // 오른쪽 +, 왼쪽 −
      const h = new THREE.Group(), k = new THREE.Group(), g = new THREE.Group(); h.scale.x = m; h.position.x = off * m; h.rotation.z = (B.gripA || 0) * m; k.position.x = RIM; g.position.x = -RIM; h.add(k); k.add(g); put(g, d.groups.hand, M); c.hands.add(h); h.updateMatrix();
      const f = new THREE.Group(), u = new THREE.Group(); f.scale.z = u.scale.z = m; put(f, d.groups.fore, M); put(u, d.groups.upper, M); c.shell.add(f, u);
      this.side.push({ m, h, k, f, u, t: 0, tp: V(0, 0, 0), tq: new THREE.Quaternion(), wrist: V(hand.w[0] - RIM, hand.w[1], hand.w[2]), dir: V(...hand.d), sh: c.F ? V(-0.105, -0.275, 0.153 * m) : V(-0.055, -0.272, 0.178 * m) });
    }
    c.tilt.updateMatrix(); c.tilt.parent.updateMatrix(); const keep = c.hands.rotation.z; for (const s of this.side) s.tab = this.fit(s); c.hands.rotation.z = keep; this.solve();
  }
  // 핸들에서 뗀 손(기어봉·사이드브레이크): 손잡이 자리 p와 손의 방향 q(차체 기준)로 t(0~1)만큼 옮긴다
  free(s) {
    if (s.fr) return s.fr; const a = s.fr = new THREE.Group(), b = new THREE.Group(), g = new THREE.Group(); b.scale.x = s.m; g.position.x = -RIM; a.add(b); b.add(g); for (const o of s.k.children[0].children) { const c = new THREE.Mesh(o.geometry, o.material); c.castShadow = o.castShadow; c.receiveShadow = true; g.add(c); } a.visible = false; this.c.shell.add(a); return a;
  }
  reach(m, t, p, q) { const s = this.side[m > 0 ? 0 : 1]; s.t = t; if (t > 0) { s.tp.copy(p); s.tq.copy(q); } }
  // 그 자리의 손잡이를 잡을 때 손목이 가장 편한 방향. low: 앞으로 누운 손잡이(사이드브레이크)
  rest(m, p, low) {
    const s = this.side[m > 0 ? 0 : 1], a = this.free(s), base = this.c.tilt.parent.quaternion, q = new THREE.Quaternion(), r = new THREE.Quaternion(), ax = V(1, 0, 0), ay = V(0, 1, 0), best = new THREE.Quaternion(); let c0 = 1e9; const px = low ? -1.35 : -0.62;
    for (let y = -1.3; y <= 1.31; y += 0.1) for (let x = -1.5; x <= 0.31; x += 0.1) { q.copy(base).multiply(r.setFromAxisAngle(ay, y)).multiply(r.setFromAxisAngle(ax, x)); a.position.copy(p); a.quaternion.copy(q); a.updateMatrix(); this.wristOf(s, a); const w = Math.max(0, this.ik(s) - 0.2), c = w * w + 0.35 * (x - px) ** 2 + 0.06 * y * y; if (c < c0) { c0 = c; best.copy(q); } }
    return best;
  }
  wristOf(s, a) { const [W, , , , , Q] = this.t; W.copy(s.wrist); Q.copy(s.wrist).add(s.dir); W.x *= s.m; Q.x *= s.m; W.applyMatrix4(a.matrix); Q.applyMatrix4(a.matrix); }
  // 손을 (굴림, 비틀기)만큼 돌렸을 때의 손목·팔꿈치 자리. 손목이 꺾인 각도(rad)를 돌려준다
  place(s, roll, twist) {
    const { hands, tilt } = this.c, [W, , , , , Q] = this.t; s.k.rotation.set(0, roll, twist); s.k.updateMatrix(); const chain = [s.k, s.h, hands, tilt, tilt.parent];
    W.copy(s.wrist); Q.copy(s.wrist).add(s.dir); for (const o of chain) { W.applyMatrix4(o.matrix); Q.applyMatrix4(o.matrix); } return this.ik(s);
  }
  // 손목 자리(W)와 팔 쪽 방향(Q)에서 팔꿈치를 찾는다
  ik(s) {
    const { eye, F } = this.c, [W, S, D, E, P, Q] = this.t; Q.sub(W); S.copy(eye).add(s.sh);
    D.copy(W).sub(S); let L = D.length(); const max = (this.l1 + this.l2) * 0.995; if (L > max) { S.addScaledVector(D, (L - max) / L); D.copy(W).sub(S); L = max; } D.normalize();
    const q = (this.l1 ** 2 - this.l2 ** 2 + L * L) / (2 * L), r = Math.sqrt(Math.max(0, this.l1 ** 2 - q * q)); P.set(-0.25, -1, (F ? 0.12 : 0.62) * s.m); P.addScaledVector(D, -P.dot(D)).normalize(); E.copy(S).addScaledVector(D, q).addScaledVector(P, r);
    P.copy(E).sub(W).normalize(); return Math.acos(clamp(Q.normalize().dot(P), -1, 1));
  }
  fit(s) {
    const { hands } = this.c; let T = []; const cost = (a, b) => { const w = Math.max(0, this.place(s, a, b) - 0.25); return w * w + 0.05 * a * a + 0.8 * b * b; };
    for (let i = 0; i <= HN; i++) {
      hands.rotation.z = -(i / HN * 2 - 1) * H0; hands.updateMatrix(); let a = 0, b = 0, c = cost(0, 0); for (let x = -1.4; x <= 1.41; x += 0.2) for (let y = -0.4; y <= 0.41; y += 0.2) { const v = cost(x, y); if (v < c) { c = v; a = x; b = y; } }
      for (let d = 0.1; d > 0.01; d /= 2) for (const [x, y] of [[d, 0], [-d, 0], [0, d], [0, -d]]) { const v = cost(a + x, b + y); if (v < c) { c = v; a += x; b += y; } }
      T.push([a, b]);
    }
    for (let n = 0; n < 3; n++) T = T.map((v, i) => { const p = T[Math.max(0, i - 1)], q = T[Math.min(HN, i + 1)]; return [(p[0] + 2 * v[0] + q[0]) / 4, (p[1] + 2 * v[1] + q[1]) / 4]; });
    return T;
  }
  solve() {
    const { hands, tilt } = this.c, [W, S, , E, P] = this.t; hands.updateMatrix(); tilt.updateMatrix(); tilt.parent.updateMatrix(); const i = clamp((-hands.rotation.z / H0 + 1) / 2 * HN, 0, HN - 0.001), n = i | 0, w = i - n;
    for (const s of this.side) {
      const a = s.tab[n], b = s.tab[n + 1]; this.place(s, a[0] + (b[0] - a[0]) * w + (this.tap || 0) * (this.tap > 0 === s.m > 0 ? 1 : 0), a[1] + (b[1] - a[1]) * w);
      if (s.t > 0.001) {                                                                       // 핸들을 잡은 자세 → 손잡이를 잡은 자세
        const fr = this.free(s), X = (this.mx ||= new THREE.Matrix4()).copy(tilt.parent.matrix).multiply(tilt.matrix).multiply(hands.matrix).multiply(s.h.matrix).multiply(s.k.matrix); fr.position.setFromMatrixPosition(X); if (s.m < 0) { const e = X.elements; e[0] *= -1; e[1] *= -1; e[2] *= -1; } fr.quaternion.setFromRotationMatrix(X);
        fr.position.lerp(s.tp, s.t); fr.position.y += 0.035 * Math.sin(Math.PI * s.t); fr.quaternion.slerp(s.tq, s.t); fr.updateMatrix(); this.wristOf(s, fr); this.ik(s); fr.visible = true; s.h.visible = false;
      } else if (s.fr && s.fr.visible) { s.fr.visible = false; s.h.visible = true; }
      s.f.position.copy(W); s.f.quaternion.setFromUnitVectors(this.x, P.copy(E).sub(W).normalize()); s.u.position.copy(E); s.u.quaternion.setFromUnitVectors(this.x, P.copy(S).sub(E).normalize());
    }
  }
}

// ── 번호판: 지어낸 글자
let plateTex = null;
function plates(B, shell) {
  for (const [s, y, z, rear, jp] of B.plate || []) {
    plateTex ||= {}; const kind = jp ? 'jp' : 'kr';
    if (!plateTex[kind]) { const c = document.createElement('canvas'); c.width = 512; c.height = jp ? 256 : 112; const g = c.getContext('2d'); g.fillStyle = '#f1f1ec'; g.fillRect(0, 0, c.width, c.height); g.strokeStyle = '#22262b'; g.lineWidth = 6; g.strokeRect(8, 8, c.width - 16, c.height - 16); g.fillStyle = jp ? '#1f5a3c' : '#16181b'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `800 ${jp ? 118 : 74}px Pretendard, "Noto Sans KR", sans-serif`; if (jp) { g.fillText('폰 · 23', 256, 160); g.font = '700 44px Pretendard, "Noto Sans KR", sans-serif'; g.fillText('연습 레이서', 256, 60); } else g.fillText('폰 레이서', 256, 59); plateTex[kind] = new THREE.CanvasTexture(c); plateTex[kind].colorSpace = THREE.SRGBColorSpace; plateTex[kind].anisotropy = 8; }
    const m = new THREE.Mesh(new THREE.PlaneGeometry(jp ? 0.33 : 0.52, jp ? 0.165 : 0.112), new THREE.MeshStandardMaterial({ map: plateTex[kind], roughness: 0.45 })); m.position.set(-(s - B.xF) + (rear ? -0.003 : 0.012), y, z); m.rotation.y = rear ? -Math.PI / 2 : Math.PI / 2; m.receiveShadow = true; m.userData.keepMap = true; shell.add(m);
  }
}

// ── 팝업 헤드라이트: 보닛에서 떼어 낸 뚜껑이 뒤쪽 경첩을 축으로 올라온다
// hold('l' | 'r', true): 누르고 있는 동안 그쪽만 반대로(올라가 있으면 내리고, 내려가 있으면 올린다). 떼면 돌아온다 = 윙크(25차)
class Popups {
  constructor(B, M, shell) {
    const q = B.popup; this.q = q; this.up = false; this.night = false; this.pods = {}; const hx = -(q.x[1] - B.xF), L = q.x[1] - q.x[0]; this.open = Math.asin(q.h / L); this.hx = hx;
    for (const [side, s] of [['l', -1], ['r', 1]]) { const pod = new THREE.Group(); pod.position.set(hx, q.y[1], 0); pod.scale.z = s; shell.add(pod); this.pods[side] = { pod, k: 0, held: false }; }
  }
  fill(lid, M) {
    const q = this.q, w0 = q.z[0] + 0.012, w1 = q.z[1] - 0.012, L = q.x[1] - q.x[0] - 0.012, dy = q.y[0] - q.y[1], H = q.h * 0.94, std = (g, m) => { g.setAttribute('ao', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count).fill(1), 1)); const o = new THREE.Mesh(g, m); o.castShadow = true; return o; };
    for (const k in this.pods) {
      const pod = this.pods[k].pod, g = new THREE.Group(); g.position.set(-this.hx, -q.y[1], 0); put(g, lid, M); pod.add(g);
      const tri = (z) => { const b = new THREE.BufferGeometry(); b.setAttribute('position', new THREE.Float32BufferAttribute([0, -0.004, z, L, dy - 0.004, z, L, dy - H, z, 0, -0.02, z, L, dy - H, z, 0, -0.004, z], 3)); b.computeVertexNormals(); return std(b, M.paint); }; pod.add(tri(w0), tri(w1));
      const face = std(new THREE.BoxGeometry(0.014, H - 0.004, w1 - w0), M.trim); face.position.set(L - 0.008, dy - H / 2, (w0 + w1) / 2); const lamp = std(new THREE.BoxGeometry(0.012, H - 0.040, w1 - w0 - 0.050), M.head); lamp.position.set(L - 0.001, dy - H / 2 - 0.002, (w0 + w1) / 2); const rim = std(new THREE.BoxGeometry(0.010, H - 0.024, w1 - w0 - 0.034), M.chrome); rim.position.set(L - 0.003, dy - H / 2 - 0.002, (w0 + w1) / 2); const gl = std(new THREE.BoxGeometry(0.005, H - 0.026, w1 - w0 - 0.036), M.lens); gl.position.set(L + 0.0085, dy - H / 2 - 0.002, (w0 + w1) / 2); gl.castShadow = false; gl.renderOrder = 3; pod.add(face, rim, lamp, gl);
    }
  }
  hold(side, on) { for (const k of side === 'both' ? ['l', 'r'] : [side]) this.pods[k].held = on; }
  toggle() { this.up = !this.up; }
  update(dt) { for (const k in this.pods) { const o = this.pods[k], goal = (this.up ? 1 : 0) ^ (o.held ? 1 : 0); o.k += clamp(goal - o.k, -dt / 0.13, dt / 0.13); o.pod.rotation.z = this.open * o.k; } }
}

// 3D 모델 파일(GLB/glTF) 불러와서 차 크기에 자동으로 맞추기
// - 가로 방향 중 긴 축을 앞뒤로 돌리고, 길이를 실제 차 길이에 맞추고, 바닥에 붙인다
// - 이름에 wheel/tire/rim이 들어간 부품이 4개 이상이면 그건 숨기고 게임의 바퀴(돌고 꺾이는)를 쓴다
// - 앞뒤가 반대로 서 있으면 차량 데이터에 modelYaw: 180 을 넣는다
export async function loadCarModel(url, p, view) {
  const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
  const gltf = await new GLTFLoader().loadAsync(url);
  const model = gltf.scene, holder = new THREE.Group();
  holder.add(model);
  const wheelParts = [];
  model.traverse((o) => {
    if (o.isMesh) {
      const names = `${o.name} ${o.parent ? o.parent.name : ''}`;
      if (/wheel|tire|tyre|rim/i.test(names) && !/steering/i.test(names)) wheelParts.push(o);
      o.castShadow = true; o.receiveShadow = true;
    }
  });
  let bx = new THREE.Box3().setFromObject(holder), size = bx.getSize(new THREE.Vector3());
  if (size.z > size.x) model.rotation.y = Math.PI / 2;
  model.rotation.y += THREE.MathUtils.degToRad(p.modelYaw || 0);
  bx = new THREE.Box3().setFromObject(holder); size = bx.getSize(new THREE.Vector3());
  model.scale.multiplyScalar(p.length / size.x);
  bx = new THREE.Box3().setFromObject(holder);
  const c = bx.getCenter(new THREE.Vector3());
  model.position.x -= c.x; model.position.z -= c.z; model.position.y -= bx.min.y;
  view.body.add(holder);
  view.model = holder; holder.visible = !view.inside; view.shell.visible = view.inside;      // 차 안 시점의 실내는 원래 것을 그대로 쓴다
  if (wheelParts.length >= 4) for (const w of wheelParts) w.visible = false;      // 게임 바퀴로 대체(돌고 꺾임)
  else for (const w of view.wheels) w.pivot.visible = false;                      // 모델 바퀴를 그대로 보여줌
  return { wheelsFound: wheelParts.length };
}
