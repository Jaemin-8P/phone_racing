// 하늘과 빛: 맵 데이터의 mood 이름으로 고른다
import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';

// sun: [색, 세기, 높이(도), 방향(도)], hemi: [하늘색, 땅색, 세기], fog: [색, 시작 m, 끝 m]
// sky: 대기 산란 하늘 [탁함, 파랑 산란, 뿌연 정도] 또는 grad: [위, 가운데, 지평선] 색 그라데이션
export const MOODS = {
  day: { sky: [2.5, 2.2, 0.004], sun: [0xfff4e0, 2.6, 38, 150], hemi: [0xdfefff, 0x4a6b3a, 0.35], fog: [0xc9dcec, 300, 1700], exp: 0.85, env: 0.8 },
  day2: { sky: [2.0, 1.4, 0.003], sun: [0xfffaf0, 2.9, 55, 115], hemi: [0xe6f1ff, 0x6a6a48, 0.45], fog: [0xd4e2ee, 350, 2200], exp: 0.82, env: 0.8 },
  cloudy: { grad: [0x7f8fa1, 0xa9b6c2, 0xcfd6da], sun: [0xf4f6f8, 1.0, 58, 140], hemi: [0xe2e9ef, 0x6f7a63, 1.25], fog: [0xc3ccd3, 130, 1200], exp: 0.95, env: 0.9 },
  golden: { sky: [6, 2.0, 0.006], sun: [0xffd49a, 2.9, 16, 205], hemi: [0xcfdcf0, 0x7a6440, 0.55], fog: [0xe6cfb0, 220, 1700], exp: 0.85, env: 0.85 },
  warm: { sky: [5, 1.8, 0.005], sun: [0xffe2b4, 3.0, 44, 212], hemi: [0xe6e2dc, 0x9a7c56, 0.6], fog: [0xe9d8bc, 200, 1300], exp: 0.86, env: 0.75 },
  sunset: { grad: [0x46588f, 0xd58a78, 0xffc078], disc: 0xffd9a0, sun: [0xffb078, 3.2, 13, 232], hemi: [0xe6c0bc, 0x7a625c, 1.05], fog: [0xe0a184, 160, 1500], exp: 1.0, env: 0.85 },
  autumn: { sky: [3.5, 1.7, 0.004], sun: [0xfff0d0, 2.8, 33, 165], hemi: [0xdde9f7, 0x7a5a34, 0.5], fog: [0xd9dfe0, 160, 1200], exp: 0.86, env: 0.8 },
  fog: { grad: [0xaab6ba, 0xb4bfc2, 0xb4bfc2], sun: [0xe8eef0, 0.45, 60, 150], hemi: [0xdbe4e7, 0x66735f, 1.5], fog: [0xb4bfc2, 8, 170], exp: 0.92, env: 0.95 },
  dusty: { sky: [9, 1.1, 0.009], sun: [0xffe6b8, 2.7, 35, 120], hemi: [0xf0e4cc, 0x8a6c44, 0.55], fog: [0xdfcba6, 110, 950], exp: 0.84, env: 0.8 },
  noon: { sky: [3, 1.5, 0.004], sun: [0xffffff, 2.8, 58, 140], hemi: [0xdcebff, 0x85878c, 0.7], fog: [0xcfdfee, 220, 1500], exp: 0.82, env: 0.8 },
  night: { grad: [0x04060d, 0x0b1022, 0x2a2440], sun: [0x8fa6d8, 0.3, 60, 140], hemi: [0x46558a, 0x1c1a26, 0.6], fog: [0x161a2e, 70, 900], exp: 1.05, env: 0.3, night: true },
};

