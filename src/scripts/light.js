// Light mode: true when the browser draws WebGL without a graphics card (hardware acceleration off, no usable GPU, a
// virtual machine). Read once from a throwaway context, before the scene picks its settings.
import { isSoftwareRenderer } from "../engine/quality.js";

function rendererName() {
  const gl = document.createElement("canvas").getContext("webgl2");
  if (!gl) return ""; // no WebGL at all: main.js shows the plain version
  const info = gl.getExtension("WEBGL_debug_renderer_info");
  const name = gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER);
  const lose = gl.getExtension("WEBGL_lose_context");
  if (lose) lose.loseContext();
  return name;
}
export const LIGHT = isSoftwareRenderer(rendererName());
