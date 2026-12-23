// 화면 만들기(Three.js): 서킷, 주변, 차 모델.
// 물리 좌표 (x, y) → 화면 좌표 (x, 높이, -y)
import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';

export const toV3 = (x, y, h = 0) => new THREE.Vector3(x, h, -y);

function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

function noiseTexture(size, base, spread, repeat) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const img = g.createImageData(size, size);
  const r = rng(7);
  for (let i = 0; i < size * size; i++) {
    const k = (r() - 0.5) * spread;
    img.data[i * 4] = base[0] + k;
    img.data[i * 4 + 1] = base[1] + k;
    img.data[i * 4 + 2] = base[2] + k * 0.6;
    img.data[i * 4 + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// 중심선을 따라 띠 모양 메시 만들기 (from~to: 중심에서의 옆 거리)
function strip(track, from, to, h, colorFn) {
  const { samples, N } = track;
  const pos = [], col = [], idx = [];
  const c = new THREE.Color();
  for (let i = 0; i <= N; i++) {
    const s = samples[i % N];
    const a = toV3(s.x + s.nx * from, s.y + s.ny * from, h);
    const b = toV3(s.x + s.nx * to, s.y + s.ny * to, h);
    pos.push(a.x, a.y, a.z, b.x, b.y, b.z);
    colorFn(i % N, c);
    col.push(c.r, c.g, c.b, c.r, c.g, c.b);
    if (i < N) { const k = i * 2; idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3); }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

// 옆 거리가 지점마다 다른 바닥 띠(자갈밭). include(i)가 참인 구간만 만든다. off 값은 부호 포함(+ 왼쪽).
function stripVar(track, fromFn, toFn, h, include) {
  const { samples, N } = track;
  const pos = [], uv = [], idx = [];
  for (let i = 0; i < N; i++) {
    const j = (i + 1) % N;
    if (!include(i) || !include(j)) continue;
    const base = pos.length / 3;
    for (const k of [i, j]) {
      const s = samples[k];
      for (const off of [fromFn(k), toFn(k)]) {
        const v = toV3(s.x + s.nx * off, s.y + s.ny * off, h);
        pos.push(v.x, v.y, v.z); uv.push(v.x / 3, v.z / 3);
      }
    }
    idx.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

// 트랙을 따라 세우는 벽(안쪽 면·윗면·바깥 면). offFn: 벽 안쪽 면의 옆 거리(부호 포함), colorFn: 구간 색
function wallGeo(track, offFn, y0, y1, thick, colorFn, include = () => true) {
  const { samples, N } = track;
  const pos = [], col = [], uv = [], idx = [];
  const c = new THREE.Color();
  for (let i = 0; i < N; i++) {
    const j = (i + 1) % N;
    if (!include(i) || !include(j)) continue;
    colorFn(i, c);
    const faces = [];
    for (const k of [i, j]) {
      const s = samples[k], o = offFn(k), o2 = o + Math.sign(o) * thick;
      const P = (off, y) => toV3(s.x + s.nx * off, s.y + s.ny * off, y);
      faces.push([P(o, y0), P(o, y1)], [P(o, y1), P(o2, y1)], [P(o2, y1), P(o2, y0)]);
    }
    for (let f = 0; f < 3; f++) {
      const [a0, a1] = faces[f], [b0, b1] = faces[f + 3];
      const base = pos.length / 3;
      for (const v of [a0, a1, b0, b1]) { pos.push(v.x, v.y, v.z); col.push(c.r, c.g, c.b); }
      uv.push(0, 0, 0, 1, 1, 0, 1, 1);
      idx.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

// 철망 무늬(마름모) 투명 텍스처
function fenceTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  g.strokeStyle = 'rgba(205,210,215,1)';
  g.lineWidth = 2;
  for (let k = -64; k <= 64; k += 16) {
    g.beginPath(); g.moveTo(k, 0); g.lineTo(k + 64, 64); g.stroke();
    g.beginPath(); g.moveTo(k + 64, 0); g.lineTo(k, 64); g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// 철망 면: 벽 위에 세운 띠. 길이 3m마다 무늬 한 장
function fenceGeo(track, offFn, y0, y1, include) {
  const { samples, N } = track;
  const pos = [], uv = [], idx = [];
  for (let i = 0; i < N; i++) {
    const j = (i + 1) % N;
    if (!include(i) || !include(j)) continue;
    const base = pos.length / 3;
    for (const k of [i, j]) {
      const s = samples[k], o = offFn(k);
      const u = (k === j && j === 0 ? N : k) * 2 / 3;
      for (const y of [y0, y1]) { const v = toV3(s.x + s.nx * o, s.y + s.ny * o, y); pos.push(v.x, v.y, v.z); uv.push(u, (y - y0) / 3 * 4); }
    }
    idx.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

export function buildWorld(scene, track, renderer) {
  const { samples, N, half, def } = track;

  // 하늘: 실제 대기 산란을 계산하는 하늘 + 그 하늘로 만든 주변광(차 도장에 비침)
  const sunDir = new THREE.Vector3().setFromSphericalCoords(1, THREE.MathUtils.degToRad(90 - 38), THREE.MathUtils.degToRad(150));
  const makeSky = () => {
    const sky = new Sky();
    sky.scale.setScalar(10000);
    const u = sky.material.uniforms;
    u.turbidity.value = 2.5; u.rayleigh.value = 2.2; u.mieCoefficient.value = 0.004; u.mieDirectionalG.value = 0.8;
    u.sunPosition.value.copy(sunDir);
    return sky;
  };
  scene.add(makeSky());
  if (renderer) {
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envScene = new THREE.Scene();
    envScene.add(makeSky());
    scene.environment = pmrem.fromScene(envScene).texture;
    scene.environmentIntensity = 0.8;
  }
  scene.fog = new THREE.Fog(0xc9dcec, 300, 1600);
  scene.add(new THREE.HemisphereLight(0xdfefff, 0x4a6b3a, 0.35));
  const sun = new THREE.DirectionalLight(0xfff4e0, 2.6);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const sc = sun.shadow.camera;
  sc.left = -45; sc.right = 45; sc.top = 45; sc.bottom = -45; sc.near = 1; sc.far = 700;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.03;
  scene.add(sun, sun.target);

  // 잔디: 결이 있는 텍스처라 속도감이 난다
  const grass = new THREE.Mesh(
    new THREE.PlaneGeometry(4000, 4000),
    new THREE.MeshStandardMaterial({ map: noiseTexture(128, [86, 132, 64], 40, 400), roughness: 1 })
  );
  grass.rotation.x = -Math.PI / 2;
  grass.receiveShadow = true;
  scene.add(grass);

  // 아스팔트
  const asphaltMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, map: noiseTexture(64, [128, 128, 132], 26, 1) });
  const roadGeo = strip(track, -half, half, 0.02, (i, c) => c.setHex(0x55575c));
  // 텍스처 좌표: 길이 방향으로 반복
  const uv = [];
  for (let i = 0; i <= N; i++) { const v = i * 0.25; uv.push(0, v, 4, v); }
  roadGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  const road = new THREE.Mesh(roadGeo, asphaltMat);
  road.receiveShadow = true;
  scene.add(road);

  // 흰 가장자리 선
  const lineMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 });
  scene.add(new THREE.Mesh(strip(track, half - 0.5, half - 0.2, 0.03, (i, c) => c.setHex(0xf2f2f2)), lineMat));
  scene.add(new THREE.Mesh(strip(track, -half + 0.2, -half + 0.5, 0.03, (i, c) => c.setHex(0xf2f2f2)), lineMat));

  // 연석: 굽은 구간에서만 빨강·흰색, 직선은 잔디색과 비슷한 회색 띠
  const kerbColor = (i, c) => {
    const corner = Math.abs(samples[i].curv) > 1 / 180;
    if (!corner) c.setHex(0x6b7a5d);
    else c.setHex(Math.floor(i / 2) % 2 ? 0xd8242b : 0xf4f4f4);
  };
  scene.add(new THREE.Mesh(strip(track, half, half + def.kerb, 0.025, kerbColor), lineMat));
  scene.add(new THREE.Mesh(strip(track, -half - def.kerb, -half, 0.025, kerbColor), lineMat));

  // ── 자갈밭(코너 바깥 런오프)
  const edge = half + def.kerb;
  const gravelMat = new THREE.MeshStandardMaterial({ map: noiseTexture(64, [176, 160, 128], 50, 1), roughness: 1, side: THREE.DoubleSide });
  for (const side of [1, -1]) {
    const wall = side > 0 ? track.wallL : track.wallR;
    const gr = side > 0 ? track.gravelL : track.gravelR;
    const geo = stripVar(track, () => side * edge, (k) => side * wall[k], 0.015, (k) => gr[k]);
    const m = new THREE.Mesh(geo, gravelMat);
    m.receiveShadow = true;
    scene.add(m);
  }

  // ── 방호벽: 콘크리트(높이 1m). 코너 바깥은 빨강·흰색으로 칠해 눈에 띄게
  const wallMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: THREE.DoubleSide });
  const WALL_H = 1.0, WALL_T = 0.35;
  for (const side of [1, -1]) {
    const wall = side > 0 ? track.wallL : track.wallR;
    const gr = side > 0 ? track.gravelL : track.gravelR;
    const color = (i, c) => {
      if (gr[i]) c.setHex(Math.floor(i / 3) % 2 ? 0xc8282e : 0xeeeeee);
      else c.setHex(0xb9bcc0);
    };
    const m = new THREE.Mesh(wallGeo(track, (k) => side * wall[k], 0, WALL_H, WALL_T, color), wallMat);
    m.castShadow = true; m.receiveShadow = true;
    scene.add(m);
  }

  // ── 철망 펜스: 바깥 벽 전체 + 피트 벽. 높이 3.2m, 8m마다 기둥
  const FENCE_H = 3.2;
  const fenceMat = new THREE.MeshStandardMaterial({ map: fenceTexture(), transparent: true, alphaTest: 0.35, side: THREE.DoubleSide, metalness: 0.5, roughness: 0.5 });
  const postGeo = new THREE.CylinderGeometry(0.06, 0.06, FENCE_H + 0.2, 6);
  const postMat = new THREE.MeshStandardMaterial({ color: 0x8b9096, metalness: 0.6, roughness: 0.4 });
  const postSpots = [];
  for (const side of [1, -1]) {
    const wall = side > 0 ? track.wallL : track.wallR;
    const fe = side > 0 ? track.fenceL : track.fenceR;
    const off = (k) => side * (wall[k] + WALL_T / 2);
    scene.add(new THREE.Mesh(fenceGeo(track, off, WALL_H, WALL_H + FENCE_H, (k) => fe[k]), fenceMat));
    // 맨 위 가로대
    const rail = new THREE.Mesh(wallGeo(track, off, WALL_H + FENCE_H - 0.05, WALL_H + FENCE_H + 0.05, 0.08, (i, c) => c.setHex(0x8b9096), (k) => fe[k]), wallMat);
    scene.add(rail);
    for (let i = 0; i < N; i += 4) if (fe[i]) postSpots.push(toV3(samples[i].x + samples[i].nx * off(i), samples[i].y + samples[i].ny * off(i), WALL_H + FENCE_H / 2));
  }
  const posts = new THREE.InstancedMesh(postGeo, postMat, postSpots.length);
  postSpots.forEach((v, k) => posts.setMatrixAt(k, new THREE.Matrix4().setPosition(v)));
  scene.add(posts);

  // ── 관중석(메인 직선 바깥)과 피트 건물(안쪽)
  if (def.grandstand) {
    const i0 = Math.round(def.grandstand[0] / 2), i1 = Math.round(def.grandstand[1] / 2);
    const a = samples[i0], b = samples[i1];
    const len = Math.hypot(b.x - a.x, b.y - a.y), dir = Math.atan2(b.y - a.y, b.x - a.x);
    const nx = -Math.sin(dir), ny = Math.cos(dir);          // 왼쪽 법선
    let wmax = 0; for (let i = i0; i <= i1; i++) wmax = Math.max(wmax, track.wallR[i]);
    const standMat = new THREE.MeshStandardMaterial({ color: 0x9a9ea5, roughness: 0.9 });
    const seatMat = new THREE.MeshStandardMaterial({ color: 0x2b5fa8, roughness: 0.7 });
    const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    const stand = new THREE.Group();
    const STEPS = 9, STEP_H = 0.55, STEP_D = 1.0, start = wmax + 5;
    for (let k = 0; k < STEPS; k++) {
      const o = start + k * STEP_D + STEP_D / 2;
      const box = new THREE.Mesh(new THREE.BoxGeometry(len, (k + 1) * STEP_H, STEP_D), k % 2 ? standMat : seatMat);
      box.position.set(0, (k + 1) * STEP_H / 2, o);
      box.castShadow = box.receiveShadow = true;
      stand.add(box);
    }
    // 지붕
    const roof = new THREE.Mesh(new THREE.BoxGeometry(len, 0.2, STEPS * STEP_D + 2), new THREE.MeshStandardMaterial({ color: 0xe9ecef, roughness: 0.6 }));
    roof.position.set(0, STEPS * STEP_H + 3.2, start + STEPS * STEP_D / 2);
    roof.castShadow = true;
    stand.add(roof);
    for (let x = -len / 2; x <= len / 2 + 0.1; x += 15) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.3, STEPS * STEP_H + 3.2, 0.3), standMat);
      post.position.set(x, (STEPS * STEP_H + 3.2) / 2, start + STEPS * STEP_D + 0.6);
      stand.add(post);
    }
    // 관중: 색깔 있는 작은 상자
    const rr = rng(3);
    const crowdGeo = new THREE.BoxGeometry(0.45, 0.8, 0.4);
    const crowd = new THREE.InstancedMesh(crowdGeo, new THREE.MeshStandardMaterial({ roughness: 0.8 }), 900);
    const cc2 = new THREE.Color();
    let n = 0;
    for (let k = 0; k < STEPS && n < 900; k++) {
      for (let x = -len / 2 + 0.5; x < len / 2 && n < 900; x += 0.7) {
        if (rr() < 0.45) continue;
        crowd.setMatrixAt(n, new THREE.Matrix4().setPosition(x + (rr() - 0.5) * 0.2, (k + 1) * STEP_H + 0.4, start + k * STEP_D + 0.5));
        crowd.setColorAt(n, cc2.setHSL(rr(), 0.55, 0.35 + rr() * 0.3));
        n++;
      }
    }
    crowd.count = n;
    stand.add(crowd);
    // 오른쪽(바깥)으로: 그룹의 +z가 바깥을 향하게
    stand.position.copy(toV3(mx, my, 0));
    stand.rotation.y = dir;
    stand.scale.z = 1;
    scene.add(stand);
    // 피트 건물(안쪽 벽 뒤)
    let wl = 0; for (let i = i0; i <= i1; i++) wl = Math.max(wl, track.wallL[i]);
    const pit = new THREE.Mesh(new THREE.BoxGeometry(len * 0.7, 6, 10), new THREE.MeshStandardMaterial({ color: 0xdfe3e8, roughness: 0.7 }));
    pit.position.copy(toV3(mx + nx * (wl + 12), my + ny * (wl + 12), 3));
    pit.rotation.y = dir;
    pit.castShadow = pit.receiveShadow = true;
    scene.add(pit);
    const glassStrip = new THREE.Mesh(new THREE.BoxGeometry(len * 0.7 - 1, 1.4, 10.1), new THREE.MeshStandardMaterial({ color: 0x223344, metalness: 0.5, roughness: 0.15 }));
    glassStrip.position.copy(pit.position).setY(4.3);
    glassStrip.rotation.y = dir;
    scene.add(glassStrip);
  }

  // 출발선(체크무늬)
  const cc = document.createElement('canvas');
  cc.width = 160; cc.height = 20;
  const g = cc.getContext('2d');
  for (let x = 0; x < 16; x++) for (let y = 0; y < 2; y++) {
    g.fillStyle = (x + y) % 2 ? '#111' : '#fff';
    g.fillRect(x * 10, y * 10, 10, 10);
  }
  const ct = new THREE.CanvasTexture(cc);
  ct.colorSpace = THREE.SRGBColorSpace;
  ct.magFilter = THREE.NearestFilter;
  const s0 = samples[0];
  const line = new THREE.Mesh(new THREE.PlaneGeometry(half * 2, 2), new THREE.MeshBasicMaterial({ map: ct }));
  line.rotation.x = -Math.PI / 2;
  line.rotation.z = Math.atan2(s0.ty, s0.tx) + Math.PI / 2;
  line.position.copy(toV3(s0.x, s0.y, 0.04));
  scene.add(line);

  // 나무: 트랙에서 25m 이상 떨어진 곳에만
  const r = rng(42);
  const trunkGeo = new THREE.CylinderGeometry(0.35, 0.45, 3, 6);
  const leafGeo = new THREE.ConeGeometry(2.6, 7, 7);
  const count = 420;
  const trunks = new THREE.InstancedMesh(trunkGeo, new THREE.MeshStandardMaterial({ color: 0x6b4a2f }), count);
  const leaves = new THREE.InstancedMesh(leafGeo, new THREE.MeshStandardMaterial({ color: 0x2f6b34, flatShading: true }), count);
  const m4 = new THREE.Matrix4();
  // 트랙을 감싸는 범위 + 여유 300m 안에 흩뿌린다(트랙 크기가 바뀌어도 맞춰짐)
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const s of samples) { x0 = Math.min(x0, s.x); x1 = Math.max(x1, s.x); y0 = Math.min(y0, s.y); y1 = Math.max(y1, s.y); }
  x0 -= 300; x1 += 300; y0 -= 300; y1 += 300;
  let placed = 0, tries = 0;
  while (placed < count && tries < 6000) {
    tries++;
    const x = x0 + r() * (x1 - x0), y = y0 + r() * (y1 - y0);
    const i = track.nearest(x, y);
    const lat = track.lateral(i, x, y);
    if (Math.abs(lat) < (lat > 0 ? track.wallL[i] : track.wallR[i]) + 8) continue;   // 벽 안쪽엔 안 심음
    if (def.grandstand && lat < 0 && i * 2 > def.grandstand[0] - 20 && i * 2 < def.grandstand[1] + 20 && -lat < track.wallR[i] + 30) continue;
    if (def.grandstand && lat > 0 && i * 2 > def.grandstand[0] - 20 && i * 2 < def.grandstand[1] + 20 && lat < track.wallL[i] + 30) continue;
    const sc = 0.7 + r() * 0.8;
    m4.makeScale(sc, sc, sc).setPosition(x, 1.5 * sc, -y);
    trunks.setMatrixAt(placed, m4);
    m4.makeScale(sc, sc, sc).setPosition(x, 6 * sc, -y);
    leaves.setMatrixAt(placed, m4);
    placed++;
  }
  trunks.count = leaves.count = placed;
  trunks.castShadow = leaves.castShadow = true;
  scene.add(trunks, leaves);

  // 코너 앞 거리 표지판(100m 단위)으로 제동 지점 잡기
  const boardMat = new THREE.MeshStandardMaterial({ color: 0xffffff });
  for (let i = 0; i < N; i++) {
    const ahead = samples[(i + 50) % N];
    if (Math.abs(ahead.curv) > 1 / 60 && Math.abs(samples[i].curv) < 1 / 300 && i % 25 === 0) {
      const s = samples[i];
      const side = ahead.curv > 0 ? -1 : 1;   // 코너 바깥쪽
      const b = new THREE.Mesh(new THREE.BoxGeometry(0.2, 1.2, 1.6), boardMat);
      const bo = half + def.kerb + 2;
      b.position.copy(toV3(s.x + s.nx * side * bo, s.y + s.ny * side * bo, 1));
      b.rotation.y = Math.atan2(s.ty, s.tx);
      b.castShadow = true;
      scene.add(b);
    }
  }

  // 그림자는 차 주변만 선명하게: 해가 차를 따라다닌다
  return {
    sun,
    follow(pos) {
      sun.target.position.copy(pos);
      sun.position.copy(pos).addScaledVector(sunDir, 300);
    },
  };
}

// 로우폴리 차 모델 (앞 = +X)
export function buildCar(p) {
  const car = new THREE.Group();
  const body = new THREE.Group();      // 롤·피치를 표현할 몸체
  car.add(body);
  const paint = new THREE.MeshStandardMaterial({ color: p.color, roughness: 0.35, metalness: 0.3 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.6 });
  const glass = new THREE.MeshStandardMaterial({ color: 0x1d2a33, roughness: 0.1, metalness: 0.5 });
  const L = p.length, W = p.width;
  const procedural = new THREE.Group();   // 기본 상자 모델(3D 모델 파일을 넣으면 숨김)
  body.add(procedural);

  // ── 차체: 옆모습 윤곽을 폭 방향으로 밀어낸 모양. 바퀴 자리는 반원으로 파내서(휠 아치) 바퀴와 안 겹친다.
  //    가운데 몸통은 앞바퀴가 끝까지 꺾여도 닿지 않을 만큼 좁게, 바깥 펜더 판에만 아치를 낸다.
  const R = p.wheelRadius;
  const a = p.wheelbase * (1 - p.frontWeight), b = p.wheelbase * p.frontWeight;
  const tireW = p.tireWidth || 0.21;
  const archR = R + 0.055;                         // 아치 반지름: 바퀴보다 5.5cm 크게
  const floorY = 0.17;                              // 바닥 높이(최저 지상고)
  const halfIn = Math.min(p.trackF, p.trackR) / 2 - tireW / 2 - R * Math.sin(p.maxSteer) - 0.02; // 앞바퀴가 꺾여도 안 닿는 몸통 반폭
  const archHalf = Math.sqrt(archR * archR - (R - floorY) ** 2);
  const archStart = Math.atan2(floorY - R, -archHalf), archEnd = Math.atan2(floorY - R, archHalf);
  const outline = (withArches) => {
    const sh = new THREE.Shape();
    sh.moveTo(-L / 2, 0.30);
    sh.lineTo(-L / 2 + 0.12, floorY);
    for (const xc of [-b, a]) {
      if (withArches) {
        sh.lineTo(xc - archHalf, floorY);
        sh.absarc(xc, R, archR, archStart + Math.PI * 2, archEnd, true);   // 바퀴 위로 넘어가는 반원
      }
    }
    sh.lineTo(L / 2 - 0.12, floorY + 0.03);
    sh.lineTo(L / 2, 0.32);                 // 앞범퍼 아래
    sh.lineTo(L / 2, 0.54);                 // 앞범퍼 위
    sh.lineTo(L / 2 - 0.28, 0.66);          // 보닛 앞 경사
    sh.lineTo(a, 0.72);                     // 앞펜더 위
    sh.lineTo(-b, 0.75);                    // 뒤펜더 위
    sh.lineTo(-L / 2 + 0.1, 0.73);
    sh.lineTo(-L / 2, 0.62);                // 트렁크 끝
    sh.closePath();
    return sh;
  };
  const extrude = (shape, z0, z1) => {
    const g = new THREE.ExtrudeGeometry(shape, { depth: z1 - z0, bevelEnabled: false, curveSegments: 20 });
    g.translate(0, 0, z0);
    return g;
  };
  procedural.add(new THREE.Mesh(extrude(outline(false), -halfIn, halfIn), paint));      // 가운데 몸통
  procedural.add(new THREE.Mesh(extrude(outline(true), halfIn, W / 2), paint));         // 오른쪽 펜더
  procedural.add(new THREE.Mesh(extrude(outline(true), -W / 2, -halfIn), paint));       // 왼쪽 펜더
  // 휠하우스 안쪽은 검게(아치 천장 + 몸통 옆면)
  const liner = new THREE.MeshStandardMaterial({ color: 0x0b0c0e, roughness: 0.9, side: THREE.DoubleSide });
  for (const xc of [-b, a]) {
    for (const sgn of [-1, 1]) {
      const sweep = archStart + Math.PI * 2 - archEnd;   // 아치가 덮는 각도
      const roof = new THREE.Mesh(new THREE.CylinderGeometry(archR - 0.004, archR - 0.004, W / 2 - halfIn - 0.004, 20, 1, true, archEnd + Math.PI / 2, sweep), liner);
      roof.rotation.x = Math.PI / 2;
      roof.position.set(xc, R, sgn * (halfIn + W / 2) / 2);
      procedural.add(roof);
      const wall = new THREE.Mesh(new THREE.CircleGeometry(archR, 20, archEnd, sweep), liner);
      wall.position.set(xc, R, sgn * (halfIn + 0.003));
      procedural.add(wall);
    }
  }
  // 지붕·유리: 차 안 시점에서는 숨긴다
  const exterior = new THREE.Group();
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(L * 0.3, 0.42, W * 0.82), dark);
  cabin.position.set(-L * 0.1, 0.84, 0);
  exterior.add(cabin);
  const screen = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.36, W * 0.8), glass);
  screen.position.set(L * 0.06, 0.86, 0);
  screen.rotation.z = -0.6;
  exterior.add(screen);
  procedural.add(exterior);
  for (const z of [-W * 0.33, W * 0.33]) {
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.08, 0.3), new THREE.MeshBasicMaterial({ color: 0xfff6d8 }));
    lamp.position.set(L / 2 + 0.01, 0.52, z);
    procedural.add(lamp);
    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.08, 0.28), new THREE.MeshBasicMaterial({ color: 0xa50f15 }));
    tail.position.set(-L / 2 - 0.01, 0.55, z);
    procedural.add(tail);
  }

  // 그림자 대신 바닥의 어두운 판
  // 그림자를 끈 때만 보이는 가짜 그림자: 가장자리가 흐린 원형으로, 진짜 그림자 정도로 연하게
  const sc = document.createElement('canvas'); sc.width = sc.height = 64;
  const sg = sc.getContext('2d'), grad = sg.createRadialGradient(32, 32, 4, 32, 32, 32);
  grad.addColorStop(0, 'rgba(0,0,0,1)'); grad.addColorStop(1, 'rgba(0,0,0,0)');
  sg.fillStyle = grad; sg.fillRect(0, 0, 64, 64);
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(L * 1.25, W * 1.4), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(sc), transparent: true, opacity: 0.45, depthWrite: false }));
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.05;
  car.add(shadow);
  procedural.traverse((o) => { if (o.isMesh) o.castShadow = true; });

  // 바퀴
  const tireGeo = new THREE.CylinderGeometry(R, R, tireW, 24);
  tireGeo.rotateX(Math.PI / 2);
  const rimGeo = new THREE.CylinderGeometry(R * 0.66, R * 0.66, tireW + 0.006, 20);
  rimGeo.rotateX(Math.PI / 2);
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.9 });
  const rimMat = new THREE.MeshStandardMaterial({ color: 0xb8bcc2, metalness: 0.7, roughness: 0.3 });
  const spokeMat = new THREE.MeshStandardMaterial({ color: 0x2a2d31, metalness: 0.4, roughness: 0.5 });
  const wheels = [];
  for (const [x, z] of [[a, -p.trackF / 2], [a, p.trackF / 2], [-b, -p.trackR / 2], [-b, p.trackR / 2]]) {
    const pivot = new THREE.Group();
    pivot.position.set(x, R, z);
    const spin = new THREE.Group();
    const t = new THREE.Mesh(tireGeo, tireMat);
    const rim = new THREE.Mesh(rimGeo, rimMat);
    t.castShadow = true;
    spin.add(t, rim);
    for (let k = 0; k < 5; k++) {           // 도는 게 보이게 바퀴살 5개
      const sp = new THREE.Mesh(new THREE.BoxGeometry(R * 0.55, 0.045, tireW + 0.012), spokeMat);
      sp.rotation.z = (k / 5) * Math.PI * 2;
      sp.position.set(Math.cos(sp.rotation.z) * R * 0.3, Math.sin(sp.rotation.z) * R * 0.3, 0);
      spin.add(sp);
    }
    pivot.add(spin);
    car.add(pivot);
    wheels.push({ pivot, spin });
  }

  // 차 안 시점용: 계기판과 핸들
  const cockpit = new THREE.Group();
  const dash = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.1, W * 0.86), dark);
  dash.position.set(0.05, 0.86, 0);
  cockpit.add(dash);
  // 앞유리 틀(A필러): 속도감과 방향 기준점
  for (const z of [-W * 0.4, W * 0.4]) {
    const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.45, 0.035), dark);
    pillar.position.set(-0.05, 1.08, z);
    pillar.rotation.z = 0.6;
    cockpit.add(pillar);
  }
  const wheelRing = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.025, 8, 24), new THREE.MeshStandardMaterial({ color: 0x222222 }));
  const steering = new THREE.Group();
  steering.position.set(-L * 0.03, 0.86, -0.37);
  steering.rotation.y = Math.PI / 2;
  const tilt = new THREE.Group();
  tilt.rotation.x = 0;
  tilt.add(wheelRing);
  const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.03, 0.03), wheelRing.material);
  tilt.add(spoke);
  steering.add(tilt);
  cockpit.add(steering);
  cockpit.visible = false;
  body.add(cockpit);

  // 왼쪽 운전석(z = -0.37)
  const eye = new THREE.Vector3(-L * 0.16, 1.12, -0.37);
  return { group: car, body, wheels, cockpit, exterior, procedural, fakeShadow: shadow, steering: tilt, eye };
}

