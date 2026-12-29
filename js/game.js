// 게임 본체: 첫 화면·맵·차 고르기 → 입력 → 물리(초당 1000번) → 화면·소리·HUD
import * as THREE from 'three';
import { Car } from './physics/car.js';
import { collideWalls } from './physics/walls.js';
import { CARS, applyTire } from './data/cars.js';
import { MAPS, WET } from './data/maps.js';
import { buildTrack } from './track.js';
import { buildWorld, toV3, preload } from './scene.js';
import { topU } from './world/kit.js';
import { buildCar, loadCarModel } from './carmodel.js';
import { makeAssists } from './assists.js';
import { keyboardStep } from './keyboard.js';
import { CarAudio } from './audio.js';
import { PhoneLink } from './net.js';
import { Minimap, RoadMask } from './minimap.js';
import { Recorder } from './recorder.js';
import { SkidMarks, Smoke, Sparks, GMeter, RaceLine } from './effects.js';
import { Turns } from './turns.js';
import { Navi } from './navi.js';
import { Bot, racingLine, envelope, speedPlan, driftPlan, sigOf } from './bot.js';
import { aceKit, acePlan, gripOf, openBook, booked } from './ace.js';
import { Garage } from './garage.js';
import { Traffic } from './traffic.js';
import { Pace, gpuInfo } from './pace.js';
import { Post } from './post.js';
import { loadGeo } from './data/geo.js';
import { Room } from './room.js';
import { Race } from './race.js';
import { Rank } from './rank.js';
import { Menu, fmtLap } from './menu.js';
import { TAG } from './rivals.js';

const $ = (id) => document.getElementById(id);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const wrap = (a) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
const lerpAngle = (a, b, t) => a + wrap(b - a) * t;
const approach = (v, t, rate, dt) => { const d = t - v, s = rate * dt; return Math.abs(d) <= s ? t : v + Math.sign(d) * s; };

// ── 설정 (브라우저에 저장)
const DEFAULTS = { tipLook: false, v: 25, mode: 'grip', speedSteer: true, counterLevel: 3, driftAid: 0, comfort: false, rail: 0.25, fov: 70, fovAuto: true, fovIn: 60, quality: 'auto', style: 'normal', camera: 'chase', shadows: true, mirrors: true, mirrorWin: true, cleanHud: true, topTilt: 58, topZoom: 1, tipTop: false, navi: true, naviAlpha: 0.65, naviScale: 0.85, mapScale: 1.2, showG: true, showTires: true, line: 'corner', map: 'practice', car: 'mx5', modeBy: null, wx: 'real', time: 'real', bloom: true, name: '', rules: [], room: {} };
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
    if (!s.modeBy) s.modeBy = { mountain: s.mode, city: s.mode, circuit: 'grip' }; { const o = s.modeBy; if (o.mountain) s.modeBy = { light: o.mountain, sport: o.mountain, turbo: o.city ?? o.mountain, gt: o.circuit, super: o.circuit }; }      // 38차: 종류를 빠르기별로 다시 나눔
    s.mode = s.modeBy[CARS[s.car].cls] ?? s.mode;
    return s;
  } catch (e) { return { ...DEFAULTS, modeBy: {} }; }
})();
let solo = null;      // 방에 있는 동안 원래 내 맵·날씨·시간(방에서는 방장이 고른 것을 쓰고, 저장은 내 것으로 한다)
const save = () => { try { localStorage.setItem('pr-settings', JSON.stringify(solo ? { ...settings, ...solo } : settings)); } catch (e) {} };

// ── 화면
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
$('app').appendChild(renderer.domElement);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(settings.fov, innerWidth / innerHeight, 0.1, 20000); camera.layers.enable(2);      // 2번 층: 다른 사람 머리 위 이름표(거울에는 안 비친다)
const smoke = new Smoke(scene);       // 타이어 연기·흙먼지
const skids = new SkidMarks(scene);   // 미끄러진 자국
const sparks = new Sparks(scene);     // 벽이나 다른 차에 부딪힐 때 불꽃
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
const assistsNow = (drift) => makeAssists(drift, params, { speedSteer: settings.speedSteer, counterLevel: settings.counterLevel, driftAid: settings.driftAid });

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
  const def = { ...MAPS[key] }, [geo] = await Promise.all([loadGeo(def), openBook().catch(() => null)]);      // openBook: 페이커의 연습 기록(시범 주행과 주행 라인도 그걸로 그린다, 40차)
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
  if (navi) navi.resize(settings.naviScale); const k = mapLeft ? Math.min(settings.mapScale, Math.max(0.6, (innerHeight * 0.44 - (race ? 190 : 152)) / 190)) : settings.mapScale;
  if (track) minimap = new Minimap($('minimap'), track, 220 * k, 190 * k, settings.camera === 'top' ? topUp() : undefined); document.body.classList.toggle('mapLeft', mapLeft);      // 위에서 보는 시점이면 미니맵도 화면과 같은 방향으로
  $('hud').style.setProperty('--navi-b', `${settings.navi ? 60 + 176 * settings.naviScale : 56}px`);
}

// 차 불러오기(모양). 성능은 applySetup이 따로 넣는다
function loadCar(key, paint = null) {
  const id = paint == null ? key : `${key}|${paint}`; if (loadedCar === id) return;
  if (view) { view.dispose(); view.group.removeFromParent(); view.group.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material && o.material.dispose) o.material.dispose(); }); }
  view = buildCar(CARS[key], key, paint ?? undefined);
  loadedCar = id; headlight = null; tellPhone();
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
const recover = () => { if (!playing || held) return; resetToTrack(track.nearest(car.x, car.y, trackIdx)); if (race) race.ghost(); };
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
  onLap: () => (flow === 'train' && spot ? goSpot() : restartLap()),
  onMode: () => toggleMode(),
  onWink: (on) => wink('l', on),
  onOpen: () => tellPhone(),
});

// 팝업 헤드라이트가 달린 차(AE86·로드스터 NA·RX-7): Q 왼쪽, E 오른쪽. 누르고 있는 동안만 반대로 움직인다(윙크)
function wink(side, on) { if (view && view.popup) view.popup.hold(side, on); }
const tellPhone = () => phone.send && phone.send({ type: 'car', wink: !!(view && view.popup) });      // 폰의 윙크 버튼은 그런 차일 때만 보인다

