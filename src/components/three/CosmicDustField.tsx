"use client";

import React, { useEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { GalaxyPreset, MapMode } from "@/types/orbit";

interface CosmicDustFieldProps {
  mapMode: MapMode;
  galaxyPreset: GalaxyPreset;
  dustDensity: number;
  lowPower: boolean;
  paused: boolean;
}

const STARFIELD_VERTEX = /* glsl */ `
  attribute float aSize;
  attribute float aAlpha;
  attribute vec3 aColor;
  uniform float uPixelRatio;
  varying float vAlpha;
  varying vec3 vColor;

  void main() {
    vAlpha = aAlpha;
    vColor = aColor;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = clamp(aSize * uPixelRatio * (68.0 / max(-mv.z, 1.0)), 1.4, 9.5);
    gl_Position = projectionMatrix * mv;
  }
`;

const STARFIELD_FRAGMENT = /* glsl */ `
  uniform float uOpacity;
  varying float vAlpha;
  varying vec3 vColor;

  void main() {
    float d = length(gl_PointCoord - 0.5) * 2.0;
    if (d > 1.0) discard;
    float glow = pow(1.0 - d, 2.0);
    gl_FragColor = vec4(vColor, glow * vAlpha * uOpacity);
  }
`;

/**
 * Purely decorative deep-space background stars + spherical Galaxy halo (00:23-00:27).
 * Never affects real note counts and explicitly disables raycasting.
 */
export function CosmicDustField({
  mapMode,
  galaxyPreset,
  dustDensity,
  lowPower,
  paused,
}: CosmicDustFieldProps) {
  const { gl } = useThree();
  const skyRef = useRef<THREE.Points>(null);
  const haloRef = useRef<THREE.Points>(null);
  const haloOpacityRef = useRef(0);

  const skyUniforms = useMemo(
    () => ({
      uOpacity: { value: 0.7 },
      uPixelRatio: { value: 1 },
    }),
    []
  );

  const haloUniforms = useMemo(
    () => ({
      uOpacity: { value: 0 },
      uPixelRatio: { value: 1 },
    }),
    []
  );

  // Far deep-space sky shell
  const skyGeometry = useMemo(() => {
    const count = lowPower ? 350 : 1400;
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
      new THREE.Color("#F5F4FA"),
      new THREE.Color("#DCE4FF"),
      new THREE.Color("#FFE9CF"),
    ];

    for (let i = 0; i < count; i++) {
      const u = rand();
      const v = rand();
      const theta = u * Math.PI * 2;
      const phi = Math.acos(2 * v - 1);
      const r = 48 + rand() * 38;

      positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      positions[i * 3 + 1] = r * Math.cos(phi);
      positions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);

      const c = tints[i % tints.length];
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;

      sizes[i] = 0.9 + rand() * 1.6;
      alphas[i] = 0.18 + rand() * 0.55;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geo.setAttribute("aColor", new THREE.BufferAttribute(colors, 3));
    geo.setAttribute("aSize", new THREE.BufferAttribute(sizes, 1));
    geo.setAttribute("aAlpha", new THREE.BufferAttribute(alphas, 1));
    return geo;
  }, [lowPower]);

  // Spherical star-cluster halo inspired directly by Galaxy view (00:23-00:27)
  const galaxyHaloGeometry = useMemo(() => {
    const count = lowPower ? 480 : 3000;
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    const alphas = new Float32Array(count);

    let seed = 9001;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    const palette = [
      new THREE.Color("#F5F4FA"),
      new THREE.Color("#FFF2D6"),
      new THREE.Color("#D6E0FF"),
      new THREE.Color("#FFE2C4"),
    ];

    for (let i = 0; i < count; i++) {
      const u = rand();
      const v = rand();
      const theta = u * Math.PI * 2;
      const phi = Math.acos(2 * v - 1);
      // Shell concentrated between radius 6 and 20.5 for that crisp spherical boundary
      const shellBias = 0.32 + 0.68 * Math.pow(rand(), 0.42);
      const r = shellBias * 20.2;

      positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      positions[i * 3 + 1] = r * Math.cos(phi) * 0.94;
      positions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);

      const c = palette[i % palette.length];
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;

      sizes[i] = 1.15 + rand() * 2.35;
      alphas[i] = 0.38 + rand() * 0.62;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geo.setAttribute("aColor", new THREE.BufferAttribute(colors, 3));
    geo.setAttribute("aSize", new THREE.BufferAttribute(sizes, 1));
    geo.setAttribute("aAlpha", new THREE.BufferAttribute(alphas, 1));
    return geo;
  }, [lowPower]);

  useEffect(() => () => {
    skyGeometry.dispose();
    galaxyHaloGeometry.dispose();
  }, [skyGeometry, galaxyHaloGeometry]);

  useFrame((_, delta) => {
    const pr = gl.getPixelRatio();
    skyUniforms.uPixelRatio.value = pr;
    skyUniforms.uOpacity.value =
      Math.max(0.12, dustDensity * 0.85) * (lowPower ? 0.55 : 1.0);

    const targetHalo =
      mapMode === "galaxy"
        ? galaxyPreset === "minimal"
          ? 0.14 * dustDensity
          : 0.88 * dustDensity
        : mapMode === "graph"
          ? 0.18 * dustDensity
          : 0.08 * dustDensity;

    haloOpacityRef.current = THREE.MathUtils.damp(
      haloOpacityRef.current,
      targetHalo * (lowPower ? 0.5 : 1.0),
      5.0,
      delta
    );
    haloUniforms.uOpacity.value = haloOpacityRef.current;
    haloUniforms.uPixelRatio.value = pr;

    if (!paused) {
      if (skyRef.current) skyRef.current.rotation.y += delta * 0.004;
      if (haloRef.current) haloRef.current.rotation.y += delta * 0.018;
    }
  });

  return (
    <group>
      <points
        ref={skyRef}
        geometry={skyGeometry}
        raycast={() => null}
        renderOrder={0}
      >
        <shaderMaterial
          vertexShader={STARFIELD_VERTEX}
          fragmentShader={STARFIELD_FRAGMENT}
          uniforms={skyUniforms}
          transparent
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </points>

      <points
        ref={haloRef}
        geometry={galaxyHaloGeometry}
        raycast={() => null}
        renderOrder={0}
      >
        <shaderMaterial
          vertexShader={STARFIELD_VERTEX}
          fragmentShader={STARFIELD_FRAGMENT}
          uniforms={haloUniforms}
          transparent
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </points>
    </group>
  );
}
