// 자동으로 만든 파일: node tools/make-stats.mjs (봇이 게임과 같은 물리로 직접 달린 결과. 세미슬릭 타이어)
// LAPS: 실제 성능 랩타임(초), LAPS_EVEN: 균형 맞추기를 켰을 때, BALANCE: 균형용 출력·그립 배율, SPEC: 측정한 성능
export const SPEC = {
 "ae86": {
  "t100": 7,
  "vmax": 199,
  "brake": 22.4,
  "g60": 1.54,
  "g170": 1.61,
  "turn": 0.144
 },
 "mx5": {
  "t100": 5.24,
  "vmax": 219,
  "brake": 21.9,
  "g60": 1.67,
  "g170": 1.73,
  "turn": 0.143
 },
 "s15": {
  "t100": 4.81,
  "vmax": 232,
  "brake": 21.9,
  "g60": 1.63,
  "g170": 1.68,
  "turn": 0.162
 },
 "gryaris": {
  "t100": 4.53,
  "vmax": 227,
  "brake": 21.8,
  "g60": 1.75,
  "g170": 1.81,
  "turn": 0.153
 },
 "evox": {
  "t100": 4.55,
  "vmax": 242,
  "brake": 21.7,
  "g60": 1.75,
  "g170": 1.83,
  "turn": 0.168
 },
 "ioniq5n": {
  "t100": 3.22,
  "vmax": 257,
  "brake": 21.2,
  "g60": 1.65,
  "g170": 1.68,
  "turn": 0.167
 },
 "gt3rs": {
  "t100": 2.68,
  "vmax": 290,
  "brake": 15.2,
  "g60": 2.06,
  "g170": 2.65,
  "turn": 0.183
 },
 "720s": {
  "t100": 2.09,
  "vmax": 344,
  "brake": 16.8,
  "g60": 2.09,
  "g170": 2.39,
  "turn": 0.173
 },
 "m4": {
  "t100": 3.22,
  "vmax": 287,
  "brake": 18.7,
  "g60": 2.01,
  "g170": 2.15,
  "turn": 0.186
 },
 "rb19": {
  "t100": 1.88,
  "vmax": 321,
  "brake": 14.2,
  "g60": 2.3,
  "g170": 3.94,
  "turn": 0.214
 },
 "fw45": {
  "t100": 1.86,
  "vmax": 339,
  "brake": 14.2,
  "g60": 2.31,
  "g170": 3.85,
  "turn": 0.214
 },
 "mcl38": {
  "t100": 1.94,
  "vmax": 310,
  "brake": 14.5,
  "g60": 2.25,
  "g170": 4.07,
  "turn": 0.213
 },
 "sf23": {
  "t100": 1.82,
  "vmax": 314,
  "brake": 13.9,
  "g60": 2.35,
  "g170": 3.84,
  "turn": 0.215
 }
};
export const BALANCE = {
 "ae86": {
  "power": 1.718,
  "grip": 1.237
 },
 "mx5": {
  "power": 1.384,
  "grip": 1.151
 },
 "s15": {
  "power": 1.211,
  "grip": 1.199
 },
 "gryaris": {
  "power": 1.079,
  "grip": 1.103
 },
 "evox": {
  "power": 1.229,
  "grip": 1.003
 },
 "ioniq5n": {
  "power": 0.833,
  "grip": 0.96
 },
 "gt3rs": {
  "power": 0.722,
  "grip": 0.812
 },
 "720s": {
  "power": 0.529,
  "grip": 0.792
 },
 "m4": {
  "power": 0.823,
  "grip": 0.857
 }
};
export const LAPS = {
 "ae86": {
  "practice": 39.68,
  "speed": 76.35,
  "twist": 65.17,
  "wave": 70.82,
  "drift": 31.97,
  "maple": 77.79,
  "cedar": 78.18,
  "dirt": 80.45,
  "downtown": 130.22,
  "neon": 101.73,
  "oldtown": 69.86,
  "harbor": 78.93
 },
 "mx5": {
  "practice": 37.46,
  "speed": 71.6,
  "twist": 61.36,
  "wave": 66.99,
  "drift": 30.22,
  "maple": 73.58,
  "cedar": 73.74,
  "dirt": 75.84,
  "downtown": 121.86,
  "neon": 95.07,
  "oldtown": 65.73,
  "harbor": 74.42
 },
 "s15": {
  "practice": 36.98,
  "speed": 70.06,
  "twist": 61.23,
  "wave": 66.42,
  "drift": 30.02,
  "maple": 73.46,
  "cedar": 73.6,
  "dirt": 75.63,
  "downtown": 119.95,
  "neon": 93.2,
  "oldtown": 65.84,
  "harbor": 73.98
 },
 "gryaris": {
  "practice": 35.74,
  "speed": 68.21,
  "twist": 58.38,
  "wave": 64.26,
  "drift": 29.17,
  "maple": 70.94,
  "cedar": 69.3,
  "dirt": 72.59,
  "downtown": 115.89,
  "neon": 90.3,
  "oldtown": 62.75,
  "harbor": 71.74
 },
 "evox": {
  "practice": 35.68,
  "speed": 68.16,
  "twist": 58.22,
  "wave": 64.11,
  "drift": 28.93,
  "maple": 70.16,
  "cedar": 68.98,
  "dirt": 71.18,
  "downtown": 115.42,
  "neon": 90.24,
  "oldtown": 62.4,
  "harbor": 71.07
 },
 "ioniq5n": {
  "practice": 33.38,
  "speed": 63.31,
  "twist": 53.87,
  "wave": 62.24,
  "drift": 27.6,
  "maple": 67.33,
  "cedar": 64.35,
  "dirt": 66.4,
  "downtown": 102.03,
  "neon": 82.83,
  "oldtown": 57.97,
  "harbor": 66.02
 },
 "gt3rs": {
  "practice": 30.58,
  "speed": 56.67,
  "twist": 51.28,
  "wave": 53.39,
  "drift": 25.31,
  "maple": 62.05,
  "cedar": 62.02,
  "dirt": 66.88,
  "downtown": 99.07,
  "neon": 75.25,
  "oldtown": 55.87,
  "harbor": 62.21
 },
 "720s": {
  "practice": 29.28,
  "speed": 54.75,
  "twist": 48.51,
  "wave": 53.22,
  "drift": 24.45,
  "maple": 60.27,
  "cedar": 59.44,
  "dirt": 64.02,
  "downtown": 91.65,
  "neon": 72.16,
  "oldtown": 52.94,
  "harbor": 59.23
 },
 "m4": {
  "practice": 31.94,
  "speed": 60.42,
  "twist": 52.69,
  "wave": 57.68,
  "drift": 26.29,
  "maple": 64.19,
  "cedar": 64,
  "dirt": 66.96,
  "downtown": 101.98,
  "neon": 80.13,
  "oldtown": 56.96,
  "harbor": 64.16
 },
 "rb19": {
  "practice": 23.79,
  "speed": 42,
  "twist": 44.69,
  "wave": 38.11,
  "drift": 20.78
 },
 "fw45": {
  "practice": 23.84,
  "speed": 41.63,
  "twist": 44.56,
  "wave": 38.46,
  "drift": 20.82
 },
 "mcl38": {
  "practice": 23.71,
  "speed": 42.14,
  "twist": 45.18,
  "wave": 37.39,
  "drift": 20.78
 },
 "sf23": {
  "practice": 23.9,
  "speed": 42.48,
  "twist": 44.27,
  "wave": 39.07,
  "drift": 20.77
 }
};
export const LAPS_EVEN = {
 "ae86": {
  "practice": 34.21,
  "speed": 65.36,
  "twist": 56.75,
  "wave": 61.31,
  "drift": 27.76,
  "maple": 67.58,
  "cedar": 68.29,
  "dirt": 70.32,
  "downtown": 113.04,
  "neon": 87.15,
  "oldtown": 60.99,
  "harbor": 68.98
 },
 "mx5": {
  "practice": 34.53,
  "speed": 65.87,
  "twist": 56.34,
  "wave": 62.08,
  "drift": 28.14,
  "maple": 68.38,
  "cedar": 67.9,
  "dirt": 70.46,
  "downtown": 111.46,
  "neon": 87.2,
  "oldtown": 60.29,
  "harbor": 68.8
 },
 "s15": {
  "practice": 34.3,
  "speed": 64.98,
  "twist": 56.93,
  "wave": 61.38,
  "drift": 28.13,
  "maple": 68.37,
  "cedar": 68.46,
  "dirt": 70.43,
  "downtown": 111.74,
  "neon": 86.7,
  "oldtown": 61.26,
  "harbor": 68.93
 },
 "gryaris": {
  "practice": 34.45,
  "speed": 65.95,
  "twist": 56.48,
  "wave": 61.71,
  "drift": 28.06,
  "maple": 67.97,
  "cedar": 66.98,
  "dirt": 69.86,
  "downtown": 112.9,
  "neon": 87.68,
  "oldtown": 60.77,
  "harbor": 69.39
 },
 "evox": {
  "practice": 34.59,
  "speed": 65.9,
  "twist": 56.37,
  "wave": 62.74,
  "drift": 28.27,
  "maple": 68.72,
  "cedar": 66.94,
  "dirt": 69.36,
  "downtown": 110.38,
  "neon": 87.06,
  "oldtown": 60.22,
  "harbor": 69.12
 },
 "ioniq5n": {
  "practice": 34.62,
  "speed": 65.74,
  "twist": 56.27,
  "wave": 64.19,
  "drift": 28.54,
  "maple": 69.5,
  "cedar": 66.99,
  "dirt": 68.78,
  "downtown": 107.2,
  "neon": 86.16,
  "oldtown": 60.64,
  "harbor": 68.53
 },
 "gt3rs": {
  "practice": 33.98,
  "speed": 63.31,
  "twist": 57.04,
  "wave": 59.66,
  "drift": 28,
  "maple": 68.69,
  "cedar": 68.85,
  "dirt": 74.48,
  "downtown": 110.29,
  "neon": 83.97,
  "oldtown": 61.89,
  "harbor": 69.07
 },
 "720s": {
  "practice": 34.03,
  "speed": 64.03,
  "twist": 56.56,
  "wave": 61.41,
  "drift": 28.14,
  "maple": 68.93,
  "cedar": 68.53,
  "dirt": 73.34,
  "downtown": 108.51,
  "neon": 84.59,
  "oldtown": 61.39,
  "harbor": 68.74
 },
 "m4": {
  "practice": 34.14,
  "speed": 64.62,
  "twist": 56.43,
  "wave": 61.79,
  "drift": 28.11,
  "maple": 68.7,
  "cedar": 68.51,
  "dirt": 71.81,
  "downtown": 109.47,
  "neon": 85.5,
  "oldtown": 61.18,
  "harbor": 68.66
 }
};
