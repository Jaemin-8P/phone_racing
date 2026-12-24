// 밤 불빛 번짐(블룸): 아주 밝은 곳만 흐리게 퍼뜨려 더한다. 낮에는 꺼 두고 바로 그린다
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

export class Post {
  constructor(renderer) { this.r = renderer; this.on = false; this.c = null; this.key = ''; }
  make() {
    const s = this.r.getDrawingBufferSize(new THREE.Vector2()), rt = new THREE.WebGLRenderTarget(s.x, s.y, { type: THREE.HalfFloatType, samples: 4 });
    this.c = new EffectComposer(this.r, rt); this.c.setPixelRatio(1); this.c.setSize(s.x, s.y);
    this.rp = new RenderPass(null, null); this.bloom = new UnrealBloomPass(new THREE.Vector2(s.x / 2, s.y / 2), 0.42, 0.55, 1.0); // 계산이 깨진 점(NaN) 하나가 번짐을 타고 화면 전체를 까맣게 만들지 않게, 번질 빛을 뽑을 때 거른다
    const hp = this.bloom.materialHighPassFilter; hp.fragmentShader = hp.fragmentShader.replace('vec4 texel = texture2D( tDiffuse, vUv );', 'vec4 texel = texture2D( tDiffuse, vUv ); float bad = dot( texel, vec4( 1.0 ) ); if ( isnan( bad ) || isinf( bad ) ) texel = vec4( 0.0, 0.0, 0.0, 1.0 ); texel.rgb = min( texel.rgb, vec3( 60.0 ) );'); hp.needsUpdate = true;
    this.c.addPass(this.rp); this.c.addPass(this.bloom); this.c.addPass(new OutputPass()); this.key = `${s.x}x${s.y}`;
  }
  resize() { if (!this.on && this.c) { for (const p of this.c.passes) if (p.dispose) p.dispose(); this.c.dispose(); this.c = null; } }
  render(scene, camera) {
    if (!this.on) { this.r.render(scene, camera); return; }
    const s = this.r.getDrawingBufferSize(Post.v ||= new THREE.Vector2()); if (!this.c) this.make(); else if (this.key !== `${s.x}x${s.y}`) { this.c.setSize(s.x, s.y); this.key = `${s.x}x${s.y}`; }
    this.rp.scene = scene; this.rp.camera = camera; this.c.render();
  }
}
