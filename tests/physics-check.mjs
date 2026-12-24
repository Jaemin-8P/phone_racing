// 조종 느낌 검사: node tests/physics-check.mjs [차 키]   (기본 mx5, 한 대에 10초쯤)
// 게임과 똑같은 코드(키보드 입력 → 보조장치 → 물리)로 달려 보고, 예전에 고친 문제가 다시 생기지 않았는지 통과/실패로 알려 준다.
// 값을 바꾼 뒤(js/data/cars.js의 FEEL, js/keyboard.js, js/assists.js)에는 꼭 한 번 돌려 보세요.
import { Car } from '../js/physics/car.js';
import { CARS, applyTire } from '../js/data/cars.js';
import { makeAssists } from '../js/assists.js';
import { keyboardStep } from '../js/keyboard.js';
import { brakeTest, cornerTest } from '../js/physics/measure.js';
import { buildTrack } from '../js/track.js';
import { MAPS } from '../js/data/maps.js';
import { collideWalls } from '../js/physics/walls.js';

const DEG = 180 / Math.PI, ASPHALT = { mu: 1, roll: 1, name: 'asphalt' };
const key = process.argv[2] || 'mx5', formula = CARS[key].cls === 'formula';
const rows = [];
const add = (항목, 값, ok, 기준 = '') => rows.push({ 항목, 값, 기준, 결과: ok === undefined ? '' : ok ? '통과' : '✗ 실패' });

// 키를 누르는 사람 흉내. plan(t, 차) → { up, down, left, right, space, shift, hold: 악셀 세기 고정 }
function run(kmh, sec, plan, { drift = false, tires = 'semi', level = 3, each } = {}) {
  const p = applyTire(CARS[key], tires), a = makeAssists(drift && !formula, p, { tires, counterLevel: level }), c = new Car(p), v = kmh / 3.6;
  c.vx = v;
  for (const w of c.wheels) w.omega = v / p.wheelRadius;
  while (c.gear < p.gears.length && v / p.wheelRadius * p.gears[c.gear - 1] * p.finalDrive * 9.55 > p.redline * 0.85) c.gear++;
  const kb = { throttle: kmh ? 0.3 : 0, brake: 0, steer: 0, handbrake: 0 };
  for (let n = 0; n < sec * 1000; n++) {
    if (n % 16 === 0) { const k = plan(n / 1000, c); keyboardStep(kb, k, 0.016, c.speed); if (k.hold != null) kb.throttle = k.hold; }
    c.step(0.001, kb, a, () => ASPHALT);
    if (each && each(n / 1000, c) === false) break;
  }
  return c;
}
const body = (c) => Math.abs(Math.atan2(c.lateral, Math.max(1, Math.abs(c.forward)))) * DEG;                 // 차체가 옆으로 돌아간 각도
const rear = (c) => Math.abs(Math.atan2(c.lateral - c.b * c.r, Math.max(1, Math.abs(c.forward)))) * DEG;    // 뒤차축이 미끄러지는 각도
const cruise = (kmh) => (c) => Math.min(1, Math.max(0, 0.3 + (kmh / 3.6 - c.speed) * 0.5));

// 1) 출발
{ const T = {}; run(0, 20, () => ({ up: 1 }), { each: (t, c) => { for (const v of [50, 100]) if (!T[v] && c.speed * 3.6 >= v) T[v] = t; if (T[100]) return false; } });
  add('출발 풀악셀 0→50 · 0→100', `${T[50].toFixed(2)}초 · ${T[100].toFixed(2)}초`, T[50] < 1.8, '0→50 1.8초 안쪽'); }
