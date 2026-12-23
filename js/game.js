// 게임 본체: 입력 → 물리(초당 1000번) → 화면·소리·HUD
import * as THREE from 'three';
import { Car } from './physics/car.js';
import { collideWalls } from './physics/walls.js';
import { CARS, TIRES, applyTire } from './data/cars.js';
import { buildTrack, CIRCUITS } from './track.js';
import { buildWorld, buildCar, loadCarModel, toV3 } from './scene.js';
import { CarAudio } from './audio.js';
import { PhoneLink } from './net.js';
import { Minimap } from './minimap.js';
import { Recorder } from './recorder.js';
import { SkidMarks, Smoke, GMeter } from './effects.js';

const $ = (id) => document.getElementById(id);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const wrap = (a) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
const lerpAngle = (a, b, t) => a + wrap(b - a) * t;
const approach = (v, t, rate, dt) => { const d = t - v, s = rate * dt; return Math.abs(d) <= s ? t : v + Math.sign(d) * s; };

// ── 설정 (브라우저에 저장)
const DEFAULTS = { mode: 'grip', tires: 'semi', speedSteer: true, counterLevel: 3, comfort: false, rail: 0.25, fov: 70, quality: 'auto', style: 'normal', camera: 'chase', shadows: true };
const settings = (() => {
  try {
    const saved = JSON.parse(localStorage.getItem('pr-settings') || '{}');
    if (!saved.mode && saved.tcs === false) saved.mode = 'drift';             // 예전 설정(TCS 끔) → 드리프트 모드
    if (saved.counterLevel == null && saved.autoCounter === false) saved.counterLevel = 1;
    return { ...DEFAULTS, ...saved };
  } catch (e) { return { ...DEFAULTS }; }
})();
const save = () => { try { localStorage.setItem('pr-settings', JSON.stringify(settings)); } catch (e) {} };

// ── 차·서킷
const CAR_KEY = 'mx5';
const params = CARS[CAR_KEY];
const circuit = CIRCUITS.practice;
const track = buildTrack(circuit);
const car = new Car(params);
let trackIdx = 0;
function resetToTrack(i) {
  const s = track.samples[i];
  car.reset(s.x, s.y, Math.atan2(s.ty, s.tx));
  trackIdx = i;
  camInit = false;
}

// ── 화면
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.85;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
$('app').appendChild(renderer.domElement);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(settings.fov, innerWidth / innerHeight, 0.1, 12000);
const world = buildWorld(scene, track, renderer);
const view = buildCar(params);
scene.add(view.group);
const skids = new SkidMarks(scene);   // 미끄러진 자국
const smoke = new Smoke(scene);       // 타이어 연기
const gmeter = new GMeter($('gmeter'));

// 3D 모델 파일이 있으면 자동으로 불러온다: assets/cars/<차 키>.glb (차량 데이터의 model로 바꿀 수 있음)
const modelUrl = params.model || `assets/cars/${CAR_KEY}.glb`;
fetch(modelUrl, { method: 'HEAD' })
  .then((r) => (r.ok ? loadCarModel(modelUrl, params, view) : null))
  .then((info) => { if (info) console.log('차 모델 불러옴:', modelUrl, '바퀴 부품', info.wheelsFound); })
  .catch((e) => console.warn('차 모델을 불러오지 못했어요:', e));
addEventListener('resize', () => {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
});

let autoScale = 1;
function applyGraphics() {
  const base = Math.min(devicePixelRatio || 1, 2);
  const retro = { retro: 0.25, retroSoft: 0.45 }[settings.style];
  const q = retro ?? ({ high: 1, mid: 0.75, low: 0.5 }[settings.quality] ?? autoScale);
  renderer.setPixelRatio(base * q);
  renderer.domElement.style.imageRendering = retro ? 'pixelated' : 'auto';
  camera.fov = settings.fov;
  camera.updateProjectionMatrix();
  if (renderer.shadowMap.enabled !== settings.shadows) {
    renderer.shadowMap.enabled = settings.shadows;
    scene.traverse((o) => { if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => { m.needsUpdate = true; }); });
  }
  view.fakeShadow.visible = !settings.shadows;
}

