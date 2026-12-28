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
import { brands, stamp, PLATES, plateTexture, plateGeo, plateReady } from './brands.js';
import { Shifter, Footwell } from './controls.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z), clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const SEE = new Set(['glass', 'glassF', 'lens', 'tailLens', 'amberL']);                         // 비치는 재질: 나중에 그리고 그림자를 안 만든다
const CAST = new Set(['paint', 'paint2', 'paintD', 'paintW', 'canvas', 'carbon', 'gloss', 'trim', 'liner', 'tire', 'cover', 'helm']);      // 그림자는 겉모양을 이루는 큰 조각만(그리기 명령 줄이기)
export function put(parent, group, M, { cast = true, scale } = {}) {
  const out = []; for (const m in group || {}) { const mat = M[m]; if (!mat) { console.warn('차 재질 없음:', m); continue; } const o = new THREE.Mesh(group[m], mat), see = SEE.has(m); o.name = m; o.castShadow = cast && CAST.has(m); o.receiveShadow = !see; if (see) o.renderOrder = 3; if (scale) o.scale.copy(scale); parent.add(o); out.push(o); }
  return out;
}

// 장갑 색 [바탕, 손등]: 검은 핸들 위에서 손이 또렷이 보이게 밝은 색. 옛날 차는 갈색 가죽, 나머지는 회색 바탕에 색 손등
const GLOVES = { ae86: [0x94694a, 0x5a3a24], mx5: [0x9c6f4c, 0x5f3d26], s15: [0xa4a9af, 0x1f6fc0], gryaris: [0xa4a9af, 0xc22026], evox: [0xa4a9af, 0xc22026], ioniq5n: [0xb3babf, 0xd8502e], gt3rs: [0xa4a9af, 0xc22026], '720s': [0xa4a9af, 0xe8731c], m4: [0xa4a9af, 0x1f8a4c], roadster: [0x94694a, 0x5a3a24], swift: [0xa4a9af, 0x1f62b8], gr86: [0xa4a9af, 0x1d4fa0], ek9: [0xe2ded2, 0xb3121a], rx7: [0xa4a9af, 0xe0ae1c], gtr: [0xa4a9af, 0x6a4fb8], pista: [0xe2ded2, 0xb5100e], gt2rs: [0xa4a9af, 0x4a4f56] };
const RACE = new Set(['gt3rs', '720s', 'm4', 'pista', 'gt2rs']);                       // 서킷 타이어 글자를 넣는 차(포뮬러는 모두)
const ROOM = ['dashT', 'dashK', 'leather', 'grip', 'doorM', 'cloth', 'cloth2', 'alcan', 'linerL', 'linerD', 'pillar', 'spoke', 'hubp', 'btn', 'suit', 'glove', 'gloveC', 'cuff'];
export function buildCar(p, key, color, color2) {
  const B = BODIES[key], F = !!B.formula, live = liveryOf(key, p, B, color ?? p.color), M = carMaterials({ live, liveAll: F, color: color ?? p.color, color2: color2 ?? p.color2, metal: B.metal || 0, tyre: [p.wheelRadius, p.tireWidth, F ? 1 : 0], tape: B.tape, caliper: B.caliper, helmet: B.helmet, glove: GLOVES[key] });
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
    // 기어·사이드·패들·페달 움직임(팔은 steer에서 다시 계산한다)
    drive(dt, gear, back, hand, inp) { if (!this.shifter) return; this.shifter.update(dt, gear, back, hand); if (this.feet && this.inside && inp) this.feet.update(dt, inp, this.shifter.clutch, !this.shifter.up); },
    // 차 안 시점이면 머리를 숨기고 유리를 맑게
    setInside(on) { if (this.inside === on) return; this.inside = on; if (this.model) { this.model.visible = !on; shell.visible = on; } head.visible = !on; if (this.pillar) this.pillar.visible = !on; M.glassF.opacity = on ? 0.05 : M.glassF.userData.op; M.glass.opacity = on ? 0.16 : M.glass.userData.op; M.glass.userData.uGr.value = on ? 0 : 1; gauges.show(on); mirrors.setInside(on); if (this.feet) this.feet.show(on); },
    setLights(night, braking, reverse = false) {
      if (popup && popup.night !== night) { popup.night = night; popup.up = night; }
      M.head.emissiveIntensity = night ? 9 : 0.25; M.projector.emissiveIntensity = night ? 7 : 0; M.drl.emissiveIntensity = night ? 3.2 : 1.5; M.tail.emissiveIntensity = braking ? 6 : night ? 1.7 : 0.9; M.tailIn.emissiveIntensity = braking ? 0.7 : night ? 0.12 : 0; M.rev.emissiveIntensity = reverse ? 3 : 0; if (this.night !== night) { this.night = night; if (this.feet) this.feet.night(night); for (const k of ROOM) { M[k].emissive.copy(M[k].color); const c = M[k].color, l = 0.21 * c.r + 0.72 * c.g + 0.07 * c.b; M[k].emissiveIntensity = night ? 0.055 + 0.008 / Math.max(l, 0.004) : 0; } }      // 밤에는 계기판 불빛에 실내가 어렴풋이 보인다
    },
    dispose() { this.dead = true; if (this.feet) this.feet.dispose(); if (this.ink) this.ink.dispose(); if (this.plates) { this.plates[0].material.dispose(); for (const m of this.plates) m.geometry.dispose(); } gauges.dispose(); mirrors.dispose(); for (const k in M) M[k].dispose(); if (live) live.tex.dispose(); shadow.geometry.dispose(); shadow.material.map.dispose(); shadow.material.dispose(); },
  };
  view.ready = Promise.all([carFile(key), carFile('driver'), live && live.ready, plateReady]).then(([f, d]) => {
    if (view.dead) return view; const G = f.groups;
    put(shell, G.body, M); put(shell, G.badge, M, { cast: false }); put(shell, G.cabin, M, { cast: false }); put(shell, G.dash, M, { cast: false }); if (G.pillar) { const pl = new THREE.Group(); shell.add(pl); put(pl, G.pillar, M); view.pillar = pl; pl.visible = !view.inside; } for (const w of wheels) { put(w.spin, G.wheel, M); put(w.side, G.caliper, M); }
    if (F || RACE.has(key)) view.ink = new TyreInk(G.wheel.tire, wheels, F, F ? B.tape : 0xe6e9ec);
    put(spin, G.steer, M, { cast: false }); if (popup) popup.fill(G.pod, M);
    if (!F) put(driver, d.groups.torso, M); put(head, d.groups.helmet, M);
    view.arms = new Arms(B, M, d, { shell, driver, hands, tilt, eye: eyeS, F }); view.shifter = new Shifter(B, { shell, spin }, view.arms, G, put, M); if (!F) { view.feet = new Footwell(B, p, key, d, M, shell, put); view.feet.show(view.inside); view.feet.night(!!view.night); } gauges.attach(M); view.plates = plates(key, B, shell); view.steer(view.angle); view.loaded = true; if (view.onReady) view.onReady(); return view;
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

// ── 서킷 타이어 옆면의 글자(27차): 타이어 모양을 따라 붙는 얇은 고리. 빨리 돌면 번져서 흐려진다
class TyreInk {
  constructor(tire, wheels, F, color) {
    const p = tire.attributes.position, b = new Map(); let R0 = 9, R1 = 0; for (let i = 0; i < p.count; i++) { const r = Math.hypot(p.getX(i), p.getY(i)), k = Math.round(r * 500); R0 = Math.min(R0, r); R1 = Math.max(R1, r); b.set(k, Math.max(b.get(k) ?? -9, p.getZ(i))); }
    const T = [...b].sort((q, w) => q[0] - w[0]).map(([k, z]) => [k / 500, z]), zAt = (r) => { let i = 0; while (i < T.length - 2 && r > T[i + 1][0]) i++; const [a, u] = T[i], [e, v] = T[i + 1]; return u + (v - u) * clamp((r - a) / (e - a), 0, 1); };
    const r0 = F ? 0.250 : R0 + (R1 - R0) * 0.28, r1 = F ? 0.294 : R0 + (R1 - R0) * 0.64, N = 72, J = 4, c = document.createElement('canvas'); c.width = 2048; c.height = 64; this.tex = new THREE.CanvasTexture(c); this.tex.colorSpace = THREE.SRGBColorSpace; this.tex.anisotropy = 8; this.tex.wrapS = THREE.RepeatWrapping;
    brands.then((img) => { const g = c.getContext('2d'); for (const x of [512, 1536]) stamp(g, img, 'kerbo', x, 32, 54, { sx: 1.35, tint: `#${new THREE.Color(color).getHexString()}` }); this.tex.needsUpdate = true; });
    this.mat = new THREE.MeshStandardMaterial({ map: this.tex, transparent: true, depthWrite: false, roughness: 0.75, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }); this.geo = [];
    for (const s of [1, -1]) { const P = [], U = [], n = [], I = []; for (let i = 0; i <= N; i++) for (let j = 0; j <= J; j++) { const a = i / N * 2 * Math.PI, r = r0 + (r1 - r0) * j / J; P.push(Math.cos(a) * r, Math.sin(a) * r, zAt(r) + 0.0014); U.push(-s * i / N, j / J); n.push(0, 0, 1); if (i < N && j < J) { const q = i * (J + 1) + j; I.push(q, q + J + 1, q + J + 2, q, q + J + 2, q + 1); } } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.setIndex(I); this.geo.push(g); }
    for (const w of wheels) { const m = new THREE.Mesh(this.geo[w.side.scale.z > 0 ? 0 : 1], this.mat); m.renderOrder = 1; m.receiveShadow = true; w.spin.add(m); }
  }
  // v: 바퀴 가장자리 속도(m/s)
  speed(v) { this.mat.opacity = 1 - 0.8 * clamp((Math.abs(v) - 6) / 16, 0, 1); }
  dispose() { this.tex.dispose(); this.mat.dispose(); for (const g of this.geo) g.dispose(); }
}

// ── 번호판: 그 차를 만든 나라의 번호판(27차). 번호는 실제로 나오지 않는 것으로 지어냈다
export function plates(key, B, shell) {
  const P = PLATES[key], out = []; if (!P || !B.plate.length) return null; const mat = new THREE.MeshStandardMaterial({ map: plateTexture(), roughness: 0.42 });
  for (const [s, y, z, rear] of B.plate) { const m = new THREE.Mesh(plateGeo(P[rear ? 1 : 0]), mat); m.position.set(-(s - B.xF) + (rear ? -0.003 : 0.012), y, z); m.rotation.y = rear ? -Math.PI / 2 : Math.PI / 2; m.receiveShadow = true; m.userData.keepMap = true; shell.add(m); out.push(m); }
  return out;
}

// ── 팝업 헤드라이트: 보닛에서 떼어 낸 뚜껑이 뒤쪽 경첩을 축으로 올라온다
// hold('l' | 'r', true): 누르고 있는 동안 그쪽만 반대로(올라가 있으면 내리고, 내려가 있으면 올린다). 떼면 돌아온다 = 윙크(25차)
class Popups {
  constructor(B, M, shell) {
    const q = B.popup; this.q = q; this.up = false; this.night = false; this.pods = {}; const hx = -(q.x[1] - B.xF), L = q.x[1] - q.x[0]; this.open = Math.asin(q.h / L); this.hx = hx;
    for (const [side, s] of [['l', -1], ['r', 1]]) { const pod = new THREE.Group(); pod.position.set(hx, q.y[1], 0); pod.scale.z = s; shell.add(pod); this.pods[side] = { pod, k: 0, held: false }; }
  }
  fill(lid, M) {
    // 옆벽은 뚜껑 가장자리를 그대로 따라 내린다. 보닛이 바깥으로 둥글게 처지는 차(로드스터·RX-7)에서도 벽 모서리가 뚜껑 위로 삐져나오지 않는다(39차)
    const q = this.q, hx = this.hx, L = q.x[1] - q.x[0], H = q.h * 0.97, z0 = q.z[0], z1 = q.z[1], std = (g, m) => { g.setAttribute('ao', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count).fill(1), 1)); const o = new THREE.Mesh(g, m); o.castShadow = true; return o; };
    const edge = new Map(), key = (v) => v.map((n) => Math.round(n * 2e3)).join();
    for (const m in lid) { const a = lid[m].attributes.position, ix = lid[m].index, n = ix ? ix.count : a.count, at = (i) => { const j = ix ? ix.getX(i) : i; return [a.getX(j) - hx, a.getY(j) - q.y[1], a.getZ(j)]; }; for (let i = 0; i < n; i += 3) { const t = [at(i), at(i + 1), at(i + 2)], k = t.map(key); for (let e = 0; e < 3; e++) { const f = (e + 1) % 3, back = k[f] + '|' + k[e]; if (edge.has(back)) edge.delete(back); else edge.set(k[e] + '|' + k[f], [t[e], t[f]]); } } }
    const P = [], low = (v) => [v[0], v[1] - 0.012 - H * 1.06 * clamp(v[0] / L, 0, 1), v[2]]; let n = 0, sz = 0, sy = 0, szz = 0, szy = 0;
    for (const [A, B] of edge.values()) { const a = low(A), b = low(B); P.push(...A, ...a, ...b, ...A, ...b, ...B); for (const v of [A, B]) if (v[0] > L - 0.006 && v[2] > z0 + 0.02 && v[2] < z1 - 0.02) { n++; sz += v[2]; sy += v[1]; szz += v[2] * v[2]; szy += v[2] * v[1]; } }
    // 등은 뚜껑 앞변보다 덜 기울인다(그대로 따라가면 처진 눈처럼 보인다). 덜 기운 만큼 좁히고 내려서 뚜껑 밖으로 안 나오게
    const lean = n > 2 ? (n * szy - sz * sy) / Math.max(1e-6, n * szz - sz * sz) : 0, tilt = lean * 0.5, zc = (z0 + z1) / 2, W = (z1 - z0) * (1 - Math.min(0.14, Math.abs(lean) * 0.4)) - 0.024, drop = Math.abs(lean - tilt) * W / 2, top = (n ? sy / n + lean * (zc - sz / n) : q.y[0] - q.y[1]) - drop, h = H - drop;
    for (const k in this.pods) {
      const o = this.pods[k], g = new THREE.Group(); g.position.set(-hx, -q.y[1], 0); put(g, lid, M); o.pod.add(g); const box = new THREE.Group(), w = new THREE.BufferGeometry(); w.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); w.computeVertexNormals(); box.add(std(w, M.paint)); o.pod.add(box); o.box = box; box.visible = o.k > 0.004;
      const f = new THREE.Group(); f.position.set(L, top, zc); f.rotation.x = -Math.atan(tilt); box.add(f); const part = (d, hh, wd, x, m) => { const e = std(new THREE.BoxGeometry(d, hh, wd), m); e.position.set(x, -h / 2, 0); f.add(e); return e; };
      part(0.012, h - 0.008, W, 0.002, M.trim); part(0.010, h - 0.028, W - 0.034, 0.007, M.chrome); part(0.012, h - 0.044, W - 0.050, 0.009, M.head); const gl = part(0.005, h - 0.030, W - 0.036, 0.0185, M.lens); gl.castShadow = false; gl.renderOrder = 3;
    }
  }
  hold(side, on) { for (const k of side === 'both' ? ['l', 'r'] : [side]) this.pods[k].held = on; }
  toggle() { this.up = !this.up; }
  update(dt) { for (const k in this.pods) { const o = this.pods[k], goal = (this.up ? 1 : 0) ^ (o.held ? 1 : 0); o.k += clamp(goal - o.k, -dt / 0.13, dt / 0.13); o.pod.rotation.z = this.open * o.k; if (o.box) o.box.visible = o.k > 0.004; } }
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
