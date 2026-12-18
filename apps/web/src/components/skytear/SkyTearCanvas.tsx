"use client";

import { useEffect, useRef } from "react";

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
uniform sampler2D uHand;

uniform vec2 uRes;
uniform vec2 uTopSize;
uniform vec2 uBotSize;
uniform float uTime;
uniform float uOpen;
uniform float uMode; // 0.0 = hero base hole + hand, 1.0 = slanted night split
uniform float uSplit;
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

  // Base signed hole field: positive where paper is torn away.
  float field = -1.0;

  if (uMode < 0.5) {
    // Hero base hole centered at (0, -0.03), squeezed 14% horizontally
    vec2 hc = vec2(0.0, -0.03);
    vec2 q = p - hc;
    q.x /= 0.86;
    float baseNoise = (fbm(p * 3.1 + vec2(4.2, -1.7)) - 0.5) * 0.16;
    float baseR = 0.235 * uOpen;
    float baseField = (baseR + baseNoise * smoothstep(0.0, 0.25, uOpen)) - length(q);
    field = baseField;
  } else {
    // Night band slanted ragged vertical split sweeping in from the right
    float targetX = (uSplit - 0.5) * aspect;
    float sweepX = mix(aspect * 0.55 + 0.28, targetX, uOpen);
    float slant = p.y * 0.12;
    float splitNoise = (fbm(vec2(p.y * 2.4 + 2.1, 1.7)) - 0.5) * 0.34;
    field = (p.x + slant + splitNoise * smoothstep(0.0, 0.2, uOpen)) - sweepX;
  }

  // Up to 18 cursor tears blended with smooth union (k = 0.045)
  for (int i = 0; i < ${MAX_TEARS}; i++) {
    vec4 t = uTears[i];
    if (t.w > 0.001 && t.z > 0.001) {
      float cf = t.z * t.w - length(p - t.xy);
      field = smax(field, cf, 0.045);
    }
  }

  // Live cursor circle (0.075 radius) while pointer is over canvas
  if (uMouseActive > 0.001) {
    float liveF = 0.075 * uMouseActive - length(p - uMouse);
    field = smax(field, liveF, 0.045);
  }

  // 3 octaves of ragged paper edge noise
  float edgeNoise =
    (vnoise(p * 13.0 + vec2(2.3, 5.1)) - 0.5) * 0.10 +
    (vnoise(p * 42.0 + vec2(11.7, -8.4)) - 0.5) * 0.044 +
    (vnoise(p * 120.0 + vec2(-3.9, 19.2)) - 0.5) * 0.012;

  float f = field + edgeNoise;

  // Normalized pointer (-0.5..0.5) for parallax
  vec2 mNorm = vec2(uMouse.x / max(aspect, 0.001), uMouse.y);

  // Sky (top paper): cover-fitted, zoomed 6%, slow 2-min sine drift + flow + cursor shift
  float driftX = sin(uTime * 0.05236) * 0.012;
  vec2 flowWarp = vec2(
    fbm(vUv * 2.6 + vec2(uTime * 0.018, 0.0)) - 0.5,
    fbm(vUv * 2.6 + vec2(5.2, uTime * 0.014)) - 0.5
  ) * 0.006;
  vec2 skyShift = vec2(driftX, 0.0) + flowWarp + mNorm * vec2(0.006, -0.005);
  vec2 skyUv = coverUv(vUv, uRes, uTopSize, 1.06, skyShift);
  vec3 skyCol = texture2D(uTop, skyUv).rgb;

  // Bottom layer (painting or starry night): cover-fitted, zoomed 10%, opposite parallax
  vec2 botShift = -mNorm * vec2(0.016, -0.012);
  vec2 botUv = coverUv(vUv, uRes, uBotSize, 1.10, botShift);
  vec3 botCol = texture2D(uBot, botUv).rgb;

  // Paper core width varies with noise between 0.007 and 0.023
  float coreW = mix(0.007, 0.023, vnoise(p * 18.0 + vec2(7.4, 3.1)));

  // Outside the hole (f < 0): lifted lip darkening up to 13% in 0.05 band + thin highlight
  float outsideDist = max(-f, 0.0);
  float lipShade = 1.0 - 0.13 * (1.0 - smoothstep(coreW, coreW + 0.05, outsideDist));
  float lipHighlight = 0.045 * exp(-pow((outsideDist - coreW - 0.004) / 0.005, 2.0));
  vec3 litSky = skyCol * lipShade + vec3(lipHighlight);

  // White fibrous torn-paper core (#fbfaf6) with fine fibre noise & inner edge darkening
  float fibre = (vnoise(p * 90.0) * 0.65 + vnoise(p * 240.0) * 0.35);
  vec3 paperCore = vec3(0.984, 0.980, 0.965) * mix(0.92, 1.03, fibre);
  float coreEdgeDark = mix(0.84, 1.0, smoothstep(0.0, coreW * 0.45, outsideDist));
  paperCore *= coreEdgeDark;

  float coreMask = smoothstep(coreW + 0.0035, coreW - 0.0025, outsideDist);
  vec3 topLayer = mix(litSky, paperCore, coreMask);

  // Inside the hole (f > 0): shadow cast onto painting (42% at rim -> 100% at 0.075 in)
  float innerShade = mix(0.42, 1.0, smoothstep(0.0, 0.075, max(f, 0.0)));
  vec3 litBot = botCol * innerShade;

  // Composite hole over sky/paper
  float holeMask = smoothstep(-0.002, 0.0035, f);
  vec3 col = mix(topLayer, litBot, holeMask);

  // Painted hand draped over bottom torn rim (hero mode only)
  if (uMode < 0.5) {
    float handAppear = smoothstep(0.48, 0.96, uOpen);
    if (handAppear > 0.001) {
      float dropY = (1.0 - handAppear) * 0.05;
      vec2 handCenter = vec2(0.045, -0.03 - 0.165 + dropY);
      float handSize = 0.5;
      vec2 hUv = (p - handCenter) / handSize + 0.5;
      // With UNPACK_FLIP_Y_WEBGL = 1, (1, 1) is the top-right wrist and (x, 0) are hanging fingertips
      vec2 sampleUv = hUv;

      if (sampleUv.x >= 0.0 && sampleUv.x <= 1.0 && sampleUv.y >= 0.0 && sampleUv.y <= 1.0) {
        vec4 handSample = texture2D(uHand, sampleUv);
        // Top-right wrist melts smoothly into the painting
        float wristFade = smoothstep(0.06, 0.56, length(sampleUv - vec2(1.0, 1.0)));
        float handAlpha = handSample.a * wristFade * handAppear;

        // Cast soft offset shadow (42%) onto outer sky paper where hand hangs over
        vec2 shadowUv = sampleUv + vec2(-0.022, 0.026);
        float shadowSample = 0.0;
        if (shadowUv.x >= 0.0 && shadowUv.x <= 1.0 && shadowUv.y >= 0.0 && shadowUv.y <= 1.0) {
          shadowSample = texture2D(uHand, shadowUv).a * wristFade * handAppear;
        }
        float onPaper = 1.0 - holeMask;
        col *= 1.0 - shadowSample * 0.42 * onPaper;

        // Shade hand to 62% inside the hole, fully lit outside on the sky paper
        float handLight = mix(1.0, 0.62, holeMask);
        vec3 handRgb = handSample.rgb * handLight;
        col = mix(col, handRgb, handAlpha);
      }
    }
  }

  // Subtle animated film grain (+/- 0.9%)
  float grain = (hash21(gl_FragCoord.xy + fract(uTime * 37.13) * 100.0) - 0.5) * 0.018;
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

