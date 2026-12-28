// 차 모델 파일(assets/cars/<차 키>.bin) 읽기. 파일은 gzip이고, 안에는 [머리말 길이, 머리말(JSON), 숫자들]이 들어 있다
// 포뮬러 네 대는 formula.bin 하나에 이어 붙여 둔다(39차). 맨 앞의 숫자 네 개가 차마다의 길이
// 위치 16비트, 법선·그늘 8비트를 앞 점과의 차이로 적어 둔 것이라 차례로 더하며 푼다. 반쪽만 든 부분은 거울처럼 복사한다
import * as THREE from 'three';

const cache = new Map();
export function carFile(key) {
  if (!cache.has(key)) cache.set(key, load(key).catch((e) => { cache.delete(key); throw e; }));
  return cache.get(key);
}
async function load(key) {
  const n = PACK.indexOf(key); let body;
  if (n < 0) body = (await get(key)).body;
  else { const all = await (pack ||= get('formula').then((r) => r.arrayBuffer()).catch((e) => { pack = null; throw e; })), len = new Uint32Array(all, 0, PACK.length); let o = PACK.length * 4; for (let i = 0; i < n; i++) o += len[i]; body = new Blob([new Uint8Array(all, o, len[n])]).stream(); }
  return parse(await new Response(body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
}
const PACK = ['rb19', 'fw45', 'mcl38', 'sf23']; let pack = null;
async function get(name) { const r = await fetch(new URL(`../assets/cars/${name}.bin`, import.meta.url)); if (!r.ok) throw new Error(`차 모델 파일을 못 읽었어요: assets/cars/${name}.bin (${r.status})`); return r; }
function parse(buf) {
  const B = new Uint8Array(buf), hl = new DataView(buf).getUint32(0, true), head = JSON.parse(new TextDecoder().decode(B.subarray(4, 4 + hl))), groups = {}; let o = 4 + hl;
  for (const p of head.parts) {
    const { nv, nt, b, mir } = p, k = mir ? 2 : 1, n3 = nt * 3, hi = o, lo = o + nv * 3, on = lo + nv * 3, oa = on + nv * 2, i2 = oa + nv, i1 = i2 + n3, i0 = i1 + n3; o = i0 + n3;
    const pos = new Float32Array(nv * 3 * k), nor = new Float32Array(nv * 3 * k), ao = new Float32Array(nv * k), idx = nv * k > 65535 ? new Uint32Array(n3 * k) : new Uint16Array(n3 * k);
    for (let a = 0; a < 3; a++) { let v = 0; const s = b[a + 3] / 65535, t = b[a]; for (let i = 0; i < nv; i++) { v = (v + (B[hi + a * nv + i] << 8) + B[lo + a * nv + i]) & 65535; pos[i * 3 + a] = t + v * s; } }
    let u = 0, w = 0, g = 0; for (let i = 0; i < nv; i++) {
      u = ((u + B[on + i]) << 24) >> 24; w = ((w + B[on + nv + i]) << 24) >> 24; g = (g + B[oa + i]) & 255; let x = u / 127, y = w / 127; const z = 1 - Math.abs(x) - Math.abs(y); if (z < 0) { const t = x; x = (1 - Math.abs(y)) * (x >= 0 ? 1 : -1); y = (1 - Math.abs(t)) * (y >= 0 ? 1 : -1); }
      const l = Math.hypot(x, y, z) || 1; nor[i * 3] = x / l; nor[i * 3 + 1] = y / l; nor[i * 3 + 2] = z / l; ao[i] = g / 255;
    }
    let top = 0; for (let i = 0; i < n3; i++) { const v = top - ((B[i2 + i] << 16) | (B[i1 + i] << 8) | B[i0 + i]); idx[i] = v; if (v >= top) top = v + 1; }
    if (mir) { for (let i = 0; i < nv; i++) { const a = i * 3, c = (nv + i) * 3; pos[c] = pos[a]; pos[c + 1] = pos[a + 1]; pos[c + 2] = -pos[a + 2]; nor[c] = nor[a]; nor[c + 1] = nor[a + 1]; nor[c + 2] = -nor[a + 2]; ao[nv + i] = ao[i]; } for (let i = 0; i < nt; i++) { const a = i * 3, c = (nt + i) * 3; idx[c] = idx[a] + nv; idx[c + 1] = idx[a + 2] + nv; idx[c + 2] = idx[a + 1] + nv; } }
    const q = new THREE.BufferGeometry(); q.setAttribute('position', new THREE.BufferAttribute(pos, 3)); q.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); q.setAttribute('ao', new THREE.BufferAttribute(ao, 1)); q.setIndex(new THREE.BufferAttribute(idx, 1));
    (groups[p.g] ||= {})[p.m] = q;
  }
  return { groups, meta: head.meta };
}