// 2) 제동·코너
add('제동 100→0 (일반 · 스포츠 · 세미슬릭)', ['street', 'sport', 'semi'].map((t) => brakeTest(applyTire(CARS[key], t)).toFixed(0) + 'm').join(' · '));
add('버티는 코너 힘 60 · 170km/h', [60, 170].map((v) => cornerTest(applyTire(CARS[key], 'semi'), v).g.toFixed(2) + 'G').join(' · '));
// 3) 핸들: 1초 누르면 가는 방향이 몇 도 바뀌나(기본 / Shift)
for (const kmh of [50, 80, 130]) {
  const f = (shift) => { const c = run(kmh, 1, (t, c) => ({ left: 1, shift, hold: cruise(kmh)(c) })); return Math.atan2(c.vy, c.vx) * DEG; }, a = f(0), b = f(1);
  add(`왼쪽 1초 (${kmh}km/h): 기본 / Shift`, `${a.toFixed(0)}° / ${b.toFixed(0)}°`, b > a * 1.2, 'Shift가 20% 넘게 더 돎');
}
// 4) 고속에서 톡 치고 놓기 → 바로 펴지는지(18차)
{ const r = []; let ok = true; for (const kmh of [100, 140]) for (const T of [0.15, 0.5]) { const c = run(kmh, T + 2, (t) => ({ up: 1, left: t < T, shift: 1 }), { drift: true, tires: 'street' }), b = body(c); r.push(b.toFixed(1) + '°'); if (b > 1) ok = false; }
  add('드리프트 모드 고속에서 톡 치고 놓기 → 2초 뒤 차체 각도', r.join(' · '), ok, '1° 안쪽'); }
// 5) 브레이크 끝까지 + 핸들 → 뒤가 안 빠지는지(16차)
{ const r = ['street', 'semi'].map((tires) => { let m = 0; run(110, 3, (t) => ({ left: t > 0.1, shift: 1, down: t > 0.3 }), { tires, each: (t, c) => { if (c.speed > 5) m = Math.max(m, rear(c)); } }); return m; });
  add('브레이크 끝까지 + Shift 핸들 → 뒤 미끄럼 (일반 · 세미)', r.map((x) => x.toFixed(0) + '°').join(' · '), Math.max(...r) < 10, '10° 안쪽'); }
