// 게임 본체: 맵·차 고르기 → 입력 → 물리(초당 1000번) → 화면·소리·HUD
import * as THREE from 'three';
import { Car } from './physics/car.js';
import { collideWalls } from './physics/walls.js';
import { CARS, applyTire } from './data/cars.js';
import { MAPS } from './data/maps.js';
import { buildTrack } from './track.js';
import { buildWorld, toV3, preload } from './scene.js';
import { buildCar, loadCarModel } from './carmodel.js';
import { makeAssists } from './assists.js';
import { keyboardStep } from './keyboard.js';
import { CarAudio } from './audio.js';
import { PhoneLink } from './net.js';
import { Minimap } from './minimap.js';
import { Recorder } from './recorder.js';
import { SkidMarks, Smoke, Sparks, GMeter, RaceLine } from './effects.js';
import { Turns } from './turns.js';
import { Navi } from './navi.js';
import { Bot, racingLine, envelope } from './bot.js';
import { Garage } from './garage.js';
import { Traffic } from './traffic.js';
import { Pace, gpuInfo } from './pace.js';
import { Feet } from './controls.js';
import { Post } from './post.js';
import { loadGeo } from './data/geo.js';

const $ = (id) => document.getElementById(id);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const wrap = (a) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
const lerpAngle = (a, b, t) => a + wrap(b - a) * t;
const approach = (v, t, rate, dt) => { const d = t - v, s = rate * dt; return Math.abs(d) <= s ? t : v + Math.sign(d) * s; };

// ── 설정 (브라우저에 저장)
const DEFAULTS = { v: 25, mode: 'grip', speedSteer: true, counterLevel: 3, comfort: false, rail: 0.25, fov: 70, fovAuto: true, fovIn: 60, quality: 'auto', style: 'normal', camera: 'chase', shadows: true, mirrors: true, mirrorWin: true, feet: true, cleanHud: true, navi: true, naviAlpha: 0.65, naviScale: 0.85, mapScale: 1.2, showG: true, showTires: true, line: 'corner', map: 'practice', car: 'mx5', modeBy: null, wx: 'real', time: 'real', bloom: true };
const TIRE = 'semi';      // 타이어는 차마다 고정(25차): 드리프트와 그립을 맞춰 온 세미슬릭. 포뮬러는 전용 슬릭(cars.js의 tireFixed)
const settings = (() => {
  try {
    const saved = JSON.parse(localStorage.getItem('pr-settings') || '{}');
    if (!saved.mode && saved.tcs === false) saved.mode = 'drift';             // 예전 설정(TCS 끔) → 드리프트 모드
    // 25차: 조향 보정과 복원력은 시험해서 고른 값으로 한 번 되돌리고, 없앤 설정(타이어·성능)은 지운다
    if (!(saved.v >= 25)) { for (const k of ['speedSteer', 'counterLevel', 'tires', 'even', 'autoCounter', 'tcs']) delete saved[k]; saved.v = 25; }
    const s = { ...DEFAULTS, ...saved };
    if (!MAPS[s.map]) s.map = DEFAULTS.map;
    if (!CARS[s.car]) s.car = DEFAULTS.car;
    // 주행 모드는 차종마다 따로 기억한다(21차). 서킷형은 날개와 타이어로 붙어 달리는 차라서 처음엔 그립 모드
    if (!s.modeBy) s.modeBy = { mountain: s.mode, city: s.mode, circuit: 'grip' };
    s.mode = s.modeBy[CARS[s.car].cls] ?? s.mode;
    return s;
  } catch (e) { return { ...DEFAULTS, modeBy: { mountain: 'grip', city: 'grip', circuit: 'grip' } }; }
})();
const save = () => { try { localStorage.setItem('pr-settings', JSON.stringify(settings)); } catch (e) {} };

// ── 화면
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
$('app').appendChild(renderer.domElement);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(settings.fov, innerWidth / innerHeight, 0.1, 20000);
const smoke = new Smoke(scene);       // 타이어 연기·흙먼지
const skids = new SkidMarks(scene);   // 미끄러진 자국
const sparks = new Sparks(scene);     // 벽에 부딪힐 때 불꽃
const gmeter = new GMeter($('gmeter'));
const post = new Post(renderer);      // 밤 불빛 번짐
addEventListener('resize', () => {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  applyGraphics(); if (track && mapLeft) hudSize();
});

// ── 지금 고른 맵과 차. 맵·차를 바꿔도 페이지를 새로 열지 않아서 폰 연결이 끊기지 않는다
let track = null, world = null, minimap = null, navi = null, turns = null, loadedMap = null, traffic = null;
let baseCar = null, params = null, car = null, view = null, loadedCar = null;
let bot = null, botKey = '', raceLine = null, autopilot = false, headlight = null;
let trackIdx = 0, goodIdx = 0, playing = false, paused = false, gScale = 2;

const isFormula = () => CARS[settings.car].cls === 'formula';
const driftMode = () => settings.mode === 'drift' && !isFormula();       // 포뮬러는 그립 모드만
const assistsNow = (drift) => makeAssists(drift, params, { speedSteer: settings.speedSteer, counterLevel: settings.counterLevel, tires: TIRE });

function resetToTrack(i) {
  const s = track.samples[i];
  car.reset(s.x, s.y, Math.atan2(s.ty, s.tx));
  car.z = s.z;
  trackIdx = i; camInit = false; up.set(0, 1, 0); bounce.y = bounce.v = 0;
}

// 맵 불러오기(실제 맵은 좌표 파일을 받아 오므로 기다려야 한다). 날씨·시간을 바꿔도 다시 만든다
const mapKey = () => `${settings.map}|${settings.wx}|${settings.time}`;
async function loadMap(key) {
  const want = mapKey();
  if (loadedMap === want) return;
  const def = { ...MAPS[key] }, geo = await loadGeo(def);
  loadedMap = null;
  if (traffic) { traffic.dispose(); traffic = null; }
  if (world) { world.dispose(); world = null; }
  if (raceLine) { raceLine.dispose(); raceLine = null; }
  track = buildTrack(def, geo);
  world = await buildWorld(scene, track, renderer, { wx: settings.wx === 'real' ? undefined : settings.wx, time: settings.time === 'real' ? undefined : settings.time });
  if (def.traffic) { traffic = new Traffic(world.root, track, { night: world.night }); }
  navi = new Navi($('navi'), track);
  turns = new Turns(track); hudSize();
  skids.clear(); loadedMap = want; botKey = '';
}

// 내비·전체 맵 크기(설정에서 조절). 가운데 안내 글자는 내비 바로 아래로 따라 내려온다
// 차 안 시점에서 룸미러가 오른쪽 위에 있는 차(왼쪽 핸들)는 전체 맵을 왼쪽 기록판 아래로 옮긴다: 거울을 가리지 않게
let mapLeft = false;
function hudSize() {
  if (navi) navi.resize(settings.naviScale); const k = mapLeft ? Math.min(settings.mapScale, Math.max(0.6, (innerHeight * 0.44 - 152) / 190)) : settings.mapScale;
  if (track) minimap = new Minimap($('minimap'), track, 220 * k, 190 * k); document.body.classList.toggle('mapLeft', mapLeft);
  $('hud').style.setProperty('--navi-b', `${settings.navi ? 60 + 176 * settings.naviScale : 56}px`);
}

