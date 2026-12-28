// 맵 목록: 실제 맵(places.js)과 숫자로 직접 그린 연습장 두 개.
import { PLACES } from './places.js';

export const MAP_CLASSES = {
  f1: { name: 'F1 서킷', desc: '그랑프리가 열린 서킷 전부. 지금은 없어진 곳도 있어요' },
  touge: { name: '산길', desc: '실제 고갯길과 힐클라임 코스. 출발점과 도착점이 따로 있어요' },
  city: { name: '도시', desc: '실제 도로와 건물 배치. 바다 위 다리와 네온 도시까지' },
  highway: { name: '고속도로', desc: '휴게소에서 휴게소까지. 달리는 차들을 피해서 도착하세요' },
  free: { name: '연습장', desc: '차를 익히고 드리프트를 연습하는 곳' },
};

// 숲이 유난히 짙거나 옅은 곳(0~1)
const WOOD = { monza: 0.66, hockenheim: 0.62, hockenheimold: 0.93, spa: 0.72, spaold: 0.62, nordschleife: 0.80, suzuka: 0.52, zolder: 0.72, tremblant: 0.86, mosport: 0.70, watkinsglen: 0.66, bremgarten: 0.93, brandshatch: 0.60, montreal: 0.45, avus: 0.80, montjuic: 0.55, rouen: 0.70, charade: 0.55, anderstorp: 0.66, spielberg: 0.50, osterreichring: 0.52, fuji: 0.62, aida: 0.82, imola: 0.46, mugello: 0.52, nurburgring: 0.60, interlagos: 0.28, sepang: 0.55, monsanto: 0.75, silverstone: 0.24, donington: 0.42, paulricard: 0.42, magnycours: 0.35, dijon: 0.5 };
// 길 폭(32차): 옆으로 지나가고, U턴을 드리프트로 돌 수 있게 실제보다 넓게. track.js의 roomy()가 쓴다
// k 배율, lo·hi 가장 좁은·넓은 폭(m), more U턴에서 더 넓히는 폭, inner U턴 안쪽에 남기는 반경
const ROOM = {
  gp: { k: 1.38, lo: 17.5, hi: 21, more: 2.5, inner: 4.5 }, classic: { k: 1.42, lo: 17, hi: 20.5, more: 2.5, inner: 4.5 }, street: { k: 1.38, lo: 15.5, hi: 18, more: 2.5, inner: 3.5 }, road: { k: 1.5, lo: 14, hi: 17, more: 3, inner: 4.5 }, air: { k: 1.4, lo: 17, hi: 19, more: 2, inner: 4.5 },
  touge: { k: 1.78, lo: 12.6, hi: 14, more: 7, inner: 5.5, reach: 9 }, city: { k: 1.44, lo: 14.6, hi: 17.5, more: 3, inner: 4 }, highway: { k: 1.25, lo: 18.25, hi: 18.25, more: 0, inner: 4 },
};
for (const k in PLACES) { const p = PLACES[k], r = ROOM[p.edge]; if (!r) continue; p.room = r; p.w0 = p.w; if (p.w) p.w = +Math.min(Math.max(r.hi, p.w), Math.max(r.lo, p.w * r.k)).toFixed(2); p.version = 2; if (p.edge === 'highway') { p.lanes = 5; p.version = 3; } }      // 3: 38차에 갓길이 끊기고 공사 구간이 생겨서 기록을 새로 시작
for (const k in WOOD) if (PLACES[k]) PLACES[k].wood = WOOD[k];
// 고속도로 양 끝(27차): 길을 더 이어서 터널로 들어가게. 서해안은 도착한 섬 너머로 다리가 계속 이어져 건너편 땅까지 간다
for (const p of Object.values(PLACES)) if (p.cls === 'touge') p.pre = 56;      // 산길: 출발선 앞 길을 56m 늘려서 여덟 대가 10m씩 떨어져 선다(37차: 2.6m씩이라 거의 붙어 있었다). 기록과는 상관없다
Object.assign(PLACES.geumgang, { lead: 380, tail: 420 }); Object.assign(PLACES.seohae, { lead: 380, tail: 1900, tailSl: -0.006, island: 1, land2: 460 });

PLACES.gwangan.beach = 105;      // 광안리 모래사장: 물가에서 이만큼(m)은 모래

// 날씨별 노면 젖음(0 마름 ~ 1 흠뻑). 물리와 화면이 같이 쓴다
export const WET = { rain: 1, storm: 1, rainlight: 0.6, fog: 0.25 };

export const MAPS = {
  ...PLACES,
  practice: {
    key: 'practice', name: '연습 서킷', cls: 'free', edge: 'classic', land: 'green', tree: 'broad', wx: 'fair', time: 'noon', relief: 6,
    tag: '모든 코너가 고르게 섞인 기본 코스',
    version: 6,                // 모양·크기를 바꾸면 올린다(최고 랩 기록이 따로 저장됨)
    scale: 1.6,                // 제어점 전체 크기 배율. 1 = 약 700m, 1.6 = 약 1.1km
    width: 20,                 // m, 도로 폭(실제 서킷은 보통 12~15m, 32차에서 15 → 20)
    points: [
      [0, 0], [90, 0], [175, 0], [214, 12], [226, 46], [205, 77], [167, 82], [136, 68],
      [108, 60], [58.3, 81.7],
      // 세 번째 코너(긴 왼쪽): 반경이 고르게(약 59m) 원 위에 놓은 점들. 예전엔 끝에서 31m로 확 좁아졌다(19차에서 폄)
      [40.9, 104.7], [30, 114.1], [16.4, 118.6], [2.1, 117.5], [-10.7, 110.9], [-20, 100],
      [-27.6, 81], [-41, 56],
      // 마지막 코너: 반경 약 48m 원 위에
      [-43, 30], [-40.7, 18.5], [-34.2, 8.8], [-24.5, 2.3], [-13, 0],
    ],
  },
  drift: {
    key: 'drift', name: '빙글 드리프트 파크', cls: 'free', edge: 'classic', land: 'park', tree: 'broad', wx: 'clear', time: 'golden', relief: 4,
    tag: '같은 반경 코너가 S자로 이어지는 드리프트 연습장',
    version: 2, width: 23, ease: 14, start: 0.5,
    poly: [
      [-60, 0, 40], [150, 0, 40], [165, 100, 38], [80, 118, 36], [92, 205, 38], [-10, 222, 40], [-32, 128, 34], [-110, 110, 38],
    ],
  },
};