if (!formula) {
  // 6) 드리프트 모드에서 풀악셀+핸들만으로는 드리프트가 안 걸리는지(15차)
  { let m = 0, latched = false; for (const tires of ['semi', 'street']) for (const v of [0, 30, 50]) for (const shift of [0, 1]) run(v, 3, (t) => ({ up: 1, left: t > 0.2, shift }), { drift: true, tires, each: (t, c) => { if (c.speed > 3 && !shift) m = Math.max(m, rear(c)); latched = latched || c.driftLatched; } });
    add('드리프트 모드 풀악셀+핸들만 → 뒤 미끄럼(기본 핸들)', `${m.toFixed(0)}° · ${latched ? '드리프트 걸림' : '안 걸림'}`, m < 14 && !latched, '14° 안쪽, 안 걸림'); }
  // 7) 드리프트 원: 시속 70에서 사이드를 톡 → 코너 키·악셀을 계속(17차 직선으로 빠지던 문제, 21차 안쪽으로 더, 22차 각도 = 핸들을 꺾은 만큼)
  const angles = {};
  for (const [tires, name] of [['semi', '세미슬릭'], ['street', '일반']]) for (const shift of [0, 1]) {
    let s = 0, a = 0, ph = null, b = 0, n = 0, m = 0;
    const c = run(70, 7, (t) => ({ left: 1, shift, space: t > 0.5 && t < 0.8, up: t > 0.8, ...(t < 0.8 ? { hold: 0.3 } : {}) }), { drift: true, tires, each: (t, c) => { if (t < 2) return; m = Math.max(m, body(c)); b += body(c); n++; const h = Math.atan2(c.vy, c.vx); if (ph !== null) { let d = h - ph; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; a += Math.abs(d); s += c.speed * 0.001; } ph = h; } });
    add(`드리프트 원 70km/h (${name}${shift ? ', Shift' : ''})`, `반경 ${(s / a).toFixed(0)}m · 각도 ${(b / n).toFixed(0)}° · ${(c.speed * 3.6).toFixed(0)}km/h`, shift ? b / n > 45 && m < 78 : b / n > 22 && m < 48, shift ? '45~78°' : '22~48°');
    angles[tires + shift] = b / n;
  }
  add('핸들로 바뀌는 드리프트 각도 폭 (Shift − 기본)', `${(angles.semi1 - angles.semi0).toFixed(0)}°`, angles.semi1 - angles.semi0 > 18, '18°보다 큼');
  // 7-1) 드리프트를 끝내고 반대쪽으로 꺾으면 차가 바로 그쪽으로 가는지(22차)
  { let h0 = null, hit = null, over = 0;
    run(70, 5, (t) => (t < 2.4 ? { left: 1, space: t > 0.5 && t < 0.8, up: t > 0.8, ...(t < 0.8 ? { hold: 0.3 } : {}) } : t < 2.7 ? { up: 1 } : { right: t < 3.4, up: 1 }), { drift: true, tires: 'semi', each: (t, c) => { if (t < 2.7) return; const h = Math.atan2(c.vy, c.vx); if (h0 === null) h0 = h; let d = h0 - h; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; if (hit === null && d * DEG > 3) hit = t - 2.7; if (t > 3) over = Math.max(over, body(c)); } });
    add('드리프트 끝에서 반대로 꺾기 → 그쪽으로 3° 도는 데', hit == null ? '안 돎' : `${hit.toFixed(2)}초 (되튐 ${over.toFixed(0)}°)`, hit != null && hit < 0.75 && over < 12, '0.75초 안, 되튐 12° 안쪽'); }
  // 7-2) 드리프트하다 벽에 박은 것처럼 갑자기 멈춰도 계산이 깨지지 않는지(22차에서 발견해 고침)
  { let bad = false; run(70, 5, (t) => ({ left: 1, up: t > 0.8, space: t > 0.5 && t < 0.8 }), { drift: true, tires: 'semi', each: (t, c) => { if (Math.abs(t - 1.5) < 0.0006 || Math.abs(t - 3) < 0.0006) { c.vx = c.vy = c.r = 0; } if (!Number.isFinite(c.x + c.vx + c.r + c.psi)) { bad = true; return false; } } });
    add('드리프트 중 갑자기 멈춤 → 계산', bad ? '깨짐' : '정상', !bad, '정상'); }
  // 8) 드리프트가 끝난 뒤 직선에서 좌우로 톡톡 → 금방 풀리는지(21차)
  { let off = null; run(70, 5, (t) => (t < 2 ? { left: 1, space: t > 0.3 && t < 0.55, up: t > 0.55 } : { up: 1, right: (t * 1000) % 500 < 170, left: (t * 1000) % 500 > 250 && (t * 1000) % 500 < 420 }), { drift: true, tires: 'street', each: (t, c) => { if (t > 2 && !c.driftLatched) { off = t - 2; return false; } } });
    add('드리프트 뒤 직선에서 좌우로 톡톡 → 풀리기까지', off == null ? '안 풀림' : `${off.toFixed(1)}초`, off != null && off < 1.3, '1.3초 안쪽'); }
}
// 9) 아무렇게나 누르기(사이드·Shift 섞어서 12초씩) → 스핀 횟수
for (const drift of formula ? [false] : [false, true]) {
  let spins = 0, max = 0; const N = 24;
  for (let sd = 1; sd <= N; sd++) {
    let s = sd * 7919, next = 0, k = {}, spun = false;
    const r = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
    run(60 + r() * 120, 12, (t) => { if (t >= next) { next = t + 0.15 + r() * 0.7; const q = r(), w = r(); k = { up: q < 0.6, down: q > 0.8, left: w >= 0.35 && w < 0.675, right: w >= 0.675, shift: r() < 0.35, space: r() < 0.15 }; if (k.space && drift) k.shift = false; } return k; },      // Shift+사이드를 길게 당기는 건 일부러 도는 조작이라 뺀다
      { drift, tires: sd % 2 ? 'semi' : 'street', each: (t, c) => { if (c.speed > 8) { const b = Math.abs(Math.atan2(c.lateral, c.forward)) * DEG; max = Math.max(max, b); if (b > (drift ? 85 : 75)) { spun = true; return false; } } } });
    if (spun) spins++;
  }
  add(`${drift ? '드리프트' : '그립'} 모드 아무렇게나 누르기 → 스핀`, `${spins}/${N} (최대 ${max.toFixed(0)}°)`, spins === 0, '0번');
}
// 10) 핸들 복원력 단계: 20° 미끄러진 채 핸들을 놓으면 몇 초 만에 펴지나(그립 모드 보조 끄고 복원력만)
{ const p = applyTire(CARS[key], 'semi'), out = [];
  for (const level of [1, 2, 3, 4, 5]) {
    const c = new Car(p), a = { ...makeAssists(false, p, { tires: 'semi', counterLevel: level }), esc: false, escPreLatch: false }; let done = null;
    const b = 20 / DEG; c.vx = Math.cos(-b) * 19; c.vy = Math.sin(-b) * 19; c.r = 0.5; c.gear = 3; for (const w of c.wheels) w.omega = 19 / p.wheelRadius;
    for (let n = 0; n < 6000 && done == null; n++) { c.step(0.001, { throttle: 0.3, brake: 0, steer: 0, handbrake: 0 }, a, () => ASPHALT); if (n > 200 && body(c) < 3 && Math.abs(c.r) < 0.15) done = n / 1000; }
    out.push(done == null ? '못 잡음' : done.toFixed(1) + '초');
  }
  add('20° 미끄러진 뒤 핸들 놓기 (복원력 1~5단계)', out.join(' · '), out[2] !== '못 잡음', '3단계(기본)가 잡음'); }