export interface SkyTearCanvasProps {
  mode: "hero" | "split";
  topSrc: string;
  bottomSrc: string;
  handSrc?: string;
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

function createFallbackTexture(
  gl: WebGLRenderingContext,
  rgba: [number, number, number, number],
): WebGLTexture | null {
  const tex = gl.createTexture();
  if (!tex) return null;
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texImage2D(
    gl.TEXTURE_2D,
    0,
    gl.RGBA,
    1,
    1,
    0,
    gl.RGBA,
    gl.UNSIGNED_BYTE,
    new Uint8Array(rgba),
  );
  return tex;
}

function loadImageTexture(
  gl: WebGLRenderingContext,
  src: string,
  tex: WebGLTexture,
  onLoaded: (w: number, h: number) => void,
  onError: () => void,
): HTMLImageElement {
  const img = new Image();
  img.crossOrigin = "anonymous";
  img.decoding = "async";
  img.onload = () => {
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    onLoaded(img.naturalWidth || 1600, img.naturalHeight || 900);
  };
  img.onerror = onError;
  img.src = src;
  return img;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

export function SkyTearCanvas({
  mode,
  topSrc,
  bottomSrc,
  handSrc,
  split = 0.6,
  tearLifeMs,
  onFirstMove,
  className = "",
}: SkyTearCanvasProps) {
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

    if (!gl) {
      return;
    }

    const program = createProgram(gl, VERT_SHADER, FRAG_SHADER);
    if (!program) {
      return;
    }

    const reducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;

    const lifeDefault = tearLifeMs ?? (mode === "hero" ? 2800 : 3600);

    // Full-screen quad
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
    const uHand = gl.getUniformLocation(program, "uHand");
    const uRes = gl.getUniformLocation(program, "uRes");
    const uTopSize = gl.getUniformLocation(program, "uTopSize");
    const uBotSize = gl.getUniformLocation(program, "uBotSize");
    const uTime = gl.getUniformLocation(program, "uTime");
    const uOpen = gl.getUniformLocation(program, "uOpen");
    const uMode = gl.getUniformLocation(program, "uMode");
    const uSplit = gl.getUniformLocation(program, "uSplit");
    const uMouse = gl.getUniformLocation(program, "uMouse");
    const uMouseActive = gl.getUniformLocation(program, "uMouseActive");
    const uTears = gl.getUniformLocation(program, "uTears[0]");

    const topTex = createFallbackTexture(gl, [60, 139, 224, 255]);
    const botTex = createFallbackTexture(
      gl,
      mode === "hero" ? [28, 22, 18, 255] : [10, 16, 32, 255],
    );
    const handTex = createFallbackTexture(gl, [0, 0, 0, 0]);
    if (!topTex || !botTex || !handTex) return;

    let topSize: [number, number] = [1600, 900];
    let botSize: [number, number] = [1600, 900];

    const requiredTextures = mode === "hero" && handSrc ? 3 : 2;
    let loadedCount = 0;
    let allLoaded = false;
    let openStartMs: number | null = null;
    let isVisible = true;
    let destroyed = false;

    const markLoaded = () => {
      if (destroyed) return;
      loadedCount += 1;
      if (loadedCount >= requiredTextures) {
        allLoaded = true;
        if (isVisible && openStartMs === null) {
          openStartMs = performance.now() + 350;
        }
        canvas.style.opacity = "1";
        scheduleRender();
      }
    };

    loadImageTexture(
      gl,
      topSrc,
      topTex,
      (w, h) => {
        topSize = [w, h];
        markLoaded();
      },
      markLoaded,
    );
    loadImageTexture(
      gl,
      bottomSrc,
      botTex,
      (w, h) => {
        botSize = [w, h];
        markLoaded();
      },
      markLoaded,
    );
    if (mode === "hero" && handSrc) {
      loadImageTexture(gl, handSrc, handTex, markLoaded, markLoaded);
    }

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

    const toAspectCoords = (clientX: number, clientY: number): [number, number] => {
      const rect = canvas.getBoundingClientRect();
      const aspect = rect.width / Math.max(rect.height, 1);
      const nx = (clientX - rect.left) / Math.max(rect.width, 1);
      const ny = 1 - (clientY - rect.top) / Math.max(rect.height, 1);
      return [(nx - 0.5) * aspect, ny - 0.5];
    };

    const pushTear = (x: number, y: number, radius: number, lifeMs: number) => {
      const now = performance.now();
      tears.push({ x, y, baseRadius: radius, bornAt: now, lifeMs });
      if (tears.length > MAX_TEARS) {
        tears.shift();
      }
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

      const dist = Math.hypot(px - lastSpawnX, py - lastSpawnY);
      if (dist >= 0.055) {
        const radius = 0.085 + Math.random() * 0.03;
        pushTear(px, py, radius, lifeDefault);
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

      pushTear(px, py, 0.17, mode === "hero" ? 4200 : 5400);
    };

    const handlePointerLeave = () => {
      targetMouseActive = 0;
      lastSpawnX = 999;
      lastSpawnY = 999;
    };

    const drawFrame = (now: number) => {
      if (destroyed) return;
      resize();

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
      gl.bindTexture(gl.TEXTURE_2D, handTex);
      gl.uniform1i(uHand, 2);

      // Compute opening factor
      let openVal = 0;
      if (reducedMotion) {
        openVal = 1.0;
      } else if (openStartMs !== null) {
        const elapsed = (now - openStartMs) / 1500;
        if (elapsed <= 0) {
          openVal = 0;
        } else if (elapsed >= 1) {
          openVal = 1;
        } else {
          // Quartic ease-out with slight overshoot
          const inv = 1 - elapsed;
          const easeOutQuart = 1 - inv * inv * inv * inv;
          const overshoot = Math.sin(elapsed * Math.PI) * 0.045 * inv;
          openVal = easeOutQuart + overshoot;
        }
      }

      // Smooth pointer tracking
      smoothMouseX += (mouseX - smoothMouseX) * 0.14;
      smoothMouseY += (mouseY - smoothMouseY) * 0.14;
      smoothMouseActive += (targetMouseActive - smoothMouseActive) * 0.12;

      // Update active tears
      tearUniformData.fill(0);
      for (let i = tears.length - 1; i >= 0; i--) {
        const t = tears[i];
        if (!t) continue;
        const age = (now - t.bornAt) / t.lifeMs;
        if (age >= 1) {
          tears.splice(i, 1);
          continue;
        }
      }
      for (let i = 0; i < tears.length && i < MAX_TEARS; i++) {
        const t = tears[i];
        if (!t) continue;
        const age = Math.max(0, Math.min(1, (now - t.bornAt) / t.lifeMs));
        const growIn = smoothstep(0, 0.07, age);
        const shrinkOut = 1 - smoothstep(0.18, 1.0, age);
        const weight = growIn * shrinkOut;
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
          if (allLoaded && openStartMs === null) {
            openStartMs = performance.now() + 350;
          }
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
      if (rafId !== 0) {
        window.cancelAnimationFrame(rafId);
      }
      gl.deleteTexture(topTex);
      gl.deleteTexture(botTex);
      gl.deleteTexture(handTex);
      gl.deleteBuffer(quad);
      gl.deleteProgram(program);
    };
  }, [mode, topSrc, bottomSrc, handSrc, split, tearLifeMs]);

  return (
    <canvas
      ref={canvasRef}
      aria-label={
        mode === "hero"
          ? "Interactive torn-paper sky revealing counterfactual vision"
          : "Interactive day-to-night torn-paper sky divider"
      }
      className={`block h-full w-full cursor-crosshair touch-none opacity-0 transition-opacity duration-500 ${className}`}
    />
  );
}