// 위에서 보는 시점과 나머지 시점은 맵 셰이더가 다르다. 처음 바꿀 때 그 셰이더가 준비될 때까지(1초쯤) 지금 시점으로 계속 달리다가 넘어간다
let camWait = false;
const warmView = (top) => world.cut.warm(top, renderer, scene, camera, post.on && post.c ? post.c.readBuffer : null);
async function toggleCamera() {
  if (camWait) return; const next = { chase: 'cockpit', cockpit: 'top' }[settings.camera] || 'chase', from = settings.camera;
  if (playing && world && (next === 'top') !== world.cut.on) { camWait = true; const t = setTimeout(() => note('시점을 준비하는 중이에요', 1.5), 350); await warmView(next === 'top'); clearTimeout(t); camWait = false; if (settings.camera !== from) return; }
  if (playing && next === 'cockpit') setTimeout(() => { if (playing && settings.camera === 'cockpit') warmView(true); }, 1500);      // 다음에 C를 누르면 위에서 보는 시점이니 미리 준비해 둔다
  settings.camera = next; camInit = false; hudSize();
  if (settings.camera === 'cockpit' && playing && !settings.tipLook) { settings.tipLook = true; note('차 안에서는 마우스로 화면을 끌면 둘러볼 수 있어요', 4.5); }
  if (settings.camera === 'top' && playing && !settings.tipTop) { settings.tipTop = true; note('위에서 보는 시점: 화면이 돌지 않아 멀미가 덜해요. 마우스 휠로 높이를 바꿔요', 5.5); }
  save();
}
const PANELS = ['phonePanel', 'settings', 'helpPanel', 'multi', 'rankPanel'], panelOpen = () => PANELS.some((p) => !$(p).hidden);
function togglePanel(id, on) { for (const p of PANELS) $(p).hidden = p === id ? (on ? false : !$(p).hidden) : true; }

addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') { if (e.code === 'Escape' && !$('recBox').contains(e.target)) { e.target.blur(); if (panelOpen()) togglePanel(null); } return; }
  keys[e.code] = true;
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  if (e.repeat) return;
  if (e.code === 'KeyP') togglePanel('phonePanel');
  if (e.code === 'Escape') togglePanel(panelOpen() ? null : 'settings');
  if (e.code === 'KeyQ' || e.code === 'KeyE') wink(e.code === 'KeyQ' ? 'l' : 'r', true);
  if (!playing) { if (starting || panelOpen()) return; if (flow === 'home') menu.key(e); else if (e.code === 'Enter' && e.target.id !== 'toHome') { e.preventDefault(); start(); } return; }
  if (e.code === 'KeyC') toggleCamera();
  if (e.code === 'KeyR') recover();
  if (e.code === 'KeyF') saveRecord();
  if (e.code === 'KeyL') restartLap();
  if (e.code === 'KeyM') toggleMode();
  if (e.code === 'KeyG') openGarage();
  if (e.code === 'KeyB') toggleBot();
  if (e.code === 'KeyT') saveSpot();
  if (e.code === 'KeyY') goSpot();
  if (e.code === 'KeyH') { helpTime = $('help').classList.contains('gone') ? 60 : 0; $('help').classList.toggle('gone', helpTime === 0); }
});
addEventListener('keyup', (e) => { keys[e.code] = false; if (e.code === 'KeyN' && playing && e.target.tagName !== 'INPUT') menu.editRec();      // 뗄 때 연다: 누를 때 열면 N이 이름 칸에 같이 적힌다
  if (e.code === 'KeyQ' || e.code === 'KeyE') wink(e.code === 'KeyQ' ? 'l' : 'r', false); });
addEventListener('blur', () => { for (const k in keys) keys[k] = false; wink('both', false); });
addEventListener('pagehide', () => { if (room.open) room.leave(true); });                        // 창을 닫으면 방에서도 바로 나간다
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
  if (room.open) { if (k === 'mode') room.setMe({ mode: settings.mode }); else if ((k === 'wx' || k === 'time') && room.isHost) room.set({ [k]: settings[k] }); }
  save(); applyGraphics();
  if (['navi', 'naviScale', 'mapScale'].includes(k)) hudSize();
  if (k === 'fovAuto' && !settings.fovAuto) settings.fovIn = Math.round(view.mirrors.bestFov(camera.aspect));
  if (k === 'line' && settings.line === 'off' && raceLine) raceLine.mesh.visible = false;
  sync(); showInfo();
}
function bindSettings() {
  for (const k of ['speedSteer', 'comfort', 'shadows', 'navi', 'bloom', 'mirrors', 'mirrorWin', 'cleanHud', 'showG', 'showTires', 'fovAuto']) {
    const el = $('set-' + k);
    syncers.push(() => { el.checked = settings[k]; });
    el.addEventListener('change', () => { settings[k] = el.checked; if (k === 'comfort' && el.checked) settings.rail = Math.max(settings.rail, 0.8); onSetting(k); });
  }
  for (const k of ['rail', 'fov', 'fovIn', 'counterLevel', 'naviAlpha', 'naviScale', 'mapScale', 'topTilt', 'topZoom']) {
    const el = $('set-' + k);
    syncers.push(() => { el.value = settings[k]; });
    el.addEventListener('input', () => { settings[k] = Number(el.value); onSetting(k); });
  }
  for (const [id, k] of [['set-quality', 'quality'], ['set-style', 'style'], ['set-line', 'line'], ['t-line', 'line'], ['g-mode', 'mode'], ['g-wx', 'wx'], ['g-time', 'time']]) {
    const el = $(id);
    syncers.push(() => { el.value = settings[k]; });
    el.addEventListener('change', () => { settings[k] = el.value; onSetting(k); el.blur(); });
  }
  { const el = $('set-driftAid'); syncers.push(() => { el.value = String(settings.driftAid); }); el.addEventListener('change', () => { settings.driftAid = Number(el.value); onSetting('driftAid'); el.blur(); }); }      // 드리프트 보정(40차, 42차): 0 기본, 0.2까지 더, −1 타이어 힘만
  syncers.push(() => { $('navi').hidden = !settings.navi; $('navi').style.opacity = settings.naviAlpha; $('gPanel').hidden = !settings.showG; $('tireView').hidden = !settings.showTires; });
  syncers.push(() => { const f = Math.round(view ? view.mirrors.bestFov(camera.aspect) : 60); $('fovRec').textContent = `${CARS[settings.car].short} 추천 ${f}°`; $('set-fovIn').disabled = settings.fovAuto; if (settings.fovAuto) $('set-fovIn').value = f; $('fovInVal').textContent = `${settings.fovAuto ? f : settings.fovIn}°`; $('fovVal').textContent = `${settings.fov}°`; });
  // 어떤 그래픽으로 돌고 있는지(27차에 짧게). 잘 돌아가면 아무 말도 안 하고, 달리는 중 계속 느릴 때만 한 번 알려 준다
  $('gpuLine').textContent = `지금 쓰는 그래픽: ${gpu.name}${gpu.inner ? ' (내장)' : ''}`; $('gpuHow').hidden = !gpu.inner; const flag = `${/Edg\//.test(navigator.userAgent) ? 'edge' : /Whale\//.test(navigator.userAgent) ? 'whale' : 'chrome'}://flags/#force-high-performance-gpu`; $('gpuUrl').textContent = flag;
  $('gpuCopy').addEventListener('click', () => { const ok = () => { $('gpuCopy').textContent = '복사했어요'; setTimeout(() => { $('gpuCopy').textContent = '주소 복사'; }, 2000); }; (navigator.clipboard ? navigator.clipboard.writeText(flag) : Promise.reject()).then(ok, () => { getSelection().selectAllChildren($('gpuUrl')); if (document.execCommand('copy')) ok(); }); });
  $('slowOk').addEventListener('click', () => { $('slow').hidden = true; try { localStorage.setItem('pr-gpu', gpu.name); } catch (e) {} });
  $('setReset').addEventListener('click', () => { const keep = ['map', 'car', 'mode', 'modeBy', 'camera', 'wx', 'time', 'name']; for (const k in DEFAULTS) if (!keep.includes(k)) settings[k] = DEFAULTS[k]; hudSize(); onSetting('reset'); note('설정을 처음 값으로 되돌렸어요'); });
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
  note(settings.mode === 'drift' ? `드리프트 모드: 사이드로 걸고 악셀을 밟으면 뒷바퀴가 안쪽으로 밀어요 · 핸들을 꺾은 만큼 차 머리가 돌아가요 · 바깥으로 밀리면 ${params.driven === 'front' ? '악셀을 떼세요' : 'Shift로 더 꺾으세요'}` : '그립 모드: TCS·ESC 켬 · 살짝 미끄러져도 스핀 전에 잡아줌');
}
let noteTimer = 0, helpTime = 0;
function note(text, sec = 2.2) { $('note').textContent = text; noteTimer = sec; }