// 11) 후진
{ let m = 0; const c = run(0, 4, (t) => ({ down: 1, left: t > 1.5 }), { each: (t, c) => { if (c.dir < 0) m = Math.max(m, Math.abs(c.wheels[2].alpha) * DEG); } });
  add('후진 → 속도 · 뒤 미끄럼', `${(-c.forward * 3.6).toFixed(0)}km/h · ${m.toFixed(0)}°`, -c.forward * 3.6 > 15 && m < 20, '25km/h쯤'); }
// 12) 벽
{ const track = buildTrack(MAPS.practice), p = CARS[key], a = makeAssists(false, p, {}), out = []; let ok = true;
  for (const [ang, kmh] of [[15, 100], [35, 80], [90, 50]]) {
    const c = new Car(p), i0 = 40, s0 = track.samples[i0], psi = Math.atan2(s0.ty, s0.tx) - ang / DEG; let idx = i0, hit = null, after = null;
    c.reset(s0.x, s0.y, psi); c.vx = Math.cos(psi) * kmh / 3.6; c.vy = Math.sin(psi) * kmh / 3.6; for (const w of c.wheels) w.omega = kmh / 3.6 / p.wheelRadius; c.gear = 3;
    for (let n = 0; n < 3000; n++) { idx = track.nearest(c.x, c.y, idx); c.step(0.001, { throttle: 0, brake: 0, steer: 0, handbrake: 0 }, a, () => ASPHALT); if (collideWalls(c, track, idx) > 0 && hit === null) hit = n; if (hit !== null && after === null && n - hit > 150) after = c.speed * 3.6; const lat = track.lateral(idx, c.x, c.y); if (Math.abs(lat) - (lat > 0 ? track.wallL[idx] : track.wallR[idx]) > 0.05) ok = false; }
    out.push(`${ang}° ${kmh}→${after == null ? '-' : after.toFixed(0)}`);
  }
  add('벽 충돌 뒤 속도(km/h)', out.join(' · '), ok, '안 뚫림'); }

console.log(CARS[key].name);
console.table(rows);
const bad = rows.filter((r) => r.결과.includes('실패'));
console.log(bad.length ? `실패 ${bad.length}개` : '모두 통과');
