import * as THREE from "three";
import { shadowStyle } from "./shadows.js";

/** Unlit — keeps token whites/ribbons from going mid-gray under lights. */
export function mapMat(color, opts = {}) {
  return new THREE.MeshBasicMaterial({
    color,
    ...opts,
  });
}

/**
 * Face shading (R1, design-b): the scene has strong ambient light (lighting
 * retune is R2), so lit props looked flat. We tint each flat face by its
 * world-space normal inside the material only — top = full color, the two
 * camera-facing sides step darker — so roof / walls read apart. No lights
 * are changed; Lambert + flatShading are kept.
 *
 * Under the current lights (ambient 1.0 → ≈ color/π in three r170) Lambert
 * props rendered at roughly 35–50% of the palette (yellow → mustard).
 * While `normalize` is true the face color is palette × shade, so the top
 * face shows the exact tokens.js hex. Set it false in R2 when lighting and
 * shadows are retuned, and the shade multiplies the lit result instead.
 *
 *   top (+Y)        1.00
 *   side +X         ~0.82   (R2: 흰 바닥 위 벽이 보이게 옆면을 더 어둡게)
 *   side +Z / other ~0.72
 */
export const propShade = {
  base: 0.72,
  top: 0.28,
  sideX: 0.1,
  normalize: true,
  /** 그림자 진하기 (0 = 그림자 없음, 1 = 검정). shadows.js의 부드러운 그림자를 받는다. */
  shadow: 0.3,
};

function applyFaceShade(shader) {
  shader.uniforms.uShadeBase = { value: propShade.base };
  shader.uniforms.uShadeTop = { value: propShade.top };
  shader.uniforms.uShadeSideX = { value: propShade.sideX };
  shader.uniforms.uShadowAmt = { value: propShade.shadow };
  shader.uniforms.uSunDir = { value: shadowStyle.sunDir };
  shader.fragmentShader = shader.fragmentShader
    .replace(
      "#include <common>",
      `${propShade.normalize ? "#define BC_SHADE_NORMALIZE" : ""}
#include <common>
uniform float uShadeBase;
uniform float uShadeTop;
uniform float uShadeSideX;
uniform float uShadowAmt;
uniform vec3 uSunDir;`
    )
    // getShadowMask(): 이 면이 그림자 속인지(0~1). 굴뚝·겹친 덩어리의 앞뒤가 읽히게.
    .replace(
      "#include <shadowmap_pars_fragment>",
      `#include <shadowmap_pars_fragment>
#include <shadowmask_pars_fragment>`
    )
    .replace(
      "#include <opaque_fragment>",
      `{
  vec3 wn = normalize(inverseTransformDirection(normal, viewMatrix));
  float shade = uShadeBase
    + uShadeTop * clamp(wn.y, 0.0, 1.0)
    + uShadeSideX * clamp(wn.x, 0.0, 1.0);
  shade = min(shade, 1.0);
  // 해를 등진 면은 부드럽게 어두워지고(경계 없이 번지듯), 다른 덩어리가 드리운 그림자도 같은 진하기.
  float lit = smoothstep(-0.2, 0.45, dot(wn, uSunDir));
  shade *= mix(1.0, min(getShadowMask(), lit), uShadowAmt);
#ifdef BC_SHADE_NORMALIZE
  outgoingLight = diffuseColor.rgb * shade + totalEmissiveRadiance;
#else
  outgoingLight *= shade;
#endif
}
#include <opaque_fragment>`
    );
}

/** Lit flat shading for simple 3D props (houses, trees, cars). */
export function propMat(color) {
  const mat = new THREE.MeshLambertMaterial({ color, flatShading: true });
  mat.onBeforeCompile = applyFaceShade;
  mat.customProgramCacheKey = () =>
    "bluecity-prop-face-shade-" + (propShade.normalize ? "n" : "l");
  return mat;
}
