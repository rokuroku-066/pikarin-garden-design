import * as THREE from '../../vendor/three.module.js';
import { sunDirection } from './sky.js';
import { canopyTexture, canopyShader } from './canopy.js';
import { rainbowStrength, rainbowShader } from './rainbow.js';

// 距離に応じてピントを調整する。手元とその前後は鮮明に保ち、遠景の色を手前に漏らさない。
export function createLens(renderer) {
  const depth = new THREE.DepthTexture(1, 1);
  const gl = renderer.getContext();
  const hdr = gl.getExtension('EXT_color_buffer_float')
    && gl.getInternalformatParameter(gl.RENDERBUFFER, gl.RGBA16F, gl.SAMPLES).length > 0;
  const target = new THREE.WebGLRenderTarget(1, 1, {
    depthTexture: depth, samples: 2, type: hdr ? THREE.HalfFloatType : THREE.UnsignedByteType,
    colorSpace: hdr ? THREE.LinearSRGBColorSpace : THREE.SRGBColorSpace,
    generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter,
  });
  const screen = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const units = new THREE.Vector2();
  const focus = { value: 0 };
  const rainbow = { value: 0 };
  const farNear = new THREE.Vector2();
  const canopy = canopyTexture();
  const sunlight = new THREE.Vector3(), eye = new THREE.Vector3(), subject = new THREE.Vector3();
  const unproject = new THREE.Matrix4(), air = new THREE.Vector4();
  const flower = new THREE.Vector4();
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    depthWrite: false, depthTest: false,
    uniforms: { picture: { value: target.texture }, depthMap: { value: depth },
      canopy: { value: canopy }, sunlight: { value: sunlight }, eye: { value: eye },
      subject: { value: subject }, unproject: { value: unproject }, air: { value: air }, flower: { value: flower },
      units: { value: units }, farNear: { value: farNear }, focus, rainbow },
    vertexShader: `
      varying vec2 coords;
      void main() {
        coords = uv;
        gl_Position = vec4(position, 1.);
      }`,
    fragmentShader: `
      uniform sampler2D picture, depthMap;
      uniform vec2 units, farNear;
      uniform float focus;
      uniform vec4 flower;
      varying vec2 coords;
      ${canopyShader}
      ${rainbowShader}
      float distanceAt(vec2 p) {
        float d = texture2D(depthMap,p).x;
        return farNear.x * farNear.y / mix(farNear.x,farNear.y,d);
      }
      void main() {
        float dist = distanceAt(coords);
        float depth = texture2D(depthMap,coords).r;
        vec4 point = unproject * vec4(coords*2.-1.,depth*2.-1.,1.);
        vec3 world = point.xyz / point.w;
        float close = 1.-smoothstep(5.,13.,focus);
        float blur = abs(focus/dist-1.);
        float radius = smoothstep(.14+.055*close,.78,blur) * mix(4.2,11.,close);
        if (flower.w > 0.) radius *= mix(1.,smoothstep(.29,.7,distance(world,flower.xyz)),flower.w);
        // 雪や小さな光が採色点の輪に分かれないよう、隣の点まで届く縮小画像を使う。
        float lod = max(.26,log2(max(1.,radius)) - .42);
        // 細葉の一画素だけが強く光るのを避ける。
        vec3 base = textureLod(picture,coords,lod).rgb;
        vec3 color = base;
        vec2 dir = vec2(1.,0.);
        float weight = 1.;
        float shade = 0.;
        for(int i=0; i<10; i++) {
          dir = mat2(-.7374,.6755,-.6755,-.7374) * dir;
          vec2 p = coords + dir * units * (1.6 + .55*float(i));
          float gap = (dist - distanceAt(p)) * (10./dist);
          shade += smoothstep(.026,.16,gap) * (1. - smoothstep(.17,.83,gap));
          if(radius>.2) {
            vec2 tap = coords + dir * units * radius * sqrt(.1+.1*float(i));
            // 縮小画像の一画素が手前の輪郭をまたぐときは、背景色に混ぜない。
            float behind = min(distanceAt(tap),distanceAt(tap + dir * units * exp2(lod)*1.55));
            // ピントのずっと奥にある丘・木立・空は一緒にぼかす。
            float layer = min(dist,focus + 12.);
            float w = smoothstep(layer * .68,layer*.93,behind);
            vec3 sampleColor = textureLod(picture,tap,lod).rgb;
            w *= 1. + 1.85 * smoothstep(.5,1.6,max(max(sampleColor.r,sampleColor.g),sampleColor.b));
            color += sampleColor * w;
            weight += w;
          }
        }
        color = mix(base,color/weight,smoothstep(.2,1.,radius));
        color *= 1. - .071*shade*(1.-smoothstep(1.,2.,dist/focus));
        color = underTrees(color,world);
        // ハイライトの周りだけに柔らかな光を残し、陰の彩度と暗部の階調を保つ。
        vec3 scatter = textureLod(picture,coords,3.6).rgb * .56 + textureLod(picture,coords,5.).rgb * .44;
        color += max(vec3(0.),scatter - mix(.11,.40,air.x)) * .13;
        float grey = dot(color,vec3(.2126,.7152,.0722));
        color = mix(vec3(grey),color,.95);
        color *= mix(vec3(.92,.96,1.13),vec3(1.02,.968,1.01),air.x);
        color *= 1. - .65*dot(coords-.5,coords-.5);
        color = max(vec3(0.),color - .002);
        vec3 excess = max(vec3(0.),color - .52);
        vec3 compressed = min(vec3(.52),color) + excess / (1. + excess * 1.9);
        float peak = max(color.r,max(color.g,color.b));
        float high = max(0.,peak-.52);
        vec3 hue = color * (min(.52,peak) + high/(1.+1.9*high)) / max(.0001,peak);
        color = mix(compressed,hue,.66*(1.-smoothstep(1.35,3.4,peak)));
        if (rainbow > 0.) color = rainbowLight(color, dist, world);
        gl_FragColor = vec4(color,1.);
        #include <colorspace_fragment>
      }`,
  }));
  screen.add(quad);
  return {
    draw(scene, frame, width, height) {
      if (frame.camera.isOrthographicCamera) return renderer.render(scene, frame.camera);
      focus.value = frame.distance;
      rainbow.value = rainbowStrength(frame.world, frame.fraction);
      const resident = frame.residents.find(r => r.figure.focused);
      subject.set(resident.x, resident.size * .5, resident.z);
      if (frame.gift) flower.set(...frame.gift.flower, frame.gift.strength);
      else flower.w = 0;
      unproject.multiplyMatrices(frame.camera.matrixWorld, frame.camera.projectionMatrixInverse);
      eye.copy(frame.camera.position);
      sunDirection(sunlight, frame.arc, frame.altitude);
      air.set(frame.day, frame.clear, frame.time, frame.world.seasons.snow);
      farNear.set(frame.camera.far, frame.camera.near);
      target.setSize(width, height);
      units.set(1 / width, 1 / height);
      renderer.setRenderTarget(target);
      renderer.render(scene, frame.camera);
      renderer.setRenderTarget(null);
      renderer.render(screen, camera);
    },
    dispose() {
      target.dispose();
      canopy.dispose();
      quad.geometry.dispose();
      quad.material.dispose();
    },
  };
}
