// 그래픽 자동 조절(25차): 끊기지 않는 게 먼저. 모니터가 보여줄 수 있는 만큼(최대 120프레임) 부드러워질 때까지 화질을 단계로 내리고,
// 충분히 여유가 있을 때만 다시 올린다. 올렸다가 느려지면 그 단계는 한동안 다시 시도하지 않아서, 화질과 프레임이 오르락내리락하지 않는다.
// 단계: [해상도 배율, 나무·소품이 보이는 거리]
const LV = [[1, 1], [0.9, 1], [0.8, 0.85], [0.72, 0.7], [0.64, 0.55], [0.56, 0.4], [0.5, 0.3]];

export class Pace {
  constructor(level = 1) { this.lv = Math.min(LV.length - 1, Math.max(0, level | 0)); this.hz = 60; this.t = this.n = this.calm = 0; this.skip = 1; this.clock = this.block = this.raised = 0; this.wait = 90; this.at = {}; }
  get scale() { return LV[this.lv][0]; }
  get detail() { return LV[this.lv][1]; }
  get goal() { return this.lv < 4 ? Math.max(56, Math.min(this.hz, 120) * 0.84) : 55; }     // 고해상도를 포기하면서까지 120을 쫓지는 않는다
  // 차고처럼 가벼운 화면에서 모니터 주사율 알아내기
  peek(dt) { if (dt > 0.24) { this.t = this.n = 0; return; } this.t += dt; if (++this.n >= 60) { const f = this.n / this.t; if (f > this.hz) this.hz = Math.min(165, f); this.t = this.n = 0; } }
  // 달리기 시작: 처음 몇 초는 셰이더를 준비하느라 끊기니 세지 않는다
  start() { this.t = this.n = this.calm = 0; this.skip = 2; this.raised = 0; }
  // 매 프레임. 단계가 바뀌면 true
  tick(dt) {
    this.clock += dt; if (dt > 0.24) { this.skip = 1; return false; }                           // 창을 벗어났거나 맵을 불러온 직후는 세지 않는다
    this.t += dt; this.n++; if (this.t < 1.5) return false;
    const fps = this.fps = this.n / this.t; this.t = 0; this.n = 0; if (this.skip) { this.skip--; return false; }
    if (fps > this.hz) this.hz = Math.min(165, fps);
    const need = this.goal; this.at[this.lv] = fps;
    if (fps < need) {
      this.calm = 0; if (this.lv >= LV.length - 1) return false;
      const up = this.at[this.lv - 2]; if (this.lv >= 2 && up && fps < up * 1.04 && fps > 50) return false;     // 화질을 내려도 빨라지지 않으면(그래픽이 아니라 다른 게 느린 것) 더 내리지 않는다
      if (this.raised && this.clock - this.raised < 8) { this.block = this.clock + this.wait; this.wait = Math.min(600, this.wait * 2); }
      this.lv = Math.min(LV.length - 1, this.lv + (fps < need * 0.66 ? 2 : 1)); this.skip = 1; this.raised = 0; return true;
    }
    this.calm = fps > Math.min(this.hz * 0.96, 118) ? this.calm + 1 : 0;
    if (this.calm >= 6 && this.lv > 0 && this.clock > this.block) { this.lv--; this.calm = 0; this.skip = 1; this.raised = this.clock; return true; }
    return false;
  }
}

// 지금 그림을 그리는 그래픽 카드 이름. 노트북은 브라우저가 내장 그래픽으로 돌고 있는 경우가 많다
export function gpuInfo(gl) {
  let s = ''; try { const e = gl.getExtension('WEBGL_debug_renderer_info'); s = String(gl.getParameter(e ? e.UNMASKED_RENDERER_WEBGL : gl.RENDERER) || ''); } catch (_) { /* 이름을 숨기는 브라우저 */ }
  const m = s.match(/^ANGLE \((.*)\)$/); let n = m ? m[1].split(', ').slice(1, 2)[0] || m[1] : s; n = n.replace(/\s*\(0x[0-9a-f]+\).*$/i, '').replace(/ (Direct3D|OpenGL|Vulkan|vs_).*$/i, '').replace(/\((R|TM)\)/gi, '').replace(/\s+/g, ' ').trim();
  const card = /GeForce|RTX|GTX|Quadro|Radeon (RX|Pro)|Arc A\d|Arc B\d/i.test(n), soft = /SwiftShader|Basic Render|llvmpipe/i.test(s), inner = !card && !soft && /Intel|UHD|Iris|Arc|Radeon|Vega/i.test(n);
  return { name: n || '알 수 없음', inner, soft };
}
