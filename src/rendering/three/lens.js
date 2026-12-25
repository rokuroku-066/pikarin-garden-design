import * as THREE from '../../vendor/three.module.js';

// 距離に応じてピントを調整する。手元とその前後は鮮明に保ち、遠景の色を手前に漏らさない。
export function createLens(renderer) {
  const depth = new THREE.DepthTexture(1, 1);
  const target = new THREE.WebGLRenderTarget(1, 1, {
    depthTexture: depth, samples: 2, colorSpace: THREE.SRGBColorSpace,
  });
  const screen = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const units = new THREE.Vector2();
  const focus = { value: 0 };
  const farNear = new THREE.Vector2();
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    depthWrite: false, depthTest: false,
    uniforms: { picture: { value: target.texture }, depthMap: { value: depth },
      units: { value: units }, farNear: { value: farNear }, focus },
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
      varying vec2 coords;
      float distanceAt(vec2 p) {
        float d = texture2D(depthMap,p).x;
        return farNear.x * farNear.y / mix(farNear.x,farNear.y,d);
      }
      void main() {
        float dist = distanceAt(coords);
        float radius = smoothstep(.23,1.32,abs(dist/focus-1.)) * (focus < 9. ? 6. : 3.7);
        vec3 base = texture2D(picture,coords).rgb;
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
            float w = smoothstep(dist * .65,dist*.91,distanceAt(tap));
            color += texture2D(picture,tap).rgb * w;
            weight += w;
          }
        }
        color = mix(base,color/weight,smoothstep(.2,1.,radius));
        color *= 1. - .05*shade*(1.-smoothstep(1.,2.,dist/focus));
        float grey = dot(color,vec3(.2126,.7152,.0722));
        color = mix(vec3(grey),color,1.06);
        color = max(vec3(0.),color * vec3(1.08,1.07,1.08) + vec3(-.005,.001,.008));
        vec2 v = (coords-.5)*1.6;
        color *= 1. - .24*dot(v,v);
        gl_FragColor = vec4(color,1.);
        #include <colorspace_fragment>
      }`,
  }));
  screen.add(quad);
  return {
    draw(scene, frame, width, height) {
      if (frame.camera.isOrthographicCamera) return renderer.render(scene, frame.camera);
      focus.value = frame.distance;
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
      quad.geometry.dispose();
      quad.material.dispose();
    },
  };
}