// ── 입력: 키보드(부드럽게 변하는 아날로그 값) + 폰
const keys = {};
const kb = { throttle: 0, brake: 0, steer: 0, handbrake: 0 };
// 키보드 페달: 오래 누를수록 세진다(살짝 톡 = 약하게). Shift를 같이 누르면 최대 45%.
function updateKeyboard(dt, speed) {
  const up = keys.ArrowUp || keys.KeyW, down = keys.ArrowDown || keys.KeyS;
  const left = keys.ArrowLeft || keys.KeyA, right = keys.ArrowRight || keys.KeyD;
  const cap = keys.ShiftLeft || keys.ShiftRight ? 0.45 : 1;
  kb.throttle = approach(kb.throttle, up ? cap : 0, up ? 3 : 6, dt);      // 끝까지 약 0.33초
  kb.brake = approach(kb.brake, down ? cap : 0, down ? 4 : 8, dt);        // 끝까지 약 0.25초
  const target = (right ? 1 : 0) - (left ? 1 : 0);
  const reversing = target !== 0 && kb.steer !== 0 && Math.sign(target) !== Math.sign(kb.steer);
  const rateIn = 5 / (1 + speed / 35);                 // 빠를수록 핸들을 천천히 꺾는다(시속 60km에서 끝까지 약 0.3초)
  // 반대로 꺾거나(카운터) 놓을 때는 빠르게: 실제로도 손을 놓으면 핸들이 금방 돌아온다
  kb.steer = approach(kb.steer, target, target === 0 ? 6 : reversing ? Math.max(5, rateIn * 2.5) : rateIn, dt);
  kb.handbrake = keys.Space ? 1 : 0;
}

// 게임패드(엑스박스·플스 패드): 트리거가 아날로그라 페달 세기를 섬세하게 조절할 수 있다
const pad = { active: false, last: -1e9, throttle: 0, brake: 0, steer: 0, handbrake: 0, prevY: false, prevBack: false };
function readGamepad(now) {
  const list = navigator.getGamepads ? navigator.getGamepads() : [];
  let gp = null;
  for (const g of list) if (g && g.connected) { gp = g; break; }
  if (!gp) { pad.active = false; return; }
  const dz = (x, d = 0.08) => (Math.abs(x) < d ? 0 : Math.sign(x) * (Math.abs(x) - d) / (1 - d));
  const sx = dz(gp.axes[0] || 0);
  const val = (i) => (gp.buttons[i] ? gp.buttons[i].value : 0);
  const pressed = (i) => !!(gp.buttons[i] && gp.buttons[i].pressed);
  pad.steer = Math.sign(sx) * Math.pow(Math.abs(sx), 1.4);   // 가운데는 섬세하게
  pad.throttle = val(7);                                     // RT / R2
  pad.brake = val(6);                                        // LT / L2
  pad.handbrake = pressed(0) ? 1 : 0;                        // A / X
  if (Math.abs(pad.steer) > 0.02 || pad.throttle > 0.02 || pad.brake > 0.02 || pad.handbrake) pad.last = now;
  pad.active = now - pad.last < 3000;
  if (pressed(3) && !pad.prevY) toggleCamera();              // Y / △
  if (pressed(8) && !pad.prevBack) resetToTrack(track.nearest(car.x, car.y, trackIdx)); // View / Share
  pad.prevY = pressed(3); pad.prevBack = pressed(8);
}

const audio = new CarAudio();
function startAudio() { audio.start(); $('start').hidden = true; }

