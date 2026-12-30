"use client";

import React, { useEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";

interface BlackHoleCoreProps {
  visibleWeight: number; // 1 in black-hole mode, fades smoothly to 0 in other modes
  paused: boolean;
  lowPower: boolean;
  glowIntensity: number;
}

const LENSING_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

// Billboarded gravitational lensing halo: event horizon shadow, razor-thin ivory photon ring,
// and upper/lower bent-light arches whose prominence responds to camera elevation relative to the disc plane.
const LENSING_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform float uOpacity;
  uniform float uGlow;
  uniform float uInclination; // 0 = looking from pole, 1 = looking near equatorial plane
  uniform float uDopplerSide;
  varying vec2 vUv;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash(i);
    float b = hash(i + vec2(1.0, 0.0));
    float c = hash(i + vec2(0.0, 1.0));
    float d = hash(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  void main() {
    vec2 p = (vUv - 0.5) * 2.0; // [-1, 1]
    float r = length(p);
    float angle = atan(p.y, p.x);

    // Event horizon radius in UV space
    float rHorizon = 0.235;

    // Subtle organic plasma shimmer (slow, flicker-free)
    float flow = noise(vec2(angle * 3.0 - uTime * 0.35, r * 9.0));

    // Thin incandescent photon ring hugging the black shadow
    float photonDist = abs(r - (rHorizon + 0.012));
    float photonRing = exp(-photonDist * 85.0) * 1.45;
    float innerRim = exp(-abs(r - (rHorizon + 0.026)) * 34.0) * 0.65;

    // Gravitational lensing upper & lower arches (strongest near equatorial view, like Gargantua)
    // Squashed vertically slightly near poles, arched smoothly over top & bottom of the shadow
    vec2 archP = vec2(p.x * 0.88, abs(p.y) * 1.04);
    float archR = length(archP);
    float archMask = smoothstep(0.15, 0.92, abs(p.y) / max(r, 0.001));
    float upperLowerBand = exp(-abs(archR - (rHorizon + 0.055 + 0.018 * flow)) * 15.5);
    float secondaryLensed = exp(-abs(archR - (rHorizon + 0.125)) * 8.5) * 0.42;
    float lensedHalo = (upperLowerBand + secondaryLensed) * archMask * (0.35 + 0.85 * uInclination);

    // Broad warm atmospheric corona
    float corona = exp(-max(r - rHorizon, 0.0) * 4.4) * 0.42;
    float outerAmbient = exp(-max(r - rHorizon, 0.0) * 2.1) * 0.14;

    // Relativistic Doppler asymmetry (left/approaching wing slightly hotter)
    float doppler = 1.0 + 0.24 * (-p.x * uDopplerSide) * smoothstep(0.65, 0.18, r);

    float intensity = (photonRing + innerRim + lensedHalo + corona + outerAmbient) * doppler * uGlow;

    // Color ramp: #FFF2D6 (hot ivory) -> #FFCA9E (gold peach) -> #B86B35 (deep amber)
    vec3 ivory = vec3(1.0, 0.949, 0.839);
    vec3 gold = vec3(1.0, 0.792, 0.620);
    vec3 amber = vec3(0.76, 0.43, 0.19);

    vec3 col = mix(amber, gold, clamp(intensity * 0.85, 0.0, 1.0));
    col = mix(col, ivory, clamp((intensity - 0.55) * 1.15, 0.0, 1.0));

    // Pitch-black opaque core inside event horizon
    if (r < rHorizon) {
      gl_FragColor = vec4(0.012, 0.012, 0.02, uOpacity);
      return;
    }

    // Smooth anti-aliased edge between black core and photon ring
    float coreEdge = smoothstep(rHorizon, rHorizon + 0.008, r);
    float alpha = clamp(intensity * 0.92, 0.0, 1.0) * smoothstep(1.0, 0.58, r) * uOpacity;
    vec3 finalCol = mix(vec3(0.012, 0.012, 0.02), col, coreEdge);
    float finalAlpha = mix(uOpacity, alpha, coreEdge);

    gl_FragColor = vec4(finalCol, finalAlpha);
  }
`;

const DISC_VERTEX = /* glsl */ `
  varying vec2 vLocal;
  varying vec3 vWorldPos;
  void main() {
    vLocal = position.xy;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

// 3D Equatorial Accretion Disc with differential rotation, concentric dust lanes, and spiral plasma arms
const DISC_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform float uOpacity;
  uniform float uGlow;
  varying vec2 vLocal;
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
    for (int i = 0; i < 4; i++) {
      v += a * noise(p);
      p *= 2.03;
      a *= 0.5;
    }
    return v;
  }

  void main() {
    float r = length(vLocal);
    float innerR = 1.48;
    float outerR = 7.4;

    if (r < innerR || r > outerR) discard;

    float normR = (r - innerR) / (outerR - innerR);
    float theta = atan(vLocal.y, vLocal.x);

    // Keplerian differential angular velocity: inner bands orbit slightly faster than outer dust
    float speed = 0.38 / pow(r * 0.45, 0.85);
    float rotTheta = theta + uTime * speed;

    // Spiral shearing coordinates for organic plasma striations
    float spiralPhase = theta * 2.0 + log(max(r, 0.01)) * 5.2 - uTime * 0.42;
    float spiralWave = 0.5 + 0.5 * cos(spiralPhase);

    vec2 polarUv = vec2(cos(rotTheta), sin(rotTheta)) * (r * 1.35);
    float plasma = fbm(polarUv + vec2(r * 1.8, -uTime * 0.14));

    // Concentric accretion rings & subtle dark Cassini dust gaps
    float rings = 0.68 + 0.32 * sin(r * 9.5 - plasma * 3.2);
    float dustGap1 = 1.0 - 0.52 * exp(-pow((r - 3.05) * 4.2, 2.0));
    float dustGap2 = 1.0 - 0.40 * exp(-pow((r - 4.65) * 3.1, 2.0));

    // Radial falloff: incandescent inner rim tapering softly outward
    float innerFade = smoothstep(innerR, innerR + 0.28, r);
    float outerFade = pow(1.0 - smoothstep(0.12, 1.0, normR), 1.65);

    // Subtle Doppler beaming across the disc
    float doppler = 1.0 + 0.26 * (-vLocal.x / max(r, 1.0));

    float brightness = innerFade * outerFade * rings * dustGap1 * dustGap2 * (0.62 + 0.55 * plasma + 0.25 * spiralWave) * doppler * uGlow;

    vec3 ivory = vec3(1.0, 0.955, 0.855);
    vec3 warmGold = vec3(1.0, 0.792, 0.620);
    vec3 deepAmber = vec3(0.68, 0.38, 0.16);

    vec3 color = mix(deepAmber, warmGold, smoothstep(0.08, 0.52, brightness));
    color = mix(color, ivory, smoothstep(0.55, 1.18, brightness));

    float alpha = clamp(brightness * 0.95, 0.0, 0.96) * uOpacity;
    if (alpha < 0.004) discard;

    gl_FragColor = vec4(color, alpha);
  }
`;

const DUST_SPIRAL_VERTEX = /* glsl */ `
  attribute float aSize;
  attribute float aAlpha;
  attribute vec3 aColor;
  uniform float uTime;
  uniform float uPixelRatio;
  varying float vAlpha;
  varying vec3 vColor;

  void main() {
    vAlpha = aAlpha;
    vColor = aColor;

    // Gentle orbital drift around Y axis
    float r = length(position.xz);
    float angularVel = 0.085 / (1.0 + r * 0.12);
    float c = cos(uTime * angularVel);
    float s = sin(uTime * angularVel);
    vec3 rotated = vec3(
      position.x * c - position.z * s,
      position.y,
      position.x * s + position.z * c
    );

    vec4 mvPosition = modelViewMatrix * vec4(rotated, 1.0);
    gl_PointSize = aSize * uPixelRatio * (38.0 / max(-mvPosition.z, 1.0));
    gl_Position = projectionMatrix * mvPosition;
  }
`;

const DUST_SPIRAL_FRAGMENT = /* glsl */ `
  uniform float uOpacity;
  varying float vAlpha;
  varying vec3 vColor;

  void main() {
    float d = length(gl_PointCoord - 0.5) * 2.0;
    if (d > 1.0) discard;
    float soft = pow(1.0 - d, 2.2);
    gl_FragColor = vec4(vColor, soft * vAlpha * uOpacity);
  }
`;

const COMET_VERTEX = /* glsl */ `
  attribute float aProgress; // 0 = tail tip, 1 = bright comet head
  varying float vProgress;
  void main() {
    vProgress = aProgress;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const COMET_FRAGMENT = /* glsl */ `
  uniform float uOpacity;
  varying float vProgress;
  void main() {
    float tail = pow(vProgress, 2.6);
    vec3 col = mix(vec3(1.0, 0.79, 0.62), vec3(1.0, 0.97, 0.90), vProgress);
    gl_FragColor = vec4(col, tail * 0.85 * uOpacity);
  }
`;

interface CometSpec {
  radiusX: number;
  radiusZ: number;
  tiltX: number;
  tiltZ: number;
  speed: number;
  phase: number;
  arcLength: number;
}

const COMET_SPECS: CometSpec[] = [
  {
    radiusX: 19.5,
    radiusZ: 17.2,
    tiltX: 0.42,
    tiltZ: -0.28,
    speed: 0.095,
    phase: 2.35,
    arcLength: 0.48,
  },
  {
    radiusX: 22.8,
    radiusZ: 20.5,
    tiltX: -0.52,
    tiltZ: 0.31,
    speed: -0.068,
    phase: 0.55,
    arcLength: 0.38,
  },
  {
    radiusX: 16.4,
    radiusZ: 18.0,
    tiltX: 0.65,
    tiltZ: 0.44,
    speed: 0.115,
    phase: 4.4,
    arcLength: 0.34,
  },
];

export function BlackHoleCore({
  visibleWeight,
  paused,
  lowPower,
  glowIntensity,
}: BlackHoleCoreProps) {
  const { camera, gl } = useThree();
  const groupRef = useRef<THREE.Group>(null);
  const billboardRef = useRef<THREE.Mesh>(null);
  const cometRefs = useRef<(THREE.Group | null)[]>([]);
  const clockRef = useRef(0);
  const weightRef = useRef(visibleWeight);

  const lensingUniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uOpacity: { value: visibleWeight },
      uGlow: { value: glowIntensity },
      uInclination: { value: 0.9 },
      uDopplerSide: { value: 1.0 },
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  const discUniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uOpacity: { value: visibleWeight },
      uGlow: { value: glowIntensity },
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  const dustUniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uOpacity: { value: visibleWeight },
      uPixelRatio: { value: 1 },
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  const cometUniforms = useMemo(
    () => ({
      uOpacity: { value: visibleWeight },
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  // Two sweeping golden spiral dust arms + inner amber particles (matches 00:12-00:21 in reference video)
  const spiralGeometry = useMemo(() => {
    const count = lowPower ? 520 : 2600;
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    const alphas = new Float32Array(count);

    const ivory = new THREE.Color("#FFF2D6");
    const gold = new THREE.Color("#FFCA9E");
    const amber = new THREE.Color("#C98349");
    const tmp = new THREE.Color();

    // Deterministic PRNG
    let seed = 1337;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    for (let i = 0; i < count; i++) {
      const arm = i % 2;
      const t = Math.pow(rand(), 0.78); // 0 near disc, 1 outer arm
      const r = 2.9 + t * 14.8;
      // Logarithmic spiral matching reference video curvature
      const baseTheta = arm * Math.PI + Math.log(r * 0.42) * 2.55;
      const scatterWidth = (0.14 + t * 0.44) * (rand() + rand() - 1.0);
      const theta = baseTheta + scatterWidth;

      const x = Math.cos(theta) * r;
      const z = Math.sin(theta) * r;
      const y = (rand() - 0.5) * (0.28 + t * 1.35);

      positions[i * 3] = x;
      positions[i * 3 + 1] = y;
      positions[i * 3 + 2] = z;

      tmp.copy(ivory).lerp(gold, Math.min(1, t * 1.4));
      if (t > 0.45) {
        tmp.lerp(amber, (t - 0.45) * 1.3);
      }
      colors[i * 3] = tmp.r;
      colors[i * 3 + 1] = tmp.g;
      colors[i * 3 + 2] = tmp.b;

      sizes[i] = (1.1 + rand() * 2.4) * (1.15 - t * 0.45);
      alphas[i] = (0.28 + rand() * 0.62) * (1.0 - t * 0.62);
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geo.setAttribute("aColor", new THREE.BufferAttribute(colors, 3));
    geo.setAttribute("aSize", new THREE.BufferAttribute(sizes, 1));
    geo.setAttribute("aAlpha", new THREE.BufferAttribute(alphas, 1));
    return geo;
  }, [lowPower]);

  // Curved orbital comet trails (bright pinpoint head + tapered arc)
  const cometGeometries = useMemo(() => {
    return COMET_SPECS.map((spec) => {
      const segments = 44;
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i <= segments; i++) {
        const u = i / segments; // 0 = tail, 1 = head
        const theta = -spec.arcLength * (1 - u);
        pts.push(
          new THREE.Vector3(
            Math.cos(theta) * spec.radiusX,
            0,
            Math.sin(theta) * spec.radiusZ
          )
        );
      }
      const curve = new THREE.CatmullRomCurve3(pts);
      // Tapered thin tube so comet streak has real thickness at any resolution
      const tube = new THREE.TubeGeometry(curve, segments, 0.042, 5, false);
      const posAttr = tube.attributes.position;
      const progress = new Float32Array(posAttr.count);

      // Taper tube vertices toward the tail and record progress [0..1]
      const head = pts[pts.length - 1];
      const tail = pts[0];
      const totalChord = head.distanceTo(tail) || 1;
      const vTmp = new THREE.Vector3();

      for (let i = 0; i < posAttr.count; i++) {
        vTmp.fromBufferAttribute(posAttr, i);
        const p = THREE.MathUtils.clamp(
          1 - vTmp.distanceTo(head) / totalChord,
          0,
          1
        );
        progress[i] = p;
      }
      tube.setAttribute("aProgress", new THREE.BufferAttribute(progress, 1));
      return tube;
    });
  }, []);

  const discNormal = useMemo(() => new THREE.Vector3(0, 1, 0), []);
  const camDir = useMemo(() => new THREE.Vector3(), []);

  useEffect(() => () => spiralGeometry.dispose(), [spiralGeometry]);
  useEffect(() => () => {
    for (const geometry of cometGeometries) geometry.dispose();
  }, [cometGeometries]);

  useFrame((_, delta) => {
    weightRef.current = THREE.MathUtils.damp(
      weightRef.current,
      visibleWeight,
      6.5,
      delta
    );
    const w = weightRef.current;

    if (groupRef.current) {
      groupRef.current.visible = w > 0.005;
      const s = 0.72 + 0.28 * w;
      groupRef.current.scale.setScalar(s);
    }
    if (w <= 0.005) return;

    if (!paused) {
      clockRef.current += Math.min(delta, 0.05);
    }
    const t = clockRef.current;

    // Keep lensing halo facing the camera and compute equatorial inclination
    if (billboardRef.current) {
      billboardRef.current.quaternion.copy(camera.quaternion);
    }

    camDir.copy(camera.position).normalize();
    if (groupRef.current) {
      discNormal.set(0, 1, 0).applyQuaternion(groupRef.current.quaternion);
    }
    const sinElev = Math.abs(camDir.dot(discNormal));
    const inclination = Math.sqrt(Math.max(0, 1 - sinElev * sinElev));

    const effectiveGlow = lowPower ? glowIntensity * 0.78 : glowIntensity;

    lensingUniforms.uTime.value = t;
    lensingUniforms.uOpacity.value = w;
    lensingUniforms.uGlow.value = effectiveGlow;
    lensingUniforms.uInclination.value = inclination;

    discUniforms.uTime.value = t;
    discUniforms.uOpacity.value = w;
    discUniforms.uGlow.value = effectiveGlow;

    dustUniforms.uTime.value = t;
    dustUniforms.uOpacity.value = w * (lowPower ? 0.65 : 0.92);
    dustUniforms.uPixelRatio.value = gl.getPixelRatio();

    cometUniforms.uOpacity.value = w * (lowPower ? 0.45 : 0.85);

    COMET_SPECS.forEach((spec, idx) => {
      const holder = cometRefs.current[idx];
      if (!holder) return;
      holder.rotation.y = spec.phase + t * spec.speed;
    });
  });

  return (
    <group ref={groupRef} rotation={[0.14, 0, -0.07]}>
      {/* Opaque 3D event horizon sphere for true depth occlusion */}
      <mesh raycast={() => null} renderOrder={1}>
        <sphereGeometry args={[1.36, 40, 40]} />
        <meshBasicMaterial color="#040408" depthWrite />
      </mesh>

      {/* Camera-facing gravitationally lensed photon ring & upper/lower bent light arches */}
      <mesh ref={billboardRef} raycast={() => null} renderOrder={2}>
        <planeGeometry args={[11.8, 11.8]} />
        <shaderMaterial
          vertexShader={LENSING_VERTEX}
          fragmentShader={LENSING_FRAGMENT}
          uniforms={lensingUniforms}
          transparent
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </mesh>

      {/* 3D Equatorial Accretion Disc */}
      <mesh
        rotation={[-Math.PI / 2, 0, 0]}
        raycast={() => null}
        renderOrder={3}
      >
        <planeGeometry args={[15.2, 15.2, 1, 1]} />
        <shaderMaterial
          vertexShader={DISC_VERTEX}
          fragmentShader={DISC_FRAGMENT}
          uniforms={discUniforms}
          transparent
          side={THREE.DoubleSide}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </mesh>

      {/* Sweeping Golden Spiral Dust Arms */}
      <points geometry={spiralGeometry} raycast={() => null} renderOrder={2}>
        <shaderMaterial
          vertexShader={DUST_SPIRAL_VERTEX}
          fragmentShader={DUST_SPIRAL_FRAGMENT}
          uniforms={dustUniforms}
          transparent
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </points>

      {/* Graceful Curved Orbital Comet Light Trails */}
      {!lowPower &&
        COMET_SPECS.map((spec, idx) => (
          <group
            key={idx}
            rotation={[spec.tiltX, 0, spec.tiltZ]}
          >
            <group
              ref={(el) => {
                cometRefs.current[idx] = el;
              }}
            >
              <mesh
                geometry={cometGeometries[idx]}
                raycast={() => null}
                renderOrder={2}
              >
                <shaderMaterial
                  vertexShader={COMET_VERTEX}
                  fragmentShader={COMET_FRAGMENT}
                  uniforms={cometUniforms}
                  transparent
                  depthWrite={false}
                  blending={THREE.AdditiveBlending}
                />
              </mesh>
              {/* Crisp pinpoint comet head */}
              <mesh
                position={[spec.radiusX, 0, 0]}
                raycast={() => null}
                renderOrder={3}
              >
                <sphereGeometry args={[0.095, 12, 12]} />
                <meshBasicMaterial
                  color="#FFF7EA"
                  transparent
                  opacity={visibleWeight * 0.95}
                />
              </mesh>
            </group>
          </group>
        ))}
    </group>
  );
}
