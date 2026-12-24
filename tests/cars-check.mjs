// 차마다 실제 제원과 비교: node tests/cars-check.mjs [차 키,…]
// ① 게임용 배율(FEEL: 접지력·다운포스·출발 부스트)을 뺀 차가 실제 성능과 맞는지  ② 배율을 넣은 게임 속 성능
// '실제' 는 제조사 공개값·시험 기록(설계서에 출처)
import { CARS, applyTire, realCar } from '../js/data/cars.js';
import { accelTest, brakeTest, cornerTest, agilityTest } from '../js/physics/measure.js';

const REAL = {   // [0→100 초, 0→200 초, 최고속 km/h, 100→0 m]
  ae86: ['8.5', '-', '195~200', ''], mx5: ['6.5', '-', '214', '37'], s15: ['6.0', '-', '235', ''], gryaris: ['5.2', '-', '230', '35'], evox: ['5.2', '21~26', '242', '37'],
  ioniq5n: ['3.4', '11.0', '260', ''], gt3rs: ['3.2', '10.6', '296', '30'], '720s': ['2.9', '7.8', '341', '30'], m4: ['3.9', '12.5', '290', '34'],
};
const only = process.argv[2] ? process.argv[2].split(',') : Object.keys(CARS), real = [], game = [];
for (const k of only) {
  const r = REAL[k];
  if (r) {
    const c = realCar(CARS[k]), street = applyTire(c, 'street'), semi = applyTire(c, 'semi'), a = accelTest(semi);
    real.push({ 차: CARS[k].short, '0→100': a.t100.toFixed(1), 실제: r[0], '0→200': a.t200 ? a.t200.toFixed(1) : '-', '실제 ': r[1], 최고속: a.vmax.toFixed(0), '실제  ': r[2], '100→0(일반/세미)': `${brakeTest(street).toFixed(1)} / ${brakeTest(semi).toFixed(1)}`, '실제   ': r[3] });
  }
  const semi = applyTire(CARS[k], 'semi'), a = accelTest(semi), g = [50, 80, 120, 170].map((v) => cornerTest(semi, v));
  game.push({ 차: CARS[k].short, '0→100': a.t100.toFixed(1), 최고속: a.vmax.toFixed(0), '100→0': brakeTest(semi).toFixed(1), '코너 G 50·80·120·170': g.map((x) => x.g.toFixed(2)).join(' '), '차체 옆각': g.map((x) => x.slip.toFixed(0)).join(' '), 반응: agilityTest(semi).t90.toFixed(2) });
}
console.log('① 배율을 뺀 차 vs 실제 제원'); console.table(real);
console.log('② 게임 속 성능(세미슬릭)'); console.table(game);
