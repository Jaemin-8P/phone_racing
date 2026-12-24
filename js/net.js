// 폰 컨트롤러 연결 (WebRTC, PeerJS 무료 공용 서버로 연결만 중개하고 데이터는 폰↔노트북 직접)
const PREFIX = 'phoneracer-v1-';                     // controller.html과 같아야 함
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

export class PhoneLink {
  constructor({ onStatus, onReset, onLap, onMode, onWink, onOpen }) {
    this.onStatus = onStatus || (() => {});
    this.onReset = onReset || (() => {});
    this.onLap = onLap || (() => {});
    this.onMode = onMode || (() => {});
    this.onWink = onWink || (() => {});
    this.onOpen = onOpen || (() => {});
    this.state = { s: 0, t: 0, b: 0, h: 0 };
    this.last = 0;          // 마지막으로 입력을 받은 시각(ms)
    this.rtt = null;
    this.conn = null;
    this.code = null;
    this.url = null;
    if (typeof Peer === 'undefined') { this.onStatus('연결 라이브러리를 못 불러왔어요', 'bad'); return; }
    this.start();
    setInterval(() => { if (this.conn && this.conn.open) this.conn.send({ type: 'ping', t: performance.now() }); }, 1000);
  }

  get active() { return this.conn && this.conn.open && performance.now() - this.last < 500; }

  send(o) { if (this.conn && this.conn.open) this.conn.send(o); }

  start() {
    let code = '';
    for (let i = 0; i < 4; i++) code += ALPHABET[Math.floor(Math.random() * ALPHABET.length)];
    const peer = this.peer = new Peer(PREFIX + code);
    peer.on('open', () => {
      this.code = code;
      const url = new URL('controller.html', location.href);
      url.search = '?room=' + code;
      this.url = url.href;
      this.onStatus('폰 대기 중 · 방 ' + code, '');
    });
    peer.on('connection', (c) => {
      if (this.conn && this.conn.open) {
        c.on('open', () => { c.send({ type: 'busy' }); setTimeout(() => c.close(), 300); });
        return;
      }
      this.conn = c;
      c.on('open', () => { this.onStatus('폰 연결됨', 'ok'); this.onOpen(); });
      c.on('data', (d) => {
        if (!d || typeof d !== 'object') return;
        if (d.type === 'in') {
          const n = (v, lo, hi) => (typeof v === 'number' && isFinite(v) ? Math.min(hi, Math.max(lo, v)) : 0);
          this.state.s = n(d.s, -1, 1); this.state.t = n(d.t, 0, 1);
          this.state.b = n(d.b, 0, 1); this.state.h = n(d.h, 0, 1);
          this.last = performance.now();
        } else if (d.type === 'reset') this.onReset();
        else if (d.type === 'lap') this.onLap();
        else if (d.type === 'mode') this.onMode();
        else if (d.type === 'wink') this.onWink(!!d.on);
        else if (d.type === 'pong') {
          const r = performance.now() - (typeof d.t === 'number' ? d.t : performance.now());
          this.rtt = this.rtt === null ? r : this.rtt * 0.8 + r * 0.2;
        }
      });
      c.on('close', () => { if (this.conn === c) { this.onWink(false); this.conn = null; this.onStatus('폰 연결 끊김 · 방 ' + this.code, 'bad'); } });
    });
    peer.on('error', (err) => {
      if (err.type === 'unavailable-id') { peer.destroy(); this.start(); return; }
      this.onStatus('연결 서버 오류: ' + err.type, 'bad');
    });
    peer.on('disconnected', () => { if (!peer.destroyed) setTimeout(() => !peer.destroyed && peer.reconnect(), 1000); });
  }

  qrImgTag() {
    if (!this.url || typeof qrcode === 'undefined') return '';
    const qr = qrcode(0, 'M');
    qr.addData(this.url);
    qr.make();
    return qr.createImgTag(5, 2);
  }
}
