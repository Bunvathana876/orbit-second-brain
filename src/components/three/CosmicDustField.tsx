"use client";

import React, { useEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { GalaxyPreset, MapMode } from "@/types/orbit";
import type { SceneActivityBus } from "@/components/three/RenderScheduler";

interface CosmicDustFieldProps {
  mapMode: MapMode;
  galaxyPreset: GalaxyPreset;
  dustDensity: number;
  realNoteCount: number;
  lowPower: boolean;
  shaderQuality: number;
  skyStarCount: number;
  milkyWayStarCount: number;
  paused: boolean;
  activityBus: SceneActivityBus;
}

/** Shared galactic plane tilt (must match computeGalaxyLayout tilt so real notes sit inside the arms) */
export const GALAXY_TILT_EULER: [number, number, number] = [0.46, 0.12, -0.18];

const STAR_VERTEX = /* glsl */ `
  attribute float aSize;
  attribute float aAlpha;
  attribute vec3 aColor;
  uniform float uPixelRatio;
  uniform float uScale;
  varying float vAlpha;
  varying vec3 vColor;

  void main() {
    vAlpha = aAlpha;
    vColor = aColor;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = clamp(aSize * uScale * uPixelRatio * (64.0 / max(-mv.z, 1.0)), 1.35, 7.2);
    gl_Position = projectionMatrix * mv;
  }
`;

const STAR_FRAGMENT = /* glsl */ `
  uniform float uOpacity;
  varying float vAlpha;
  varying vec3 vColor;

  void main() {
    float d = length(gl_PointCoord - 0.5) * 2.0;
    if (d > 1.0) discard;
    // Subpixel-safe fine pinpoint stellar kernel so real vault stars remain dominant beacons
    float radial = clamp(1.0 - d, 0.0, 1.0);
    float core = pow(radial, 1.55);
    float halo = pow(radial, 3.2) * 0.38;
    float intensity = (core * 0.85 + halo) * vAlpha * uOpacity;
    if (intensity < 0.004) discard;
    gl_FragColor = vec4(vColor * (0.95 + 0.45 * core), clamp(intensity, 0.0, 1.0));
  }
`;

const NEBULA_PLANE_VERTEX = /* glsl */ `
  varying vec2 vPlane;
  varying vec3 vWorldNormal;
  varying vec3 vWorldPos;
  void main() {
    vPlane = position.xy;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    vWorldNormal = normalize(mat3(modelMatrix) * vec3(0.0, 0.0, 1.0));
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

/**
 * Procedural Milky Way Barred-Spiral Nebular Disc & Dark Dust Lanes Shader.
 * Renders warm elongated central nucleus/bar, 4 uneven winding spiral arms,
 * cool blue-white star-forming outer arms, and dark extinction lanes between arms.
 */
const NEBULA_PLANE_FRAGMENT = /* glsl */ `
  precision highp float;

  uniform float uOpacity;
  uniform float uTime;
  uniform float uQuality;
  varying vec2 vPlane;
  varying vec3 vWorldNormal;
  varying vec3 vWorldPos;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
      mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
      f.y
    );
  }

  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    mat2 rot = mat2(0.8, -0.6, 0.6, 0.8);
    int octaves = uQuality < 0.50 ? 2 : (uQuality < 0.72 ? 3 : 4);
    for (int i = 0; i < 4; i++) {
      if (i >= octaves) break;
      v += a * noise(p);
      p = rot * p * 2.05;
      a *= 0.5;
    }
    return v;
  }

  void main() {
    float r = length(vPlane);
    float maxR = 15.8;
    if (r > maxR) discard;

    float theta = atan(-vPlane.y, vPlane.x) - uTime * 0.008;

    // 1. Warm elongated galactic bar & bright nucleus
    float barAngle = 0.38;
    float cb = cos(-barAngle), sb = sin(-barAngle);
    vec2 barP = vec2(vPlane.x * cb - vPlane.y * sb, vPlane.x * sb + vPlane.y * cb);
    float barDist = length(vec2(barP.x * 0.42, barP.y * 1.02));
    float nucleus = exp(-r * 0.78) * 0.76 + exp(-barDist * 0.52) * 0.48;

    // 2. Two primary grand arms + two uneven secondary arms (4-arm Milky Way morphology)
    float logR = log(max(r, 0.45));
    float wind = 3.15;
    float nWarp = (fbm(vPlane * 0.22) - 0.5) * 1.35;

    float phase2 = theta * 2.0 - logR * wind * 2.0 + nWarp;
    float phase4 = theta * 4.0 - logR * wind * 4.0 + nWarp * 1.6 + 0.7;

    float primaryArms = pow(0.5 + 0.5 * cos(phase2), 2.1);
    float secondaryArms = pow(0.5 + 0.5 * cos(phase4), 3.1) * 0.68;
    float armProfile = clamp(primaryArms + secondaryArms, 0.0, 1.35) * smoothstep(0.9, 2.9, r);

    // Patchy clumping along arms & genuine dark inter-arm gaps
    float patchiness = fbm(vPlane * 0.52 + vec2(2.4, -1.7));
    float finePatch = fbm(vPlane * 1.30 - vec2(1.1, 3.2));
    float clump = clamp(0.32 + 1.75 * patchiness * finePatch, 0.0, 1.5);
    float armEmission = armProfile * clump;

    // Dark dust lanes running along the inner concave edge of the spiral arms
    float dustPhase = theta * 2.0 - logR * wind * 2.0 + nWarp + 0.62;
    float dustLane = pow(0.5 + 0.5 * cos(dustPhase), 4.2) * smoothstep(1.1, 3.1, r) * (1.0 - smoothstep(11.0, 15.0, r));
    float dustExtinction = clamp(dustLane * (0.65 + 0.85 * finePatch), 0.0, 0.88);

    float radialEnvelope = 1.0 - smoothstep(10.2, maxR, r);
    float totalDensity = (nucleus + armEmission * 0.92) * (1.0 - dustExtinction * 0.78) * radialEnvelope;

    // Color transition: warm golden-ivory nucleus -> dusty amber mid-disc -> cool blue-white outer star-forming arms
    vec3 coreIvory = vec3(1.00, 0.94, 0.82);
    vec3 bulgeAmber = vec3(0.92, 0.66, 0.38);
    vec3 outerBlue = vec3(0.46, 0.68, 1.00);
    vec3 hiiRose = vec3(0.90, 0.54, 0.68);

    float radialNorm = clamp(r / 12.2, 0.0, 1.0);
    vec3 armColor = mix(bulgeAmber, outerBlue, smoothstep(0.16, 0.68, radialNorm));
    armColor = mix(armColor, hiiRose, smoothstep(0.58, 0.86, finePatch) * 0.32 * radialNorm);

    vec3 col = mix(armColor, coreIvory, clamp(nucleus / max(totalDensity + 0.001, 0.05), 0.0, 1.0));

    // Gently fade the flat sheet only at razor edge-on (<5 deg) while 3D volumetric star bulge & dust rift dominate
    vec3 viewDir = normalize(cameraPosition - vWorldPos);
    float faceFactor = smoothstep(0.02, 0.22, abs(dot(viewDir, vWorldNormal)));

    float alpha = clamp(totalDensity * 0.62 * faceFactor, 0.0, 0.78) * uOpacity;
    if (alpha < 0.003) discard;

    gl_FragColor = vec4(col, alpha);
  }