// 차 불러오기(모양). 성능은 applySetup이 따로 넣는다
function loadCar(key) {
  if (loadedCar === key) return;
  if (view) { view.dispose(); view.group.removeFromParent(); view.group.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material && o.material.dispose) o.material.dispose(); }); }
  view = buildCar(CARS[key], key);
  loadedCar = key; headlight = null; tellPhone();
  view.ready.then((v) => { if (v === view) applyGraphics(); });
  const v = view, url = CARS[key].model || `assets/cars/${key}.glb`;     // 3D 모델 파일이 있으면 그걸로 바꾼다
  fetch(url, { method: 'HEAD' })
    .then((r) => (r.ok ? loadCarModel(url, CARS[key], v) : null))
    .then((info) => { if (info) console.log('차 모델 불러옴:', url, '바퀴 부품', info.wheelsFound); })
    .catch((e) => console.warn('차 모델을 불러오지 못했어요:', e));
}

// 타이어를 차 데이터에 적용
function applySetup() {
  baseCar = { ...CARS[settings.car], tire: { ...CARS[settings.car].tire } };
  params = applyTire(baseCar, TIRE);
  if (params === baseCar) params = { ...baseCar, tire: { ...baseCar.tire } };
  if (car) { const o = car; car = new Car(params); Object.assign(car, { x: o.x, y: o.y, psi: o.psi, vx: o.vx, vy: o.vy, r: o.r, z: o.z, gear: Math.min(o.gear, params.gears.length) }); car.wheels.forEach((w) => { w.omega = o.forward / params.wheelRadius; }); } else car = new Car(params);
  const top = params.tire.mu * 0.87 * (1 + 0.6 * (params.ClA || 0) * 3600 / (car.mass * 9.81)) + (params.turn || 0) / 9.81;       // 시속 216km에서의 한계 + 회전 보조 → G 미터 눈금
  gScale = [2, 3, 4, 6, 8].find((g) => g >= top) || 8;
  botKey = '';
  audio.setCar(params.sound);
}

const pace = new Pace(settings.autoLv ?? 1), gpu = gpuInfo(renderer.getContext());
function applyGraphics() {
  // 고해상도 노트북 화면(2880×1800)을 점 하나하나 다 그리면 그래픽이 두 배 넘게 일한다. '높음'이 아니면 260만 점까지만 그린다
  const base = Math.min(devicePixelRatio || 1, 2, settings.quality === 'high' ? 2 : Math.max(0.75, Math.sqrt(2.6e6 / (innerWidth * innerHeight))));
  const retro = { retro: 0.25, retroSoft: 0.45 }[settings.style];
  const q = retro ?? ({ high: 1, mid: 0.75, low: 0.5 }[settings.quality] ?? pace.scale);
  renderer.setPixelRatio(base * q);
  renderer.domElement.style.imageRendering = retro ? 'pixelated' : 'auto';
  camera.fov = settings.fov;
  camera.updateProjectionMatrix();
  if (renderer.shadowMap.enabled !== settings.shadows) {
    renderer.shadowMap.enabled = settings.shadows;
    for (const s of [scene, garage && garage.scene]) if (s) s.traverse((o) => { if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => { m.needsUpdate = true; }); });
  }
  if (view) { view.fakeShadow.visible = !settings.shadows; view.mirrors.setOn(settings.mirrors, settings.mirrorWin); }
  if (world) { world.detail({ high: 1, mid: 0.7, low: 0.35 }[settings.quality] ?? pace.detail); const n = { low: 1024, high: 3072 }[settings.quality] || 2048, sh = world.sun.shadow; if (sh.mapSize.x !== n) { sh.mapSize.set(n, n); if (sh.map) { sh.map.dispose(); sh.map = null; } } }
  post.on = settings.bloom && !retro && !!world && world.night; post.resize();
}

// ── 입력: 키보드(부드럽게 변하는 아날로그 값) + 폰
const keys = {};
const kb = { throttle: 0, brake: 0, steer: 0, handbrake: 0 };
// 키보드: 핸들은 평소 최대치의 절반, Shift를 같이 누르면 최대치(자세한 값은 keyboard.js)
function updateKeyboard(dt, speed) {
  keyboardStep(kb, {
    up: keys.ArrowUp || keys.KeyW, down: keys.ArrowDown || keys.KeyS, left: keys.ArrowLeft || keys.KeyA, right: keys.ArrowRight || keys.KeyD,
    space: keys.Space, shift: keys.ShiftLeft || keys.ShiftRight,
  }, dt, speed, !!car && car.driftLatched && driftMode());
}
// 폰·패드 핸들: 최대 각도가 커진 만큼(21차) 가운데 근처는 예전처럼 섬세하게, 많이 기울일수록 크게 꺾이도록 휜 곡선
const curve = (x, k) => Math.sign(x) * Math.pow(Math.abs(x), k);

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
  pad.steer = curve(sx, 1.8);
  pad.throttle = val(7);                                     // RT / R2
  pad.brake = val(6);                                        // LT / L2
  pad.handbrake = pressed(0) ? 1 : 0;                        // A / X
  if (Math.abs(pad.steer) > 0.02 || pad.throttle > 0.02 || pad.brake > 0.02 || pad.handbrake) pad.last = now;
  pad.active = now - pad.last < 3000;
  if (playing) {
    if (pressed(3) && !pad.prevY) toggleCamera();              // Y / △
    if (pressed(8) && !pad.prevBack) recover();                // View / Share
  }
  pad.prevY = pressed(3); pad.prevBack = pressed(8);
}