const phone = new PhoneLink({
  onStatus: (text, cls) => {
    $('phoneStatus').textContent = text;
    $('phoneStatus').className = cls;
    $('phoneCode').textContent = phone.code || '····';
    $('phoneUrl').textContent = phone.url || '';
    $('qr').innerHTML = phone.qrImgTag();
  },
  onCamera: () => toggleCamera(),
  onReset: () => resetToTrack(track.nearest(car.x, car.y, trackIdx)),
  onMark: () => saveRecord(),
  onLap: () => restartLap(),
  onMode: () => toggleMode(),
});

function toggleCamera() {
  settings.camera = settings.camera === 'chase' ? 'cockpit' : 'chase';
  save();
}
function togglePanel(id) {
  for (const p of ['phonePanel', 'settings']) $(p).hidden = p === id ? !$(p).hidden : true;
}

addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
  keys[e.code] = true;
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  if (e.repeat) return;
  if (e.code === 'KeyC') toggleCamera();
  if (e.code === 'KeyR') resetToTrack(track.nearest(car.x, car.y, trackIdx));
  if (e.code === 'KeyF') saveRecord();
  if (e.code === 'KeyL') restartLap();
  if (e.code === 'KeyM') toggleMode();
  if (e.code === 'KeyP') togglePanel('phonePanel');
  if (e.code === 'Escape') togglePanel('settings');
  startAudio();
});
addEventListener('keyup', (e) => { keys[e.code] = false; });
addEventListener('blur', () => { for (const k in keys) keys[k] = false; });
$('start').addEventListener('click', startAudio);
$('btnPhone').addEventListener('click', () => togglePanel('phonePanel'));
$('btnSettings').addEventListener('click', () => togglePanel('settings'));
$('btnCam').addEventListener('click', toggleCamera);
$('btnLap').addEventListener('click', (e) => { restartLap(); e.currentTarget.blur(); });
document.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => togglePanel(null)));

// 설정 창 연결
function bindSettings() {
  for (const k of ['speedSteer', 'comfort', 'shadows']) {
    const el = $('set-' + k);
    el.checked = settings[k];
    el.addEventListener('change', () => {
      settings[k] = el.checked;
      if (k === 'comfort' && el.checked) { settings.rail = Math.max(settings.rail, 0.8); $('set-rail').value = settings.rail; }
      save(); applyGraphics();
    });
  }
  for (const k of ['rail', 'fov']) {
    const el = $('set-' + k);
    el.value = settings[k];
    el.addEventListener('input', () => { settings[k] = Number(el.value); save(); applyGraphics(); });
  }
  for (const k of ['quality', 'style', 'tires', 'mode']) {
    const el = $('set-' + k);
    el.value = settings[k];
    el.addEventListener('change', () => { settings[k] = el.value; save(); applyGraphics(); applyTires(); showInfo(); });
  }
}
// 핸들 복원력 5단계
const COUNTER_GAIN = [0, 0.5, 1, 1.5, 2];
const COUNTER_NAME = ['1단계 · 없음', '2단계 · 약하게', '3단계 · 기본', '4단계 · 강하게', '5단계 · 가장 강하게'];
{
  const el = $('set-counterLevel');
  el.value = settings.counterLevel;
  el.addEventListener('input', () => { settings.counterLevel = Number(el.value); save(); showInfo(); });
}
// 고른 타이어·단계 설명
const TIRE_INFO = {
  semi: '서킷 주행용 반(半)슬릭. 그립 1.35배(추정). 시속 100→0 약 28m, 시속 45 코너 1.14G로 제동·코너가 가장 좋아요. 미끄러뜨리기가 가장 어려워요.',
  sport: '고성능 도로용(여름용 스포츠 타이어). 그립 1.15배(추정). 시속 100→0 약 33m, 코너 1.01G. 중간이에요.',
  street: '실제 MX-5 순정 타이어 그대로. 시속 100→0 약 37m, 코너 0.89G. 옆면이 물러서 한계를 넘어도 완만하게 미끄러지고, 드리프트 각도가 가장 커요. 실제 차 감각에 가장 가까워요.',
};
function showInfo() {
  $('tireInfo').textContent = TIRE_INFO[settings.tires] || '';
  $('counterLevelVal').textContent = COUNTER_NAME[settings.counterLevel - 1];
  $('modeName').textContent = settings.mode === 'drift' ? '드리프트 모드' : '그립 모드';
}
showInfo();
function toggleMode() {
  settings.mode = settings.mode === 'drift' ? 'grip' : 'drift';
  $('set-mode').value = settings.mode;
  save(); showInfo();
  $('note').textContent = settings.mode === 'drift' ? '드리프트 모드: 사이드를 툭 치면 드리프트가 걸려요 · 스핀 방지 · 추진' : '그립 모드: TCS·ESC 켬 · 살짝 미끄러져도 스핀 전에 잡아줌';
  noteTimer = 2;
}
// 랩 다시 시작: 출발선 10m 뒤로 옮기고 지금 랩은 버린다(최고 기록은 그대로)
function restartLap() {
  resetToTrack(track.N - 5);
  lap.timing = false; lap.halfway = false;
}