function gradientDome(top, mid, low) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { a: { value: new THREE.Color(top) }, b: { value: new THREE.Color(mid) }, c: { value: new THREE.Color(low) } },
    vertexShader: 'varying vec3 p; void main(){ p = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: 'uniform vec3 a; uniform vec3 b; uniform vec3 c; varying vec3 p; void main(){ float h = normalize(p).y; vec3 k = mix(c, b, smoothstep(0.0, 0.22, h)); k = mix(k, a, smoothstep(0.15, 0.8, h)); gl_FragColor = vec4(k, 1.0);\n#include <colorspace_fragment>\n}',
  }));
  m.scale.setScalar(9000);
  return m;
}

export function addMood(root, name, renderer) {
  const M = MOODS[name] || MOODS.day;
  const el = THREE.MathUtils.degToRad(90 - M.sun[2]), az = THREE.MathUtils.degToRad(M.sun[3]);
  const sunDir = new THREE.Vector3().setFromSphericalCoords(1, el, az);
  const make = () => {
    if (M.grad) return gradientDome(...M.grad);
    const sky = new Sky();
    sky.scale.setScalar(9000);
    const u = sky.material.uniforms;
    [u.turbidity.value, u.rayleigh.value, u.mieCoefficient.value] = M.sky; u.mieDirectionalG.value = 0.8;
    u.sunPosition.value.copy(sunDir);
    return sky;
  };
  root.add(make());
  if (M.disc) {                                          // 그라데이션 하늘의 해
    const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d'), q = g.createRadialGradient(64, 64, 4, 64, 64, 64); q.addColorStop(0, 'rgba(255,250,230,1)'); q.addColorStop(0.16, 'rgba(255,236,190,0.95)'); q.addColorStop(0.24, 'rgba(255,200,130,0.35)'); q.addColorStop(1, 'rgba(255,170,100,0)'); g.fillStyle = q; g.fillRect(0, 0, 128, 128);
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), fog: false, depthWrite: false, transparent: true, blending: THREE.AdditiveBlending })); s.scale.setScalar(1900); s.position.copy(sunDir).multiplyScalar(7000); root.add(s);
  }
  // 차 도장·유리에 비치는 주변 빛
  let env = null, rt = null;
  if (renderer) {
    const pm = new THREE.PMREMGenerator(renderer), es = new THREE.Scene();
    es.add(make());
    if (M.night) {                                       // 밤: 머리 위로 지나가는 가로등·간판 빛
      for (const [x, y, z, sx, sy, sz, c, k] of [[0, 9, 0, 2, .3, 14, 0xffd9a0, 14], [9, 5, -4, .3, 3, 8, 0xff4fa0, 6], [-9, 4, 5, .3, 3, 9, 0x35c8ff, 6], [7, 7, 9, 6, 2, .3, 0xb07bff, 4]]) {
        const b = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k) })); b.position.set(x, y, z); es.add(b);
      }
      es.add(new THREE.Mesh(new THREE.CircleGeometry(60, 20).rotateX(-Math.PI / 2).translate(0, -2, 0), new THREE.MeshBasicMaterial({ color: 0x15171f })));
    } else es.add(new THREE.Mesh(new THREE.CircleGeometry(400, 20).rotateX(-Math.PI / 2).translate(0, -3, 0), new THREE.MeshBasicMaterial({ color: new THREE.Color(M.hemi[1]).multiplyScalar(0.9) })));
    rt = pm.fromScene(es, 0, 0.1, 10000); env = rt.texture;
    pm.dispose(); es.traverse((o) => { if (o.geometry) { o.geometry.dispose(); o.material.dispose(); } });
  }
  root.add(new THREE.HemisphereLight(M.hemi[0], M.hemi[1], M.hemi[2]));
  const sun = new THREE.DirectionalLight(M.sun[0], M.sun[1]);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const sc = sun.shadow.camera;
  sc.left = -45; sc.right = 45; sc.top = 45; sc.bottom = -45; sc.near = 1; sc.far = 700;
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03;
  root.add(sun, sun.target);
  return { M, sun, sunDir, env, rt, fog: new THREE.Fog(M.fog[0], M.fog[1], M.fog[2]) };
}
