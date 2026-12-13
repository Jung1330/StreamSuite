import type { LiveTemplate, TemplateOptions } from "./types";

const VERT_SRC = `
attribute vec2 a_pos;
varying vec2 v_uv;
void main() {
  v_uv = a_pos * 0.5 + 0.5;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`;

const FRAG_SRC = `
precision mediump float;
varying vec2 v_uv;
uniform vec2 u_res;
uniform float u_time;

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

float fbm(vec2 p) {
  float v = 0.0;
  float amp = 0.5;
  mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
  for (int i = 0; i < 4; i++) {
    v += amp * noise(p);
    p = rot * p * 2.02;
    amp *= 0.5;
  }
  return v;
}

void main() {
  vec2 uv = v_uv;
  float aspect = u_res.x / max(u_res.y, 1.0);
  vec2 p = vec2((uv.x - 0.5) * aspect, uv.y);

  // Deep polar night sky gradient
  vec3 skyTop = vec3(0.020, 0.035, 0.085);
  vec3 skyMid = vec3(0.035, 0.068, 0.140);
  vec3 skyBot = vec3(0.025, 0.042, 0.095);
  vec3 col = mix(skyBot, skyMid, smoothstep(0.0, 0.45, uv.y));
  col = mix(col, skyTop, smoothstep(0.45, 1.0, uv.y));

  // Subtle twinkling night stars
  vec2 starCell = floor(vec2(uv.x * aspect, uv.y) * 90.0);
  vec2 starUv = fract(vec2(uv.x * aspect, uv.y) * 90.0) - 0.5;
  float rnd = hash(starCell);
  if (rnd > 0.968 && uv.y > 0.22) {
    float d = length(starUv);
    float twinkle = 0.65 + 0.35 * sin(u_time * (1.8 + fract(rnd * 37.0) * 3.0) + rnd * 62.0);
    float star = smoothstep(0.18, 0.0, d) * twinkle * smoothstep(0.22, 0.55, uv.y);
    col += vec3(0.78, 0.89, 1.0) * star * 0.72;
  }

  // Flowing multi-curtain aurora bands
  float t = u_time * 0.22;
  vec3 aurora = vec3(0.0);

  for (int i = 0; i < 3; i++) {
    float fi = float(i);
    float shift = fi * 1.45;
    float wave = sin(p.x * (1.35 + fi * 0.32) + t * (1.1 - fi * 0.18) + shift) * 0.14
               + cos(p.x * 2.4 - t * 0.75 + shift) * 0.06;
    float baseY = 0.44 + fi * 0.10 + wave;
    float n = fbm(vec2(p.x * 1.8 + t * (0.45 + fi * 0.12), uv.y * 2.2 - t * 0.28 + shift));
    float curtain = exp(-pow((uv.y - baseY - (n - 0.5) * 0.22) * 5.2, 2.0));
    // Vertical shimmer rays
    float rays = 0.55 + 0.45 * sin(p.x * (14.0 + fi * 5.0) + n * 7.0 + t * 1.6);
    float verticalFade = smoothstep(0.14, 0.55, uv.y) * smoothstep(0.98, 0.50, uv.y);
    float intensity = curtain * rays * verticalFade * (0.68 - fi * 0.11);

    vec3 cEmerald = vec3(0.10, 0.90, 0.72);
    vec3 cCyan = vec3(0.18, 0.72, 0.98);
    vec3 cViolet = vec3(0.46, 0.32, 0.95);
    vec3 bandCol = mix(cEmerald, cCyan, smoothstep(-0.6, 0.6, sin(p.x + t + fi)));
    bandCol = mix(bandCol, cViolet, smoothstep(0.48, 0.86, uv.y + n * 0.18));

    aurora += bandCol * intensity;
  }

  col += aurora;

  // Soft misty horizon reflection
  float horizon = exp(-pow((uv.y - 0.10) * 6.0, 2.0));
  col += vec3(0.07, 0.22, 0.34) * horizon * 0.55;

  // Gentle vignette
  float vig = 1.0 - dot((uv - 0.5) * vec2(0.8, 0.95), (uv - 0.5) * vec2(0.8, 0.95));
  col *= clamp(vig, 0.65, 1.0);

  gl_FragColor = vec4(col, 1.0);
}
`;

function compileShader(gl: WebGLRenderingContext, type: number, src: string): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, src);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

