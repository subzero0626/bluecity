import * as THREE from "three";
import { tokens } from "./tokens.js";

/**
 * 부드러운 그림자 (2026-12-03 사용자: 그림자도 부드럽게, 딱딱한 경계 금지).
 *
 *  - VSM 그림자 맵을 흐리게(radius·blurSamples) → 가장자리가 번지듯 부드럽다.
 *  - 바닥·도로는 빛을 받지 않는 재질이라, 투명한 그림자 받이(ShadowMaterial)를
 *    도로 바로 위에 깔아 그림자만 얹는다.
 *  - 건물·나무 자체에 지는 그림자는 materials.js(propMat)가 받는다.
 *  - 그림자 카메라는 화면 중심을 따라다니며 보이는 범위만 덮는다.
 */
export const shadowStyle = {
  /** 해 방향: 오른쪽 위에서 → 그림자는 화면 왼쪽 위로 비스듬히 */
  sunDir: new THREE.Vector3(10, 16, -4).normalize(),
  /** 바닥 그림자 색·진하기 (남색 기운의 옅은 그림자) */
  color: tokens.ink ?? 0x14284b,
  opacity: 0.3,
  /** 번짐 정도 (클수록 부드럽다) */
  radius: 6,
  blurSamples: 16,
  mapSize: 2048,
};

/** 그림자 받이 높이: 도로 윗면(≈0.047) 바로 위, 차(≈0.1) 아래 */
const CATCH_Y = 0.055;

export function setupSoftShadows(renderer, scene, sun) {
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.VSMShadowMap;
  sun.castShadow = true;
  const s = sun.shadow;
  s.mapSize.set(shadowStyle.mapSize, shadowStyle.mapSize);
  s.radius = shadowStyle.radius;
  s.blurSamples = shadowStyle.blurSamples;
  s.bias = -0.0004;
  s.normalBias = 0.02;
  scene.add(sun.target);

  const catcher = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.ShadowMaterial({
      color: shadowStyle.color,
      opacity: shadowStyle.opacity,
      transparent: true,
      depthWrite: false,
    })
  );
  catcher.rotation.x = -Math.PI / 2;
  catcher.receiveShadow = true;
  catcher.renderOrder = 4.5; // 도로 위, 미리보기·선택 표시 아래
  scene.add(catcher);

  /**
   * 매 프레임(또는 카메라가 움직일 때) 호출.
   * @param cx,cz 화면 중심의 바닥 좌표 · halfW,halfH 화면 반폭·반높이(월드 단위)
   */
  return function updateShadows(cx, cz, halfW, halfH) {
    // 비스듬한 카메라라 바닥에서는 세로가 더 길게 보인다(≈1/sin 40°)
    const R = Math.hypot(halfW, halfH * 1.6) * 1.1 + 4;
    const d = shadowStyle.sunDir;
    sun.target.position.set(cx, 0, cz);
    sun.position.set(cx + d.x * 80, d.y * 80, cz + d.z * 80);
    const cam = s.camera;
    if (cam.right !== R) {
      cam.left = -R;
      cam.right = R;
      cam.top = R;
      cam.bottom = -R;
      cam.near = 1;
      cam.far = 200;
      cam.updateProjectionMatrix();
    }
    catcher.position.set(cx, CATCH_Y, cz);
    catcher.scale.set(R * 3, R * 3, 1);
  };
}

/** 그림자를 드리우고 받도록 표시 (그룹 전체). */
export function castsShadow(obj, receive = true) {
  obj.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = true;
    o.receiveShadow = receive;
  });
  return obj;
}
