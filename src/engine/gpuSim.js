// Ping-pong render targets for grid simulations (water, erosion, advection). Picks float targets where the GPU can
// render to them, half float otherwise. step(material) renders material into the write target, then swaps.
import * as THREE from "three";

export function simTextureType(renderer) {
  const gl = renderer.getContext(), caps = renderer.capabilities, ext = renderer.extensions;
  if (caps.isWebGL2 && ext.has("EXT_color_buffer_float")) return THREE.FloatType;
  if (ext.has("EXT_color_buffer_half_float") || caps.isWebGL2) return THREE.HalfFloatType;
  return gl ? THREE.HalfFloatType : THREE.UnsignedByteType;
}

export function createGpuSim(renderer, w, h, { filter = THREE.NearestFilter, type } = {}) {
  const opts = { type: type ?? simTextureType(renderer), format: THREE.RGBAFormat, minFilter: filter, magFilter: filter,
    depthBuffer: false, stencilBuffer: false, wrapS: THREE.ClampToEdgeWrapping, wrapT: THREE.ClampToEdgeWrapping };
  let read = new THREE.WebGLRenderTarget(w, h, opts), write = new THREE.WebGLRenderTarget(w, h, opts);
  const scene = new THREE.Scene(), cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  quad.frustumCulled = false; scene.add(quad);
  return {
    w, h, type: opts.type,
    get texture() { return read.texture; }, // the current state
    // runs one pass: material reads `read` (set its uniform yourself, e.g. uState.value = sim.texture) and writes `write`
    step(material) {
      quad.material = material;
      const prev = renderer.getRenderTarget();
      renderer.setRenderTarget(write); renderer.render(scene, cam); renderer.setRenderTarget(prev);
      [read, write] = [write, read];
    },
    dispose() { read.dispose(); write.dispose(); quad.geometry.dispose(); },
  };
}
