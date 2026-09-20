"use client"

import React, { useEffect, useMemo, useRef } from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "@/lib/utils"

export type AgentVisualizerState =
  | "idle"
  | "connecting"
  | "listening"
  | "thinking"
  | "delegating"
  | "speaking"
  | "error"

const DEFAULT_COLOR = "#00e5ff"

function hexToRgb(hexColor: string): [number, number, number] {
  try {
    const rgbColor = hexColor.match(/^#([0-9a-fA-F]{2})([0-9a-fA-F]{2})([0-9a-fA-F]{2})$/)
    if (rgbColor) {
      const [, r, g, b] = rgbColor
      return [
        parseInt(r ?? "00", 16) / 255,
        parseInt(g ?? "00", 16) / 255,
        parseInt(b ?? "00", 16) / 255,
      ]
    }
  } catch {
    // Fallback to default cyan
  }
  return [0.0, 0.9, 1.0]
}

const VERTEX_SHADER_SOURCE = `
attribute vec2 aPosition;
void main(void) {
  gl_Position = vec4(aPosition, 0.0, 1.0);
}
`

const FRAGMENT_SHADER_SOURCE = `
precision highp float;

uniform vec2 iResolution;
uniform float iTime;
uniform float uSpeed;
uniform float uBlur;
uniform float uScale;
uniform float uShape;
uniform float uFrequency;
uniform float uAmplitude;
uniform float uBloom;
uniform float uMix;
uniform float uSpacing;
uniform float uColorShift;
uniform float uVariance;
uniform float uSmoothing;
uniform float uMode;
uniform vec3 uColor;

const float TAU = 6.283185;

// Noise for dithering
vec2 randFibo(vec2 p) {
  p = fract(p * vec2(443.897, 441.423));
  p += dot(p, p.yx + 19.19);
  return fract((p.xx + p.yx) * p.xy);
}

// Tonemap
vec3 Tonemap(vec3 x) {
  x *= 4.0;
  return x / (1.0 + x);
}

// Luma for alpha
float luma(vec3 color) {
  return dot(color, vec3(0.299, 0.587, 0.114));
}

// RGB to HSV
vec3 rgb2hsv(vec3 c) {
  vec4 K = vec4(0.0, -1.0 / 3.0, 2.0 / 3.0, -1.0);
  vec4 p = mix(vec4(c.bg, K.wz), vec4(c.gb, K.xy), step(c.b, c.g));
  vec4 q = mix(vec4(p.xyw, c.r), vec4(c.r, p.yzx), step(p.x, c.r));
  float d = q.x - min(q.w, q.y);
  float e = 1.0e-10;
  return vec3(abs(q.z + (q.w - q.y) / (6.0 * d + e)), d / (q.x + e), q.x);
}

// HSV to RGB
vec3 hsv2rgb(vec3 c) {
  vec4 K = vec4(1.0, 2.0 / 3.0, 1.0 / 3.0, 3.0);
  vec3 p = abs(fract(c.xxx + K.xyz) * 6.0 - K.www);
  return c.z * mix(K.xxx, clamp(p - K.xxx, 0.0, 1.0), c.y);
}

// SDF shapes
float sdCircle(vec2 st, float r) {
  return length(st) - r;
}

float sdLine(vec2 p, float r) {
  float halfLen = r * 2.0;
  vec2 a = vec2(-halfLen, 0.0);
  vec2 b = vec2(halfLen, 0.0);
  vec2 pa = p - a;
  vec2 ba = b - a;
  float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
  return length(pa - ba * h);
}

float getSdf(vec2 st) {
  if (uShape == 2.0) return sdLine(st, uScale);
  return sdCircle(st, uScale);
}

vec2 turb(vec2 pos, float t, float it) {
  mat2 rotation = mat2(0.6, -0.25, 0.25, 0.9);
  mat2 layerRotation = mat2(0.6, -0.8, 0.8, 0.6);

  float frequency = mix(2.0, 15.0, uFrequency);
  float amplitude = uAmplitude;
  float frequencyGrowth = 1.4;
  float animTime = t * 0.1 * uSpeed;

  const int LAYERS = 3;
  for (int i = 0; i < LAYERS; i++) {
    vec2 rotatedPos = pos * rotation;
    vec2 wave = sin(frequency * rotatedPos + float(i) * animTime + it);
    pos += (amplitude / frequency) * rotation[0] * wave;
    rotation *= layerRotation;
    amplitude *= mix(1.0, max(wave.x, wave.y), uVariance);
    frequency *= frequencyGrowth;
  }

  return pos;
}

const int ITERATIONS = 24;

void main(void) {
  vec2 uv = gl_FragCoord.xy / iResolution.xy;
  vec3 pp = vec3(0.0);
  vec3 bloom = vec3(0.0);
  float t = iTime * 0.5;
  vec2 pos = uv - 0.5;

  vec2 prevPos = turb(pos, t, 0.0 - 1.0 / float(ITERATIONS));
  float spacing = mix(1.0, TAU, uSpacing);

  for (int i = 1; i <= ITERATIONS; i++) {
    float iter = float(i) / float(ITERATIONS);
    vec2 st = turb(pos, t, iter * spacing);
    float d = abs(getSdf(st));
    float pd = distance(st, prevPos);
    prevPos = st;
    float dynamicBlur = exp2(pd * 2.0 * 1.442695) - 1.0;
    float ds = smoothstep(0.0, uBlur * 0.05 + max(dynamicBlur * uSmoothing, 0.001), d);

    vec3 col = uColor;
    if (uColorShift > 0.01) {
      vec3 hsv = rgb2hsv(col);
      hsv.x = fract(hsv.x + (1.0 - iter) * uColorShift * 0.3);
      col = hsv2rgb(hsv);
    }

    float invd = 1.0 / max(d + dynamicBlur, 0.001);
    pp += (ds - 1.0) * col;
    bloom += clamp(invd, 0.0, 250.0) * col;
  }

  pp *= 1.0 / float(ITERATIONS);

  vec3 finalCol;
  if (uMode < 0.5) {
    bloom = bloom / (bloom + 2e4);
    finalCol = (-pp + bloom * 3.0 * uBloom) * 1.2;
    finalCol += (randFibo(gl_FragCoord.xy).x - 0.5) / 255.0;
    finalCol = Tonemap(finalCol);
    float alpha = luma(finalCol) * uMix;
    gl_FragColor = vec4(finalCol * uMix, alpha);
  } else {
    finalCol = -pp;
    finalCol += (randFibo(gl_FragCoord.xy).x - 0.5) / 255.0;
    float brightness = length(finalCol);
    vec3 direction = brightness > 0.0 ? finalCol / brightness : finalCol;
    float factor = 2.0;
    float mappedBrightness = (brightness * factor) / (1.0 + brightness * factor);
    finalCol = direction * mappedBrightness;
    float gray = dot(finalCol, vec3(0.2, 0.5, 0.1));
    finalCol = mix(vec3(gray), finalCol, 3.0);
    finalCol = clamp(finalCol, 0.0, 1.0);
    float alpha = mappedBrightness * clamp(uMix, 1.0, 2.0);
    gl_FragColor = vec4(finalCol, alpha);
  }
}
`

export const agentAudioVisualizerAuraVariants = cva("relative aspect-square flex items-center justify-center", {
  variants: {
    size: {
      sm: "size-14",
      md: "size-28",
      lg: "size-48",
      xl: "size-64",
      fill: "size-full",
    },
  },
  defaultVariants: {
    size: "fill",
  },
})

export interface AgentAudioVisualizerAuraProps
  extends React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof agentAudioVisualizerAuraVariants> {
  state?: AgentVisualizerState
  color?: string
  colorShift?: number
  themeMode?: "dark" | "light"
  volume?: number
  scaleMultiplier?: number
}

export function AgentAudioVisualizerAura({
  state = "idle",
  color = DEFAULT_COLOR,
  colorShift = 0.08,
  themeMode = "dark",
  volume = 0,
  scaleMultiplier = 1.0,
  size,
  className,
  ...props
}: AgentAudioVisualizerAuraProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const isVisibleRef = useRef(true)

  const rgbColor = useMemo(() => hexToRgb(color), [color])

  // Stable refs to prevent tearing down WebGL context on prop changes
  const stateRef = useRef(state)
  stateRef.current = state

  const volumeRef = useRef(volume)
  volumeRef.current = volume

  const colorRef = useRef(rgbColor)
  colorRef.current = rgbColor

  const colorShiftRef = useRef(colorShift)
  colorShiftRef.current = colorShift

  const themeModeRef = useRef(themeMode)
  themeModeRef.current = themeMode

  const scaleMultiplierRef = useRef(scaleMultiplier)
  scaleMultiplierRef.current = scaleMultiplier

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return

    const gl = canvas.getContext("webgl", {
      alpha: true,
      antialias: false,
      depth: false,
      powerPreference: "low-power",
    })
    if (!gl) return

    // Compile Shaders
    const vs = gl.createShader(gl.VERTEX_SHADER)
    if (!vs) return
    gl.shaderSource(vs, VERTEX_SHADER_SOURCE)
    gl.compileShader(vs)
    if (!gl.getShaderParameter(vs, gl.COMPILE_STATUS)) {
      console.warn("Aura vertex shader error:", gl.getShaderInfoLog(vs))
      return
    }

    const fs = gl.createShader(gl.FRAGMENT_SHADER)
    if (!fs) return
    gl.shaderSource(fs, FRAGMENT_SHADER_SOURCE)
    gl.compileShader(fs)
    if (!gl.getShaderParameter(fs, gl.COMPILE_STATUS)) {
      console.warn("Aura fragment shader error:", gl.getShaderInfoLog(fs))
      return
    }

    const program = gl.createProgram()
    if (!program) return
    gl.attachShader(program, vs)
    gl.attachShader(program, fs)
    gl.linkProgram(program)

    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      console.warn("Aura shader link error:", gl.getProgramInfoLog(program))
      return
    }

    gl.useProgram(program)

    // Setup Quad Buffer
    const buffer = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
      gl.STATIC_DRAW,
    )

    const aPos = gl.getAttribLocation(program, "aPosition")
    gl.enableVertexAttribArray(aPos)
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0)

    // Uniform Locations
    const uResLoc = gl.getUniformLocation(program, "iResolution")
    const uTimeLoc = gl.getUniformLocation(program, "iTime")
    const uSpeedLoc = gl.getUniformLocation(program, "uSpeed")
    const uBlurLoc = gl.getUniformLocation(program, "uBlur")
    const uScaleLoc = gl.getUniformLocation(program, "uScale")
    const uShapeLoc = gl.getUniformLocation(program, "uShape")
    const uFreqLoc = gl.getUniformLocation(program, "uFrequency")
    const uAmpLoc = gl.getUniformLocation(program, "uAmplitude")
    const uBloomLoc = gl.getUniformLocation(program, "uBloom")
    const uMixLoc = gl.getUniformLocation(program, "uMix")
    const uSpacingLoc = gl.getUniformLocation(program, "uSpacing")
    const uColorShiftLoc = gl.getUniformLocation(program, "uColorShift")
    const uVarianceLoc = gl.getUniformLocation(program, "uVariance")
    const uSmoothLoc = gl.getUniformLocation(program, "uSmoothing")
    const uModeLoc = gl.getUniformLocation(program, "uMode")
    const uColorLoc = gl.getUniformLocation(program, "uColor")

    let animId = 0
    const startTime = performance.now()

    // Smooth parameters
    const current = {
      speed: 10,
      scale: 0.34,
      amplitude: 0.6,
      frequency: 0.35,
      brightness: 1.1,
      color: [...colorRef.current] as [number, number, number],
    }

    const handleContextLost = (e: Event) => {
      e.preventDefault()
    }
    canvas.addEventListener("webglcontextlost", handleContextLost, false)

    const resize = () => {
      if (!canvas) return
      const width = Math.floor(canvas.clientWidth || 240)
      const height = Math.floor(canvas.clientHeight || 240)
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = Math.max(1, width)
        canvas.height = Math.max(1, height)
        gl.viewport(0, 0, canvas.width, canvas.height)
      }
    }
    resize()

    const observer = new ResizeObserver(resize)
    observer.observe(canvas)

    const render = (now: number) => {
      if (!isVisibleRef.current) {
        animId = 0
        return
      }

      const elapsed = (now - startTime) / 1000

      // Dynamic targets based on latest state from refs
      const currentState = stateRef.current
      const currentVolume = volumeRef.current
      const mult = scaleMultiplierRef.current
      let targetSpeed = 10
      let targetScale = 0.34 * mult
      let targetAmplitude = 0.6
      let targetFrequency = 0.35
      let targetBrightness = 1.1
      let targetColor: [number, number, number] = colorRef.current

      switch (currentState) {
        case "idle":
          targetSpeed = 10
          targetScale = 0.34 * mult
          targetAmplitude = 0.6
          targetFrequency = 0.35
          targetBrightness = 1.1
          break
        case "connecting":
          targetSpeed = 24
          targetScale = 0.37 * mult
          targetAmplitude = 1.0
          targetFrequency = 0.8
          targetBrightness = 1.4
          break
        case "listening":
          targetSpeed = 20
          targetScale = (0.37 + Math.sin(elapsed * 4) * 0.02) * mult
          targetAmplitude = 0.95
          targetFrequency = 0.65
          targetBrightness = 1.6 + Math.sin(elapsed * 3) * 0.25
          break
        case "thinking":
          targetSpeed = 38
          targetScale = 0.37 * mult
          targetAmplitude = 1.4
          targetFrequency = 1.1
          targetBrightness = 1.8 + Math.sin(elapsed * 5) * 0.3
          break
        case "delegating":
          targetSpeed = 48
          targetScale = 0.39 * mult
          targetAmplitude = 1.6
          targetFrequency = 1.3
          targetBrightness = 2.1
          targetColor = [1.0, 0.72, 0.1] // Warm amber/gold during delegation
          break
        case "speaking":
          targetSpeed = 65
          targetScale = (0.38 + Math.sin(elapsed * 6) * 0.04 + currentVolume * 0.12) * mult
          targetAmplitude = 1.2 + currentVolume * 0.4
          targetFrequency = 1.0
          targetBrightness = 1.8 + Math.sin(elapsed * 4) * 0.3
          break
        case "error":
          targetSpeed = 6
          targetScale = 0.28 * mult
          targetAmplitude = 0.4
          targetFrequency = 0.2
          targetBrightness = 0.7
          targetColor = [0.95, 0.25, 0.25] // Alert red
          break
      }

      // Smooth interpolation (lerp)
      const factor = 0.08
      current.speed += (targetSpeed - current.speed) * factor
      current.scale += (targetScale - current.scale) * factor
      current.amplitude += (targetAmplitude - current.amplitude) * factor
      current.frequency += (targetFrequency - current.frequency) * factor
      current.brightness += (targetBrightness - current.brightness) * factor
      current.color[0] += (targetColor[0] - current.color[0]) * factor
      current.color[1] += (targetColor[1] - current.color[1]) * factor
      current.color[2] += (targetColor[2] - current.color[2]) * factor

      gl.useProgram(program)
      gl.uniform2f(uResLoc, canvas.width, canvas.height)
      gl.uniform1f(uTimeLoc, elapsed)
      gl.uniform1f(uSpeedLoc, current.speed)
      gl.uniform1f(uBlurLoc, 0.25)
      gl.uniform1f(uScaleLoc, current.scale)
      gl.uniform1f(uShapeLoc, 1.0) // Circle
      gl.uniform1f(uFreqLoc, current.frequency)
      gl.uniform1f(uAmpLoc, current.amplitude)
      gl.uniform1f(uBloomLoc, 0.0)
      gl.uniform1f(uMixLoc, current.brightness)
      gl.uniform1f(uSpacingLoc, 0.5)
      gl.uniform1f(uColorShiftLoc, colorShiftRef.current)
      gl.uniform1f(uVarianceLoc, 0.1)
      gl.uniform1f(uSmoothLoc, 1.0)
      gl.uniform1f(uModeLoc, themeModeRef.current === "light" ? 1.0 : 0.0)
      gl.uniform3fv(uColorLoc, current.color)

      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
      animId = requestAnimationFrame(render)
    }

    const intersectObs = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        const wasVisible = isVisibleRef.current
        isVisibleRef.current = entry.isIntersecting
        if (!wasVisible && entry.isIntersecting && !animId) {
          animId = requestAnimationFrame(render)
        }
      }
    })
    intersectObs.observe(canvas)

    animId = requestAnimationFrame(render)

    return () => {
      if (animId) cancelAnimationFrame(animId)
      observer.disconnect()
      intersectObs.disconnect()
      canvas.removeEventListener("webglcontextlost", handleContextLost)
      gl.deleteBuffer(buffer)
      gl.deleteProgram(program)
      gl.deleteShader(vs)
      gl.deleteShader(fs)
    }
  }, []) // Empty deps: single initialization on mount, continuous loop via refs

  return (
    <div className={cn(agentAudioVisualizerAuraVariants({ size }), className)} {...props}>
      <canvas ref={canvasRef} className="size-full rounded-full" />
    </div>
  )
}