const audio = new CarAudio();
// 밤에 벽을 바로 앞에 두면 화면이 하얗게 타 버려서, 가까울수록 전조등을 약하게(사람 눈이 밝은 빛에 적응하는 걸 흉내)
const HEAD = 420;                                  // 전조등 세기. 거리에 따라 천천히 약해지게(1.0제곱) 해서, 코앞 길은 덜 타고 먼 길은 더 잘 보인다
function dimForWall(dt) {
  const c = Math.cos(car.psi), s = Math.sin(car.psi); let d = 12;
  for (let r = params.length / 2; r < 12 + params.length / 2; r += 1.2) { const x = car.x + c * r, y = car.y + s * r, i = track.nearest(x, y, trackIdx), l = track.lateral(i, x, y); if (l > track.wallL[i] || -l > track.wallR[i]) { d = r - params.length / 2; break; } }
  const k = Math.max(0.05, Math.min(1, ((d + 0.8) / 12) ** 1.0)); headlight.intensity += (HEAD * k - headlight.intensity) * Math.min(1, dt * 9);
}
const recover = () => { if (playing) resetToTrack(track.nearest(car.x, car.y, trackIdx)); };
let phone = { active: false, state: { s: 0, t: 0, b: 0, h: 0 }, rtt: null };   // 연결 라이브러리를 못 불러와도 게임은 돌아가게
phone = new PhoneLink({
  onStatus: (text, cls) => {
    $('phoneStatus').textContent = text;
    $('phoneStatus').className = cls;
    $('phoneCode').textContent = phone.code || '····';
    $('phoneUrl').textContent = phone.url || '';
    $('qr').innerHTML = phone.qrImgTag ? phone.qrImgTag() : '';
    for (const id of ['btnPhone', 'gPhone']) $(id).textContent = cls === 'ok' ? '폰 연결됨 (P)' : '폰 연결 (P)';
  },
  onReset: recover,
  onLap: () => restartLap(),
  onMode: () => toggleMode(),
  onWink: (on) => wink('l', on),
  onOpen: () => tellPhone(),
});

// 팝업 헤드라이트가 달린 차(AE86): Q 왼쪽, E 오른쪽. 누르고 있는 동안만 반대로 움직인다(윙크)
function wink(side, on) { if (view && view.popup) view.popup.hold(side, on); }
const tellPhone = () => phone.send && phone.send({ type: 'car', wink: !!(view && view.popup) });      // 폰의 윙크 버튼은 그런 차일 때만 보인다

function toggleCamera() {
  settings.camera = settings.camera === 'chase' ? 'cockpit' : 'chase';
  save();
}
function togglePanel(id) {
  for (const p of ['phonePanel', 'settings', 'helpPanel']) $(p).hidden = p === id ? !$(p).hidden : true;
}

addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
  keys[e.code] = true;
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  if (e.repeat) return;
  if (e.code === 'KeyP') togglePanel('phonePanel');
  if (e.code === 'Escape') togglePanel('settings');
  if (e.code === 'KeyQ' || e.code === 'KeyE') wink(e.code === 'KeyQ' ? 'l' : 'r', true);
  if (!playing) { if (e.code === 'Enter' && $('phonePanel').hidden && $('settings').hidden && $('helpPanel').hidden) { e.preventDefault(); start(); } return; }
  if (e.code === 'KeyC') toggleCamera();
  if (e.code === 'KeyR') recover();
  if (e.code === 'KeyF') saveRecord();
  if (e.code === 'KeyL') restartLap();
  if (e.code === 'KeyM') toggleMode();
  if (e.code === 'KeyG') openGarage();
  if (e.code === 'KeyB') toggleBot();
  if (e.code === 'KeyH') { helpTime = $('help').classList.contains('gone') ? 60 : 0; $('help').classList.toggle('gone', helpTime === 0); }
});
addEventListener('keyup', (e) => { keys[e.code] = false; if (e.code === 'KeyQ' || e.code === 'KeyE') wink(e.code === 'KeyQ' ? 'l' : 'r', false); });
addEventListener('blur', () => { for (const k in keys) keys[k] = false; wink('both', false); });
for (const id of ['btnPhone', 'gPhone']) $(id).addEventListener('click', () => togglePanel('phonePanel'));
for (const id of ['btnSettings', 'gSettings']) $(id).addEventListener('click', () => togglePanel('settings'));
$('gHelp').addEventListener('click', () => togglePanel('helpPanel'));
$('btnCam').addEventListener('click', (e) => { toggleCamera(); e.currentTarget.blur(); });
$('btnLap').addEventListener('click', (e) => { restartLap(); e.currentTarget.blur(); });
$('btnGarage').addEventListener('click', (e) => { openGarage(); e.currentTarget.blur(); });
$('resAgain').addEventListener('click', (e) => { restartLap(); e.currentTarget.blur(); });
$('resGarage').addEventListener('click', () => openGarage());
document.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => togglePanel(null)));

// ── 설정 창·차고의 선택 상자 연결(같은 설정이 두 군데 있으면 서로 맞춘다)
const syncers = [];
const sync = () => syncers.forEach((f) => f());
function onSetting(k) {
  if (k === 'mode') settings.modeBy[CARS[settings.car].cls] = settings.mode;
  save(); applyGraphics();
  if (['navi', 'naviScale', 'mapScale'].includes(k)) hudSize();
  if (k === 'fovAuto' && !settings.fovAuto) settings.fovIn = Math.round(view.mirrors.bestFov(camera.aspect));
  if (k === 'line' && settings.line === 'off' && raceLine) raceLine.mesh.visible = false;
  sync(); showInfo();
}
function bindSettings() {
  for (const k of ['speedSteer', 'comfort', 'shadows', 'navi', 'bloom', 'mirrors', 'mirrorWin', 'feet', 'cleanHud', 'showG', 'showTires', 'fovAuto']) {
    const el = $('set-' + k);
    syncers.push(() => { el.checked = settings[k]; });
    el.addEventListener('change', () => { settings[k] = el.checked; if (k === 'comfort' && el.checked) settings.rail = Math.max(settings.rail, 0.8); onSetting(k); });
  }
  for (const k of ['rail', 'fov', 'fovIn', 'counterLevel', 'naviAlpha', 'naviScale', 'mapScale']) {
    const el = $('set-' + k);
    syncers.push(() => { el.value = settings[k]; });
    el.addEventListener('input', () => { settings[k] = Number(el.value); onSetting(k); });
  }
  for (const [id, k] of [['set-quality', 'quality'], ['set-style', 'style'], ['set-line', 'line'], ['g-mode', 'mode'], ['g-wx', 'wx'], ['g-time', 'time']]) {
    const el = $(id);
    syncers.push(() => { el.value = settings[k]; });
    el.addEventListener('change', () => { settings[k] = el.value; onSetting(k); el.blur(); });
  }
  syncers.push(() => { $('navi').hidden = !settings.navi; $('navi').style.opacity = settings.naviAlpha; $('gPanel').hidden = !settings.showG; $('tireView').hidden = !settings.showTires; });
  syncers.push(() => { const f = Math.round(view ? view.mirrors.bestFov(camera.aspect) : 60); $('fovRec').textContent = `${CARS[settings.car].short} 추천 ${f}°`; $('set-fovIn').disabled = settings.fovAuto; if (settings.fovAuto) $('set-fovIn').value = f; $('fovInVal').textContent = `${settings.fovAuto ? f : settings.fovIn}°`; $('fovVal').textContent = `${settings.fov}°`; });
  // 어떤 그래픽으로 돌고 있는지. 노트북에서 내장 그래픽이면 바꾸는 법을 알려 준다
  $('gpuLine').textContent = `지금 쓰는 그래픽: ${gpu.name}${gpu.inner ? ' (내장)' : ''}`; $('gpuHow').hidden = !gpu.inner; let hush = false; try { hush = localStorage.getItem('pr-gpu') === gpu.name; } catch (e) {} $('gpuWarn').hidden = !gpu.inner || hush; $('gpuName').textContent = gpu.name; $('gpuOk').addEventListener('click', () => { $('gpuWarn').hidden = true; try { localStorage.setItem('pr-gpu', gpu.name); } catch (e) {} });
  $('setReset').addEventListener('click', () => { const keep = ['map', 'car', 'mode', 'modeBy', 'camera', 'wx', 'time']; for (const k in DEFAULTS) if (!keep.includes(k)) settings[k] = DEFAULTS[k]; hudSize(); onSetting('reset'); note('설정을 처음 값으로 되돌렸어요'); });
}
const COUNTER_NAME = ['1단계 · 없음', '2단계 · 약하게', '3단계 · 기본', '4단계 · 강하게', '5단계 · 가장 강하게'];
function showInfo() {
  $('counterLevelVal').textContent = COUNTER_NAME[settings.counterLevel - 1];
  $('modeName').textContent = driftMode() ? '드리프트 모드' : '그립 모드';
}
function toggleMode() {
  if (isFormula()) { note('포뮬러는 그립 모드로만 달려요'); return; }
  settings.mode = settings.mode === 'drift' ? 'grip' : 'drift';
  settings.modeBy[CARS[settings.car].cls] = settings.mode;
  save(); sync(); showInfo();
  note(settings.mode === 'drift' ? '드리프트 모드: 사이드를 툭 치면 드리프트가 걸려요 · 코너 쪽으로 핸들을 잡고 있으면 계속 안쪽으로 돌아요' : '그립 모드: TCS·ESC 켬 · 살짝 미끄러져도 스핀 전에 잡아줌');
}
let noteTimer = 0, helpTime = 0;
function note(text, sec = 2.2) { $('note').textContent = text; noteTimer = sec; }