// 랩 다시 시작: 출발선 10m 뒤로 옮기고 지금 랩은 버린다(최고 기록은 그대로). 도착점이 있는 길은 처음부터
function restartLap() { if (playing && !race) toStart(); }
function toStart() {
  resetToTrack(track.open ? Math.max(1, track.startI - Math.round(10 / track.spacing)) : track.N - Math.round(10 / track.spacing));
  lap.timing = false; lap.halfway = false; lap.done = false; lap.top = 0; hideResult(); held = 0; if (spot) { spot.t0 = null; trainBar(); }
  if (traffic) traffic.reset(trackIdx * track.spacing);
}

let lineFor = null, lineVal = null;
const botLine = () => { if (lineFor !== track) { lineFor = track; lineVal = racingLine(track, 1.9); } return lineVal; };
// 봇: 가장 빠른 길과 코너 속도를 계산(주행 라인·시범 주행에 같이 쓴다)
// 40차: 시범 주행은 페이커가 한다. 길에 그리는 라인도 페이커의 라인이고, 따라 하기 좋게 한계의 95%로 도는 빠르기로 브레이크 지점을 보여 준다
function needBot() {
  const slide = settings.mode === 'drift' && params.cls !== 'formula', key = `${loadedMap}|${settings.car}|${slide}|${track.rain}`;
  if (botKey === key) return bot;
  const env = envelope(params), S = track.samples, K = booked(track, params) ? aceKit(track, botLine(), params, settings.car, sigOf(params)) : null, L = slide || !K ? botLine() : K.L.own; bot = new Bot(track, params, { use: 0.97, line: K ? K.L.own : L, env, plan: K ? K.P.own : undefined }); if (K) bot.R = K.R;
  // 드리프트 모드에서는 급한 코너를 미끄러지며 도는 빠르기로 보여 준다(34차)
  const D = slide ? driftPlan(track, L, env, params, 0.94, 0.92, 0.6) : null, P = D ? D.plan : K ? acePlan(track, L, K.R, gripOf(track, params, L.off), { U: 0.95, UB: 0.88 }) : speedPlan(track, L, env, params, 0.96, 0.92); bot.show = P;
  botKey = key;
  if (raceLine) raceLine.dispose();
  raceLine = new RaceLine(scene, track, L, (i) => (D && D.z[i]) || P.v[i] ** 2 * Math.abs(L.k[i]) > env.half(P.v[i]) * track.surfaceAt(i, L.x[i], L.y[i]).mu * Math.min(1, Math.max(0.35, 1 + S[i].kv * P.v[i] ** 2 / 9.81)));
  return bot;
}
function toggleBot() {
  if (race) return; autopilot = !autopilot; lap.timing = false;                // 봇이 섞인 랩은 기록하지 않는다
  if (autopilot) { needBot(); bot.i = trackIdx; bot.inp = { throttle: 0, brake: 0, steer: 0, handbrake: 0 }; }
  note(autopilot ? '시범 주행: 페이커가 운전해요 · B를 다시 누르거나 조작하면 끝나요' : '시범 주행 끝', 3);
}

