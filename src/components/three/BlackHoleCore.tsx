"use client";

import React, { useEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import type { SceneActivityBus } from "@/components/three/RenderScheduler";

interface BlackHoleCoreProps {
  visibleWeight: number;
  paused: boolean;
  lowPower: boolean;
  shaderQuality: number;
  glowIntensity: number;
  activityBus: SceneActivityBus;
}

const RAYMARCH_VERTEX = /* glsl */ `
  varying vec3 vLocalPos;
  void main() {
    vLocalPos = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

/**
 * True 3D Schwarzschild Null-Geodesic Raymarched Black Hole & Accretion Disc.
 *
 * Physics & visual properties:
 * - Traces curved photon paths under relativistic acceleration: a = -1.5 * Rs * L^2 * x / r^5
 * - Event horizon shadow (b_crit = 2.598 * Rs) blocks background stars cleanly
 * - Analytical equatorial disc plane crossings inside curved steps prevent slice aliasing at edge-on angles
 * - Produces primary foreground disc across the lower shadow silhouette, bent upper arch of the far disc,
 *   secondary lensed lower under-arch, and razor-thin ivory photon ring
 * - Relativistic Doppler beaming (brighter hot ivory on approaching left wing, deeper amber-bronze on receding right wing)
 * - Multi-scale turbulent differential Keplerian streaks rotating faster at inner radii
 * - Resolves continuously from Edge-on -> Tilted -> Overhead -> Close-up with zero billboard popping
 */
const RAYMARCH_FRAGMENT = /* glsl */ `
  precision highp float;

  uniform vec3 uCamLocal;
  uniform float uTime;
  uniform float uOpacity;
  uniform float uGlow;
  uniform float uQuality; // 1.0 normal, 0.55 low-power

  varying vec3 vLocalPos;

  const float RS = 0.68;              // Schwarzschild radius (shadow diameter ~3.54 world units = ~20% viewport height)
  const float R_ISCO = 1.76 * RS;     // Innermost stable circular orbit
  const float R_OUTER = 15.6 * RS;    // Accretion disc outer edge (~10.6 world units = ~72-75% scene width)
  const float BOUND_R = 14.4;

  float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

  float valueNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash12(i);
    float b = hash12(i + vec2(1.0, 0.0));
    float c = hash12(i + vec2(0.0, 1.0));
    float d = hash12(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  float fbm2(vec2 p) {
    float v = 0.0;
    float a = 0.54;
    mat2 rot = mat2(0.8, -0.6, 0.6, 0.8);
    int octaves = uQuality < 0.50 ? 2 : (uQuality < 0.72 ? 3 : 4);
    for (int i = 0; i < 4; i++) {
      if (i >= octaves) break;
      v += a * valueNoise(p);
      p = rot * p * 2.03;
      a *= 0.5;
    }
    return v;
  }

  // Seamless periodic Keplerian plasma turbulence (no +-PI seam, no artificial track banding)
  float ringTurbulence(float r, float angle, float t) {
    float omega = 0.65 / pow(max(r, 0.55), 1.32);
    float a1 = angle + t * omega;
    float a2 = angle * 2.0 + t * omega * 1.7;

    // Sample multi-octave FBM on smooth 2D circles in noise space (100% seam-free!)
    vec2 c1 = vec2(cos(a1), sin(a1)) * (1.8 + r * 0.52);
    vec2 c2 = vec2(cos(a2), sin(a2)) * (3.4 + r * 0.95);

    float nBroad = fbm2(c1 + vec2(r * 1.65, -t * 0.06));
    float nFine  = fbm2(c2 - vec2(r * 3.40, t * 0.10));

    // Sheared differential Keplerian plasma wisps
    float logR = log(max(r, 0.25));
    float shearA = 0.5 + 0.5 * sin(angle * 2.0 + logR * 11.0 - t * omega * 2.0 + nBroad * 4.2);
    float shearB = 0.5 + 0.5 * sin(angle * 5.0 + logR * 21.0 - t * omega * 5.0 + nFine * 4.6);
    float wisps = valueNoise(vec2(r * 22.0 + nBroad * 4.5, nFine * 4.0));
    float microFilament = 0.71 + 0.28 * wisps + 0.10 * sin(r * 16.0 + nBroad * 5.5 + nFine * 3.0);

    // Subtle organic dust lanes inside the plasma flow (never cutting into hard stripes)
    float softLane = 1.0 - 0.22 * exp(-2.56 * (r - 3.8) * (r - 3.8)) * (0.5 + 0.5 * nBroad);

    float basePlasma = 0.46 + 0.42 * nBroad + 0.28 * nFine;
    return basePlasma * (0.70 + 0.20 * shearA + 0.14 * shearB) * microFilament * softLane;
  }

  void shadeDiscCrossing(
    vec3 pHit,
    vec3 rayDir,
    int order,
    float glowScale,
    inout vec3 accumColor,
    inout float transmittance
  ) {
    float r = length(pHit.xz);
    if (r < R_ISCO || r > R_OUTER) return;

    float normR = clamp((r - R_ISCO) / (R_OUTER - R_ISCO), 0.0, 1.0);
    float angle = atan(pHit.z, pHit.x);

    float innerEdge = smoothstep(R_ISCO, R_ISCO + 0.28, r);
    // Broad luminous inner/mid disc tapering organically out to R_OUTER (~72-75% scene width)
    float outerEdge = pow(1.0 - smoothstep(0.08, 1.0, normR), 1.12);
    float radialProfile = innerEdge * outerEdge;
    if (radialProfile <= 0.001) return;

    float turb = ringTurbulence(r, angle, uTime);

    // Counter-clockwise orbital velocity in XZ plane (left wing approaches camera at +Z)
    vec3 orbDir = normalize(vec3(pHit.z, 0.0, -pHit.x));
    float beta = clamp(sqrt(RS / (2.0 * max(r, R_ISCO))) * 0.80, 0.0, 0.58);
    float cosTheta = dot(orbDir, -rayDir);
    float gamma = inversesqrt(max(1.0 - beta * beta, 0.1));
    float doppler = 1.0 / max(gamma * (1.0 - beta * cosTheta), 0.30);

    float gravRedshift = sqrt(clamp(1.0 - RS / max(r, RS * 1.12), 0.24, 1.0));
    float beam = pow(doppler * gravRedshift, 2.45);

    // Higher-order lensed underside crossings are tighter and cleaner
    float orderGain = order == 0 ? 1.0 : (order == 1 ? 0.82 : 0.46);
    float rawEnergy = radialProfile * turb * beam * 2.55 * orderGain * glowScale;

    // Color temperature shift: deep burnt bronze -> rich amber -> warm gold -> incandescent ivory-white
    vec3 deepUmber = vec3(0.24, 0.09, 0.03);
    vec3 richAmber = vec3(0.86, 0.47, 0.17);
    vec3 warmGold  = vec3(1.00, 0.79, 0.48);
    vec3 hotIvory  = vec3(1.00, 0.968, 0.91);

    float temp = clamp(rawEnergy * 0.64 + 0.25 * cosTheta, 0.0, 1.55);
    vec3 col = mix(deepUmber, richAmber, smoothstep(0.02, 0.34, temp));
    col = mix(col, warmGold, smoothstep(0.30, 0.76, temp));
    col = mix(col, hotIvory, smoothstep(0.70, 1.36, temp));
    col = mix(col, vec3(0.95, 0.98, 1.0), smoothstep(1.18, 1.65, temp) * 0.32);

    float density = clamp(radialProfile * (0.50 + 1.05 * turb) * orderGain, 0.0, 0.96);
    accumColor += transmittance * col * rawEnergy;
    transmittance *= (1.0 - density * 0.88);
  }

  void main() {
    vec3 ro = uCamLocal;
    vec3 rd = normalize(vLocalPos - ro);

    // Intersect ray with outer bounding sphere of radius BOUND_R
    float bProj = dot(ro, rd);
    float cSph = dot(ro, ro) - BOUND_R * BOUND_R;
    float disc = bProj * bProj - cSph;
    if (disc <= 0.0) discard;

    float sqrtDisc = sqrt(disc);
    float tEnter = max(0.0, -bProj - sqrtDisc);
    float tExit = -bProj + sqrtDisc;
    if (tExit <= 0.0) discard;

    vec3 pos = ro + rd * tEnter;
    vec3 vel = rd;

    // Specific angular momentum squared L^2 = |r x v|^2
    vec3 angMom = cross(pos, vel);
    float h2 = dot(angMom, angMom);
    // Skip rays outside the disc plus a margin for light bending.
    if (h2 > (R_OUTER + RS) * (R_OUTER + RS)) discard;

    vec3 accumColor = vec3(0.0);
    float transmittance = 1.0;
    bool hitHorizon = false;
    float minR = 100.0;
    int crossings = 0;

    int maxSteps = uQuality < 0.50 ? 48 : (uQuality < 0.65 ? 64 : (uQuality < 0.90 ? 92 : 120));
    float strideMul = uQuality < 0.50 ? 1.42 : (uQuality < 0.65 ? 1.24 : (uQuality < 0.90 ? 1.08 : 1.0));

    for (int i = 0; i < 120; i++) {
      if (i >= maxSteps) break;

      float r2 = dot(pos, pos);
      float invR = inversesqrt(max(r2, 1e-6));
      float r = r2 * invR;
      minR = min(minR, r);

      if (r <= RS * 1.02) {
        hitHorizon = true;
        break;
      }

      if (r > BOUND_R + 0.6 && i > 4 && dot(pos, vel) > 0.0) {
        break;
      }

      // Adaptive step: fine resolution near photon sphere (1.5 * RS = 1.02), fast stride in outer space
      float dt = clamp((r - RS * 0.62) * 0.155 * strideMul, 0.038, 0.52);
      if (abs(pos.y) < 0.55 && r > RS * 1.65 && r < R_OUTER + 1.0) {
        dt = min(dt, 0.19 * strideMul);
      }

      float invR5 = (invR * invR * invR) / max(r2, 1e-6);
      vec3 accel = -1.5 * RS * h2 * pos * invR5;
      vec3 nextVel = normalize(vel + accel * dt);
      vec3 nextPos = pos + 0.5 * (vel + nextVel) * dt;

      // Exact equatorial disc plane crossing check (eliminates slicing artifacts at grazing angles)
      if ((pos.y >= 0.0 && nextPos.y < 0.0) || (pos.y < 0.0 && nextPos.y >= 0.0)) {
        float denom = nextPos.y - pos.y;
        float frac = abs(denom) > 1e-6 ? clamp(-pos.y / denom, 0.0, 1.0) : 0.5;
        vec3 pHit = mix(pos, nextPos, frac);
        if (length(pHit) > RS * 1.02) {
          shadeDiscCrossing(pHit, mix(vel, nextVel, frac), crossings, uGlow, accumColor, transmittance);
          crossings++;
          if (transmittance < 0.035) break;
        }
      }

      // Thin volumetric warm gas haze hugging the inner disc plane
      if (abs(pos.y) < 0.24 && r > R_ISCO && r < R_OUTER * 0.72) {
        float gasFade = exp(-abs(pos.y) * 11.0) * (1.0 - smoothstep(R_ISCO, R_OUTER * 0.72, r));
        vec3 orbDir = normalize(vec3(pos.z, 0.0, -pos.x));
        float dop = 1.0 + 0.45 * dot(orbDir, -vel);
        accumColor += transmittance * vec3(1.0, 0.76, 0.46) * (gasFade * 0.022 * dt * dop * uGlow);
      }

      pos = nextPos;
      vel = nextVel;
    }

    // CRITICAL: Only escaping/grazing photons (!hitHorizon) form the razor-thin photon ring & outer corona!
    // Rays plunging into the event horizon (hitHorizon == true) MUST stay pure #000000 abyssal black behind any foreground disc!
    if (!hitHorizon) {
      float photonSphereR = 1.5 * RS;
      float photonProximity = abs(minR - photonSphereR);
      float photonRing = exp(-photonProximity * 34.0) * 1.15 * uGlow;

      vec3 rightAxis = normalize(cross(vec3(0.0, 1.0, 0.0), normalize(ro)));
      float sideCoord = dot(normalize(vLocalPos), rightAxis);
      float rimDoppler = 1.0 + 0.42 * (-sideCoord);
      accumColor += transmittance * vec3(1.0, 0.96, 0.86) * (photonRing * rimDoppler * 0.92);

      float softCorona = exp(-max(minR - RS * 1.55, 0.0) * 1.35) * 0.048 * uGlow;
      accumColor += transmittance * vec3(0.95, 0.66, 0.34) * softCorona;
    }

    // Filmic highlight shoulder so brightest streaks remain crisp & detailed (never clipped flat white)
    vec3 mapped = accumColor / (1.0 + 0.48 * accumColor);
    mapped = pow(max(mapped, vec3(0.0)), vec3(0.95));

    // If photon fell into the event horizon, output 100% opaque pitch-black shadow behind foreground disc emission!
    float alpha = hitHorizon
      ? 1.0
      : clamp((1.0 - transmittance) + clamp(dot(mapped, vec3(0.50, 0.42, 0.28)), 0.0, 1.0), 0.0, 1.0);

    // Smooth outer boundary taper
    float edgeDist = clamp(minR / BOUND_R, 0.0, 1.0);
    if (!hitHorizon) {
      alpha *= (1.0 - smoothstep(0.82, 1.0, edgeDist));
    }

    if (alpha < 0.003) discard;

    // Pure #000000 event horizon shadow core (darker than #03060B space, occluding all background stars)
    vec3 finalRgb = mapped;

    gl_FragColor = vec4(finalRgb, alpha * uOpacity);
  }
`;

export function BlackHoleCore({
  visibleWeight,
  paused,
  lowPower,
  shaderQuality,
  glowIntensity,
  activityBus,
}: BlackHoleCoreProps) {
  const { camera } = useThree();
  const groupRef = useRef<THREE.Group>(null);
  const matRef = useRef<THREE.ShaderMaterial>(null);
  const clockRef = useRef(0);
  const weightRef = useRef(visibleWeight);
  const camLocalScratch = useMemo(() => new THREE.Vector3(), []);

  const uniforms = useMemo(
    () => ({
      uCamLocal: { value: new THREE.Vector3(0, 3.2, 22) },
      uTime: { value: 0 },
      uOpacity: { value: visibleWeight },
      uGlow: { value: glowIntensity },
      uQuality: { value: shaderQuality },
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  // Analytically raymarched bounding sphere: 24x24 (1,152 tris) is visually identical to 48x48 (4,608 tris)
  const volumeGeo = useMemo(() => new THREE.SphereGeometry(14.6, 24, 24), []);
  useEffect(
    () => () => {
      activityBus.notifyModeFading(false);
      volumeGeo.dispose();
      matRef.current?.dispose();
    },
    [activityBus, volumeGeo]
  );

  useFrame((_, delta) => {
    const safeDelta = Math.min(delta, 0.12);
    const nextWeight = THREE.MathUtils.damp(
      weightRef.current,
      visibleWeight,
      7.0,
      safeDelta
    );
    const snapped = Math.abs(visibleWeight - nextWeight) < 0.004;
    weightRef.current = snapped ? visibleWeight : nextWeight;
    const w = weightRef.current;

    if (!snapped) {
      activityBus.notifyModeFading(true);
    } else if (visibleWeight > 0) {
      activityBus.notifyModeFading(false);
    }

    const grp = groupRef.current;
    if (!grp) return;

    grp.visible = w > 0.005;
    if (w <= 0.005) return;

    if (!paused) {
      clockRef.current += safeDelta;
    }

    grp.updateWorldMatrix(true, false);
    camLocalScratch.copy(camera.position);
    grp.worldToLocal(camLocalScratch);

    const mat = matRef.current;
    if (mat) {
      mat.uniforms.uCamLocal.value.copy(camLocalScratch);
      mat.uniforms.uTime.value = clockRef.current;
      mat.uniforms.uOpacity.value = w;
      mat.uniforms.uGlow.value = lowPower ? glowIntensity * 0.85 : glowIntensity;
      mat.uniforms.uQuality.value = shaderQuality;
    }
  });

  return (
    // Subtle 4-degree roll gives the tilted Gargantua horizon dramatic poise while keeping presets accurate
    <group ref={groupRef} rotation={[0, 0, -0.055]}>
      <mesh
        geometry={volumeGeo}
        frustumCulled={false}
        raycast={() => null}
        renderOrder={2}
      >
        <shaderMaterial
          ref={matRef}
          vertexShader={RAYMARCH_VERTEX}
          fragmentShader={RAYMARCH_FRAGMENT}
          uniforms={uniforms}
          transparent
          side={THREE.BackSide}
          depthWrite={false}
        />
      </mesh>
    </group>
  );
}