// 랩 다시 시작: 출발선 10m 뒤로 옮기고 지금 랩은 버린다(최고 기록은 그대로). 도착점이 있는 길은 처음부터
function restartLap() {
  if (!playing) return;
  resetToTrack(track.open ? Math.max(1, track.startI - Math.round(10 / track.spacing)) : track.N - Math.round(10 / track.spacing));
  lap.timing = false; lap.halfway = false; lap.done = false; lap.top = 0; $('result').hidden = true;
  if (traffic) traffic.reset(trackIdx * track.spacing);
}

let lineFor = null, lineVal = null;
const botLine = () => { if (lineFor !== track) { lineFor = track; lineVal = racingLine(track, 1.9); } return lineVal; };
// 봇: 가장 빠른 길과 코너 속도를 계산(주행 라인·시범 주행에 같이 쓴다)
function needBot() {
  const key = `${loadedMap}|${settings.car}`;
  if (botKey === key) return bot;
  bot = new Bot(track, params, { use: 0.9, line: botLine(), env: envelope(params) });
  botKey = key;
  if (raceLine) raceLine.dispose();
  raceLine = new RaceLine(scene, track, bot.line);
  return bot;
}
function toggleBot() {
  autopilot = !autopilot; lap.timing = false;                // 봇이 섞인 랩은 기록하지 않는다
  if (autopilot) { needBot(); bot.i = trackIdx; bot.inp = { throttle: 0, brake: 0, steer: 0, handbrake: 0 }; }
  note(autopilot ? '시범 주행: 봇이 운전해요 · B를 다시 누르거나 조작하면 끝나요' : '시범 주행 끝', 3);
}

// ── 랩 타임(맵·차마다 따로 저장)
const lap = { timing: false, start: 0, halfway: false, last: null, best: null };
const bestKey = () => `pr-best-${settings.car}-${settings.map}-v${MAPS[settings.map].version || 1}`;
function loadBest() { lap.best = null; try { const b = Number(localStorage.getItem(bestKey())); if (b > 0) lap.best = b; } catch (e) {} }
const fmt = (t) => (t == null ? '-:--.---' : `${Math.floor(t / 60)}:${(t % 60).toFixed(3).padStart(6, '0')}`);
function record(t) {                                       // 기록 저장. 새 기록이면 줄인 시간(첫 기록이면 0)을 돌려준다
  lap.last = t; if (autopilot || (lap.best != null && t >= lap.best)) return null;
  const d = lap.best == null ? 0 : lap.best - t; lap.best = t; try { localStorage.setItem(bestKey(), String(t)); } catch (e) {}
  return d;
}
function updateLap(prevIdx, idx, now) {
  const N = track.N;
  if (track.open) {                                       // 출발점 → 도착점
    if (!lap.done && !lap.timing && prevIdx < track.startI && idx >= track.startI) { lap.timing = true; lap.start = now; lap.top = 0; if (traffic) traffic.hits = 0; }
    if (lap.timing) lap.top = Math.max(lap.top, car.speed);
    if (lap.timing && idx >= track.finishI) { const t = now - lap.start, d = record(t); lap.timing = false; lap.done = true; showResult(t, d); }
    return;
  }
  if (idx > N * 0.45 && idx < N * 0.55) lap.halfway = true;
  if (prevIdx > N * 0.9 && idx < N * 0.1) {
    if (lap.timing && lap.halfway) {
      const d = record(now - lap.start);
      if (d != null) note(d ? `최고 기록! ${d.toFixed(3)}초 단축` : '첫 기록!', 3);
    }
    lap.timing = true; lap.start = now; lap.halfway = false;
  }
}

// 도착 결과(산길·고속도로)
function showResult(t, d) {
  const km = (track.finishI - track.startI) * track.spacing / 1000, L = [['평균 속도', `${Math.round(km / t * 3600)} km/h`], ['최고 속도', `${Math.round(lap.top * 3.6)} km/h`]];
  if (traffic && !autopilot) L.push(['부딪힌 차', `${traffic.hits}대`]);
  $('resTitle').textContent = `${MAPS[settings.map].goal || '도착'}!`; $('resTime').textContent = fmt(t); $('resBest').textContent = autopilot ? '시범 주행 기록(저장 안 함)' : d == null ? `최고 기록 ${fmt(lap.best)}` : d ? `최고 기록! ${d.toFixed(3)}초 단축` : '첫 기록!';
  $('resList').innerHTML = L.map(([a, b]) => `<div><span>${a}</span><b>${b}</b></div>`).join(''); $('result').hidden = false;
}