// 타이어 종류: 마찰계수에 그립 배율을 곱한다(달리는 중 바꿔도 바로 적용)
const baseCar = { ...params, tire: { ...params.tire } };   // 순정 상태 보관
function applyTires() { applyTire(baseCar, settings.tires, params); }
applyTires();
bindSettings();
applyGraphics();

// ── 랩 타임
const lap = { timing: false, start: 0, halfway: false, last: null, best: null };
const bestKey = `pr-best-${CAR_KEY}-practice-v${circuit.version || 1}`;
try { const b = Number(localStorage.getItem(bestKey)); if (b > 0) lap.best = b; } catch (e) {}
const fmt = (t) => (t == null ? '-:--.---' : `${Math.floor(t / 60)}:${(t % 60).toFixed(3).padStart(6, '0')}`);
function updateLap(prevIdx, idx, now) {
  const N = track.N;
  if (idx > N * 0.45 && idx < N * 0.55) lap.halfway = true;
  if (prevIdx > N * 0.9 && idx < N * 0.1) {
    if (lap.timing && lap.halfway) {
      const t = now - lap.start;
      lap.last = t;
      if (lap.best == null || t < lap.best) { lap.best = t; try { localStorage.setItem(bestKey, String(t)); } catch (e) {} }
    }
    lap.timing = true; lap.start = now; lap.halfway = false;
  }
}

