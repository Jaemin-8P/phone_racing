// 화면 만들기(Three.js): 서킷, 주변, 차 모델.
// 물리 좌표 (x, y) → 화면 좌표 (x, 높이, -y)
import * as THREE from 'three';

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

export function buildWorld(scene, track) {
  const { samples, N, half, def } = track;

  scene.background = new THREE.Color(0x9cc7e8);
  scene.fog = new THREE.Fog(0x9cc7e8, 250, 1400);
  scene.add(new THREE.HemisphereLight(0xdfefff, 0x4a6b3a, 1.1));
  const sun = new THREE.DirectionalLight(0xffffff, 1.6);
  sun.position.set(-300, 500, 200);
  scene.add(sun);

  // 잔디: 결이 있는 텍스처라 속도감이 난다
  const grass = new THREE.Mesh(
    new THREE.PlaneGeometry(4000, 4000),
    new THREE.MeshStandardMaterial({ map: noiseTexture(128, [86, 132, 64], 40, 400), roughness: 1 })
  );
  grass.rotation.x = -Math.PI / 2;
  scene.add(grass);

  // 아스팔트
  const asphaltMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, map: noiseTexture(64, [128, 128, 132], 26, 1) });
  const roadGeo = strip(track, -half, half, 0.02, (i, c) => c.setHex(0x55575c));
  // 텍스처 좌표: 길이 방향으로 반복
  const uv = [];
  for (let i = 0; i <= N; i++) { const v = i * 0.25; uv.push(0, v, 4, v); }
  roadGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  scene.add(new THREE.Mesh(roadGeo, asphaltMat));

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
  let placed = 0, tries = 0;
  while (placed < count && tries < 6000) {
    tries++;
    const x = -500 + r() * 1500, y = -350 + r() * 1300;
    const i = track.nearest(x, y);
    if (Math.abs(track.lateral(i, x, y)) < half + 25) continue;
    const sc = 0.7 + r() * 0.8;
    m4.makeScale(sc, sc, sc).setPosition(x, 1.5 * sc, -y);
    trunks.setMatrixAt(placed, m4);
    m4.makeScale(sc, sc, sc).setPosition(x, 6 * sc, -y);
    leaves.setMatrixAt(placed, m4);
    placed++;
  }
  trunks.count = leaves.count = placed;
  scene.add(trunks, leaves);

  // 코너 앞 거리 표지판(100m 단위)으로 제동 지점 잡기
  const boardMat = new THREE.MeshStandardMaterial({ color: 0xffffff });
  for (let i = 0; i < N; i++) {
    const ahead = samples[(i + 50) % N];
    if (Math.abs(ahead.curv) > 1 / 60 && Math.abs(samples[i].curv) < 1 / 300 && i % 25 === 0) {
      const s = samples[i];
      const side = ahead.curv > 0 ? -1 : 1;   // 코너 바깥쪽
      const b = new THREE.Mesh(new THREE.BoxGeometry(0.2, 1.2, 1.6), boardMat);
      b.position.copy(toV3(s.x + s.nx * side * (half + 5), s.y + s.ny * side * (half + 5), 1));
      b.rotation.y = Math.atan2(s.ty, s.tx);
      scene.add(b);
    }
  }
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

  const lower = new THREE.Mesh(new THREE.BoxGeometry(L, 0.42, W), paint);
  lower.position.y = 0.42;
  body.add(lower);
  const hood = new THREE.Mesh(new THREE.BoxGeometry(L * 0.38, 0.14, W * 0.92), paint);
  hood.position.set(L * 0.27, 0.68, 0);
  body.add(hood);
  const deck = new THREE.Mesh(new THREE.BoxGeometry(L * 0.22, 0.16, W * 0.92), paint);
  deck.position.set(-L * 0.37, 0.69, 0);
  body.add(deck);
  // 지붕·유리: 차 안 시점에서는 숨긴다
  const exterior = new THREE.Group();
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(L * 0.3, 0.42, W * 0.82), dark);
  cabin.position.set(-L * 0.1, 0.84, 0);
  exterior.add(cabin);
  const screen = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.36, W * 0.8), glass);
  screen.position.set(L * 0.06, 0.86, 0);
  screen.rotation.z = -0.6;
  exterior.add(screen);
  body.add(exterior);
  for (const z of [-W * 0.33, W * 0.33]) {
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.08, 0.3), new THREE.MeshBasicMaterial({ color: 0xfff6d8 }));
    lamp.position.set(L / 2 + 0.01, 0.52, z);
    body.add(lamp);
    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.08, 0.28), new THREE.MeshBasicMaterial({ color: 0xa50f15 }));
    tail.position.set(-L / 2 - 0.01, 0.55, z);
    body.add(tail);
  }

  // 그림자 대신 바닥의 어두운 판
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(L * 1.05, W * 1.1), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35 }));
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.05;
  car.add(shadow);

  // 바퀴
  const R = p.wheelRadius;
  const tireGeo = new THREE.CylinderGeometry(R, R, 0.21, 14);
  tireGeo.rotateX(Math.PI / 2);
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.9 });
  const rimMat = new THREE.MeshStandardMaterial({ color: 0xb8bcc2, metalness: 0.7, roughness: 0.3 });
  const a = p.wheelbase * (1 - p.frontWeight), b = p.wheelbase * p.frontWeight;
  const wheels = [];
  for (const [x, z] of [[a, -p.trackF / 2], [a, p.trackF / 2], [-b, -p.trackR / 2], [-b, p.trackR / 2]]) {
    const pivot = new THREE.Group();
    pivot.position.set(x, R, z);
    const spin = new THREE.Group();
    const t = new THREE.Mesh(tireGeo, tireMat);
    const rim = new THREE.Mesh(new THREE.BoxGeometry(R * 1.2, R * 0.25, 0.22), rimMat);
    spin.add(t, rim);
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
  return { group: car, body, wheels, cockpit, exterior, steering: tilt, eye };
}