// ── 카메라
let camYaw = 0, camInit = false, fovKick = 0, shake = 0, camLookZ = 0;
const camPos = new THREE.Vector3();
function updateCamera(dt) {
  const cockpit = settings.camera === 'cockpit', p = params;
  if (mapLeft !== (cockpit && view.mirrors.midRight)) { mapLeft = !mapLeft; hudSize(); }
  view.setInside(cockpit); document.body.classList.toggle('inside', cockpit && settings.cleanHud); post.glow = cockpit ? 0.26 : 0.42;
  // 차 안 시야각: 자동이면 운전석 쪽 거울과 룸미러가 딱 들어오는 만큼(차마다 다름)
  const fovIn = cockpit ? (settings.fovAuto ? view.mirrors.bestFov(camera.aspect) : settings.fovIn) : 0;
  const near = cockpit ? clamp(0.085 / Math.tan(fovIn / 114.6), 0.05, 0.15) : 0.6;      // 가까운 쪽 한계를 멀리 둘수록 먼 길 바닥이 깜빡이지 않는다. 차 안에서는 시야가 넓을수록 당겨서 천장을 뚫고 보이지 않게
  if (Math.abs(camera.near - near) > 1e-3) { camera.near = near; camera.updateProjectionMatrix(); }
  if (cockpit) {
    const eye = view.eye.clone();
    if (!settings.comfort) {                  // G포스로 머리가 쏠리는 느낌
      const k = (isFormula() ? 0.4 : 1) / (params.gripUp || 1);
      eye.z += clamp(car.ayF * 0.006, -0.06, 0.06) * k;
      eye.x += clamp(-car.axF * 0.004, -0.04, 0.05) * k;
    }
    camera.position.copy(view.body.localToWorld(eye));
    const ahead = view.eye.clone().add(new THREE.Vector3(12, isFormula() ? -0.9 : -1.15, 0));
    camera.up.copy(settings.comfort ? new THREE.Vector3(0, 1, 0) : up);
    camera.lookAt(view.body.localToWorld(ahead));
    if (!settings.comfort) camera.rotateZ(-view.body.rotation.x * 0.6);
    camInit = false;
    if (Math.abs(camera.fov - fovIn) > 0.01) { camera.fov = fovIn; camera.updateProjectionMatrix(); }
    return;
  }
  // 3인칭: 차 머리와 진행 방향을 섞고, '레일' 비율만큼 도로 방향을 따라간다
  const velYaw = car.speed > 3 ? Math.atan2(car.vy, car.vx) : car.psi;
  let target = lerpAngle(car.psi, velYaw, 0.55);
  const s = track.samples[trackIdx];
  const railYaw = Math.atan2(s.ty, s.tx);
  const onTrack = Math.abs(track.lateral(trackIdx, car.x, car.y)) < s.hw + 15;
  if (onTrack && Math.abs(wrap(railYaw - car.psi)) < 1.6) target = lerpAngle(target, railYaw, settings.rail);
  if (!camInit) { camYaw = target; }
  camYaw = lerpAngle(camYaw, target, 1 - Math.exp(-dt * (settings.comfort ? 2.2 : 4)));
  const fx = Math.cos(camYaw), fy = Math.sin(camYaw), dist = 5.2 + p.length * 0.305, high = 1.15 + (p.height || 1.23) * 0.93;
  const slope = track.hilly ? clamp(s.sl * (s.tx * fx + s.ty * fy), -0.3, 0.3) : 0;          // 카메라가 보는 방향의 경사
  const want = toV3(car.x - fx * dist, car.y - fy * dist, car.z - slope * dist + high);
  if (!camInit) { camPos.copy(want); camLookZ = car.z; camInit = true; }
  camPos.lerp(want, 1 - Math.exp(-dt * (settings.comfort ? 14 : 9)));
  camLookZ += (car.z + slope * 3 - camLookZ) * (1 - Math.exp(-dt * 12));
  camera.position.copy(camPos);
  camera.up.set(0, 1, 0);
  camera.lookAt(toV3(car.x + fx * 3, car.y + fy * 3, camLookZ + 1.0));
  // 속도감: 빠를수록, 세게 가속할수록 시야가 살짝 넓어진다(멀미 방지 모드에선 끔)
  const kick = settings.comfort ? 0 : Math.min(12, Math.abs(car.forward) * 0.15) + clamp(car.axF * 0.6, 0, 3);
  fovKick += (kick - fovKick) * (1 - Math.exp(-dt * 3));
  const fovNow = settings.fov + fovKick;
  if (Math.abs(camera.fov - fovNow) > 0.05) { camera.fov = fovNow; camera.updateProjectionMatrix(); }
  if (shake > 0.002) {                      // 벽에 부딪힌 충격(멀미 방지 모드에선 아주 약하게)
    const a = shake * (settings.comfort ? 0.2 : 1);
    camera.position.x += (Math.random() - 0.5) * a;
    camera.position.y += (Math.random() - 0.5) * a;
    shake *= Math.exp(-dt * 9);
  }
  if (!settings.comfort && rough > 0) camera.position.y += (Math.random() - 0.5) * rough * Math.min(1, car.speed / 20) * 0.04;   // 거친 노면 흔들림
}

// ── 차를 길 기울기에 맞춰 눕히기
const up = new THREE.Vector3(0, 1, 0), basis = new THREE.Matrix4(), g0 = { z: 0, gx: 0, gy: 0, kv: 0, tx: 1, ty: 0 }, bounce = { y: 0, v: 0 };
function placeCar(dt) {
  if (track.hilly && !car.air) { track.groundAt(trackIdx, car.x, car.y, g0); up.lerp(new THREE.Vector3(-g0.gx, 1, g0.gy).normalize(), 1 - Math.exp(-dt * 18)).normalize(); }
  const f = new THREE.Vector3(Math.cos(car.psi), 0, -Math.sin(car.psi)), z = new THREE.Vector3().crossVectors(f, up).normalize(), x = new THREE.Vector3().crossVectors(up, z);
  basis.makeBasis(x, up, z);
  view.group.quaternion.setFromRotationMatrix(basis);
  view.group.position.copy(toV3(car.x, car.y, car.z));
  // 서스펜션: 눌리고 뜨는 정도(고갯마루·점프·착지·다운포스)
  const load = clamp(((car.nf ?? 1) - 1) * -0.05, -0.07, 0.06), acc = (load - bounce.y) * 260 - bounce.v * 22;
  bounce.v += acc * dt; bounce.y = clamp(bounce.y + bounce.v * dt, -0.08, 0.07);
  view.body.position.y = bounce.y;
  const stiff = (isFormula() ? 0.3 : 1) / (params.gripUp || 1) ** 0.5;
  view.body.rotation.x = clamp(car.ayF * 0.0055, -0.07, 0.07) * stiff;   // 코너에서 바깥으로 기우는 롤
  view.body.rotation.z = clamp(car.axF * 0.004, -0.05, 0.05) * stiff;    // 제동하면 앞이 숙여지는 피치
  car.wheels.forEach((w, i) => {
    if (w.front) view.wheels[i].pivot.rotation.y = car.delta;
    view.wheels[i].spin.rotation.z = -w.angle;
  });
}

