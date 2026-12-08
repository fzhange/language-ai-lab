import { useEffect, useRef } from 'react'

const VERTEX_SHADER = `
attribute vec2 a_position;
void main() {
  gl_Position = vec4(a_position, 0.0, 1.0);
}
`

const FRAGMENT_SHADER = `
precision highp float;
uniform vec2 u_resolution;
uniform float u_time;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
    mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float fbm(vec2 p) {
  float value = 0.0;
  float amplitude = 0.5;
  for (int i = 0; i < 4; i++) {
    value += amplitude * noise(p);
    p = p * 2.0 + 1.7;
    amplitude *= 0.5;
  }
  return value;
}

void main() {
  vec2 uv = gl_FragCoord.xy / u_resolution.xy;
  float aspect = u_resolution.x / max(u_resolution.y, 1.0);
  vec2 p = vec2(uv.x * aspect, uv.y) * 1.8;
  float t = u_time * 0.06;

  float f1 = fbm(p + vec2(t, 0.0));
  float f2 = fbm(p + vec2(0.0, -t) + 5.0);
  float f3 = fbm(p + vec2(-t * 0.7, t * 0.5) + 10.0);

  vec3 blue = vec3(0.36, 0.53, 0.96);
  vec3 purple = vec3(0.64, 0.55, 0.97);
  vec3 cyan = vec3(0.45, 0.80, 0.94);

  float a1 = smoothstep(0.40, 0.92, f1) * 0.50;
  float a2 = smoothstep(0.40, 0.92, f2) * 0.40;
  float a3 = smoothstep(0.40, 0.92, f3) * 0.34;

  vec3 col = (blue * a1 + purple * a2 + cyan * a3) / max(a1 + a2 + a3, 0.0001);
  float alpha = max(a1, max(a2, a3));

  // Keep the content area clear so the heading stays crisp against a calm center.
  float d = distance(uv, vec2(0.5));
  alpha *= smoothstep(0.12, 0.58, d);

  gl_FragColor = vec4(col * alpha, alpha);
}
`

function createShader(gl: WebGLRenderingContext, type: number, source: string): WebGLShader | null {
  const shader = gl.createShader(type)
  if (!shader) return null
  gl.shaderSource(shader, source)
  gl.compileShader(shader)
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader)
    return null
  }
  return shader
}

export function WelcomeCanvas({ className }: { className?: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const gl = canvas.getContext('webgl', { antialias: true, alpha: true, premultipliedAlpha: true })
    if (!gl) return

    const vertex = createShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER)
    const fragment = createShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER)
    if (!vertex || !fragment) return

    const program = gl.createProgram()
    if (!program) return
    gl.attachShader(program, vertex)
    gl.attachShader(program, fragment)
    gl.linkProgram(program)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      gl.deleteProgram(program)
      gl.deleteShader(vertex)
      gl.deleteShader(fragment)
      return
    }
    gl.useProgram(program)

    const buffer = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
      gl.STATIC_DRAW,
    )
    const position = gl.getAttribLocation(program, 'a_position')
    gl.enableVertexAttribArray(position)
    gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0)

    const uResolution = gl.getUniformLocation(program, 'u_resolution')
    const uTime = gl.getUniformLocation(program, 'u_time')

    let frame = 0
    const start = performance.now()

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      const width = Math.max(1, Math.floor((canvas.clientWidth || 1) * dpr))
      const height = Math.max(1, Math.floor((canvas.clientHeight || 1) * dpr))
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width
        canvas.height = height
        gl.viewport(0, 0, width, height)
      }
    }

    const render = (now: number) => {
      resize()
      if (uResolution) gl.uniform2f(uResolution, canvas.width, canvas.height)
      if (uTime) gl.uniform1f(uTime, (now - start) / 1000)
      gl.drawArrays(gl.TRIANGLES, 0, 6)
      frame = requestAnimationFrame(render)
    }
    // 先同步画一帧：标签页在后台时 requestAnimationFrame 会被暂停，
    // 只依赖 rAF 的话首帧可能永远不出现。
    render(performance.now())
    const observer = new ResizeObserver(resize)
    observer.observe(canvas)

    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
      // 不要在这里调用 WEBGL_lose_context：StrictMode 会卸载后立即重挂同一个 canvas，
      // 上下文一旦被永久丢弃，重挂后拿不到可用的 GL 资源，画面就是纯白。
      gl.deleteBuffer(buffer)
      gl.deleteProgram(program)
      gl.deleteShader(vertex)
      gl.deleteShader(fragment)
    }
  }, [])

  return <canvas ref={canvasRef} aria-hidden="true" className={className} />
}
