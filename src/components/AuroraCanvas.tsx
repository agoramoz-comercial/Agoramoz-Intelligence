import { useEffect, useRef } from 'react'

const FRAG = `precision highp float;
uniform vec2 r; uniform float t; uniform vec2 m;
float h(float n){return fract(sin(n)*43758.5453);}
float n1(float x){float i=floor(x),f=fract(x);return mix(h(i),h(i+1.),smoothstep(0.,1.,f));}
void main(){
  vec2 uv=gl_FragCoord.xy/r; uv.y=1.-uv.y; vec2 p=uv+m*.015;
  float x=p.x+.05*sin(p.y*3.+t*.5)+.02*sin(p.y*9.-t*.8);
  float f=n1(x*58.+t*.25)*.6+n1(x*23.-t*.15)*.4;
  float pleat=pow(abs(sin(x*120.+f*6.)),3.);
  float bands=.55+.45*f+.18*pleat;
  float d=p.x*1.1+p.y*.55-.45+.08*sin(t*.3);
  vec3 green=vec3(.02,.42,.24), red=vec3(.5,.01,.01), orange=vec3(1.,.33,.02), yellow=vec3(1.,.78,.1);
  vec3 c=mix(green,red,smoothstep(-.35,.15,d));
  c=mix(c,orange,smoothstep(.0,.25,-(p.y-(.95-p.x*1.05)))*.75*smoothstep(.4,.9,p.x));
  c=mix(c,yellow,smoothstep(.75,1.25,p.x*.6+p.y*.9));
  c*=bands;
  float fall=smoothstep(.25,.9,p.y)*(1.-smoothstep(.3,.8,p.x))*.35; c*=1.-fall;
  float s1=p.y-(.95-p.x*1.05+.08*sin(t*.4)); c+=vec3(1.,.55,.15)*exp(-abs(s1)*90.)*.55;
  float s2=p.y-(1.32-p.x*.55+.05*sin(t*.33+1.)); c+=vec3(1.,.75,.25)*exp(-abs(s2)*70.)*.6;
  c+=vec3(1.,.45,.1)*smoothstep(.04,0.,s1)*.18*smoothstep(-.4,0.,s1);
  float sweep=exp(-pow((p.x+p.y*.4-fract(t*.06)*2.2+.3)*6.,2.)); c+=vec3(1.,.6,.3)*sweep*.12*bands;
  c*=1.-.35*pow(length(uv-.5)*1.2,2.);
  gl_FragColor=vec4(pow(c,vec3(.95)),1.);
}`

export default function AuroraCanvas({ className = '', dpr = 1.5 }: { className?: string; dpr?: number }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const cv = ref.current!
    const gl = cv.getContext('webgl', { antialias: false, premultipliedAlpha: false })
    if (!gl) { cv.classList.add('fallback'); return }
    const sh = (type: number, src: string) => { const s = gl.createShader(type)!; gl.shaderSource(s, src); gl.compileShader(s); return s }
    const pr = gl.createProgram()!
    gl.attachShader(pr, sh(gl.VERTEX_SHADER, 'attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}'))
    gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, FRAG))
    gl.linkProgram(pr); gl.useProgram(pr)
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
    const uR = gl.getUniformLocation(pr, 'r'), uT = gl.getUniformLocation(pr, 't'), uM = gl.getUniformLocation(pr, 'm')
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches
    const mouse = { x: 0, y: 0, tx: 0, ty: 0 }
    const onMove = (e: PointerEvent) => { mouse.tx = e.clientX / innerWidth - .5; mouse.ty = e.clientY / innerHeight - .5 }
    addEventListener('pointermove', onMove)
    const resize = () => {
      const d = Math.min(devicePixelRatio, dpr)
      cv.width = cv.clientWidth * d; cv.height = cv.clientHeight * d
      gl.viewport(0, 0, cv.width, cv.height)
    }
    const ro = new ResizeObserver(resize); ro.observe(cv); resize()
    let raf = 0; const t0 = performance.now()
    const frame = (now: number) => {
      mouse.x += (mouse.tx - mouse.x) * .05; mouse.y += (mouse.ty - mouse.y) * .05
      gl.uniform2f(uR, cv.width, cv.height)
      gl.uniform1f(uT, reduce ? 4 : (now - t0) / 1000)
      gl.uniform2f(uM, mouse.x, mouse.y)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
      if (!reduce) raf = requestAnimationFrame(frame)
    }
    raf = requestAnimationFrame(frame)
    const vis = () => { cancelAnimationFrame(raf); if (!document.hidden && !reduce) raf = requestAnimationFrame(frame) }
    document.addEventListener('visibilitychange', vis)
    return () => { cancelAnimationFrame(raf); ro.disconnect(); removeEventListener('pointermove', onMove); document.removeEventListener('visibilitychange', vis) }
  }, [dpr])
  return <canvas ref={ref} className={`aurora ${className}`} aria-hidden />
}