// ── 카메라
let camYaw = 0, camInit = false, fovKick = 0, shake = 0;
const camPos = new THREE.Vector3();
function updateCamera(dt) {
  const cockpit = settings.camera === 'cockpit';
  view.cockpit.visible = cockpit;
  view.exterior.visible = !cockpit;
  if (cockpit) {
    const eye = view.eye.clone();
    if (!settings.comfort) {                  // G포스로 머리가 쏠리는 느낌
      eye.z += clamp(car.ayF * 0.011, -0.13, 0.13);
      eye.x += clamp(-car.axF * 0.006, -0.08, 0.08);
    }
    camera.position.copy(view.body.localToWorld(eye));
    const ahead = view.eye.clone().add(new THREE.Vector3(12, -0.9, 0));
    camera.up.set(0, 1, 0);
    camera.lookAt(view.body.localToWorld(ahead));
    if (!settings.comfort) camera.rotateZ(-view.body.rotation.x * 0.6);
    camInit = false;
    if (camera.fov !== settings.fov) { camera.fov = settings.fov; camera.updateProjectionMatrix(); }
    return;
  }
  // 3인칭: 차 머리와 진행 방향을 섞고, '레일' 비율만큼 도로 방향을 따라간다
  const velYaw = car.speed > 3 ? Math.atan2(car.vy, car.vx) : car.psi;
  let target = lerpAngle(car.psi, velYaw, 0.55);
  const s = track.samples[trackIdx];
  const railYaw = Math.atan2(s.ty, s.tx);
  const onTrack = Math.abs(track.lateral(trackIdx, car.x, car.y)) < track.half + 15;
  if (onTrack && Math.abs(wrap(railYaw - car.psi)) < 1.6) target = lerpAngle(target, railYaw, settings.rail);
  if (!camInit) { camYaw = target; }
  camYaw = lerpAngle(camYaw, target, 1 - Math.exp(-dt * (settings.comfort ? 2.2 : 4)));
  const fx = Math.cos(camYaw), fy = Math.sin(camYaw);
  const want = toV3(car.x - fx * 6.4, car.y - fy * 6.4, 2.3);
  if (!camInit) { camPos.copy(want); camInit = true; }
  camPos.lerp(want, 1 - Math.exp(-dt * (settings.comfort ? 14 : 9)));
  camera.position.copy(camPos);
  camera.up.set(0, 1, 0);
  camera.lookAt(toV3(car.x + fx * 3, car.y + fy * 3, 1.0));
  // 속도감: 빠를수록, 세게 가속할수록 시야가 살짝 넓어진다(멀미 방지 모드에선 끔)
  const kick = settings.comfort ? 0 : Math.min(9, Math.abs(car.forward) * 0.15) + clamp(car.axF * 0.6, 0, 3);
  fovKick += (kick - fovKick) * (1 - Math.exp(-dt * 3));
  const fovNow = settings.fov + fovKick;
  if (Math.abs(camera.fov - fovNow) > 0.05) { camera.fov = fovNow; camera.updateProjectionMatrix(); }
  if (shake > 0.002) {                      // 벽에 부딪힌 충격(멀미 방지 모드에선 아주 약하게)
    const a = shake * (settings.comfort ? 0.2 : 1);
    camera.position.x += (Math.random() - 0.5) * a;
    camera.position.y += (Math.random() - 0.5) * a;
    shake *= Math.exp(-dt * 9);
  }
  if (!settings.comfort && offroad > 0) {   // 잔디 위 흔들림
    const a = offroad * Math.min(1, car.speed / 20) * 0.04;
    camera.position.y += (Math.random() - 0.5) * a;
  }
}

// ── HUD
const tireEls = [0, 1, 2, 3].map((i) => $('t' + i));
function tireColor(rho) { return rho < 0.85 ? '#3ecf6e' : rho < 1.05 ? '#f2c94c' : '#ff5c6c'; }

// ── 메인 루프
const STEP = 1 / 1000;
let acc = 0, last = performance.now(), offroad = 0;
let fpsTime = 0, fpsFrames = 0, hudTimer = 0;
const minimap = new Minimap($('minimap'), track);
const recorder = new Recorder();
let noteTimer = 0;
function saveRecord() {
  const name = recorder.save(`설정 타이어=${settings.tires}`);
  $('note').textContent = `최근 15초 기록 저장됨 · ${name}`;
  noteTimer = 3;
}
const carColor = '#ffd23f';   // 미니맵의 내 차: 잘 보이게 노란색
resetToTrack(track.N - 5);   // 출발선 10m 앞, 메인 직선 위