// ── 랩 타임(맵·차마다 따로 저장)
const lap = { timing: false, start: 0, halfway: false, last: null, best: null };
const bestKey = () => `pr-best-${settings.car}-${settings.map}-v${MAPS[settings.map].version || 1}`;
function loadBest() { lap.best = null; try { const b = Number(localStorage.getItem(bestKey())); if (b > 0) lap.best = b; } catch (e) {} }
const fmt = (t) => (t == null ? '-:--.---' : fmtLap(t));
// 랭킹에 올릴 수 있는 기록인지: 봇이 몰지 않았고, 노면이 그 맵의 원래 날씨와 똑같이 젖었거나 말랐을 때
let rankNote = null;      // 경기 중에 랭킹에 올랐을 때 보여 줄 글
const wetOf = (w) => WET[w] || 0, fair = () => settings.wx === 'real' || wetOf(settings.wx) === wetOf(MAPS[settings.map].wx);
function record(t) {                                       // 기록 저장. 새 기록이면 줄인 시간(첫 기록이면 0)을 돌려준다
  lap.last = t; if (autopilot) return null;
  if (flow === 'train') { if (lap.best != null && t < lap.best) note(`최고 기록보다 ${(lap.best - t).toFixed(3)}초 빨라요! 싱글플레이에서 세우면 랭킹에 올라가요`, 4); return null; }      // 훈련장에서는 기록을 남기지 않는다
  rankNote = fair() ? menu.record(settings.map, settings.car, t, !!race) : null;
  if (lap.best != null && t >= lap.best) return null;
  const d = lap.best == null ? 0 : lap.best - t; lap.best = t; try { localStorage.setItem(bestKey(), String(t)); } catch (e) {}
  return d;
}
// i번 자리의 선을 지난 지 몇 초 됐는지(프레임과 프레임 사이에서 지난 순간을 정확히)
const since = (i) => { const s = track.samples[i], d = (car.x - s.x) * s.tx + (car.y - s.y) * s.ty, v = Math.max(3, car.vx * s.tx + car.vy * s.ty); return clamp(d / v, -0.1, 0.2); };
function updateLap(prevIdx, idx) {
  const N = track.N; let now = simT;
  if (track.open) {                                       // 출발점 → 도착점
    if (!lap.done && !lap.timing && prevIdx < track.startI && idx >= track.startI) { lap.timing = true; lap.start = now - since(track.startI); lap.top = 0; if (traffic) traffic.hits = 0; }
    if (lap.timing) lap.top = Math.max(lap.top, car.speed);
    if (lap.timing && idx >= track.finishI) { const t = now - since(track.finishI) - lap.start, d = record(t); lap.timing = false; lap.done = true; showResult(t, d); }
    return;
  }
  if (idx > N * 0.45 && idx < N * 0.55) lap.halfway = true;
  if (prevIdx > N * 0.9 && idx < N * 0.1) {
    now -= since(0);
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
  if (traffic && !autopilot) L.push(['부딪힌 차', `${traffic.hits}대`]); if (flow === 'train') d = null;
  $('resTitle').textContent = `${MAPS[settings.map].goal || '도착'}!`; $('resTime').textContent = fmt(t); $('resBest').textContent = autopilot ? '시범 주행 기록(저장 안 함)' : flow === 'train' ? `훈련장 기록은 저장하지 않아요 · 최고 ${fmt(lap.best)}` : d == null ? `최고 기록 ${fmt(lap.best)}` : d ? `최고 기록! ${d.toFixed(3)}초 단축` : '첫 기록!';
  $('resList').innerHTML = L.map(([a, b]) => `<div><span>${a}</span><b>${b}</b></div>`).join(''); $('result').hidden = false; document.body.classList.add('hasResult');
}
const hideResult = () => { $('result').hidden = true; document.body.classList.remove('hasResult'); };

// ── 훈련장: T로 지금 자리와 속도를 저장하고, Y로 그 순간으로 돌아간다. 저장한 자리부터 400m 구간 시간을 잰다
let spot = null, held = 0;      // held: 되돌아온 뒤 잠깐 멈춰 있는 시간(초). 핸들과 악셀을 준비할 틈
const SPOT = ['x', 'y', 'z', 'psi', 'vx', 'vy', 'r', 'gear', 'dir', 'rpm', 'delta', 'forward', 'lateral', 'speed'];
function saveSpot() {
  if (flow !== 'train' || held) return; if (track.open && trackIdx > track.finishI - 40) { note('도착점 바로 앞에서는 저장할 수 없어요', 2.5); return; } const c = {}; for (const k of SPOT) c[k] = car[k]; const cut = Math.round(Math.min(400, track.length * 0.4) / track.spacing), end = track.open ? Math.min(track.finishI, trackIdx + cut) : track.ix(trackIdx + cut);
  spot = { i: trackIdx, c, w: car.wheels.map((w) => w.omega), end, len: Math.round((track.open ? end - trackIdx : cut) * track.spacing), t0: autopilot ? null : simT, best: null, last: null, d: null, n: 0 }; note(`저장했어요 · 시속 ${Math.round(car.speed * 3.6)}km · Y를 누르면 이 순간으로 돌아와요`, 3); trainBar();
}
function goSpot() {
  if (flow !== 'train') return; if (!spot) { note('먼저 T를 눌러 연습할 자리를 저장하세요', 2.5); return; } if (autopilot) toggleBot(); hideResult();
  resetToTrack(spot.i); Object.assign(car, spot.c); car.wheels.forEach((w, k) => { w.omega = spot.w[k]; }); lap.timing = lap.halfway = false; lap.done = false; held = 0.8; spot.t0 = null; trainBar(); if (traffic) traffic.works.heal();
}
function trainStep() {      // 구간 끝을 지났는지
  if (!spot || spot.t0 == null) return; const N = track.N; let k = trackIdx - spot.end; if (!track.open) { if (k > N / 2) k -= N; if (k < -N / 2) k += N; }
  if (k >= 0 && k < 40 && simT - spot.t0 > 0.5) { const t = simT - since(spot.end) - spot.t0; spot.t0 = null; if (autopilot) return; spot.d = spot.last == null ? null : t - spot.last; spot.last = t; spot.n++; if (spot.best == null || t < spot.best) spot.best = t; trainBar(); }
}
function trainBar() {
  $('tBack').disabled = !spot; const box = $('tTime'), put = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; e.textContent = text; box.append(e); }; box.textContent = '';
  if (!spot) put('span', '', 'T를 누른 자리부터 400m를 재요'); else if (spot.last == null) put('span', '', `${spot.len}m 구간을 재는 중`); else { put('b', '', `${spot.last.toFixed(2)}초`); if (spot.d != null) { const z = Math.abs(spot.d) < 0.005; put('span', z ? '' : spot.d < 0 ? 'up' : 'down', `${z ? '±' : spot.d < 0 ? '−' : '+'}${Math.abs(spot.d).toFixed(2)}`); } put('span', '', ` 최고 ${spot.best.toFixed(2)}`); }
}
$('tSave').addEventListener('click', (e) => { saveSpot(); e.currentTarget.blur(); });
$('tBack').addEventListener('click', (e) => { goSpot(); e.currentTarget.blur(); });
$('tBot').addEventListener('click', (e) => { toggleBot(); e.currentTarget.blur(); });