export function createAuroraTemplate(
  canvas: HTMLCanvasElement,
  initialOpts: TemplateOptions,
): LiveTemplate {
  let speed = initialOpts.speed;
  let paused = false;
  let rafId: number | null = null;
  let elapsed = 4.2;
  let lastTs = 0;

  const gl = canvas.getContext("webgl", {
    alpha: false,
    antialias: false,
    depth: false,
    stencil: false,
    powerPreference: "low-power",
    preserveDrawingBuffer: true,
  });

  let program: WebGLProgram | null = null;
  let uRes: WebGLUniformLocation | null = null;
  let uTime: WebGLUniformLocation | null = null;

  if (gl) {
    const vs = compileShader(gl, gl.VERTEX_SHADER, VERT_SRC);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAG_SRC);
    if (vs && fs) {
      program = gl.createProgram();
      if (program) {
        gl.attachShader(program, vs);
        gl.attachShader(program, fs);
        gl.linkProgram(program);
        if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
          gl.deleteProgram(program);
          program = null;
        }
      }
      gl.deleteShader(vs);
      gl.deleteShader(fs);
    }

    if (program) {
      gl.useProgram(program);
      const buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(
        gl.ARRAY_BUFFER,
        new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
        gl.STATIC_DRAW,
      );
      const aPos = gl.getAttribLocation(program, "a_pos");
      gl.enableVertexAttribArray(aPos);
      gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);
      uRes = gl.getUniformLocation(program, "u_res");
      uTime = gl.getUniformLocation(program, "u_time");
    }
  }

  const ctx2d = !program ? canvas.getContext("2d") : null;

  const resize = () => {
    const dpr = initialOpts.previewMode ? 1 : Math.min(window.devicePixelRatio || 1, 1.5);
    const w = Math.max(1, Math.floor((canvas.clientWidth || window.innerWidth) * dpr));
    const h = Math.max(1, Math.floor((canvas.clientHeight || window.innerHeight) * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
  };

  const drawFrame = () => {
    resize();
    if (gl && program) {
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.useProgram(program);
      gl.uniform2f(uRes, canvas.width, canvas.height);
      gl.uniform1f(uTime, elapsed);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
      return;
    }

    if (ctx2d) {
      const w = canvas.width;
      const h = canvas.height;
      const bg = ctx2d.createLinearGradient(0, 0, 0, h);
      bg.addColorStop(0, "#050916");
      bg.addColorStop(0.55, "#0a1428");
      bg.addColorStop(1, "#060b18");
      ctx2d.fillStyle = bg;
      ctx2d.fillRect(0, 0, w, h);

      ctx2d.save();
      ctx2d.globalCompositeOperation = "lighter";
      const colors = [
        ["rgba(45, 212, 191, 0.34)", "rgba(56, 189, 248, 0.0)"],
        ["rgba(56, 189, 248, 0.30)", "rgba(99, 102, 241, 0.0)"],
        ["rgba(129, 140, 248, 0.24)", "rgba(15, 23, 42, 0.0)"],
      ];
      for (let b = 0; b < 3; b++) {
        ctx2d.beginPath();
        const baseY = h * (0.38 + b * 0.11);
        ctx2d.moveTo(0, h);
        for (let x = 0; x <= w; x += Math.max(12, Math.floor(w / 48))) {
          const nx = x / w;
          const y =
            baseY +
            Math.sin(nx * 5.0 + elapsed * (0.45 + b * 0.12) + b * 1.7) * h * 0.09 +
            Math.cos(nx * 8.5 - elapsed * 0.35 + b) * h * 0.04;
          ctx2d.lineTo(x, y);
        }
        ctx2d.lineTo(w, h);
        ctx2d.closePath();
        const grad = ctx2d.createLinearGradient(0, baseY - h * 0.18, 0, baseY + h * 0.28);
        grad.addColorStop(0, colors[b][1]);
        grad.addColorStop(0.45, colors[b][0]);
        grad.addColorStop(1, colors[b][1]);
        ctx2d.fillStyle = grad;
        ctx2d.fill();
      }
      ctx2d.restore();
    }
  };

  const loop = (ts: number) => {
    if (paused) {
      rafId = null;
      return;
    }
    if (lastTs === 0) lastTs = ts;
    const dt = Math.min(0.05, Math.max(0, (ts - lastTs) / 1000));
    lastTs = ts;
    elapsed += dt * speed;
    drawFrame();
    rafId = requestAnimationFrame(loop);
  };

  const start = () => {
    if (rafId !== null || paused) return;
    lastTs = 0;
    rafId = requestAnimationFrame(loop);
  };

  const stop = () => {
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
  };

  const onResize = () => drawFrame();
  window.addEventListener("resize", onResize);

  drawFrame();
  if (!initialOpts.previewMode) {
    start();
  } else {
    paused = true;
  }

  return {
    setPaused(nextPaused: boolean) {
      paused = nextPaused;
      if (paused) {
        stop();
      } else {
        start();
      }
    },
    setOptions(opts: Partial<TemplateOptions>) {
      if (typeof opts.speed === "number") {
        speed = Math.max(0.5, Math.min(2.0, opts.speed));
      }
    },
    renderSingleFrame() {
      drawFrame();
    },
    destroy() {
      paused = true;
      stop();
      window.removeEventListener("resize", onResize);
      if (gl && program) {
        gl.deleteProgram(program);
      }
    },
  };
}
