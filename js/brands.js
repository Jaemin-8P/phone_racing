// 후원사 로고·팀 엠블럼·번호 글자(assets/brands.webp)와 나라별 번호판(assets/plates.webp)을 불러와 캔버스에 찍는다(27차).
// 이름·무늬·번호는 전부 이 게임에서 지어낸 것이다(실제 회사·팀의 로고나 실제로 발급되는 번호가 아니다).
import * as THREE from 'three';
import { BR } from './data/brands.js';

const get = (f) => new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => { console.warn('그림을 못 불러옴:', f); ok(null); }; i.src = new URL(`../assets/${f}`, import.meta.url).href; });
export const brands = get('brands.webp');

// 한 가지 색으로 바꾼 조각(번호·단색 로고)
const tinted = new Map();
function piece(img, n, tint) {
  const [x, y, w, h] = BR[n]; if (!tint) return [img, x, y, w, h];
  const k = n + tint; let c = tinted.get(k); if (!c) { c = document.createElement('canvas'); c.width = Math.ceil(w); c.height = Math.ceil(h); const g = c.getContext('2d'); g.drawImage(img, x, y, w, h, 0, 0, c.width, c.height); g.globalCompositeOperation = 'source-in'; g.fillStyle = tint; g.fillRect(0, 0, c.width, c.height); tinted.set(k, c); }
  return [c, 0, 0, c.width, c.height];
}
export const aspect = (n) => BR[n][2] / BR[n][3];
// 가운데 (x, y)에 높이 h로 찍는다. a 돌린 각, max 최대 폭, sx 가로로 늘리기, tint 한 가지 색으로
export function stamp(g, img, n, x, y, h, { a = 0, max = 0, sx = 1, tint = null } = {}) {
  if (!img) return; const q = piece(img, n, tint); let w = h * aspect(n) * sx; if (max && w > max) { h *= max / w; w = max; }
  g.save(); g.translate(x, y); if (a) g.rotate(a); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high'; g.drawImage(...q, -w / 2, -h / 2, w, h); g.restore();
}

// ── 번호판: 차마다 그 차를 만든 나라의 번호판. [칸 x, y, 폭, 높이, 실제 폭 m, 실제 높이 m]
const JP = (i) => [i * 330, 0, 330, 165, 0.33, 0.165], LG = (i) => [(i % 3) * 520, 165 + Math.floor(i / 3) * 110, 520, 110, 0.52, 0.11];
export const PLATES = { ae86: [JP(0), JP(0)], mx5: [JP(1), JP(1)], s15: [JP(2), JP(2)], gryaris: [JP(3), JP(3)], evox: [JP(4), JP(4)], ioniq5n: [LG(0), LG(0)], gt3rs: [LG(1), LG(1)], m4: [LG(2), LG(2)], '720s': [LG(3), LG(4)] };      // [앞, 뒤]
export const TRAFFIC_PLATES = { n: 24, cols: 6, x: 0, y: 385, w: 208, h: 44 };
export const PLATE_W = 1650, PLATE_H = 561;
const plateImg = get('plates.webp'); let plate = null;
export const plateReady = plateImg.then(() => 1);
export function plateTexture() {
  if (plate) return plate; plate = new THREE.Texture(); plate.colorSpace = THREE.SRGBColorSpace; plate.anisotropy = 8;
  plateImg.then((i) => { if (!i) return; plate.image = i; plate.needsUpdate = true; }); return plate;
}
// 칸 하나를 입힌 네모판(가장자리에서 옆 칸이 번지지 않게 1점 안쪽)
export function plateGeo([x, y, w, h, W, H]) {
  const g = new THREE.PlaneGeometry(W, H), u = g.attributes.uv; for (let i = 0; i < 4; i++) u.setXY(i, (x + 1 + u.getX(i) * (w - 2)) / PLATE_W, 1 - (y + 1 + (1 - u.getY(i)) * (h - 2)) / PLATE_H); return g;
}