// ── 카메라
let camYaw = 0, camInit = false, fovKick = 0, shake = 0, camLookZ = 0;
const camPos = new THREE.Vector3();
// 위에서 보는 시점(37차): 화면이 절대 돌지 않아서 멀미가 덜하다. 출발하는 쪽(산길·고속도로는 도착점 쪽)이 늘 화면 위다. 빠를수록 멀리서 보고, 가는 쪽을 더 많이 보여 준다
function topUp() { const S = track.samples, a = S[track.startI || 0], b = S[track.open ? track.finishI : 0]; return track.open && Math.hypot(b.x - a.x, b.y - a.y) > 300 ? Math.atan2(b.y - a.y, b.x - a.x) : Math.atan2(a.ty, a.tx); }
const top = { d: 0, u: 0, r: 0, z: 0, mask: null, ring: null };
function topCamera(dt) {
  const a = topUp(), ux = Math.cos(a), uy = Math.sin(a), tilt = settings.topTilt * Math.PI / 180, v = car.speed, D0 = (57 + v * 1.55) * settings.topZoom, px = car.x + car.vx * lead(), py = car.y + car.vy * lead(), fov = 38, q = Math.max(1, 1.6 / camera.aspect);
  if (!camInit) { top.d = D0; top.u = top.r = 0; top.z = car.z; camInit = true; } const f = (k) => 1 - Math.exp(-dt * k);
  top.d += (D0 - top.d) * f(0.8); const D = top.d * q, lu = clamp((car.vx * ux + car.vy * uy) * 0.75, -0.29 * D, 0.2 * D), lr = clamp((car.vx * uy - car.vy * ux) * 0.75, -0.33 * D * camera.aspect / 1.6, 0.33 * D * camera.aspect / 1.6);
  top.u += (lu - top.u) * f(1.5); top.r += (lr - top.r) * f(1.5); top.z += (car.z - top.z) * f(4);
  const cx = px + ux * top.u + uy * top.r, cy = py + uy * top.u - ux * top.r, c = Math.cos(tilt), s = Math.sin(tilt), near = Math.max(1, D * 0.25);
  camera.position.copy(toV3(cx - ux * D * c, cy - uy * D * c, top.z + D * s)); camera.up.set(ux, 0, -uy); camera.lookAt(toV3(cx, cy, top.z));
  if (Math.abs(camera.fov - fov) > 0.01 || Math.abs(camera.near - near) > 0.5) { camera.fov = fov; camera.near = near; camera.updateProjectionMatrix(); }
  (top.mask ||= new RoadMask(topU)).update(track, px, py, trackIdx);
  if (!top.ring) { const m = (top.ring = new THREE.Mesh(new THREE.RingGeometry(3.3, 3.75, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffd23f, transparent: true, opacity: 0.8, depthWrite: false, fog: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }))); m.renderOrder = 3; scene.add(m); }      // 내 차 둘레의 노란 고리
  top.ring.position.copy(view.group.position); top.ring.position.y += 0.12; top.ring.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), up);
}
function updateCamera(dt) {
  const cockpit = settings.camera === 'cockpit', above = settings.camera === 'top', p = params;
  topU.topB.value.w = above ? 1 : 0; world.cut.set(above); if (scene.fog && world) scene.fog.density = world.sky.fogD * (above ? 0.25 : 1); if (top.ring) top.ring.visible = above && !!(race || traffic || world.night);
  if (mapLeft !== (cockpit && view.mirrors.midRight)) { mapLeft = !mapLeft; hudSize(); }
  view.setInside(cockpit); document.body.classList.toggle('inside', (cockpit || above) && settings.cleanHud); post.glow = cockpit ? 0.26 : 0.42;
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
    lookBack(dt); const pt = Math.atan((isFormula() ? -0.9 : -1.15) / 12) + look.pitch, ahead = view.eye.clone().add(new THREE.Vector3(12 * Math.cos(pt) * Math.cos(look.yaw), 12 * Math.sin(pt), 12 * Math.cos(pt) * Math.sin(look.yaw)));
    camera.up.copy(settings.comfort ? new THREE.Vector3(0, 1, 0) : up);
    camera.lookAt(view.body.localToWorld(ahead));
    if (!settings.comfort) camera.rotateZ(-view.body.rotation.x * 0.6);
    camInit = false;
    if (Math.abs(camera.fov - fovIn) > 0.01) { camera.fov = fovIn; camera.updateProjectionMatrix(); }
    return;
  }
  if (above) { topCamera(dt); return; }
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
  const px = car.x + car.vx * lead(), py = car.y + car.vy * lead(), want = toV3(px - fx * dist, py - fy * dist, car.z - slope * dist + high);
  if (!camInit) { camPos.copy(want); camLookZ = car.z; camInit = true; }
  camPos.lerp(want, 1 - Math.exp(-dt * (settings.comfort ? 14 : 9)));
  camLookZ += (car.z + slope * 3 - camLookZ) * (1 - Math.exp(-dt * 12));
  camera.position.copy(camPos);
  camera.up.set(0, 1, 0);
  camera.lookAt(toV3(px + fx * 3, py + fy * 3, camLookZ + 1.0));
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
  view.group.position.copy(toV3(car.x + car.vx * lead(), car.y + car.vy * lead(), car.z));      // 물리는 0.001초씩 끊어서 돌기 때문에, 남은 시간만큼 앞당겨 그려야 옆 차와 나란히 달릴 때 떨리지 않는다(28차)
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
  if (view.ink) view.ink.speed(car.vx);
}

// ── 차고 ↔ 주행 전환
function pickCar(k) { settings.car = k; settings.mode = settings.modeBy[CARS[k].cls] ?? settings.mode; save(); sync(); loadCar(k); garage.setCarView(view); applySetup(); applyGraphics(); showInfo(); garage.refresh(); if (!menu) return; menu.refreshRank(); }
function pickMap(k) { settings.map = k; save(); garage.refresh(); fetchMap(k); menu.refreshRank(); }
const fetchMap = (k) => { preload(MAPS[k]).catch(() => {}); loadGeo(MAPS[k]).catch(() => {}); };
const garage = new Garage(renderer, settings, settings, {
  car(k) { if (k === settings.car) return; pickCar(k); if (room.open) room.setMe({ car: k, mode: settings.mode }); },
  map(k) { if (room.open) { if (room.isHost) room.set({ map: k }); } else pickMap(k); },      // 방에서는 방장만 맵을 고른다
  start: () => start(),
});

// ── 첫 화면 ↔ 싱글 · 멀티 · 훈련장. flow: home, single, multi, train
let flow = 'home', race = null, pendingLight = null;
const FLOW = { home: '', single: '싱글플레이', multi: '멀티플레이', train: '훈련장' };
function enter(f) {
  if (f !== 'multi') { if (room.open) room.leave(true); if (solo) { Object.assign(settings, solo); solo = null; sync(); } garage.limit('all'); } else if (!solo) solo = { map: settings.map, wx: settings.wx, time: settings.time };
  flow = f; document.body.dataset.flow = f; document.body.classList.toggle('guest', f === 'multi' && !room.isHost); togglePanel(null); $('flowName').textContent = FLOW[f]; $('lobby').hidden = f !== 'multi'; $('toHome').textContent = f === 'multi' ? '← 방 나가기' : '← 처음으로'; $('go').disabled = false; $('go').textContent = f === 'train' ? '훈련 시작' : '출발'; for (const id of ['g-wx', 'g-time']) $(id).disabled = f === 'multi' && !room.isHost;
  loadCar(settings.car); garage.setCarView(view); garage.show(f); if (f === 'multi') onRoom(room.state); else menu.refreshRank();
}
const rank = new Rank(), room = new Room({
  room: (s) => onRoom(s), go: (cfg) => { if (playing) leaveRun(); start(cfg); }, light: (l) => { if (race) race.light(l); else pendingLight = l; }, res: (list, end) => { if (race) race.results(list, end); }, state: (id, a) => { if (race) race.hear(id, a); }, hit: (a) => { if (race) race.hit(a); }, cars: (a) => { if (race) race.others(a); }, gone: (id) => { if (race) race.gone(id); },
  note: (t) => { if (playing) note(t, 3); }, hello: (c) => room.sendRanks(rank.dump(), c), ranks: (list) => { if (rank.merge(list)) { if (room.isHost) room.sendRanks(list); if (!playing) menu.refreshRank(); } },
  closed: (t) => { if (playing) leaveRun(); if (flow === 'multi') { enter('home'); if (t) menu.say(t); } },
});
// 방 상태가 바뀜: 방장이 고른 맵·날씨·시간을 내 화면에도 맞춘다. 달리는 중이면 돌아왔을 때 한다
function onRoom(s) {
  if (!s || flow !== 'multi' || playing || starting) return; const old = settings.map; let re = false; for (const k of ['map', 'wx', 'time']) if (settings[k] !== s[k]) { settings[k] = s[k]; re = true; }
  garage.limit(s.cls); if (s.cls !== 'all' && CARS[settings.car].cls !== s.cls && room.me) pickCar(room.me.car); if (re) { sync(); garage.refresh(); if (old !== s.map) { fetchMap(s.map); menu.refreshRank(); } } menu.lobby();
}
const menu = new Menu({ settings, save, rank, room, enter, note, busy: () => playing, panel: togglePanel, hold: (on) => { if (!playing || race) return; paused = on; audio.mute(on); }, backToRoom: () => openGarage(true) });

