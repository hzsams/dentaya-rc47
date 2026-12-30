import * as THREE from 'three';

/** Screen-space occlusion and short soft contact shadows in scan units (mm).
 * Uses resolved depth from the same draw as the material pass, never a proxy mesh.
 * Technical/transparent views and adapters without float attachments use the direct path.
 */
export function createStudioPass(renderer: THREE.WebGLRenderer) {
  const size=new THREE.Vector2();
  const supported=renderer.capabilities.maxSamples>=2 && renderer.extensions.has('EXT_color_buffer_float');
  const material=new THREE.ShaderMaterial({
    uniforms:{image:{value:null},surfaceDepth:{value:null},nearFar:{value:new THREE.Vector2()},pixel:{value:new THREE.Vector2()},projection:{value:1}},
    depthTest:false,depthWrite:false,
    vertexShader:`
      varying vec2 coord;
      void main(){coord=uv;gl_Position=vec4(position.xy,0.,1.);}
    `,
    fragmentShader:`
      uniform sampler2D image,surfaceDepth;
      uniform vec2 nearFar,pixel;
      uniform float projection;
      varying vec2 coord;
      float depthMM(vec2 p){
        float d=texture2D(surfaceDepth,p).r;
        return nearFar.x*nearFar.y/(nearFar.y-d*(nearFar.y-nearFar.x));
      }
      float blocker(vec2 offset,float z,float bias){
        float dz=z-depthMM(coord+pixel*offset);
        return smoothstep(bias,bias+.55,dz)*(1.-smoothstep(1.5,4.,dz));
      }
      void main(){
        float z=depthMM(coord);
        vec4 base=texture2D(image,coord);
        gl_FragColor=base;
        if(z<nearFar.y*.995){
          float r=clamp(projection/z,2.,16.);
          float occlusion=0.;
          // Opposite depth pairs cancel the slope of a flat, oblique surface.
          for(int i=0;i<6;i++){
            float a=.52359878*float(i);
            vec2 v=vec2(cos(a),sin(a))*r*(.55+.45*mod(float(i),2.));
            float q=z-depthMM(coord+pixel*v),s=z-depthMM(coord-pixel*v);
            float range=max(abs(q),abs(s));
            occlusion+=smoothstep(.035,.38,(q+s)*.5)*(1.-smoothstep(1.2,3.5,range));
          }
          vec2 key=normalize(vec2(-5.,6.));
          float shade=0.;
          for(int i=-1;i<=1;i++){
            vec2 dir=key+vec2(key.y,-key.x)*float(i)*.28;
            shade+=max(blocker(dir*r*.65,z,.48),blocker(dir*r*1.35,z,.98));
          }
          gl_FragColor.rgb*=1.-.23*occlusion/6.-.14*shade/3.;
          #include <tonemapping_fragment>
        }
        #include <colorspace_fragment>
      }
    `,
  });
  const quad=new THREE.Mesh(new THREE.PlaneGeometry(2,2),material);
  const screen=new THREE.OrthographicCamera(-1,1,1,-1,0,1);
  quad.frustumCulled=false;
  let buffer: THREE.WebGLRenderTarget | undefined;
  function release() {
    buffer?.dispose(); buffer=undefined;
    material.uniforms.image.value=null; material.uniforms.surfaceDepth.value=null;
  }
  function draw(scene: THREE.Scene,camera: THREE.PerspectiveCamera,studio:boolean) {
    renderer.getDrawingBufferSize(size);
    if(!studio || !supported || size.x*size.y>3_000_000 || size.x<1 || size.y<1){
      release();
      renderer.render(scene,camera);
      return 'direct';
    }
    if (buffer && (buffer.width!==size.x || buffer.height!==size.y)) release();
    if (!buffer) {
      buffer=new THREE.WebGLRenderTarget(size.x,size.y,{type:THREE.HalfFloatType,samples:2,
        depthTexture:new THREE.DepthTexture(size.x,size.y,THREE.UnsignedIntType)});
      material.uniforms.image.value=buffer.texture;
      material.uniforms.surfaceDepth.value=buffer.depthTexture;
      material.uniforms.pixel.value.set(1/size.x,1/size.y);
    }
    material.uniforms.nearFar.value.set(camera.near,camera.far);
    material.uniforms.projection.value=camera.projectionMatrix.elements[5]*size.y*.5;
    renderer.setRenderTarget(buffer);
    try { renderer.render(scene,camera); } finally { renderer.setRenderTarget(null); }
    renderer.render(quad,screen);
    return 'studio-depth';
  }
  return {draw,dispose(){release();quad.geometry.dispose();material.dispose();}};
}
