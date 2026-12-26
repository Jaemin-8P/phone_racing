// 우리 서버 주소(31차, server 폴더). 멀티플레이 중계와 모두가 같이 보는 랭킹에 쓴다. 비워 두면 공개 중계 서버만 쓰고, 기록은 각자 컴퓨터에만 저장된다.
// 만드는 법은 README.md 8번. 2026-12-26에 만든 서버
export const SERVER = 'https://phone-racer.1jamin050622.workers.dev';
export const RANK_URL = SERVER;

// 공개 중계 서버(29차). 우리 서버가 없거나 안 될 때만 쓴다. 컴퓨터끼리 직접 연결이 막힌 사람만 거쳐 간다. 누구나 쓰라고 열어 둔 무료 MQTT 서버들이다.
// 앞의 두 곳에 똑같이 올리고 먼저 도착한 것을 쓴다. 둘 다 안 되면 세 번째도 쓴다. gap: 이보다 자주(1000분의 몇 초) 올리지 않는다
// 한국에서 재 보니(2026-12-25) 두 사람 사이 한쪽 길이 EMQX는 130~270ms(때마다 다름), HiveMQ는 280ms. EMQX는 1초에 10개까지만 받고 새로 들어온 사람에게 20초쯤 소식이 안 가기도 한다. HiveMQ는 빠뜨리지 않는다
export const RELAYS = [
  { url: 'wss://broker.emqx.io:8084/mqtt', gap: 125 },
  { url: 'wss://broker.hivemq.com:8884/mqtt', gap: 66 },
  { url: 'wss://public.cloud.shiftr.io:443', gap: 100, user: 'public', pass: 'public' },
];
