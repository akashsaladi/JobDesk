// A new PDF arrives through liquid glass, as on saladi.dev: a drop of glass forms in the middle
// of the old pages, bends them at its rim like a lens, and grows until the new pages fill the
// view. Drawn with WebGL over the pages, from pictures of what is on screen. It only plays once
// and leaves nothing behind.

const VERTEX = "attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}";
const FRAGMENT = `precision highp float;
uniform sampler2D uOld, uNew; uniform vec2 uRes; uniform float uDpr, uShow, uFrost, uDay; uniform vec4 uGlass;
vec3 before(vec2 p){ return texture2D(uOld, clamp(p/uRes, 0.0, 1.0)).rgb; }
vec3 after(vec2 p){ return texture2D(uNew, clamp(p/uRes, 0.0, 1.0)).rgb; }
// Distance to the glass: negative inside, 0 on the rim.
float drop(vec2 q){
  float r = min(uGlass.z, uGlass.w);
  vec2 d = abs(q) - uGlass.zw + r;
  return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0) - r;
}
void main(){
  vec2 p = gl_FragCoord.xy / uDpr; p.y = uRes.y - p.y;
  vec2 q = p - uGlass.xy;
  float d = drop(q);
  if (d > 1.0) {
    float sh = exp(-max(drop(q - vec2(0.0, 9.0)), 0.0) / 16.0);      // the soft shadow it casts
    gl_FragColor = vec4(before(p) * (1.0 - 0.26*sh), 1.0); return;
  }
  vec2 n = normalize(vec2(drop(q + vec2(.5,0.)) - drop(q - vec2(.5,0.)), drop(q + vec2(0.,.5)) - drop(q - vec2(0.,.5))) + 1e-5);
  float bevel = clamp(min(uGlass.z, uGlass.w) * 0.8, 2.0, 46.0);
  float e = clamp(1.0 + d/bevel, 0.0, 1.0);                          // 0 on the flat, 1 at the rim
  float bend = e*e*e / max(sqrt(1.0 - e*e*0.94), 0.3);
  vec2 off = -n * bend * bevel * 1.15 - q * 0.05 * uFrost;           // the rim folds the page in, the middle magnifies
  vec3 col = vec3(0.0);
  for (int i = 0; i < 12; i++) {                                     // frost that clears, and a colour split at the rim
    float a = float(i) * 2.39996, r = sqrt(float(i) / 12.0) * (0.6 + 9.0*uFrost);
    vec2 j = vec2(cos(a), sin(a)) * r;
    vec2 pr = p + off*1.12 + j, pg = p + off + j, pb = p + off*0.88 + j;
    col.r += mix(before(pr).r, after(pr).r, uShow);
    col.g += mix(before(pg).g, after(pg).g, uShow);
    col.b += mix(before(pb).b, after(pb).b, uShow);
  }
  col /= 12.0;
  float light = dot(n, normalize(vec2(-0.55, -0.83)));
  float edge = smoothstep(-1.8, -0.4, d);
  vec3 shaded = col * (1.0 - 0.2*e*e*(0.55 - 0.45*light) - 0.16*edge*uDay);
  shaded += smoothstep(-3.0, -0.6, d) * (0.10 + 0.55*pow(max(light, 0.0), 2.0) + 0.3*pow(max(-light, 0.0), 3.0));
  gl_FragColor = vec4(mix(shaded, before(p), smoothstep(-0.5, 1.0, d)), 1.0);
}`;