// 3D 모델 파일(GLB/glTF) 불러와서 차 크기에 자동으로 맞추기
// - 가로 방향 중 긴 축을 앞뒤로 돌리고, 길이를 실제 차 길이에 맞추고, 바닥에 붙인다
// - 이름에 wheel/tire/rim이 들어간 부품이 4개 이상이면 그건 숨기고 게임의 바퀴(돌고 꺾이는)를 쓴다
// - 앞뒤가 반대로 서 있으면 차량 데이터에 modelYaw: 180 을 넣는다
export async function loadCarModel(url, p, view) {
  const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
  const gltf = await new GLTFLoader().loadAsync(url);
  const model = gltf.scene;
  const holder = new THREE.Group();
  holder.add(model);

  const wheelParts = [];
  model.traverse((o) => {
    if (o.isMesh) {
      const names = `${o.name} ${o.parent ? o.parent.name : ''}`;
      if (/wheel|tire|tyre|rim/i.test(names) && !/steering/i.test(names)) wheelParts.push(o);
      o.castShadow = true;
      o.receiveShadow = true;
    }
  });

  let box = new THREE.Box3().setFromObject(holder);
  let size = box.getSize(new THREE.Vector3());
  if (size.z > size.x) model.rotation.y = Math.PI / 2;
  model.rotation.y += THREE.MathUtils.degToRad(p.modelYaw || 0);
  box = new THREE.Box3().setFromObject(holder);
  size = box.getSize(new THREE.Vector3());
  model.scale.multiplyScalar(p.length / size.x);
  box = new THREE.Box3().setFromObject(holder);
  const c = box.getCenter(new THREE.Vector3());
  model.position.x -= c.x;
  model.position.z -= c.z;
  model.position.y -= box.min.y;

  view.procedural.visible = false;
  view.body.add(holder);
  view.model = holder;
  if (wheelParts.length >= 4) {
    for (const w of wheelParts) w.visible = false;      // 게임 바퀴로 대체(돌고 꺾임)
  } else {
    for (const w of view.wheels) w.pivot.visible = false; // 모델 바퀴를 그대로 보여줌
  }
  return { wheelsFound: wheelParts.length };
}