// ── 차고 ↔ 주행 전환
const garage = new Garage(renderer, settings, settings, {
  car(k) { if (k === settings.car) return; settings.car = k; settings.mode = settings.modeBy[CARS[k].cls] ?? settings.mode; save(); sync(); loadCar(k); garage.setCarView(view); applySetup(); applyGraphics(); showInfo(); garage.refresh(); },
  map(k) { settings.map = k; save(); garage.refresh(); preload(MAPS[k]).catch(() => {}); loadGeo(MAPS[k]).catch(() => {}); },
  start,
});
function openGarage() {
  if (!playing) return;
  playing = false; autopilot = false; audio.mute(true); togglePanel(null); $('result').hidden = true;
  if (raceLine) raceLine.mesh.visible = false;
  if (headlight) headlight.visible = false;
  garage.setCarView(view); view.setInside(false); document.body.classList.remove('inside'); view.steer(0); for (const w of view.wheels) w.pivot.rotation.y = 0; view.body.position.y = 0; view.body.rotation.set(0, 0, 0); view.setLights(false, false);
  garage.show();
}
let starting = false;
async function start() {
  if (starting || playing) return;
  starting = true; audio.start(); audio.setCar(params.sound);
  const need = loadedMap !== mapKey(), M = MAPS[settings.map];
  $('loading').hidden = !need; $('loadingName').textContent = M.name; $('loadingSub').textContent = '맵 만드는 중…';
  await new Promise((ok) => setTimeout(ok, need ? 60 : 0));                                    // '불러오는 중' 글자가 먼저 보이게 한 박자 쉰다
  try { await loadMap(settings.map); } catch (e) {
    console.error(e); $('loadingSub').textContent = `맵을 불러오지 못했어요. 인터넷 연결과 assets 폴더를 확인해 주세요. (${e.message})`; loadedMap = null; starting = false;
    setTimeout(() => { $('loading').hidden = true; }, 5000); return;
  }
  {
    scene.add(view.group);
    view.setLights(world.night, false);
    if (world.night && !headlight) { headlight = new THREE.SpotLight(0xfff0d8, HEAD, 170, 0.60, 0.8, 1.0); headlight.position.set(params.length * 0.45, 0.85, 0); headlight.target.position.set(20, -1.15, 0); view.group.add(headlight, headlight.target); }
    if (headlight) headlight.visible = world.night;
    applySetup(); applyGraphics(); showInfo(); loadBest();
    lap.last = null; $('where').textContent = `${M.name} · ${CARS[settings.car].short}`; $('kLast').textContent = track.open ? '지난 기록' : '지난 랩'; $('btnLap').textContent = track.open ? '처음부터 (L)' : '랩 다시 시작 (L)';
    playing = true; pace.start(); restartLap(); skids.clear(); helpTime = 14; $('help').classList.remove('gone');
    if (lineOn()) needBot();
    placeCar(0.016); world.follow(view.group.position, 1, 0); updateCamera(0.016); world.animate(0, 0.016, camera);
    playing = false;                                     // 재질이 다 준비될 때까지 화면은 '만드는 중'
    await Promise.race([view.ready, new Promise((ok) => setTimeout(ok, 20000))]);
    if (need || !view.warm) { view.warm = true; if (settings.feet && view.loaded) makeFeet(); $('loadingSub').textContent = '재질 준비하는 중…'; try { await Promise.race([renderer.compileAsync(scene, camera), new Promise((ok) => setTimeout(ok, 15000))]); } catch (e) { console.warn(e); } }
    playing = true; pace.start(); restartLap();
    garage.hide(); $('loading').hidden = true; audio.mute(false); audio.rain(world.rainAmt); starting = false; last = performance.now(); acc = 0;
  }
}
// 주행 라인을 그릴지(23차부터 드리프트 모드에서도). 고속도로는 다른 차를 피해 다녀야 해서 그리지 않는다
const lineOn = () => settings.line !== 'off' && !(track && track.def.traffic);

// ── HUD
const tireEls = [0, 1, 2, 3].map((i) => $('t' + i));
function tireColor(rho) { return rho < 0.85 ? '#3ecf6e' : rho < 1.05 ? '#f2c94c' : '#ff5c6c'; }
const LOOSE = { dirt: 0xb08a58, gravel: 0xb5a583, shoulder: 0x9a8662, grass: 0x8a8a60 };      // 먼지 색

// ── 메인 루프
const STEP = 1 / 1000;
let acc = 0, last = performance.now(), rough = 0, slowT = 0, hitAge = 9;
let fpsTime = 0, fpsFrames = 0, hudTimer = 0;
const recorder = new Recorder();
function saveRecord() {
  if (!playing) return;
  note(`최근 15초 기록 저장됨 · ${recorder.save(`맵=${settings.map} 차=${settings.car} 타이어=${TIRE}`)}`, 3);
}
// 손발 카메라(차 안 시점의 왼쪽 아래 창): 페달을 밟는 발, 수동 차는 기어봉까지
let feet = null, feetOn = false, feetFor = '';
function makeFeet() { if (feet && feetFor === loadedCar) return; if (feet) feet.dispose(); feet = new Feet(view, loadedCar); feetFor = loadedCar; $('feet').classList.toggle('stick', feet.stick); feet.warm(renderer); }
function feetCam(dt, inp) { const on = playing && settings.camera === 'cockpit' && settings.feet && view.loaded; if (on !== feetOn) { feetOn = on; $('feet').hidden = !on; } if (on) { makeFeet(); feet.update(dt, car.dir < 0 ? { throttle: inp.brake, brake: inp.throttle } : inp, view.shifter.clutch, !view.shifter.up); } }
const carColor = '#ffd23f';   // 미니맵의 내 차: 잘 보이게 노란색