function openGarage(now) {
  if (!playing) return;
  if (race && !race.done && !race.over) { if (!race.sure) { race.sure = true; const q = race; setTimeout(() => { q.sure = false; }, 3000); note('한 번 더 누르면 경기를 그만두고 대기실로 가요', 3); return; } room.quit(); }
  if (race && race.keep) { note('봇이 아직 달리고 있어서, 모두 들어오면 돌아갈 수 있어요', 3); return; }
  leaveRun(); enter(flow === 'home' ? 'single' : flow);
}
function leaveRun() {
  playing = false; paused = false; autopilot = false; audio.mute(true); togglePanel(null); hideResult(); menu.endRun(); spot = null; held = 0; $('train').hidden = true; document.body.classList.remove('racing', 'training');
  if (race) { race.dispose(); race = null; }
  if (raceLine) raceLine.mesh.visible = false;
  if (headlight) headlight.visible = false;
  view.setInside(false); document.body.classList.remove('inside'); view.steer(0); for (const w of view.wheels) w.pivot.rotation.y = 0; view.body.position.y = 0; view.body.rotation.set(0, 0, 0); view.setLights(false, false);
}
let starting = false;
// cfg: 멀티플레이 경기 정보(방장이 보낸 것). 없으면 혼자 달리기
async function start(cfg = null) {
  if (starting || playing) return;
  if (flow === 'home') enter('single');
  if (flow === 'multi' && !cfg) { audio.start(); audio.mute(true); if (room.isHost) room.start(); else if (room.me) room.setMe({ ready: !room.me.ready }); return; }
  starting = true; pendingLight = null; togglePanel(null);
  if (cfg) { const m = cfg.cars.find((c) => c.id === room.id); Object.assign(settings, { map: cfg.map, wx: cfg.wx, time: cfg.time }); sync(); if (m.car !== settings.car) pickCar(m.car); loadCar(m.car, m.paint ? parseInt(TAG[m.color % TAG.length].slice(1), 16) : null); garage.setCarView(view); applySetup(); }
  const gone = () => cfg && !room.open;                                                         // 불러오는 동안 방이 닫힘
  audio.start(); audio.setCar(params.sound);
  const need = loadedMap !== mapKey(), M = MAPS[settings.map];
  $('loading').hidden = !need; $('loadingName').textContent = M.name; $('loadingSub').textContent = '맵 만드는 중…';
  await new Promise((ok) => setTimeout(ok, need ? 60 : 0));                                    // '불러오는 중' 글자가 먼저 보이게 한 박자 쉰다
  try { await loadMap(settings.map); } catch (e) {
    console.error(e); $('loadingSub').textContent = `맵을 불러오지 못했어요. 인터넷 연결과 assets 폴더를 확인해 주세요. (${e.message})`; loadedMap = null; starting = false; if (cfg && room.open) room.quit();
    setTimeout(() => { $('loading').hidden = true; if (cfg) enter('multi'); }, 5000); return;
  }
  if (gone()) { starting = false; $('loading').hidden = true; return; }
  {
    scene.add(view.group);
    view.setLights(world.night, false); smoke.dim = world.night ? 0.22 : 1;
    if (world.night && !headlight) { headlight = new THREE.SpotLight(0xfff0d8, HEAD, 170, 0.60, 0.8, 1.0); headlight.position.set(params.length * 0.45, 0.85, 0); headlight.target.position.set(20, -1.15, 0); view.group.add(headlight, headlight.target); }
    if (headlight) headlight.visible = world.night;
    applySetup(); applyGraphics(); showInfo(); loadBest();
    if (cfg) { race = new Race(room, cfg, track, world, { traffic, params: () => params, lead, bot: needBot, bestLine: botLine, note, beep: (n) => audio.beep(n), root: scene, renderer, camera, lap: (t) => { const best = lap.best, d = record(t), L = [d ? `내 최고 기록 ${(best - t).toFixed(3)}초 단축` : '', rankNote].filter(Boolean); if (L.length) note(L.join(' · '), 3.5); }, finish: () => { needBot(); bot.i = trackIdx; }, struck: (v) => { struck = Math.max(struck, v); }, spark: (x, y, z, nx, ny, vx, vy, k) => sparks.emit(x, y, z, nx, ny, vx, vy, k, true) }); }
    lap.last = null; $('where').textContent = `${M.name} · ${CARS[settings.car].short}`; $('kLast').textContent = track.open ? '지난 기록' : '지난 랩'; $('btnLap').textContent = track.open ? '처음부터 (L)' : '랩 다시 시작 (L)'; $('btnLap').hidden = !!race; $('btnGarage').textContent = race ? '경기 그만두기 (G)' : '맵·차 고르기 (G)'; $('train').hidden = flow !== 'train'; document.body.classList.toggle('training', flow === 'train'); document.body.classList.toggle('racing', !!race); spot = null; trainBar(); hudSize();
    playing = true; pace.start(); toStart(); skids.clear(); helpTime = 14; $('help').classList.remove('gone');
    if (lineOn()) needBot();
    placeCar(0.016); world.follow(view.group.position, 1, 0); updateCamera(0.016); world.animate(0, 0.016, camera);
    playing = false;                                     // 재질이 다 준비될 때까지 화면은 '만드는 중'
    await Promise.race([view.ready, new Promise((ok) => setTimeout(ok, 20000))]);
    if (race) { $('loadingSub').textContent = '상대 차 준비하는 중…'; $('loading').hidden = false; $('loadingName').textContent = M.name; try { await race.prepare(); } catch (e) { console.error(e); } }
    if (gone()) { starting = false; $('loading').hidden = true; leaveRun(); return; }
    if (need || !view.warm) { view.warm = true; $('loadingSub').textContent = '재질 준비하는 중…'; try { await Promise.race([renderer.compileAsync(scene, camera), new Promise((ok) => setTimeout(ok, 15000))]); } catch (e) { console.warn(e); } }
    if (gone()) { starting = false; $('loading').hidden = true; leaveRun(); return; }
    playing = true; pace.start(); toStart(); if (race) race.place((s) => { resetToTrack(s.i); car.reset(s.x, s.y, s.psi); car.z = s.z; });
    garage.hide(); $('loading').hidden = true; audio.mute(false); audio.rain(world.rainAmt); starting = false; last = performance.now(); acc = 0;
    if (race) { if (pendingLight) race.light(pendingLight); room.ready(); }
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
let acc = 0, simT = 0, last = performance.now(), rough = 0,      // simT: 물리로 흐른 시간(초). 랩 타임은 이걸로 재서 컴퓨터가 느려도 공평하다
  slowT = 0, hitAge = 9, struck = 0;
const lead = () => acc;      // 물리에 아직 안 들어간 시간(초, 0.001보다 짧다)
let fpsTime = 0, fpsFrames = 0, hudTimer = 0, lag = 0;
const recorder = new Recorder();
function saveRecord() {
  if (!playing) return;
  note(`최근 15초 기록 저장됨 · ${recorder.save(`맵=${settings.map} 차=${settings.car} 타이어=${TIRE}`)}`, 3);
}
// 차 안 둘러보기(27차): 마우스로 끌면 고개가 돌아가고, 놓으면 다시 앞을 본다. 숙이면 페달 밟는 발과 기어봉이 보인다
const look = { yaw: 0, pitch: 0, id: -1, wait: 0 };
addEventListener('wheel', (e) => { if (!playing || settings.camera !== 'top' || panelOpen() || e.target.closest('.panel, #panel, #garage, #result')) return; settings.topZoom = clamp(settings.topZoom * Math.exp(e.deltaY * 0.0009), 0.55, 1.8); save(); sync(); }, { passive: true });      // 위에서 볼 때: 휠로 높이
addEventListener('pointerdown', (e) => { if (e.button || !playing || settings.camera !== 'cockpit' || e.target.closest('button, input, select, label, a, .panel, #panel, #garage, #result')) return; look.id = e.pointerId; });
addEventListener('pointermove', (e) => { if (e.pointerId !== look.id) return; look.yaw = clamp(look.yaw + e.movementX * 0.0042, -2.2, 2.2); look.pitch = clamp(look.pitch - e.movementY * 0.0042, isFormula() ? -0.17 : -1.1, 0.5); });
for (const k of ['pointerup', 'pointercancel']) addEventListener(k, (e) => { if (e.pointerId === look.id) { look.id = -1; look.wait = 0.35; } });
function lookBack(dt) { if (look.id >= 0) return; look.wait -= dt; if (look.wait > 0) return; const q = Math.exp(-dt * 5); look.yaw *= q; look.pitch *= q; if (Math.abs(look.yaw) + Math.abs(look.pitch) < 0.002) look.yaw = look.pitch = 0; }
const carColor = '#ffd23f';   // 미니맵의 내 차: 잘 보이게 노란색

function frame(now) {
  requestAnimationFrame(frame);
  const rawDt = Math.max(0, (now - last) / 1000), dt = Math.min(0.1, rawDt);      // 막 시작했을 때는 화면 시각이 조금 옛날일 수 있다. 시간이 거꾸로 가지 않게
  last = now;
  readGamepad(now);
  if (view.popup) view.popup.update(dt);
  if (!playing) { renderer.toneMappingExposure = 1; pace.peek(rawDt); garage.render(dt); return; }
  if (paused) { if (!paused.hold) { renderer.toneMappingExposure = world.exposure; world.prerender(renderer, scene, camera); post.render(scene, camera); } return; }   // 개발용 멈춤
  updateKeyboard(dt, car.speed); menu.tick(dt);

  const usePhone = phone.active, usePad = !usePhone && pad.active;
  let inp = usePhone
    ? { throttle: phone.state.t, brake: phone.state.b, steer: curve(phone.state.s, 1.5), handbrake: phone.state.h }
    : usePad ? pad : kb;
  if (autopilot) {
    if (inp.throttle > 0.15 || inp.brake > 0.15 || (!usePhone && Math.abs(inp.steer) > 0.15)) toggleBot();
    else inp = needBot().drive(car, dt);
  }
  let stop = false; if (race) { const q = race.input(inp, dt, car, now); if (q) inp = q; else stop = true; } else if (held > 0) { held = Math.max(0, held - dt); stop = held > 0; if (!stop && spot) spot.t0 = simT; }      // 신호를 기다리거나, 저장한 자리로 막 돌아온 동안은 차를 붙잡아 둔다
  if (lap.done && track.open) inp = { throttle: 0, brake: car.forward > 1 ? 0.75 : 0, steer: inp.steer, handbrake: car.forward > 1 ? 0 : 1 };     // 도착하면 스스로 멈춘다
  const drift = driftMode() && !autopilot;
  const assists = assistsNow(drift);
  if (drift) assists.bend = track.bend(trackIdx, Math.max(15, car.speed * 0.7));      // 앞길이 굽는 방향(드리프트를 이어 갈지 풀지)

  if (!Number.isFinite(car.x + car.y + car.psi + car.vx + car.vy + car.r)) resetToTrack(goodIdx);      // 계산이 깨지면 멈추지 말고 길 위로 되돌린다
  trackIdx = goodIdx = track.nearest(car.x, car.y, trackIdx);
  const clock = race ? race.time : 0; if (traffic) { traffic.on = !autopilot; traffic.update(dt, car, trackIdx, race ? race.drivers(car, trackIdx) : undefined, clock); }      // 멀티플레이에서는 방장이 움직이는 차들을 모두가 같이 본다(34차)
  const surf = (i, x, y) => track.surfaceAt(trackIdx, x, y);
  const ground = track.hilly ? (x, y, o) => track.groundAt(trackIdx, x, y, o) : undefined;
  slowT = Math.max(0, slowT - dt);
  if (stop) acc = 0; else acc += dt * (slowT > 0 && !race ? 0.3 : 1);                       // 크게 박은 순간은 아주 잠깐 느리게(박은 느낌)
  let n = 0, impact = 0, land = 0;
  const prevIdx = trackIdx;
  while (acc >= STEP && n < 120) {
    const wasAir = car.air;
    car.step(STEP, inp, assists, surf, ground);
    if (!Number.isFinite(car.x + car.y + car.psi + car.vx + car.vy + car.r)) { resetToTrack(goodIdx); acc = 0; break; }
    if (wasAir && !car.air) land = Math.max(land, car.landing);
    impact = Math.max(impact, collideWalls(car, track, trackIdx));   // 방호벽에 부딪히면 튕겨냄
    if (traffic && !(race && (race.done || race.ghostT > 0))) impact = Math.max(impact, traffic.collide(car, traffic.near, clock));
    if (race && !race.done && race.ghostT <= 0) impact = Math.max(impact, race.rivals.collide(car, race.id, race.mine.slot, n * STEP));
    acc -= STEP; simT += STEP; n++;
  }
  if (n >= 120) acc = 0;
  impact = Math.max(impact, struck, traffic && traffic.on ? traffic.bang || 0 : 0); struck = 0;// 다른 사람이 내 차를 박았다고 알려 옴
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
  if (race) race.tick(dt, car, trackIdx, inp); else { updateLap(prevIdx, trackIdx); if (spot) trainStep(); }

  placeCar(dt);
  view.drive(dt, car.gear, car.dir < 0, inp.handbrake, car.dir < 0 ? { throttle: inp.brake, brake: inp.throttle } : inp); view.steer(inp.steer * (isFormula() ? 1.6 : 2.2));
  if (view.shifter && view.shifter.changed && car.speed > 1) audio.gear(!!view.shifter.stick, settings.camera === 'cockpit' ? 1 : 0.45);
  view.setLights(world.night, inp.brake > 0.05 && car.dir > 0, car.dir < 0);
  if (world.night && headlight) dimForWall(dt);
  view.gauges.update(dt, car, inp);

  const loose = car.wheels.filter((w) => LOOSE[w.surface]).length / 4;
  rough = car.wheels.reduce((a, w) => a + ({ grass: 1, gravel: 1, dirt: 0.5, shoulder: 0.7, cobble: 0.45, kerb: 0.5 }[w.surface] || 0), 0) / 4;
  if (car.air) rough = 0;
  if (settings.camera === 'top') { const a = topUp(), k = 1 / 60; world.follow(view.group.position, clamp((Math.cos(a) * top.u + Math.sin(a) * top.r) * k, -1, 1), clamp((-Math.sin(a) * top.u + Math.cos(a) * top.r) * k, -1, 1)); } else world.follow(view.group.position, Math.cos(camYaw), -Math.sin(camYaw));
  updateCamera(dt);
  world.animate(now / 1000, dt, camera, vel3.set(car.vx, 0, -car.vy));

  // 소리
  const maxRho = Math.max(...car.wheels.map((w) => (w.fz > 50 ? w.rho : 0)));
  const wet = car.wheels[2].surface === 'wet';
  audio.update(car.rpm, car.dir > 0 ? inp.throttle : inp.brake, maxRho, car.speed, rough, Math.max(loose, wet ? 0.7 : 0));

  // HUD
  minimap.draw([...(traffic ? traffic.dots() : []), ...(race ? race.rivals.dots() : []), { x: car.x, y: car.y, psi: car.psi, color: carColor, me: true }]);
  if (settings.navi) navi.tick(car, trackIdx, dt, turns, settings.camera === 'top');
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
    if (race) race.slides((k, x, y, z, hx, hy, v, w, r) => { skids.add(k, x, y, z, hx, hy, track.rain > 0.5 ? 0 : v * 0.7, w || 0.2); smoke.emit(k, x, y, z, v * 0.6, dt, r.vx, r.vy, track.rain > 0.5 ? 0xcfdade : 0xffffff); });      // 상대 차의 드리프트
    smoke.update(dt); sparks.update(dt, car.vx, car.vy);
    const load = params.ClA ? 1 + 0.6 * params.ClA * car.speed * car.speed / (car.mass * 9.81) : 1;     // 다운포스만큼 한계 원이 커진다
    const peak = gmeter.draw(-(car.ayF + car.turnA) / 9.81, car.axF / 9.81, params.tire.mu * 0.87 * load * track.surfaceAt(trackIdx, car.x, car.y).mu, dt, gScale);
    $('gPeak').textContent = `최대 ${peak.toFixed(2)}G`;
  }
  // 주행 라인: 봇이 찾은 가장 빠른 길
  if (lineOn()) { needBot(); raceLine.mesh.visible = true; raceLine.update(bot.i = nearLine(), car.speed, bot.show, bot.env.brk(car.speed) * 0.92 * track.surfaceAt(trackIdx, car.x, car.y).mu, settings.line); } else if (raceLine) raceLine.mesh.visible = false;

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
    if (race) race.clock(); $('lapNow').textContent = lap.timing ? fmt(simT - lap.start) : lap.done ? '도착!' : '출발선을 지나면 시작';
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
    $('drift').hidden = !car.drifting || ang < 10 || (race && !car.driftLatched && race.time - (car.jolt ?? -9) < 1.8);      // 남에게 박혀서 돈 것은 드리프트가 아니다
    $('drift').textContent = `DRIFT ${Math.round(ang)}°`;
    const far = Math.abs(track.lateral(trackIdx, car.x, car.y)) > track.samples[trackIdx].hw + 40;
    $('msg').textContent = far ? 'R 키를 누르면 트랙으로 돌아가요' : '';
  }

  // 자동 화질(pace.js): 끊기면 단계를 내리고, 여유가 오래 있을 때만 올린다
  if (settings.quality === 'auto' && settings.style === 'normal') { if (pace.tick(rawDt)) { applyGraphics(); settings.autoLv = pace.lv; save(); } }
  fpsTime += rawDt; fpsFrames++;
  if (fpsTime > 1) {
    const fps = fpsFrames / fpsTime; lag = gpu.inner && fps < 40 && document.hasFocus() ? lag + fpsTime : Math.max(0, lag - fpsTime * 2); if (lag > 12) { lag = -1e9; let hush = false; try { hush = localStorage.getItem('pr-gpu') === gpu.name; } catch (e) {} $('slow').hidden = hush; }
    view.mirrors.rate = settings.quality === 'high' ? 1 : fps < 50 || pace.lv >= 5 ? 3 : fps < pace.goal || pace.lv >= 3 ? 2 : 1;      // 느리면 거울을 덜 자주 그린다
    $('fps').textContent = `${Math.round(fps)} fps`; fpsTime = 0; fpsFrames = 0;
  }
  renderer.toneMappingExposure = world.exposure;
  world.prerender(renderer, scene, camera);
  view.mirrors.render(renderer, scene, camera, post.on, world.mirrorPass);
  post.render(scene, camera);
  view.mirrors.overlay(renderer);
}
const vel3 = new THREE.Vector3();
// 주행 라인에서 지금 차와 가장 가까운 지점
function nearLine() {
  const L = bot.line, N = track.N; let best = trackIdx, bd = Infinity;
  for (let n = -6; n <= 6; n++) { const i = track.ix(trackIdx + n), d = (L.x[i] - car.x) ** 2 + (L.y[i] - car.y) ** 2; if (d < bd) { bd = d; best = i; } }
  return best;
}

