"use client";

import { useEffect, useRef } from "react";
import type { ThemeMode } from "@/components/ThemeProvider";
import type { MediaSlotConfig } from "@/lib/mediaSlots";

const MAX_TEARS = 18;

const VERT_SHADER = `
attribute vec2 aPos;
varying vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`;

const FRAG_SHADER = `
precision highp float;

varying vec2 vUv;

uniform sampler2D uTop;
uniform sampler2D uBot;
uniform sampler2D uFg;

uniform vec2 uRes;
uniform vec2 uTopSize;
uniform vec2 uBotSize;
uniform float uTime;
uniform float uOpen;
uniform float uMode; // 0.0 = hero rift, 1.0 = slanted split band
uniform float uSplit;
uniform float uHasFg;
uniform float uDark; // 0.0 = light mode, 1.0 = dark mode
uniform vec2 uMouse;
uniform float uMouseActive;
uniform vec4 uTears[${MAX_TEARS}]; // (x, y, radius, weight)

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  mat2 m = mat2(0.80, 0.60, -0.60, 0.80);
  for (int i = 0; i < 4; i++) {
    v += a * vnoise(p);
    p = m * p * 2.03 + vec2(17.1, 31.7);
    a *= 0.5;
  }
  return v;
}

float smax(float a, float b, float k) {
  float h = max(k - abs(a - b), 0.0) / k;
  return max(a, b) + h * h * k * 0.25;
}

vec2 coverUv(vec2 uv, vec2 canvasRes, vec2 texRes, float zoom, vec2 shift) {
  float canvasAspect = canvasRes.x / max(canvasRes.y, 1.0);
  float texAspect = texRes.x / max(texRes.y, 1.0);
  vec2 scale = vec2(1.0);
  if (canvasAspect > texAspect) {
    scale.y = texAspect / canvasAspect;
  } else {
    scale.x = canvasAspect / texAspect;
  }
  vec2 centered = (uv - 0.5) * scale / zoom + 0.5 + shift;
  return clamp(centered, vec2(0.001), vec2(0.999));
}

void main() {
  float aspect = uRes.x / max(uRes.y, 1.0);
  vec2 p = (vUv - 0.5) * vec2(aspect, 1.0);

  float field = -1.0;

  if (uMode < 0.5) {
    // ChronoMesh Hero Rift: offset slightly right-of-center to balance editorial typography left
    vec2 hc = vec2(aspect * 0.14, -0.02);
    vec2 q = p - hc;
    q.x /= 0.88;
    float baseNoise = (fbm(p * 3.1 + vec2(4.2, -1.7)) - 0.5) * 0.16;
    float baseR = 0.275 * uOpen;
    field = (baseR + baseNoise * smoothstep(0.0, 0.25, uOpen)) - length(q);
  } else {
    // Closing Temporal Split: ragged diagonal tear from unpatched chaos -> healed constellation
    float targetX = (uSplit - 0.5) * aspect;
    float sweepX = mix(aspect * 0.58 + 0.28, targetX, uOpen);
    float slant = p.y * 0.14;
    float splitNoise = (fbm(vec2(p.y * 2.5 + 2.1, 1.7)) - 0.5) * 0.32;
    field = (p.x + slant + splitNoise * smoothstep(0.0, 0.2, uOpen)) - sweepX;
  }

  // Smooth union of up to 18 cursor tears
  for (int i = 0; i < ${MAX_TEARS}; i++) {
    vec4 t = uTears[i];
    if (t.w > 0.001 && t.z > 0.001) {
      float cf = t.z * t.w - length(p - t.xy);
      field = smax(field, cf, 0.045);
    }
  }

  // Live cursor tear while pointer is active
  if (uMouseActive > 0.001) {
    float liveF = 0.078 * uMouseActive - length(p - uMouse);
    field = smax(field, liveF, 0.045);
  }

  // 3 octaves of ragged paper/blueprint edge noise
  float edgeNoise =
    (vnoise(p * 13.0 + vec2(2.3, 5.1)) - 0.5) * 0.095 +
    (vnoise(p * 42.0 + vec2(11.7, -8.4)) - 0.5) * 0.042 +
    (vnoise(p * 120.0 + vec2(-3.9, 19.2)) - 0.5) * 0.011;

  float f = field + edgeNoise;

  vec2 mNorm = vec2(uMouse.x / max(aspect, 0.001), uMouse.y);

  // Subtle ambient drift on top surface + opposite parallax on underworld
  float driftX = sin(uTime * 0.06) * 0.009;
  vec2 flowWarp = vec2(
    fbm(vUv * 2.4 + vec2(uTime * 0.016, 0.0)) - 0.5,
    fbm(vUv * 2.4 + vec2(5.2, uTime * 0.013)) - 0.5
  ) * 0.005;
  vec2 topShift = vec2(driftX, 0.0) + flowWarp + mNorm * vec2(0.007, -0.005);
  vec2 topUv = coverUv(vUv, uRes, uTopSize, 1.06, topShift);
  vec3 topCol = texture2D(uTop, topUv).rgb;

  vec2 botShift = -mNorm * vec2(0.018, -0.013);
  vec2 botUv = coverUv(vUv, uRes, uBotSize, 1.10, botShift);
  vec3 botCol = texture2D(uBot, botUv).rgb;

  // Variable fibrous torn edge width
  float coreW = mix(0.007, 0.022, vnoise(p * 18.0 + vec2(7.4, 3.1)));
  float outsideDist = max(-f, 0.0);

  // Lifted paper lip shadow + crisp highlight
  float lipShade = 1.0 - mix(0.12, 0.22, uDark) * (1.0 - smoothstep(coreW, coreW + 0.055, outsideDist));
  float lipHighlight = mix(0.045, 0.09, uDark) * exp(-pow((outsideDist - coreW - 0.004) / 0.005, 2.0));
  vec3 highlightTint = mix(vec3(1.0), vec3(0.45, 0.72, 1.0), uDark);
  vec3 litTop = topCol * lipShade + highlightTint * lipHighlight;

  // Torn fibrous core (warm porcelain in light mode, luminous frosted cobalt-slate in dark mode)
  float fibre = (vnoise(p * 90.0) * 0.65 + vnoise(p * 240.0) * 0.35);
  vec3 lightCore = vec3(0.980, 0.985, 0.996) * mix(0.93, 1.02, fibre);
  vec3 darkCore = vec3(0.18, 0.27, 0.45) * mix(0.85, 1.18, fibre) + vec3(0.05, 0.14, 0.32);
  vec3 paperCore = mix(lightCore, darkCore, uDark);
  float coreEdgeDark = mix(0.82, 1.0, smoothstep(0.0, coreW * 0.45, outsideDist));
  paperCore *= coreEdgeDark;

  float coreMask = smoothstep(coreW + 0.0035, coreW - 0.0025, outsideDist);
  vec3 surfaceLayer = mix(litTop, paperCore, coreMask);

  // Inner cast shadow inside the rift + subtle cobalt energy glow near the rim
  float innerShade = mix(0.46, 1.0, smoothstep(0.0, 0.08, max(f, 0.0)));
  float rimGlow = exp(-pow(max(f, 0.0) / 0.022, 2.0)) * 0.14;
  vec3 litBot = botCol * innerShade + vec3(0.16, 0.45, 1.0) * rimGlow;

  float holeMask = smoothstep(-0.002, 0.0035, f);
  vec3 col = mix(surfaceLayer, litBot, holeMask);

  // Optional user-supplied foreground cutout (hero mode only, when enabled)
  if (uMode < 0.5 && uHasFg > 0.5) {
    float fgAppear = smoothstep(0.48, 0.96, uOpen);
    if (fgAppear > 0.001) {
      float dropY = (1.0 - fgAppear) * 0.045;
      vec2 fgCenter = vec2(aspect * 0.14 + 0.075, -0.20 + dropY);
      float fgSize = 0.42;
      vec2 fgUv = (p - fgCenter) / fgSize + 0.5;
      if (fgUv.x >= 0.0 && fgUv.x <= 1.0 && fgUv.y >= 0.0 && fgUv.y <= 1.0) {
        vec4 fgSample = texture2D(uFg, fgUv);
        float fgAlpha = fgSample.a * fgAppear;
        vec2 shadowUv = fgUv + vec2(-0.022, 0.026);
        float shadowA = 0.0;
        if (shadowUv.x >= 0.0 && shadowUv.x <= 1.0 && shadowUv.y >= 0.0 && shadowUv.y <= 1.0) {
          shadowA = texture2D(uFg, shadowUv).a * fgAppear;
        }
        col *= 1.0 - shadowA * 0.40 * (1.0 - holeMask);
        float fgLight = mix(1.0, 0.86, holeMask);
        col = mix(col, fgSample.rgb * fgLight, fgAlpha);
      }
    }
  }

  // Subtle animated film grain
  float grain = (hash21(gl_FragCoord.xy + fract(uTime * 37.13) * 100.0) - 0.5) * 0.016;
  col = clamp(col + grain, 0.0, 1.0);

  gl_FragColor = vec4(col, 1.0);
}
`;