function frame(now) {
  requestAnimationFrame(frame);
  const rawDt = (now - last) / 1000, dt = Math.min(0.1, rawDt);
  last = now;
  readGamepad(now);
  if (view.popup) view.popup.update(dt);
  if (!playing) { renderer.toneMappingExposure = 1; pace.peek(rawDt); garage.render(dt); return; }
  if (paused) { if (!paused.hold) { renderer.toneMappingExposure = world.exposure; world.prerender(renderer, scene, camera); post.render(scene, camera); } return; }   // 개발용 멈춤
  updateKeyboard(dt, car.speed);

  const usePhone = phone.active, usePad = !usePhone && pad.active;
  let inp = usePhone
    ? { throttle: phone.state.t, brake: phone.state.b, steer: curve(phone.state.s, 1.5), handbrake: phone.state.h }
    : usePad ? pad : kb;
  if (autopilot) {
    if (inp.throttle > 0.15 || inp.brake > 0.15 || (!usePhone && Math.abs(inp.steer) > 0.15)) toggleBot();
    else inp = needBot().drive(car, dt);
  }
  if (lap.done && track.open) inp = { throttle: 0, brake: car.forward > 1 ? 0.75 : 0, steer: inp.steer, handbrake: car.forward > 1 ? 0 : 1 };     // 도착하면 스스로 멈춘다
  const drift = driftMode() && !autopilot;
  const assists = assistsNow(drift);
  if (drift) assists.bend = track.bend(trackIdx, Math.max(15, car.speed * 0.7));      // 앞길이 굽는 방향(드리프트를 이어 갈지 풀지)
  if (drift) assists.follow = track.follow(track.nearest(car.x, car.y, trackIdx), car, followBuf);      // 앞길을 따라가려면 얼마나 휘어야 하는지

  if (!Number.isFinite(car.x + car.y + car.psi + car.vx + car.vy + car.r)) resetToTrack(goodIdx);      // 계산이 깨지면 멈추지 말고 길 위로 되돌린다
  trackIdx = goodIdx = track.nearest(car.x, car.y, trackIdx);
  if (traffic) { traffic.on = !autopilot; traffic.update(dt, car, trackIdx); }
  const surf = (i, x, y) => track.surfaceAt(trackIdx, x, y);
  const ground = track.hilly ? (x, y, o) => track.groundAt(trackIdx, x, y, o) : undefined;
  slowT = Math.max(0, slowT - dt);
  acc += dt * (slowT > 0 ? 0.3 : 1);                       // 크게 박은 순간은 아주 잠깐 느리게(박은 느낌)
  let n = 0, impact = 0, land = 0;
  const prevIdx = trackIdx;
  while (acc >= STEP && n < 120) {
    const wasAir = car.air;
    car.step(STEP, inp, assists, surf, ground);
    if (!Number.isFinite(car.x + car.y + car.psi + car.vx + car.vy + car.r)) { resetToTrack(goodIdx); acc = 0; break; }
    if (wasAir && !car.air) land = Math.max(land, car.landing);
    impact = Math.max(impact, collideWalls(car, track, trackIdx));   // 방호벽에 부딪히면 튕겨냄
    if (traffic) impact = Math.max(impact, traffic.collide(car));
    acc -= STEP; n++;
  }
  if (n >= 120) acc = 0;
  { // 벽에 닿음: 불꽃, 긁히는 소리, 흔들림, 살짝 멈칫
    const c = collideWalls.c, on = c.on; c.on = false;
    if (on && car.speed > 3) sparks.emit(c.x, c.y, car.z, c.nx, c.ny, car.vx, car.vy, Math.max(impact, 0.25));
    audio.scrape(on ? Math.min(1, 0.25 + car.speed / 45) : 0);
    hitAge += dt; if (impact > 5 && !settings.comfort && hitAge > 1.2) slowT = Math.min(0.09, 0.02 + impact * 0.004);      // 연달아 닿을 때마다 멈칫하면 끊겨 보여서, 1.2초에 한 번만
    if (impact > 1) hitAge = 0;
  }
  if (impact > 0.6) { audio.hit(impact); shake = Math.max(shake, Math.min(0.75, impact * 0.05)); fovKick -= Math.min(9, impact * 0.6); }
  if (land > 0.8) { audio.hit(land * 0.7, true); shake = Math.max(shake, Math.min(0.2, land * 0.035)); }
  trackIdx = track.nearest(car.x, car.y, trackIdx);
  updateLap(prevIdx, trackIdx, now / 1000);

  placeCar(dt);
  view.drive(dt, car.gear, car.dir < 0, inp.handbrake); view.steer(inp.steer * (isFormula() ? 1.6 : 2.2));
  feetCam(dt, inp); if (view.shifter && view.shifter.changed && car.speed > 1) audio.gear(!!view.shifter.stick, settings.camera === 'cockpit' ? 1 : 0.45);
  view.setLights(world.night, inp.brake > 0.05 && car.dir > 0, car.dir < 0);
  if (world.night && headlight) dimForWall(dt);
  view.gauges.update(dt, car, inp);

  const loose = car.wheels.filter((w) => LOOSE[w.surface]).length / 4;
  rough = car.wheels.reduce((a, w) => a + ({ grass: 1, gravel: 1, dirt: 0.5, shoulder: 0.7, cobble: 0.45, kerb: 0.5 }[w.surface] || 0), 0) / 4;
  if (car.air) rough = 0;
  world.follow(view.group.position, Math.cos(camYaw), -Math.sin(camYaw));
  updateCamera(dt);
  world.animate(now / 1000, dt, camera, vel3.set(car.vx, 0, -car.vy));

  // 소리
  const maxRho = Math.max(...car.wheels.map((w) => (w.fz > 50 ? w.rho : 0)));
  const wet = car.wheels[2].surface === 'wet';
  audio.update(car.rpm, car.dir > 0 ? inp.throttle : inp.brake, maxRho, car.speed, rough, Math.max(loose, wet ? 0.7 : 0));

  // HUD
  minimap.draw([...(traffic ? traffic.dots() : []), { x: car.x, y: car.y, psi: car.psi, color: carColor, me: true }]);
  if (settings.navi) navi.tick(car, trackIdx, dt, turns);
  recorder.push(dt, car, inp, autopilot ? 'bot' : usePhone ? 'phone' : usePad ? 'pad' : 'keyboard', assists, trackIdx);
  // 미끄러짐 표시: 그립 한계(rho 1)를 넘은 만큼 자국, 많이 넘으면 연기. 흙길은 달리기만 해도 먼지
  {
    const cs = Math.cos(car.psi), sn = Math.sin(car.psi);
    car.wheels.forEach((w, k) => {
      const wx = car.x + w.x * cs - w.y * sn, wy = car.y + w.x * sn + w.y * cs, dust = LOOSE[w.surface], wz = track.hilly ? track.groundAt(trackIdx, wx, wy, g0).z : 0;
      const rub = Math.max(car.speed, Math.abs(w.omega) * params.wheelRadius);     // 접지면이 끌리는 빠르기 대신
      const over = w.fz > 50 && rub > 2 ? Math.max(0, w.rho - 1.05) : 0;
      skids.add(k, wx, wy, wz, cs, sn, dust ? Math.min(0.35, over * 0.35) : wet ? 0 : Math.min(1, over / 0.8), (w.front ? params.tireWidth : params.tireWidthR ?? params.tireWidth) || 0.2);
      const tire = Math.min(1, Math.max(0, w.rho - 1.4) / 1.5) * Math.min(1, rub / 8);
      if (dust && w.fz > 50) smoke.emit(k, wx, wy, wz, Math.min(1, tire + (w.front ? 0 : Math.min(0.55, car.speed / 45))), dt, car.vx, car.vy, dust);
      else if (wet && !w.front && car.speed > 12) smoke.emit(k, wx, wy, wz, Math.min(0.5, car.speed / 70) + tire * 0.4, dt, car.vx, car.vy, 0xcfdade);
      else smoke.emit(k, wx, wy, wz, dust ? 0 : tire, dt, car.vx, car.vy);
    });
    smoke.update(dt); sparks.update(dt);
    const load = params.ClA ? 1 + 0.6 * params.ClA * car.speed * car.speed / (car.mass * 9.81) : 1;     // 다운포스만큼 한계 원이 커진다
    const peak = gmeter.draw(-(car.ayF + car.turnA) / 9.81, car.axF / 9.81, params.tire.mu * 0.87 * load * track.surfaceAt(trackIdx, car.x, car.y).mu, dt, gScale);
    $('gPeak').textContent = `최대 ${peak.toFixed(2)}G`;
  }
  // 주행 라인: 봇이 찾은 가장 빠른 길
  if (lineOn()) { needBot(); raceLine.mesh.visible = true; raceLine.update(bot.i = nearLine(), car.speed, bot.plan, bot.env.brk(car.speed) * 0.82 * track.surfaceAt(trackIdx, car.x, car.y).mu, settings.line); } else if (raceLine) raceLine.mesh.visible = false;

  if (helpTime > 0) { helpTime -= dt; if (helpTime <= 0) $('help').classList.add('gone'); }     // 조작 안내는 잠깐만(H로 다시)
  if (noteTimer > 0) { noteTimer -= dt; if (noteTimer <= 0) $('note').textContent = ''; }
  hudTimer += dt;
  $('speed').textContent = Math.round(car.speed * 3.6);                    // 옆으로 미끄러질 때도 실제로 가는 빠르기
  $('gear').textContent = car.dir < 0 ? 'R' : params.ev ? 'D' : car.gear;
  $('rpmFill').style.width = `${clamp(car.rpm / params.redline, 0, 1) * 100}%`;
  $('rpmFill').style.background = !params.ev && car.rpm > params.redline * 0.92 ? '#ff5c6c' : '#4cc9f0';
  car.wheels.forEach((w, i) => { tireEls[i].style.background = w.fz > 50 ? tireColor(w.rho) : '#555'; });
  $('thrFill').style.width = `${inp.throttle * 100}%`;
  $('brkFill').style.width = `${inp.brake * 100}%`;
  { const st = $('strFill').style, v = clamp(inp.steer, -1, 1); st.left = `${50 + Math.min(0, v) * 50}%`; st.width = `${Math.abs(v) * 50}%`; st.background = Math.abs(v) > 0.65 ? '#ff9f43' : '#4cc9f0'; }     // 절반까지 파랑, 그 이상(Shift)은 주황
  if (hudTimer > 0.05) {
    hudTimer = 0;
    $('lapNow').textContent = lap.timing ? fmt(now / 1000 - lap.start) : lap.done ? '도착!' : '출발선을 지나면 시작';
    $('lapLast').textContent = fmt(lap.last);
    $('lapBest').textContent = fmt(lap.best);
    $('inputSrc').textContent = autopilot ? '시범 주행(봇)' : usePhone ? `폰 조작 · 지연 ${phone.rtt == null ? '-' : Math.round(phone.rtt)}ms` : usePad ? '게임패드 조작' : '키보드 조작';
    $('assistTcs').hidden = drift;
    $('assistEsc').hidden = drift;
    $('assistEsc').classList.toggle('active', car.escActive);
    $('assistAbs').classList.toggle('active', car.absActive);   // 지금 개입 중이면 노랗게
    $('assistTcs').classList.toggle('active', car.tcsActive);
    $('assistDrift').hidden = !drift;                                  // 드리프트 모드면 TCS 대신 표시
    $('assistDrift').classList.toggle('active', car.driftLatched);
    $('assistDrift').textContent = car.driftLatched ? 'DRIFT' : 'DRIFT 잠금';
    const ang = car.speed > 4 ? Math.abs(Math.atan2(car.lateral, car.forward)) * 57.3 : 0;      // 차 머리가 가는 방향에서 돌아간 각도
    $('drift').hidden = !car.drifting || ang < 10;
    $('drift').textContent = `DRIFT ${Math.round(ang)}°`;
    const far = Math.abs(track.lateral(trackIdx, car.x, car.y)) > track.samples[trackIdx].hw + 40;
    $('msg').textContent = far ? 'R 키를 누르면 트랙으로 돌아가요' : '';
  }

  // 자동 화질(pace.js): 끊기면 단계를 내리고, 여유가 오래 있을 때만 올린다
  if (settings.quality === 'auto' && settings.style === 'normal') { if (pace.tick(rawDt)) { applyGraphics(); settings.autoLv = pace.lv; save(); } }
  fpsTime += rawDt; fpsFrames++;
  if (fpsTime > 1) {
    const fps = fpsFrames / fpsTime; view.mirrors.rate = settings.quality === 'high' ? 1 : fps < 50 || pace.lv >= 5 ? 3 : fps < pace.goal || pace.lv >= 3 ? 2 : 1;      // 느리면 거울을 덜 자주 그린다
    $('fps').textContent = `${Math.round(fps)} fps`; fpsTime = 0; fpsFrames = 0;
  }
  renderer.toneMappingExposure = world.exposure;
  world.prerender(renderer, scene, camera);
  view.mirrors.render(renderer, scene, camera, post.on, world.mirrorPass);
  post.render(scene, camera);
  view.mirrors.overlay(renderer); if (feetOn && feet) feet.render(renderer, $('feet'), scene.environment);
}
const vel3 = new THREE.Vector3(), followBuf = { k: 0, e: 0, roomL: 9, roomR: 9 };
// 주행 라인에서 지금 차와 가장 가까운 지점
function nearLine() {
  const L = bot.line, N = track.N; let best = trackIdx, bd = Infinity;
  for (let n = -6; n <= 6; n++) { const i = track.ix(trackIdx + n), d = (L.x[i] - car.x) ** 2 + (L.y[i] - car.y) ** 2; if (d < bd) { bd = d; best = i; } }
  return best;
}