/** A picture of the part of `pages` that `el` shows. */
export function snap(el: HTMLElement, pages: HTMLElement): HTMLCanvasElement {
  const dpr = Math.min(window.devicePixelRatio || 1, 2), out = document.createElement("canvas"), view = el.getBoundingClientRect();
  out.width = Math.max(1, Math.round(el.clientWidth * dpr)); out.height = Math.max(1, Math.round(el.clientHeight * dpr));
  const g = out.getContext("2d")!;
  let back = "rgba(0, 0, 0, 0)";
  for (let n: HTMLElement | null = el; n && /rgba\(.*, 0\)|transparent/.test(back); n = n.parentElement) back = getComputedStyle(n).backgroundColor;
  g.fillStyle = back; g.fillRect(0, 0, out.width, out.height);
  for (const page of pages.querySelectorAll<HTMLElement>(".pdfv-page")) {
    const r = page.getBoundingClientRect(), c = page.querySelector("canvas");
    if (c && r.bottom > view.top && r.top < view.bottom) g.drawImage(c, (r.left - view.left) * dpr, (r.top - view.top) * dpr, r.width * dpr, r.height * dpr);
  }
  return out;
}

/** Plays it over `box`. False when this computer can't draw it. */
export function glassReveal(el: HTMLElement, box: HTMLElement, before: HTMLCanvasElement, after: HTMLCanvasElement): boolean {
  const stage = document.createElement("canvas"), w = el.clientWidth, h = el.clientHeight;
  stage.width = before.width; stage.height = before.height;
  const gl = stage.getContext("webgl", { alpha: false, antialias: false, failIfMajorPerformanceCaveat: true });
  if (!gl) return false;
  const shader = (type: number, text: string) => { const s = gl.createShader(type)!; gl.shaderSource(s, text); gl.compileShader(s); return s; };
  const prog = gl.createProgram()!;
  gl.attachShader(prog, shader(gl.VERTEX_SHADER, VERTEX)); gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, FRAGMENT));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return false;
  gl.useProgram(prog);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const at = gl.getAttribLocation(prog, "p"); gl.enableVertexAttribArray(at); gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 0, 0);
  [before, after].forEach((picture, i) => {
    gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, picture);
  });
  const u = (n: string) => gl.getUniformLocation(prog, n);
  gl.uniform1i(u("uOld"), 0); gl.uniform1i(u("uNew"), 1); gl.uniform2f(u("uRes"), w, h); gl.uniform1f(u("uDpr"), stage.width / w);
  gl.uniform1f(u("uDay"), document.documentElement.dataset.theme === "dark" ? 0.4 : 1);
  const glass = u("uGlass"), show = u("uShow"), frost = u("uFrost");

  box.querySelectorAll(".pdfv-glass").forEach((x) => x.remove());
  stage.className = "pdfv-glass";
  Object.assign(stage.style, { left: `${el.scrollLeft}px`, top: `${el.scrollTop}px`, width: `${w}px`, height: `${h}px` });
  const POP = 340, GROW = 1050, start = performance.now(), far = Math.hypot(w, h) / 2;
  const smooth = (x: number) => { const t = Math.max(0, Math.min(1, x)); return t * t * (3 - 2 * t); };
  const draw = () => {
    const t = performance.now() - start;
    // The drop forms with a small spring, rests for a moment, then swells to the edges.
    const pop = t < POP ? 1 - Math.exp(-t / 70) * Math.cos(t / 48) : 1, k = smooth((t - POP * 0.7) / GROW), grow = k * k * (1.6 - 0.6 * k);
    const a = Math.min(w, h) * 0.17;
    gl.uniform4f(glass, w / 2, h / 2, Math.max(1, a * 1.35 * pop + grow * (far * 1.12 + 50)), Math.max(1, a * pop + grow * (far * 1.12 + 50)));
    gl.uniform1f(show, smooth((t - 120) / 420)); gl.uniform1f(frost, 1 - smooth((t - 260) / 760));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    return t < POP * 0.7 + GROW;
  };
  draw();
  box.append(stage);
  const end = () => { stage.remove(); gl.getExtension("WEBGL_lose_context")?.loseContext(); };
  const step = () => { if (stage.isConnected && draw()) requestAnimationFrame(step); else end(); };
  requestAnimationFrame(step);
  return true;
}