interface TearPoint {
  x: number;
  y: number;
  baseRadius: number;
  bornAt: number;
  lifeMs: number;
}

export interface TemporalRiftCanvasProps {
  mode: "hero" | "split";
  theme: ThemeMode;
  topSlot: MediaSlotConfig;
  bottomSlot: MediaSlotConfig;
  foregroundSlot?: MediaSlotConfig;
  split?: number;
  tearLifeMs?: number;
  onFirstMove?: () => void;
  className?: string;
}

function compileShader(
  gl: WebGLRenderingContext,
  type: number,
  source: string,
): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

function createProgram(
  gl: WebGLRenderingContext,
  vsSource: string,
  fsSource: string,
): WebGLProgram | null {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vsSource);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSource);
  if (!vs || !fs) return null;
  const program = gl.createProgram();
  if (!program) return null;
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    return null;
  }
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  return program;
}

function uploadCanvasTexture(
  gl: WebGLRenderingContext,
  tex: WebGLTexture,
  source: TexImageSource,
) {
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 1);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
}

/**
 * Generates bespoke high-resolution ChronoMesh Halftone + Blueprint artwork
 * for the top surface (Praeto cobalt stipple + Flowmead orbital grid).
 */
function buildProceduralTopCanvas(
  mode: "hero" | "split",
  theme: ThemeMode,
): HTMLCanvasElement {
  const w = 1600;
  const h = 900;
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d");
  if (!ctx) return c;

  const isDark = theme === "dark";

  // 1. Base atmospheric canvas gradient
  const bg = ctx.createLinearGradient(0, 0, w, h);
  if (isDark) {
    bg.addColorStop(0, "#091022");
    bg.addColorStop(0.55, "#0D1A3B");
    bg.addColorStop(1, "#0B1633");
  } else {
    bg.addColorStop(0, "#F6F8FC");
    bg.addColorStop(0.5, "#EDF2FC");
    bg.addColorStop(1, "#DCE7FA");
  }
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // 2. Soft diffused radial bloom behind focal sphere
  const cx = mode === "hero" ? w * 0.64 : w * 0.34;
  const cy = h * 0.48;
  const bloom = ctx.createRadialGradient(cx, cy, 40, cx, cy, 560);
  if (isDark) {
    bloom.addColorStop(0, "rgba(59, 130, 246, 0.32)");
    bloom.addColorStop(0.55, "rgba(30, 86, 245, 0.14)");
    bloom.addColorStop(1, "rgba(9, 16, 34, 0)");
  } else {
    bloom.addColorStop(0, "rgba(30, 86, 245, 0.20)");
    bloom.addColorStop(0.5, "rgba(30, 86, 245, 0.08)");
    bloom.addColorStop(1, "rgba(246, 248, 252, 0)");
  }
  ctx.fillStyle = bloom;
  ctx.fillRect(0, 0, w, h);

  // 3. Subtle architectural coordinate grid (Flowmead / Onair)
  ctx.strokeStyle = isDark
    ? "rgba(148, 184, 255, 0.08)"
    : "rgba(30, 86, 245, 0.08)";
  ctx.lineWidth = 1;
  const gridStep = 80;
  for (let x = 0; x <= w; x += gridStep) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }
  for (let y = 0; y <= h; y += gridStep) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }

  // 4. Praeto-inspired variable-density Cobalt Halftone Astrolabe / Temporal Sphere
  const spacing = 13;
  const sphereR = mode === "hero" ? 390 : 340;
  for (let y = spacing * 0.5; y < h; y += spacing) {
    for (let x = spacing * 0.5; x < w; x += spacing) {
      const dx = x - cx;
      const dy = y - cy;
      const dist = Math.hypot(dx, dy);
      const wave =
        Math.sin(x * 0.0085 + y * 0.004) * Math.cos(y * 0.009 - x * 0.003);

      // Sphere shading + subtle wave field across entire canvas
      let density = 0;
      if (dist < sphereR * 1.45) {
        const norm = dist / sphereR;
        const ring = Math.exp(-Math.pow((norm - 0.86) / 0.14, 2)) * 0.55;
        const core = Math.max(0, 1 - norm * 0.92);
        // Directional studio lighting from top-left
        const light =
          0.55 +
          0.45 *
            Math.max(
              -1,
              Math.min(1, (-dx * 0.65 - dy * 0.75) / Math.max(sphereR, 1)),
            );
        density = Math.max(core * light * 0.95, ring);
      }

      const ambient = Math.max(0, (wave + 0.35) * 0.16);
      const total = Math.min(1, density + ambient);

      if (total > 0.09) {
        const r = Math.max(0.7, total * 4.9);
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        if (isDark) {
          ctx.fillStyle = `rgba(92, 152, 255, ${(0.14 + total * 0.68).toFixed(3)})`;
        } else {
          ctx.fillStyle = `rgba(27, 79, 240, ${(0.12 + total * 0.72).toFixed(3)})`;
        }
        ctx.fill();
      }
    }
  }

  // 5. Crisp geometric orbital blueprint rings & temporal degree ticks
  ctx.save();
  ctx.translate(cx, cy);
  const rings = [190, 295, 410, 520];
  rings.forEach((radius, idx) => {
    ctx.beginPath();
    ctx.setLineDash(idx % 2 === 1 ? [5, 7] : []);
    ctx.strokeStyle = isDark
      ? `rgba(147, 197, 253, ${0.26 - idx * 0.04})`
      : `rgba(27, 79, 240, ${0.24 - idx * 0.04})`;
    ctx.lineWidth = idx === 1 ? 1.4 : 1;
    ctx.arc(0, 0, radius, 0, Math.PI * 2);
    ctx.stroke();
  });
  ctx.setLineDash([]);

  // Tilted orbital ellipse
  ctx.rotate(-0.34);
  ctx.beginPath();
  ctx.strokeStyle = isDark
    ? "rgba(96, 165, 250, 0.34)"
    : "rgba(27, 79, 240, 0.30)";
  ctx.lineWidth = 1.25;
  ctx.ellipse(0, 0, 440, 155, 0, 0, Math.PI * 2);
  ctx.stroke();

  // Crosshair ticks
  ctx.strokeStyle = isDark
    ? "rgba(191, 219, 254, 0.38)"
    : "rgba(27, 79, 240, 0.35)";
  for (let i = 0; i < 36; i++) {
    const a = (i / 36) * Math.PI * 2;
    const inner = i % 3 === 0 ? 402 : 408;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * inner, Math.sin(a) * inner);
    ctx.lineTo(Math.cos(a) * 418, Math.sin(a) * 418);
    ctx.stroke();
  }
  ctx.restore();

  // 6. Subtle technical telemetry watermark marks
  ctx.font = "500 12px monospace";
  ctx.fillStyle = isDark
    ? "rgba(148, 184, 255, 0.35)"
    : "rgba(27, 79, 240, 0.38)";
  const markers: Array<[number, number, string]> = [
    [96, 118, "SHA256::0x9F4A2C // TIMELINE_00"],
    [w - 310, 118, "COW_SNAPSHOT_EPOCH // T+0.00ms"],
    [96, h - 72, "PARETO_ORACLE :: DETERMINISTIC"],
    [w - 290, h - 72, "FORK_ENGINE :: ASYNCIO_POOL"],
  ];
  markers.forEach(([mx, my, label]) => {
    ctx.fillText(label, mx, my);
  });

  // Split mode adds subtle anomaly markers on the left chaos side
  if (mode === "split") {
    ctx.strokeStyle = isDark
      ? "rgba(248, 113, 113, 0.35)"
      : "rgba(220, 38, 38, 0.28)";
    ctx.lineWidth = 1.2;
    for (let i = 0; i < 4; i++) {
      const rx = 240 + i * 155;
      const ry = 220 + ((i * 197) % 440);
      ctx.beginPath();
      ctx.arc(rx, ry, 24 + i * 6, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  return c;
}

/**
 * Generates the Counterfactual Parallel-Universe Compute Lattice revealed
 * inside the torn rift (deep ultramarine/obsidian with luminous golden-amber,
 * emerald, and electric-blue branching timelines).
 */
function buildProceduralUnderworldCanvas(
  mode: "hero" | "split",
): HTMLCanvasElement {
  const w = 1600;
  const h = 900;
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d");
  if (!ctx) return c;

  // Deep ultramarine-obsidian cosmic backdrop
  const bg = ctx.createRadialGradient(
    w * (mode === "hero" ? 0.64 : 0.72),
    h * 0.48,
    30,
    w * 0.55,
    h * 0.5,
    1050,
  );
  bg.addColorStop(0, "#102C8A");
  bg.addColorStop(0.38, "#0A184C");
  bg.addColorStop(0.78, "#060B22");
  bg.addColorStop(1, "#030510");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Fine nocturnal blueprint dot-matrix
  ctx.fillStyle = "rgba(147, 197, 253, 0.16)";
  for (let y = 24; y < h; y += 34) {
    for (let x = 24; x < w; x += 34) {
      ctx.fillRect(x, y, 1.5, 1.5);
    }
  }

  // Focal singularity center (aligned with rift opening)
  const fx = mode === "hero" ? w * 0.64 : w * 0.74;
  const fy = h * 0.48;

  // Radiant warm-gold + electric-cobalt convergence aura
  const coreGlow = ctx.createRadialGradient(fx, fy, 8, fx, fy, 330);
  coreGlow.addColorStop(0, "rgba(255, 224, 130, 0.85)");
  coreGlow.addColorStop(0.18, "rgba(56, 189, 248, 0.55)");
  coreGlow.addColorStop(0.5, "rgba(37, 99, 235, 0.25)");
  coreGlow.addColorStop(1, "rgba(6, 11, 34, 0)");
  ctx.fillStyle = coreGlow;
  ctx.fillRect(0, 0, w, h);

  // Parallel counterfactual Bezier timelines fanning through the singularity
  const palettes = [
    "rgba(52, 211, 153, 0.78)", // Promoted emerald winner
    "rgba(96, 165, 250, 0.72)", // Cobalt counterfactual
    "rgba(251, 191, 36, 0.70)", // Amber fork trace
    "rgba(167, 139, 250, 0.48)", // Violet alternate
  ];

  for (let i = 0; i < 22; i++) {
    const spread = (i - 10.5) * 34;
    ctx.beginPath();
    ctx.moveTo(0, fy + spread * 0.55);
    ctx.bezierCurveTo(
      fx - 260,
      fy + spread * 0.15,
      fx + 140,
      fy + spread * 1.15,
      w,
      fy + spread * 1.35,
    );
    ctx.strokeStyle = palettes[i % palettes.length] ?? "rgba(96,165,250,0.5)";
    ctx.lineWidth = i === 10 ? 2.8 : i % 3 === 0 ? 1.6 : 0.9;
    ctx.stroke();
  }

  // Concentric glowing oracle measurement rings
  for (let r = 64; r <= 340; r += 58) {
    ctx.beginPath();
    ctx.strokeStyle =
      r === 122 ? "rgba(52, 211, 153, 0.52)" : "rgba(147, 197, 253, 0.22)";
    ctx.lineWidth = r === 122 ? 1.8 : 1;
    ctx.arc(fx, fy, r, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Glowing snapshot checkpoint nodes & stars
  let seed = 4219;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < 190; i++) {
    const sx = rand() * w;
    const sy = rand() * h;
    const sr = rand() > 0.88 ? 2.4 : 1.1;
    const alpha = 0.25 + rand() * 0.7;
    ctx.beginPath();
    ctx.arc(sx, sy, sr, 0, Math.PI * 2);
    ctx.fillStyle =
      i % 9 === 0
        ? `rgba(52, 211, 153, ${alpha.toFixed(2)})`
        : i % 11 === 0
          ? `rgba(251, 191, 36, ${alpha.toFixed(2)})`
          : `rgba(219, 234, 254, ${alpha.toFixed(2)})`;
    ctx.fill();
  }

  // Crisp focal node diamond
  ctx.save();
  ctx.translate(fx, fy);
  ctx.rotate(Math.PI / 4);
  ctx.strokeStyle = "rgba(255, 255, 255, 0.92)";
  ctx.lineWidth = 2;
  ctx.strokeRect(-14, -14, 28, 28);
  ctx.fillStyle = "#34D399";
  ctx.fillRect(-5, -5, 10, 10);
  ctx.restore();

  return c;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

export function TemporalRiftCanvas({
  mode,
  theme,
  topSlot,
  bottomSlot,
  foregroundSlot,
  split = 0.58,
  tearLifeMs,
  onFirstMove,
  className = "",
}: TemporalRiftCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const firstMoveCalledRef = useRef(false);
  const onFirstMoveRef = useRef(onFirstMove);
  onFirstMoveRef.current = onFirstMove;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const gl =
      canvas.getContext("webgl", {
        alpha: true,
        antialias: true,
        depth: false,
        stencil: false,
        powerPreference: "high-performance",
      }) ??
      (canvas.getContext("experimental-webgl") as WebGLRenderingContext | null);

    if (!gl) return;

    const program = createProgram(gl, VERT_SHADER, FRAG_SHADER);
    if (!program) return;

    const reducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;

    const lifeDefault = tearLifeMs ?? (mode === "hero" ? 2900 : 3600);

    const quad = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, quad);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
      gl.STATIC_DRAW,
    );

    const aPos = gl.getAttribLocation(program, "aPos");
    const uTop = gl.getUniformLocation(program, "uTop");
    const uBot = gl.getUniformLocation(program, "uBot");
    const uFg = gl.getUniformLocation(program, "uFg");
    const uRes = gl.getUniformLocation(program, "uRes");
    const uTopSize = gl.getUniformLocation(program, "uTopSize");
    const uBotSize = gl.getUniformLocation(program, "uBotSize");
    const uTime = gl.getUniformLocation(program, "uTime");
    const uOpen = gl.getUniformLocation(program, "uOpen");
    const uMode = gl.getUniformLocation(program, "uMode");
    const uSplit = gl.getUniformLocation(program, "uSplit");
    const uHasFg = gl.getUniformLocation(program, "uHasFg");
    const uDark = gl.getUniformLocation(program, "uDark");
    const uMouse = gl.getUniformLocation(program, "uMouse");
    const uMouseActive = gl.getUniformLocation(program, "uMouseActive");
    const uTears = gl.getUniformLocation(program, "uTears[0]");

    const topTex = gl.createTexture();
    const botTex = gl.createTexture();
    const fgTex = gl.createTexture();
    if (!topTex || !botTex || !fgTex) return;

    // Upload instant procedural artwork first (zero flicker, zero 404s)
    const procTop = buildProceduralTopCanvas(mode, theme);
    const procBot = buildProceduralUnderworldCanvas(mode);
    uploadCanvasTexture(gl, topTex, procTop);
    uploadCanvasTexture(gl, botTex, procBot);

    gl.bindTexture(gl.TEXTURE_2D, fgTex);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA,
      1,
      1,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      new Uint8Array([0, 0, 0, 0]),
    );

    let topSize: [number, number] = [procTop.width, procTop.height];
    let botSize: [number, number] = [procBot.width, procBot.height];
    let hasFg = false;
    let activeBottomVideo: HTMLVideoElement | null = null;
    let destroyed = false;

    // If user enabled custom media slots in mediaSlots.ts, seamlessly upgrade textures
    const loadOptionalImage = (
      src: string,
      tex: WebGLTexture,
      onDim?: (w: number, h: number) => void,
    ) => {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.decoding = "async";
      img.onload = () => {
        if (destroyed) return;
        uploadCanvasTexture(gl, tex, img);
        onDim?.(img.naturalWidth || 1600, img.naturalHeight || 900);
      };
      img.src = src;
    };

    if (topSlot.enabled) {
      const topSrc =
        theme === "dark" && topSlot.darkImageSrc
          ? topSlot.darkImageSrc
          : topSlot.imageSrc;
      loadOptionalImage(topSrc, topTex, (w, h) => {
        topSize = [w, h];
      });
    }

    if (bottomSlot.enabled) {
      // Always load poster WebP first for instant frame-0 rendering
      loadOptionalImage(bottomSlot.imageSrc, botTex, (w, h) => {
        if (!activeBottomVideo) {
          botSize = [w, h];
        }
      });

      if (bottomSlot.videoSrc && !reducedMotion) {
        const video = document.createElement("video");
        video.src = bottomSlot.videoSrc;
        video.muted = true;
        video.loop = true;
        video.playsInline = true;
        video.preload = "auto";
        video.crossOrigin = "anonymous";
        video.onloadeddata = () => {
          if (destroyed) return;
          botSize = [video.videoWidth || 1280, video.videoHeight || 720];
          activeBottomVideo = video;
          void video.play().catch(() => {});
        };
      }
    }

    if (mode === "hero" && foregroundSlot?.enabled) {
      loadOptionalImage(foregroundSlot.imageSrc, fgTex, () => {
        hasFg = true;
      });
    }

    canvas.style.opacity = "1";

    let openStartMs: number | null = performance.now() + 260;
    let isVisible = true;
    const tears: TearPoint[] = [];
    const tearUniformData = new Float32Array(MAX_TEARS * 4);

    let mouseX = 0;
    let mouseY = 0;
    let smoothMouseX = 0;
    let smoothMouseY = 0;
    let targetMouseActive = 0;
    let smoothMouseActive = 0;
    let lastSpawnX = 999;
    let lastSpawnY = 999;
    let rafId = 0;
    const startTime = performance.now();

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      const w = Math.max(1, Math.round(rect.width * dpr));
      const h = Math.max(1, Math.round(rect.height * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
    };

    const toAspectCoords = (
      clientX: number,
      clientY: number,
    ): [number, number] => {
      const rect = canvas.getBoundingClientRect();
      const aspect = rect.width / Math.max(rect.height, 1);
      const nx = (clientX - rect.left) / Math.max(rect.width, 1);
      const ny = 1 - (clientY - rect.top) / Math.max(rect.height, 1);
      return [(nx - 0.5) * aspect, ny - 0.5];
    };

    const pushTear = (x: number, y: number, radius: number, lifeMs: number) => {
      const now = performance.now();
      tears.push({ x, y, baseRadius: radius, bornAt: now, lifeMs });
      if (tears.length > MAX_TEARS) tears.shift();
    };

    const handlePointerMove = (e: PointerEvent) => {
      if (reducedMotion) return;
      const [px, py] = toAspectCoords(e.clientX, e.clientY);
      mouseX = px;
      mouseY = py;
      targetMouseActive = 1;

      if (!firstMoveCalledRef.current) {
        firstMoveCalledRef.current = true;
        onFirstMoveRef.current?.();
      }

      if (Math.hypot(px - lastSpawnX, py - lastSpawnY) >= 0.055) {
        pushTear(px, py, 0.085 + Math.random() * 0.03, lifeDefault);
        lastSpawnX = px;
        lastSpawnY = py;
      }
    };

    const handlePointerDown = (e: PointerEvent) => {
      if (reducedMotion) return;
      const [px, py] = toAspectCoords(e.clientX, e.clientY);
      mouseX = px;
      mouseY = py;
      targetMouseActive = 1;
      lastSpawnX = px;
      lastSpawnY = py;

      if (!firstMoveCalledRef.current) {
        firstMoveCalledRef.current = true;
        onFirstMoveRef.current?.();
      }

      pushTear(px, py, 0.175, mode === "hero" ? 4200 : 5200);
    };

    const handlePointerLeave = () => {
      targetMouseActive = 0;
      lastSpawnX = 999;
      lastSpawnY = 999;
    };

    const drawFrame = (now: number) => {
      if (destroyed) return;
      resize();

      if (
        activeBottomVideo &&
        activeBottomVideo.readyState >= activeBottomVideo.HAVE_CURRENT_DATA
      ) {
        uploadCanvasTexture(gl, botTex, activeBottomVideo);
      }

      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.useProgram(program);

      gl.bindBuffer(gl.ARRAY_BUFFER, quad);
      gl.enableVertexAttribArray(aPos);
      gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, topTex);
      gl.uniform1i(uTop, 0);

      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, botTex);
      gl.uniform1i(uBot, 1);

      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, fgTex);
      gl.uniform1i(uFg, 2);

      let openVal = 0;
      if (reducedMotion) {
        openVal = 1;
      } else if (openStartMs !== null) {
        const elapsed = (now - openStartMs) / 1450;
        if (elapsed <= 0) openVal = 0;
        else if (elapsed >= 1) openVal = 1;
        else {
          const inv = 1 - elapsed;
          openVal =
            1 - inv * inv * inv * inv + Math.sin(elapsed * Math.PI) * 0.04 * inv;
        }
      }

      smoothMouseX += (mouseX - smoothMouseX) * 0.14;
      smoothMouseY += (mouseY - smoothMouseY) * 0.14;
      smoothMouseActive += (targetMouseActive - smoothMouseActive) * 0.12;

      tearUniformData.fill(0);
      for (let i = tears.length - 1; i >= 0; i--) {
        const t = tears[i];
        if (!t) continue;
        if ((now - t.bornAt) / t.lifeMs >= 1) {
          tears.splice(i, 1);
        }
      }
      for (let i = 0; i < tears.length && i < MAX_TEARS; i++) {
        const t = tears[i];
        if (!t) continue;
        const age = Math.max(0, Math.min(1, (now - t.bornAt) / t.lifeMs));
        const weight = smoothstep(0, 0.07, age) * (1 - smoothstep(0.18, 1, age));
        const idx = i * 4;
        tearUniformData[idx] = t.x;
        tearUniformData[idx + 1] = t.y;
        tearUniformData[idx + 2] = t.baseRadius;
        tearUniformData[idx + 3] = weight;
      }

      gl.uniform2f(uRes, canvas.width, canvas.height);
      gl.uniform2f(uTopSize, topSize[0], topSize[1]);
      gl.uniform2f(uBotSize, botSize[0], botSize[1]);
      gl.uniform1f(uTime, reducedMotion ? 0 : (now - startTime) * 0.001);
      gl.uniform1f(uOpen, openVal);
      gl.uniform1f(uMode, mode === "hero" ? 0.0 : 1.0);
      gl.uniform1f(uSplit, split);
      gl.uniform1f(uHasFg, hasFg ? 1.0 : 0.0);
      gl.uniform1f(uDark, theme === "dark" ? 1.0 : 0.0);
      gl.uniform2f(uMouse, smoothMouseX, smoothMouseY);
      gl.uniform1f(uMouseActive, smoothMouseActive);
      gl.uniform4fv(uTears, tearUniformData);

      gl.drawArrays(gl.TRIANGLES, 0, 6);

      if (!reducedMotion && isVisible) {
        rafId = window.requestAnimationFrame(drawFrame);
      } else {
        rafId = 0;
      }
    };

    const scheduleRender = () => {
      if (destroyed) return;
      if (reducedMotion) {
        drawFrame(performance.now());
        return;
      }
      if (isVisible && rafId === 0) {
        rafId = window.requestAnimationFrame(drawFrame);
      }
    };

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        isVisible = entry.isIntersecting;
        if (isVisible) {
          if (openStartMs === null) openStartMs = performance.now() + 260;
          scheduleRender();
        } else if (rafId !== 0) {
          window.cancelAnimationFrame(rafId);
          rafId = 0;
        }
      },
      { threshold: 0.05 },
    );

    observer.observe(canvas);
    canvas.addEventListener("pointermove", handlePointerMove);
    canvas.addEventListener("pointerdown", handlePointerDown);
    canvas.addEventListener("pointerleave", handlePointerLeave);
    window.addEventListener("resize", resize);

    resize();
    scheduleRender();

    return () => {
      destroyed = true;
      observer.disconnect();
      canvas.removeEventListener("pointermove", handlePointerMove);
      canvas.removeEventListener("pointerdown", handlePointerDown);
      canvas.removeEventListener("pointerleave", handlePointerLeave);
      window.removeEventListener("resize", resize);
      if (rafId !== 0) window.cancelAnimationFrame(rafId);
      if (activeBottomVideo) {
        activeBottomVideo.pause();
        activeBottomVideo.src = "";
      }
      gl.deleteTexture(topTex);
      gl.deleteTexture(botTex);
      gl.deleteTexture(fgTex);
      gl.deleteBuffer(quad);
      gl.deleteProgram(program);
    };
  }, [mode, theme, topSlot, bottomSlot, foregroundSlot, split, tearLifeMs]);

  return (
    <canvas
      ref={canvasRef}
      aria-label={
        mode === "hero"
          ? "Interactive ChronoMesh temporal rift tearing through linear execution to reveal parallel counterfactual branches"
          : "Interactive day-to-night temporal guardrail divider"
      }
      className={`block h-full w-full cursor-crosshair touch-none opacity-0 transition-opacity duration-500 ${className}`}
    />
  );
}
