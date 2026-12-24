// 자동으로 만든 파일: node tools/make-stats.mjs (봇이 게임과 같은 물리로 직접 달린 결과. 세미슬릭 타이어)
// LAPS: 실제 성능 랩타임(초), LAPS_EVEN: 균형 맞추기를 켰을 때, BALANCE: 균형용 출력·그립 배율, SPEC: 측정한 성능
export const SPEC = {
 "ae86": {
  "t100": 8.18,
  "vmax": 199,
  "brake": 30,
  "g60": 1.1,
  "g170": 1.17,
  "turn": 0.122
 },
 "mx5": {
  "t100": 6.25,
  "vmax": 220,
  "brake": 28.2,
  "g60": 1.17,
  "g170": 1.25,
  "turn": 0.124
 },
 "s15": {
  "t100": 5.64,
  "vmax": 232,
  "brake": 28.7,
  "g60": 1.16,
  "g170": 1.2,
  "turn": 0.135
 },
 "gryaris": {
  "t100": 5.18,
  "vmax": 227,
  "brake": 27.5,
  "g60": 1.22,
  "g170": 1.27,
  "turn": 0.121
 },
 "evox": {
  "t100": 5.26,
  "vmax": 242,
  "brake": 27.2,
  "g60": 1.24,
  "g170": 1.31,
  "turn": 0.145
 },
 "ioniq5n": {
  "t100": 3.53,
  "vmax": 257,
  "brake": 28.2,
  "g60": 1.16,
  "g170": 1.2,
  "turn": 0.145
 },
 "gt3rs": {
  "t100": 3.13,
  "vmax": 296,
  "brake": 26.3,
  "g60": 1.19,
  "g170": 1.41,
  "turn": 0.158
 },
 "720s": {
  "t100": 2.91,
  "vmax": 345,
  "brake": 26.8,
  "g60": 1.23,
  "g170": 1.34,
  "turn": 0.141
 },
 "m4": {
  "t100": 4.18,
  "vmax": 287,
  "brake": 27.4,
  "g60": 1.2,
  "g170": 1.26,
  "turn": 0.151
 },
 "rb19": {
  "t100": 2.8,
  "vmax": 322,
  "brake": 19.9,
  "g60": 1.62,
  "g170": 2.62,
  "turn": 0.175
 },
 "fw45": {
  "t100": 2.76,
  "vmax": 341,
  "brake": 19.9,
  "g60": 1.64,
  "g170": 2.57,
  "turn": 0.177
 },
 "mcl38": {
  "t100": 2.94,
  "vmax": 312,
  "brake": 20.3,
  "g60": 1.58,
  "g170": 2.69,
  "turn": 0.172
 },
 "sf23": {
  "t100": 2.7,
  "vmax": 316,
  "brake": 19.3,
  "g60": 1.67,
  "g170": 2.58,
  "turn": 0.177
 }
};
export const BALANCE = {
 "ae86": {
  "power": 1.718,
  "grip": 1.227
 },
 "mx5": {
  "power": 1.384,
  "grip": 1.054
 },
 "s15": {
  "power": 1.211,
  "grip": 1.123
 },
 "gryaris": {
  "power": 1.079,
  "grip": 1.008
 },
 "evox": {
  "power": 1.229,
  "grip": 0.899
 },
 "ioniq5n": {
  "power": 0.833,
  "grip": 0.865
 },
 "gt3rs": {
  "power": 0.722,
  "grip": 0.968
 },
 "720s": {
  "power": 0.529,
  "grip": 0.919
 },
 "m4": {
  "power": 0.823,
  "grip": 0.989
 }
};
export const LAPS = {
 "ae86": {
  "practice": 44.29,
  "speed": 84.34,
  "twist": 76.45,
  "wave": 80.45,
  "drift": 36.43,
  "maple": 89.52,
  "cedar": 91.76,
  "dirt": 90.9,
  "downtown": 146.56,
  "neon": 116.14,
  "oldtown": 82.38,
  "harbor": 89.65
 },
 "mx5": {
  "practice": 41.82,
  "speed": 79.78,
  "twist": 71.1,
  "wave": 76.53,
  "drift": 34.54,
  "maple": 85.01,
  "cedar": 85.47,
  "dirt": 85.98,
  "downtown": 136.18,
  "neon": 108.83,
  "oldtown": 76.34,
  "harbor": 84.72
 },
 "s15": {
  "practice": 41.36,
  "speed": 78.45,
  "twist": 70.78,
  "wave": 76.11,
  "drift": 34.26,
  "maple": 84.66,
  "cedar": 85.81,
  "dirt": 100.59,
  "downtown": 134.05,
  "neon": 108.05,
  "oldtown": 76.19,
  "harbor": 84.72
 },
 "gryaris": {
  "practice": 40.08,
  "speed": 76.43,
  "twist": 67.55,
  "wave": 73.92,
  "drift": 33.54,
  "maple": 82.38,
  "cedar": 80.38,
  "dirt": 81.86,
  "downtown": 130.75,
  "neon": 102.72,
  "oldtown": 72.24,
  "harbor": 81.04
 },
 "evox": {
  "practice": 39.84,
  "speed": 75.92,
  "twist": 66.21,
  "wave": 73.52,
  "drift": 33.15,
  "maple": 81.12,
  "cedar": 79.12,
  "dirt": 81.2,
  "downtown": 127.28,
  "neon": 100.56,
  "oldtown": 70.5,
  "harbor": 80.19
 },
 "ioniq5n": {
  "practice": 37.49,
  "speed": 70.27,
  "twist": 61.58,
  "wave": 71.04,
  "drift": 31.3,
  "maple": 77.7,
  "cedar": 74.91,
  "dirt": 76.86,
  "downtown": 113.52,
  "neon": 92.82,
  "oldtown": 65.81,
  "harbor": 74.91
 },
 "gt3rs": {
  "practice": 37.3,
  "speed": 69.2,
  "twist": 63.84,
  "wave": 69.33,
  "drift": 31.44,
  "maple": 78.99,
  "cedar": 79.49,
  "dirt": 86.61,
  "downtown": 117.01,
  "neon": 91.94,
  "oldtown": 70.32,
  "harbor": 76.37
 },
 "720s": {
  "practice": 36.06,
  "speed": 66.14,
  "twist": 61.5,
  "wave": 67.46,
  "drift": 30.54,
  "maple": 77.07,
  "cedar": 77.22,
  "dirt": 82.92,
  "downtown": 111.78,
  "neon": 88.53,
  "oldtown": 67.49,
  "harbor": 73.94
 },
 "m4": {
  "practice": 38.16,
  "speed": 73.49,
  "twist": 64.72,
  "wave": 71.33,
  "drift": 32.18,
  "maple": 79.94,
  "cedar": 79.73,
  "dirt": 86.29,
  "downtown": 120.18,
  "neon": 95.09,
  "oldtown": 70.29,
  "harbor": 77.57
 },
 "rb19": {
  "practice": 29.65,
  "speed": 50.86,
  "twist": 55.17,
  "wave": 50.14,
  "drift": 25.92
 },
 "fw45": {
  "practice": 29.6,
  "speed": 50.72,
  "twist": 54.82,
  "wave": 50.38,
  "drift": 25.84
 },
 "mcl38": {
  "practice": 29.86,
  "speed": 50.94,
  "twist": 56.1,
  "wave": 49.73,
  "drift": 26.18
 },
 "sf23": {
  "practice": 29.47,
  "speed": 51.09,
  "twist": 54.3,
  "wave": 50.46,
  "drift": 25.68
 }
};
export const LAPS_EVEN = {
 "ae86": {
  "practice": 38.93,
  "speed": 77.46,
  "twist": 67.33,
  "wave": 71.86,
  "drift": 32.72,
  "maple": 80.32,
  "cedar": 81.55,
  "dirt": 84.76,
  "downtown": 128.34,
  "neon": 99.06,
  "oldtown": 73.33,
  "harbor": 79.44
 },
 "mx5": {
  "practice": 39.5,
  "speed": 74.99,
  "twist": 67.01,
  "wave": 72.98,
  "drift": 32.88,
  "maple": 81.3,
  "cedar": 81.15,
  "dirt": 82.58,
  "downtown": 127.01,
  "neon": 99.74,
  "oldtown": 72.24,
  "harbor": 79.76
 },
 "s15": {
  "practice": 39.22,
  "speed": 74.22,
  "twist": 67.06,
  "wave": 72.11,
  "drift": 32.43,
  "maple": 80.26,
  "cedar": 81.46,
  "dirt": 87.92,
  "downtown": 126.99,
  "neon": 101.78,
  "oldtown": 72.48,
  "harbor": 79.82
 },
 "gryaris": {
  "practice": 39.63,
  "speed": 75.33,
  "twist": 66.27,
  "wave": 73.26,
  "drift": 33.2,
  "maple": 81.68,
  "cedar": 79.44,
  "dirt": 81.01,
  "downtown": 129.07,
  "neon": 101.25,
  "oldtown": 71.23,
  "harbor": 80.11
 },
 "evox": {
  "practice": 40,
  "speed": 75.68,
  "twist": 66,
  "wave": 74.48,
  "drift": 33.31,
  "maple": 82.35,
  "cedar": 79.39,
  "dirt": 81.82,
  "downtown": 124.45,
  "neon": 99.94,
  "oldtown": 70.21,
  "harbor": 80.42
 },
 "ioniq5n": {
  "practice": 39.97,
  "speed": 74.94,
  "twist": 65.98,
  "wave": 75.71,
  "drift": 33.47,
  "maple": 83.14,
  "cedar": 80.4,
  "dirt": 82.11,
  "downtown": 121.36,
  "neon": 99.23,
  "oldtown": 70.54,
  "harbor": 80.21
 },
 "gt3rs": {
  "practice": 39.12,
  "speed": 73.22,
  "twist": 66.45,
  "wave": 72.18,
  "drift": 32.93,
  "maple": 81.92,
  "cedar": 81.94,
  "dirt": 88.7,
  "downtown": 123.65,
  "neon": 96.93,
  "oldtown": 72.96,
  "harbor": 79.87
 },
 "720s": {
  "practice": 39.2,
  "speed": 73.44,
  "twist": 66.1,
  "wave": 73.07,
  "drift": 32.98,
  "maple": 82.03,
  "cedar": 81.7,
  "dirt": 89.25,
  "downtown": 122.45,
  "neon": 97.3,
  "oldtown": 72.16,
  "harbor": 79.71
 },
 "m4": {
  "practice": 39.06,
  "speed": 75.78,
  "twist": 65.97,
  "wave": 72.62,
  "drift": 32.8,
  "maple": 81.22,
  "cedar": 80.8,
  "dirt": 88.85,
  "downtown": 123.6,
  "neon": 97.46,
  "oldtown": 71.5,
  "harbor": 79.17
 }
};