`;

// 3D volumetric core bulge + true dark equatorial dust-rift absorption shader
const BULGE_HALO_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const BULGE_HALO_FRAGMENT = /* glsl */ `
  uniform float uOpacity;
  uniform float uEdgeOn; // 1 when viewing near edge-on galactic plane, 0 overhead
  varying vec2 vUv;

  void main() {
    vec2 p = (vUv - 0.5) * 2.0;
    float unitR = length(p);
    if (unitR >= 1.0) discard;

    // Guaranteed zero-alpha circular boundary well inside the quad so no rectangular edge can ever appear!
    float quadBoundaryFade = smoothstep(1.0, 0.52, unitR);

    // Oblate 3D central galactic bulge (flatter vertically when viewed edge-on, round when overhead)
    vec2 bp = vec2(p.x * 0.85, p.y * (1.15 + 1.10 * uEdgeOn));
    float d = length(bp);

    float coreGlow = (exp(-d * 4.2) * 0.52 + exp(-d * 2.1) * 0.16) * quadBoundaryFade;
    vec3 bulgeCol = mix(vec3(0.86, 0.58, 0.30), vec3(1.0, 0.94, 0.82), exp(-d * 3.0));

    // Equatorial dark cosmic dust lane cutting cleanly across the glowing 3D bulge when viewed edge-on
    float riftBand = exp(-pow(p.y * 16.5, 2.0)) * smoothstep(0.96, 0.18, abs(p.x));
    float wobble = 0.78 + 0.22 * sin(p.x * 21.0) * cos(p.x * 8.0 + p.y * 27.0);
    float dustRift = clamp(uEdgeOn * riftBand * wobble * 0.94, 0.0, 0.92) * quadBoundaryFade;

    // Deep cosmic void dust extinction (#03060B tint with subtle warm dark umber border)
    vec3 dustDark = vec3(0.012, 0.018, 0.032);
    vec3 col = mix(bulgeCol, dustDark, smoothstep(0.05, 0.65, dustRift));

    float alpha = clamp(max(coreGlow, dustRift * 0.90), 0.0, 0.90) * quadBoundaryFade * uOpacity;
    if (alpha < 0.002) discard;
    gl_FragColor = vec4(col, alpha);
  }