bindSettings();
loadCar(settings.car); garage.setCarView(view);
applySetup(); applyGraphics(); sync(); showInfo();
garage.show();
requestAnimationFrame(frame);

// 개발·테스트용
window.__game = {
  get car() { return car; }, get track() { return track; }, get params() { return params; }, get world() { return world; }, get lap() { return lap; }, get traffic() { return traffic; }, get turns() { return turns; }, post, pace, gpu, camera, get trackIdx() { return trackIdx; }, get playing() { return playing; }, get bot() { return bot; },
  settings, keys, skids, renderer, scene, garage, get view() { return view; }, get phone() { return phone; },
  pick(map, carKey, extra = {}) { Object.assign(settings, extra); if (map) settings.map = map; if (carKey && carKey !== settings.car) { settings.car = carKey; loadCar(carKey); garage.setCarView(view); } applySetup(); sync(); showInfo(); garage.refresh(); },
  start, openGarage, toggleBot, get paused() { return paused; }, set paused(v) { paused = v; },
  place(i, kmh = 0) { resetToTrack(i); const v = kmh / 3.6; car.vx = Math.cos(car.psi) * v; car.vy = Math.sin(car.psi) * v; for (const w of car.wheels) w.omega = v / params.wheelRadius; let g = 1; while (g < params.gears.length && v / params.wheelRadius * params.gears[g - 1] * params.finalDrive * 9.55 > params.redline * 0.85) g++; car.gear = g; },
};