function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;

  updateKeyboard(dt, car.speed);
  readGamepad(now);
  const usePhone = phone.active;
  const usePad = !usePhone && pad.active;
  const inp = usePhone
    ? { throttle: phone.state.t, brake: phone.state.b, steer: phone.state.s, handbrake: phone.state.h }
    : usePad ? pad : kb;
  const drift = settings.mode === 'drift';
  const assists = {
    abs: true,                                  // ABS는 항상
    absRear: 0.6, cbc: 0.8,                     // 16차: 코너에서 브레이크 밟을 때 뒤가 빠지지 않게(뒤 ABS 덜 잡기 + 코너 제동 제어)
    tcs: !drift, esc: !drift,                   // 그립 모드 = TCS + ESC(자세 제어)
    inwardGuard: true,                          // 크게 미끄러질 때 코너 안쪽 입력 완화(두 모드 공통, 키보드 스핀 방지)
    driftAssist: drift, driftPush: drift ? 4 : 0, // 드리프트 모드 = 스핀 방지 + 추진(최대 0.4G)
    driftHold: drift ? 1.0 : 0,                 // 17차: 드리프트 중 코너 쪽 핸들을 잡고 있으면 시작 속도+약 4km/h 이상 안 빨라짐(원이 안 커짐)
    driftStart: drift, escPreLatch: true,       // 시작 잠금: 사이드(또는 악셀 뗐다 밟기)로 걸기 전엔 TCS·ESC가 켜진 것처럼 안 돎
    // 드리프트 모드 = 드리프트 세팅도 같이: 뒤 타이어 공기압↑(뒤 그립 4%↓), LSD 조금 더 잠금, 핸들 최대 45°
    rearGrip: drift ? 0.96 : 1, lsdLock: drift ? 1.5 : 1, maxSteer: drift ? 0.79 : undefined,
    speedSteer: settings.speedSteer,
    autoCounter: settings.counterLevel > 1, counterGain: COUNTER_GAIN[settings.counterLevel - 1],
  };

  trackIdx = track.nearest(car.x, car.y, trackIdx);
  const surf = (i, x, y) => track.surfaceAt(trackIdx, x, y);
  acc += dt;
  let n = 0;
  const prevIdx = trackIdx;
  let impact = 0;
  while (acc >= STEP && n < 120) {
    car.step(STEP, inp, assists, surf);
    impact = Math.max(impact, collideWalls(car, track, trackIdx));   // 방호벽에 부딪히면 튕겨냄
    acc -= STEP; n++;
  }
  if (impact > 0.6) { audio.hit(impact); shake = Math.max(shake, Math.min(0.35, impact * 0.04)); }
  trackIdx = track.nearest(car.x, car.y, trackIdx);
  updateLap(prevIdx, trackIdx, now / 1000);

  // 차 모델
  view.group.position.copy(toV3(car.x, car.y, 0));
  view.group.rotation.y = car.psi;
  view.body.rotation.x = clamp(car.ayF * 0.0055, -0.07, 0.07);   // 코너에서 바깥으로 기우는 롤
  view.body.rotation.z = clamp(car.axF * 0.004, -0.05, 0.05);    // 제동하면 앞이 숙여지는 피치
  car.wheels.forEach((w, i) => {
    if (w.front) view.wheels[i].pivot.rotation.y = car.delta;
    view.wheels[i].spin.rotation.z = -w.angle;
  });
  view.steering.rotation.z = inp.steer * 2.2;

  offroad = car.wheels.filter((w) => w.surface === 'grass' || w.surface === 'gravel').length / 4;
  world.follow(view.group.position);
  updateCamera(dt);

  // 소리
  const maxRho = Math.max(...car.wheels.map((w) => (w.fz > 50 ? w.rho : 0)));
  audio.update(car.rpm, car.dir > 0 ? inp.throttle : inp.brake, maxRho, car.speed, offroad);

  // HUD
  minimap.draw([{ x: car.x, y: car.y, psi: car.psi, color: carColor, me: true }]);
  recorder.push(dt, car, inp, usePhone ? 'phone' : usePad ? 'pad' : 'keyboard', assists, trackIdx);
  // 미끄러짐 표시: 그립 한계(rho 1)를 넘은 만큼 자국, 많이 넘으면 연기
  {
    const cs = Math.cos(car.psi), sn = Math.sin(car.psi);
    car.wheels.forEach((w, k) => {
      const wx = car.x + w.x * cs - w.y * sn, wy = car.y + w.x * sn + w.y * cs;
      const onRoad = w.surface === 'asphalt' || w.surface === 'kerb';
      const rub = Math.max(car.speed, Math.abs(w.omega) * params.wheelRadius);     // 접지면이 끌리는 빠르기 대신
      const over = w.fz > 50 && rub > 2 ? Math.max(0, w.rho - 1.05) : 0;
      skids.add(k, wx, wy, cs, sn, onRoad ? Math.min(1, over / 0.8) : 0, params.tireWidth || 0.2);
      smoke.emit(k, wx, wy, onRoad ? Math.min(1, Math.max(0, w.rho - 1.4) / 1.5) * Math.min(1, rub / 8) : 0, dt, car.vx, car.vy);
    });
    smoke.update(dt);
    const peak = gmeter.draw(-car.ayF / 9.81, car.axF / 9.81, params.tire.mu * 0.87, dt);
    $('gPeak').textContent = `최대 ${peak.toFixed(2)}G`;
  }
  if (noteTimer > 0) { noteTimer -= dt; if (noteTimer <= 0) $('note').textContent = ''; }
  hudTimer += dt;
  $('speed').textContent = Math.round(Math.abs(car.forward) * 3.6);
  $('gear').textContent = car.dir < 0 ? 'R' : car.gear;
  $('rpmFill').style.width = `${clamp(car.rpm / params.redline, 0, 1) * 100}%`;
  $('rpmFill').style.background = car.rpm > params.redline - 600 ? '#ff5c6c' : '#4cc9f0';
  car.wheels.forEach((w, i) => { tireEls[i].style.background = w.fz > 50 ? tireColor(w.rho) : '#555'; });
  $('thrFill').style.width = `${inp.throttle * 100}%`;
  $('brkFill').style.width = `${inp.brake * 100}%`;
  if (hudTimer > 0.05) {
    hudTimer = 0;
    $('lapNow').textContent = lap.timing ? fmt(now / 1000 - lap.start) : '출발선을 지나면 시작';
    $('lapLast').textContent = fmt(lap.last);
    $('lapBest').textContent = fmt(lap.best);
    $('inputSrc').textContent = usePhone ? `폰 조작 · 지연 ${phone.rtt == null ? '-' : Math.round(phone.rtt)}ms` : usePad ? '게임패드 조작' : '키보드 조작';
    $('assistTcs').hidden = drift;
    $('assistEsc').hidden = drift;
    $('assistEsc').classList.toggle('active', car.escActive);
    $('assistAbs').classList.toggle('active', car.absActive);   // 지금 개입 중이면 노랗게
    $('assistTcs').classList.toggle('active', car.tcsActive);
    $('assistDrift').hidden = !drift;                                  // 드리프트 모드면 TCS 대신 표시
    $('assistDrift').classList.toggle('active', car.driftActive);
    $('assistDrift').textContent = car.driftLatched ? 'DRIFT' : 'DRIFT 잠금';
    $('drift').hidden = !car.drifting;
    const far = Math.abs(track.lateral(trackIdx, car.x, car.y)) > track.half + 40;
    $('msg').textContent = far ? 'R 키를 누르면 트랙으로 돌아가요' : '';
  }

  // 자동 해상도: 60프레임 아래로 떨어지면 낮추고, 여유가 생기면 다시 올린다
  fpsTime += dt; fpsFrames++;
  if (fpsTime > 2) {
    const fps = fpsFrames / fpsTime;
    if (settings.quality === 'auto' && settings.style === 'normal') {
      const before = autoScale;
      if (fps < 52) autoScale = Math.max(0.5, autoScale - 0.1);
      else if (fps > 58) autoScale = Math.min(1, autoScale + 0.05);
      if (autoScale !== before) applyGraphics();
    }
    $('fps').textContent = `${Math.round(fps)} fps`;
    fpsTime = 0; fpsFrames = 0;
  }

  renderer.render(scene, camera);
}
requestAnimationFrame(frame);

// 개발·테스트용
window.__game = { car, settings, keys, track, skids };
