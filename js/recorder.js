// 주행 기록기: 최근 15초를 계속 기억해 두다가, F 키(또는 폰의 '기록' 버튼)를 누르면 CSV 파일로 저장한다.
// 그 파일을 채팅에 올리면 "그때 정확히 무슨 일이 있었는지"(입력, 앞바퀴 각도, 미끄러짐 등)를 숫자로 볼 수 있다.

const SECONDS = 15, RATE = 60;
const R2D = 180 / Math.PI;

export class Recorder {
  constructor() {
    this.rows = [];
    this.timer = 0;
    this.t = 0;
  }

  // 매 프레임 호출. dt 누적해서 1/60초마다 한 줄
  push(dt, car, inp, src, assists, trackIdx) {
    this.t += dt;
    this.timer += dt;
    if (this.timer < 1 / RATE) return;
    this.timer = 0;
    const w = car.wheels;
    const uu = Math.max(Math.abs(car.forward), 1);
    this.rows.push([
      this.t.toFixed(3), src,
      (car.forward * 3.6).toFixed(1), car.dir < 0 ? 'R' : car.gear, Math.round(car.rpm),
      inp.steer.toFixed(3), inp.throttle.toFixed(2), inp.brake.toFixed(2), inp.handbrake ? 1 : 0,
      (car.delta * R2D).toFixed(2), ((car.counter || 0) * R2D).toFixed(2),
      (Math.atan2(car.lateral, uu) * R2D).toFixed(1), car.r.toFixed(3),
      (car.accelLat / 9.81).toFixed(2), (car.accelLong / 9.81).toFixed(2),
      car.tcsCut.toFixed(2), ((car.noseT || 0) * 57.3).toFixed(1), car.absActive ? 1 : 0, car.drifting ? 1 : 0, car.driftLatched ? 1 : 0, ((car.turnA || 0) / 9.81).toFixed(2),
      ...w.map((x) => x.surface || ''),
      ...w.map((x) => x.rho.toFixed(2)),
      ...w.map((x) => x.kappa.toFixed(3)),
      ...w.map((x) => (x.alpha * R2D).toFixed(1)),
      ...w.map((x) => Math.round(x.fz)),
      assists.tcs ? 1 : 0, assists.driftAssist ? 1 : 0, assists.speedSteer ? 1 : 0, assists.autoCounter ? 1 : 0,
      car.x.toFixed(1), car.y.toFixed(1), trackIdx,
    ]);
    const max = SECONDS * RATE;
    if (this.rows.length > max) this.rows.splice(0, this.rows.length - max);
  }

  save(extra = '') {
    const W = ['FL', 'FR', 'RL', 'RR'];
    const head = ['time_s', 'input_src', 'speed_kmh', 'gear', 'rpm',
      'steer_in', 'throttle_in', 'brake_in', 'handbrake',
      'front_wheel_deg', 'auto_counter_deg', 'body_slip_deg', 'yaw_rate',
      'lat_g', 'long_g', 'tcs_cut', 'drift_target_deg', 'abs_on', 'drifting', 'drift_latched', 'turn_assist_g',
      ...W.map((k) => 'surface_' + k), ...W.map((k) => 'grip_use_' + k), ...W.map((k) => 'kappa_' + k),
      ...W.map((k) => 'slip_angle_deg_' + k), ...W.map((k) => 'load_N_' + k),
      'set_tcs', 'set_drift_assist', 'set_steer_assist', 'set_auto_counter', 'x', 'y', 'track_idx'];
    const csv = [head.join(','), ...this.rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([(extra ? '# ' + extra + '\n' : '') + csv], { type: 'text/csv' });
    const a = document.createElement('a');
    const d = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    a.download = `phone-racer-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}.csv`;
    a.href = URL.createObjectURL(blob);
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
    return a.download;
  }
}