bindSettings();
loadCar(settings.car); garage.setCarView(view);
applySetup(); applyGraphics(); sync(); showInfo();
enter('home'); { const q = new URLSearchParams(location.search).get('room'); if (q) menu.openMulti(q); }      // 초대 링크로 들어왔으면 바로 방에 들어가는 창
requestAnimationFrame(frame);

// 개발·테스트용
window.__game = {
  get car() { return car; }, get track() { return track; }, get params() { return params; }, get world() { return world; }, get lap() { return lap; }, get traffic() { return traffic; }, get turns() { return turns; }, post, pace, gpu, camera, get trackIdx() { return trackIdx; }, get playing() { return playing; }, get bot() { return bot; },
  settings, keys, skids, renderer, scene, garage, get view() { return view; }, get phone() { return phone; },
  pick(map, carKey, extra = {}) { Object.assign(settings, extra); if (map) settings.map = map; if (carKey && carKey !== settings.car) { settings.car = carKey; loadCar(carKey); garage.setCarView(view); } applySetup(); sync(); showInfo(); garage.refresh(); },
  start, openGarage, toggleBot, needBot, enter, room, rank, menu, saveSpot, goSpot, get race() { return race; }, get flow() { return flow; }, get spot() { return spot; }, get minimap() { return minimap; }, get top() { return topU.topB.value; }, get simT() { return simT; }, get held() { return held; }, get paused() { return paused; }, set paused(v) { paused = v; },
  place(i, kmh = 0) { resetToTrack(i); const v = kmh / 3.6; car.vx = Math.cos(car.psi) * v; car.vy = Math.sin(car.psi) * v; for (const w of car.wheels) w.omega = v / params.wheelRadius; let g = 1; while (g < params.gears.length && v / params.wheelRadius * params.gears[g - 1] * params.finalDrive * 9.55 > params.redline * 0.85) g++; car.gear = g; },
};