`;

/**
 * Decorative deep-space background starfield + volumetric 3D Milky Way spiral galaxy.
 * 100% decorative: raycast disabled, zero titles, zero links, zero effect on note counts.
 * Progressively reduces decorative particle density at 1,000 / 5,000 / 10,000 real notes.
 */
export function CosmicDustField({
  mapMode,
  galaxyPreset,
  dustDensity,
  realNoteCount,
  lowPower,
  shaderQuality,
  skyStarCount,
  milkyWayStarCount,
  paused,
  activityBus,
}: CosmicDustFieldProps) {
  const { camera, gl } = useThree();
  const skyRef = useRef<THREE.Points>(null);
  const galaxyGroupRef = useRef<THREE.Group>(null);
  const bulgeBillboardRef = useRef<THREE.Mesh>(null);
  const skyMatRef = useRef<THREE.ShaderMaterial>(null);
  const bulgeMatRef = useRef<THREE.ShaderMaterial>(null);
  const nebulaMatRef = useRef<THREE.ShaderMaterial>(null);
  const galaxyStarMatRef = useRef<THREE.ShaderMaterial>(null);
  const galaxyWeightRef = useRef(mapMode === "galaxy" ? 1 : 0);
  const clockRef = useRef(0);

  // Progressive scale factor for large vaults (reduce decorative detail at 10,000 notes)
  const scaleReduction =
    realNoteCount >= 9000
      ? 0.14
      : realNoteCount >= 4000
        ? 0.32
        : realNoteCount >= 900
          ? 0.65
          : 1.0;

  const skyUniforms = useMemo(
    () => ({
      uOpacity: { value: 0.78 },
      uPixelRatio: { value: 1 },
      uScale: { value: 1.0 },
    }),
    []
  );

  const galaxyStarUniforms = useMemo(
    () => ({
      uOpacity: { value: 0 },
      uPixelRatio: { value: 1 },
      uScale: { value: 1.0 },
    }),
    []
  );

  const nebulaUniforms = useMemo(
    () => ({
      uOpacity: { value: 0 },
      uTime: { value: 0 },
      uQuality: { value: shaderQuality },
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  const bulgeUniforms = useMemo(
    () => ({
      uOpacity: { value: 0 },
      uEdgeOn: { value: 0.4 },
    }),
    []
  );

  // 1. Deep-space celestial sphere (subtle realistic stars behind all 3 modes)
  const skyGeometry = useMemo(() => {
    const count = Math.max(400, skyStarCount);
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    const alphas = new Float32Array(count);

    let seed = 4242;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    const tints = [
      new THREE.Color("#EDF3FC"),
      new THREE.Color("#C9DCFF"),
      new THREE.Color("#FFF0D8"),
      new THREE.Color("#FFD9B3"),
    ];

    for (let i = 0; i < count; i++) {
      const u = rand();
      const v = rand();
      const theta = u * Math.PI * 2;
      const phi = Math.acos(2 * v - 1);
      const r = 62 + rand() * 55;

      positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      positions[i * 3 + 1] = r * Math.cos(phi);
      positions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);

      const c = tints[i % tints.length];
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;

      const mag = Math.pow(rand(), 2.2);
      sizes[i] = 1.1 + mag * 2.6;
      alphas[i] = 0.22 + mag * 0.68;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geo.setAttribute("aColor", new THREE.BufferAttribute(colors, 3));
    geo.setAttribute("aSize", new THREE.BufferAttribute(sizes, 1));
    geo.setAttribute("aAlpha", new THREE.BufferAttribute(alphas, 1));
    return geo;
  }, [skyStarCount]);

  // 2. 3D Volumetric Milky Way Barred-Spiral Star Distribution
  // Only allocated & resident on GPU while in Galaxy mode (frees ~350KB+ VRAM in Black Hole & Graph modes)
  const isGalaxyMode = mapMode === "galaxy";
  const milkyWayGeometry = useMemo(() => {
    if (!isGalaxyMode) return null;
    const count = Math.max(400, Math.round(milkyWayStarCount * scaleReduction));
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    const alphas = new Float32Array(count);

    let seed = 91827;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };
    const gauss = () => (rand() + rand() + rand() - 1.5) * 0.9;

    const coreIvory = new THREE.Color("#FFF2DC");
    const bulgeGold = new THREE.Color("#E8AC6B");
    const armWarm = new THREE.Color("#F5DFC6");
    const obBlue = new THREE.Color("#9BC2FF");
    const obWhite = new THREE.Color("#E6F0FF");
    const hiiPink = new THREE.Color("#EEA2BA");
    const tmp = new THREE.Color();

    // 4 uneven Milky Way arms: 2 major (Perseus, Scutum-Centaurus) + 2 minor (Sagittarius, Outer)
    const armAngles = [0.0, Math.PI * 0.54, Math.PI, Math.PI * 1.52];
    const armWeights = [0.33, 0.17, 0.33, 0.17];
    const barAngle = 0.38;

    for (let i = 0; i < count; i++) {
      const u = rand();

      if (u < 0.27) {
        // A. Warm elongated 3D central bar + bulge spheroid (true 3D vertical thickness for edge-on silhouette)
        const rBulge = Math.pow(rand(), 1.65) * 3.9;
        const th = rand() * Math.PI * 2;
        const lx = Math.cos(th) * rBulge * 1.32 + gauss() * 0.45;
        const lz = Math.sin(th) * rBulge * 0.72 + gauss() * 0.38;
        const ly = gauss() * (1.58 * Math.exp(-rBulge * 0.34) + 0.22);

        const cb = Math.cos(barAngle);
        const sb = Math.sin(barAngle);
        positions[i * 3] = lx * cb - lz * sb;
        positions[i * 3 + 1] = ly;
        positions[i * 3 + 2] = lx * sb + lz * cb;

        tmp.copy(coreIvory).lerp(bulgeGold, Math.min(1, rBulge / 3.4));
        colors[i * 3] = tmp.r;
        colors[i * 3 + 1] = tmp.g;
        colors[i * 3 + 2] = tmp.b;

        const lum = Math.pow(rand(), 2.1);
        sizes[i] = 0.72 + lum * 1.55;
        alphas[i] = 0.26 + lum * 0.50;
      } else if (u < 0.88) {
        // B. Four uneven winding spiral arms with patchy OB star clusters & dusty gaps
        const pick = rand();
        let armIdx = 0;
        let acc = 0;
        for (let a = 0; a < 4; a++) {
          acc += armWeights[a];
          if (pick <= acc) {
            armIdx = a;
            break;
          }
        }

        const tR = Math.pow(rand(), 0.82);
        const r = 1.9 + tR * 12.6;
        const wind = 3.15;
        const baseTheta = armAngles[armIdx] + Math.log(Math.max(r, 0.45)) * wind;

        // Clumpy star-forming knots along the arm
        const knotSnap = Math.sin(r * 2.1 + armIdx * 1.7) * 0.14;
        const armWidth = (0.13 + tR * 0.34) * (armIdx % 2 === 1 ? 1.25 : 0.92);
        const theta = baseTheta + knotSnap + gauss() * armWidth;

        const x = Math.cos(theta) * r;
        const z = Math.sin(theta) * r;
        const y = gauss() * (0.24 + tR * 0.42);

        positions[i * 3] = x;
        positions[i * 3 + 1] = y;
        positions[i * 3 + 2] = z;

        const colorRoll = rand();
        if (tR > 0.25 && colorRoll < 0.48) {
          tmp.copy(obWhite).lerp(obBlue, rand() * 0.85);
        } else if (tR > 0.35 && colorRoll < 0.55) {
          tmp.copy(hiiPink).lerp(obWhite, 0.35);
        } else {
          tmp.copy(bulgeGold).lerp(armWarm, 0.45 + tR * 0.5);
        }

        colors[i * 3] = tmp.r;
        colors[i * 3 + 1] = tmp.g;
        colors[i * 3 + 2] = tmp.b;

        const lum = Math.pow(rand(), 2.2);
        sizes[i] = (0.68 + lum * 1.75) * (1.10 - tR * 0.25);
        alphas[i] = (0.36 + lum * 0.64) * (1.04 - tR * 0.38);
      } else {
        // C. Faint sparse outer galactic stellar halo
        const th = rand() * Math.PI * 2;
        const ph = Math.acos(2 * rand() - 1);
        const r = 6.0 + Math.pow(rand(), 0.7) * 12.5;

        positions[i * 3] = r * Math.sin(ph) * Math.cos(th);
        positions[i * 3 + 1] = r * Math.cos(ph) * 0.46;
        positions[i * 3 + 2] = r * Math.sin(ph) * Math.sin(th);

        tmp.copy(armWarm).lerp(obWhite, rand() * 0.5);
        colors[i * 3] = tmp.r;
        colors[i * 3 + 1] = tmp.g;
        colors[i * 3 + 2] = tmp.b;

        sizes[i] = 0.55 + rand() * 0.95;
        alphas[i] = 0.10 + rand() * 0.26;
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geo.setAttribute("aColor", new THREE.BufferAttribute(colors, 3));
    geo.setAttribute("aSize", new THREE.BufferAttribute(sizes, 1));
    geo.setAttribute("aAlpha", new THREE.BufferAttribute(alphas, 1));
    return geo;
  }, [isGalaxyMode, milkyWayStarCount, scaleReduction]);

  const bulgePlaneGeo = useMemo(
    () => (isGalaxyMode ? new THREE.PlaneGeometry(22, 13) : null),
    [isGalaxyMode]
  );
  const nebulaPlaneGeo = useMemo(
    () => (isGalaxyMode ? new THREE.PlaneGeometry(32, 32) : null),
    [isGalaxyMode]
  );

  useEffect(() => () => skyGeometry.dispose(), [skyGeometry]);
  useEffect(() => () => milkyWayGeometry?.dispose(), [milkyWayGeometry]);
  useEffect(() => () => bulgePlaneGeo?.dispose(), [bulgePlaneGeo]);
  useEffect(() => () => nebulaPlaneGeo?.dispose(), [nebulaPlaneGeo]);
  useEffect(
    () => () => {
      skyMatRef.current?.dispose();
      bulgeMatRef.current?.dispose();
      nebulaMatRef.current?.dispose();
      galaxyStarMatRef.current?.dispose();
    },
    []
  );

  const planeNormalScratch = useMemo(() => new THREE.Vector3(0, 1, 0), []);
  const camDirScratch = useMemo(() => new THREE.Vector3(), []);
  const rightScratch = useMemo(() => new THREE.Vector3(), []);
  const upScratch = useMemo(() => new THREE.Vector3(), []);
  const basisScratch = useMemo(() => new THREE.Matrix4(), []);
  const quatScratch = useMemo(() => new THREE.Quaternion(), []);

  useFrame((_, delta) => {
    const safeDelta = Math.min(delta, 0.12);
    const pr = gl.getPixelRatio();
    if (!paused) {
      clockRef.current += safeDelta;
      if (skyRef.current && mapMode !== "graph") {
        skyRef.current.rotation.y += safeDelta * 0.0022;
      }
    }

    // Quiet background in Graph mode so real relationships read at a glance
    const skyTarget =
      mapMode === "graph"
        ? Math.max(0.18, dustDensity * 0.42)
        : Math.max(0.28, dustDensity * 0.85);
    if (skyMatRef.current) {
      skyMatRef.current.uniforms.uPixelRatio.value = pr;
      skyMatRef.current.uniforms.uOpacity.value =
        skyTarget * (lowPower ? 0.65 : 1.0);
    }

    const isGalaxy = mapMode === "galaxy";
    const targetGalWeight = isGalaxy
      ? galaxyPreset === "minimal"
        ? 0.28 * dustDensity
        : Math.min(1.2, 1.05 * dustDensity)
      : 0;

    if (!isGalaxy) {
      galaxyWeightRef.current = 0;
      if (mapMode === "graph") activityBus.notifyModeFading(false);
      return;
    }

    const nextGalWeight = THREE.MathUtils.damp(
      galaxyWeightRef.current,
      targetGalWeight,
      6.5,
      safeDelta
    );
    const snapped = Math.abs(targetGalWeight - nextGalWeight) < 0.004;
    galaxyWeightRef.current = snapped ? targetGalWeight : nextGalWeight;
    activityBus.notifyModeFading(!snapped);
    const gw = galaxyWeightRef.current;

    let edgeOnFactor = 0.4;
    if (galaxyGroupRef.current) {
      galaxyGroupRef.current.visible = gw > 0.004;
      const presetScale =
        galaxyPreset === "deep-field"
          ? 1.28
          : galaxyPreset === "orbits"
            ? 0.95
            : 1.0;
      galaxyGroupRef.current.scale.setScalar(presetScale);

      // Compute edge-on factor so 3D core bulge & dark dust rift respond smoothly to camera tilt
      planeNormalScratch
        .set(0, 1, 0)
        .applyQuaternion(galaxyGroupRef.current.quaternion);
      camDirScratch.copy(camera.position).normalize();
      const sinElev = Math.abs(camDirScratch.dot(planeNormalScratch));
      edgeOnFactor = 1.0 - THREE.MathUtils.smoothstep(sinElev, 0.02, 0.45);
    }

    if (bulgeBillboardRef.current && galaxyGroupRef.current) {
      // Face camera while keeping billboard horizontal axis aligned with the galactic disc plane!
      const worldGroupQuat = galaxyGroupRef.current.quaternion;
      const galUp = planeNormalScratch.set(0, 1, 0).applyQuaternion(worldGroupQuat).normalize();
      const toCam = camDirScratch.copy(camera.position).normalize();
      rightScratch.crossVectors(galUp, toCam);
      if (rightScratch.lengthSq() > 1e-4) {
        rightScratch.normalize();
        upScratch.crossVectors(toCam, rightScratch).normalize();
        basisScratch.makeBasis(rightScratch, upScratch, toCam);
        quatScratch.setFromRotationMatrix(basisScratch);
        bulgeBillboardRef.current.quaternion
          .copy(worldGroupQuat)
          .invert()
          .multiply(quatScratch);
      } else {
        bulgeBillboardRef.current.quaternion
          .copy(worldGroupQuat)
          .invert()
          .multiply(camera.quaternion);
      }
    }

    if (galaxyStarMatRef.current) {
      galaxyStarMatRef.current.uniforms.uOpacity.value =
        gw * (lowPower ? 0.72 : 1.0);
      galaxyStarMatRef.current.uniforms.uPixelRatio.value = pr;
    }
    if (nebulaMatRef.current) {
      nebulaMatRef.current.uniforms.uOpacity.value =
        gw * (galaxyPreset === "minimal" || lowPower ? 0.35 : 0.95);
      nebulaMatRef.current.uniforms.uTime.value = clockRef.current;
      nebulaMatRef.current.uniforms.uQuality.value = shaderQuality;
    }
    if (bulgeMatRef.current) {
      bulgeMatRef.current.uniforms.uOpacity.value =
        gw * (lowPower ? 0.55 : 0.92);
      bulgeMatRef.current.uniforms.uEdgeOn.value = edgeOnFactor;
    }
  });

  return (
    <group>
      {/* Distant Celestial Sphere */}
      <points
        ref={skyRef}
        geometry={skyGeometry}
        raycast={() => null}
        renderOrder={0}
      >
        <shaderMaterial
          ref={skyMatRef}
          vertexShader={STAR_VERTEX}
          fragmentShader={STAR_FRAGMENT}
          uniforms={skyUniforms}
          transparent
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </points>

      {/* Tilted Volumetric Milky Way Barred-Spiral Galaxy (mounted only in Galaxy mode to free VRAM) */}
      {isGalaxyMode && milkyWayGeometry && bulgePlaneGeo && nebulaPlaneGeo && (
        <group ref={galaxyGroupRef} rotation={GALAXY_TILT_EULER}>
          {/* 3D Core Bulge & Edge-On Equatorial Dust Rift */}
          <mesh
            ref={bulgeBillboardRef}
            geometry={bulgePlaneGeo}
            raycast={() => null}
            renderOrder={2}
          >
            <shaderMaterial
              ref={bulgeMatRef}
              vertexShader={BULGE_HALO_VERTEX}
              fragmentShader={BULGE_HALO_FRAGMENT}
              uniforms={bulgeUniforms}
              transparent
              depthWrite={false}
              blending={THREE.NormalBlending}
            />
          </mesh>

          {/* Barred-Spiral Nebular Disc & Dark Dust Absorption Lanes */}
          <mesh
            geometry={nebulaPlaneGeo}
            rotation={[-Math.PI / 2, 0, 0]}
            raycast={() => null}
            renderOrder={0}
          >
            <shaderMaterial
              ref={nebulaMatRef}
              vertexShader={NEBULA_PLANE_VERTEX}
              fragmentShader={NEBULA_PLANE_FRAGMENT}
              uniforms={nebulaUniforms}
              transparent
              side={THREE.DoubleSide}
              depthWrite={false}
              blending={THREE.AdditiveBlending}
            />
          </mesh>

          {/* Non-Selectable 3D Galactic Bulge, Spiral Arm & Halo Stars */}
          <points
            geometry={milkyWayGeometry}
            raycast={() => null}
            renderOrder={1}
          >
            <shaderMaterial
              ref={galaxyStarMatRef}
              vertexShader={STAR_VERTEX}
              fragmentShader={STAR_FRAGMENT}
              uniforms={galaxyStarUniforms}
              transparent
              depthWrite={false}
              blending={THREE.AdditiveBlending}
            />
          </points>
        </group>
      )}
    </group>
  );
}
