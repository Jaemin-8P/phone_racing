// 실제 맵의 좌표 파일 읽기(브라우저에서는 fetch, node 시험에서는 파일). 한 번 읽은 파일은 기억해 둔다.
const cache = {};
const node = typeof window === 'undefined' && typeof process !== 'undefined';
async function read(name, type) {
  const url = new URL(`../../assets/geo/${name}`, import.meta.url);
  if (node) { const fs = await import('node:fs/promises'), b = await fs.readFile(url); return type === 'json' ? JSON.parse(b.toString('utf8')) : b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); }
  const r = await fetch(url); if (!r.ok) throw new Error(`맵 파일을 못 읽었어요: ${name} (${r.status})`);
  return type === 'json' ? r.json() : r.arrayBuffer();
}
const get = (name, type) => (cache[name] ||= read(name, type).catch((e) => { delete cache[name]; throw e; }));

// 맵의 길 좌표. 연습장 맵처럼 숫자로 적은 맵은 null
export async function loadGeo(def) { return def.geo ? (await get(def.geo === 'f1' ? 'f1.json' : 'road.json', 'json'))[def.key] : null; }
// 실제 건물·녹지·해안선(도시 맵과 모나코)
export async function loadCity(key) { return (await get('city.json', 'json'))[key]; }
// 산길의 땅: mt_<맵>.bin 하나에 [높이 자료 길이, 높이 자료(gzip), 위성 사진(jpg)]이 이어 붙어 있다(39차)
const mount = async (key) => { const b = await get(`mt_${key}.bin`, 'bin'), n = new DataView(b).getUint32(0, true); return [new Uint8Array(b, 4, n), new Uint8Array(b, 4 + n)]; };
export async function loadPhoto(key) { return new Blob([(await mount(key))[1]], { type: 'image/jpeg' }); }
// 실제 산 높이(가까운 곳 12m, 먼 곳 180m 격자)
export async function loadTerrain(key) {
  const [zip] = await mount(key);
  const raw = await new Response(new Blob([zip]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  const n = new DataView(raw).getUint32(0, true), h = JSON.parse(new TextDecoder().decode(new Uint8Array(raw, 4, n)));
  let o = 4 + n;
  const grid = ([x0, y0, nx, ny, cell]) => {              // x0, y0: 왼쪽 위(북서쪽) 모서리. 행이 내려갈수록 남쪽
    const q = new Int16Array(raw, o, nx * ny), z = new Float32Array(nx * ny); o += nx * ny * 2;
    for (let j = 0, r0 = 0; j < ny; j++) { r0 = (j ? r0 : 0) + q[j * nx]; let c = r0; z[j * nx] = c / h.k; for (let i = 1; i < nx; i++) { c += q[j * nx + i]; z[j * nx + i] = c / h.k; } }
    const at = (x, y) => { const u = Math.min(nx - 1.001, Math.max(0, (x - x0) / cell)), v = Math.min(ny - 1.001, Math.max(0, (y0 - y) / cell)), i = u | 0, j = v | 0, a = u - i, b = v - j, k = j * nx + i; return (z[k] * (1 - a) + z[k + 1] * a) * (1 - b) + (z[k + nx] * (1 - a) + z[k + nx + 1] * a) * b; };
    return { x0, y0, nx, ny, cell, z, at, has: (x, y) => x > x0 && y < y0 && x < x0 + (nx - 1) * cell && y > y0 - (ny - 1) * cell };
  };
  return { near: grid(h.near), far: grid(h.far), zmin: h.zmin };
}
