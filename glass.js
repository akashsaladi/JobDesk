// Draws the logo as liquid glass, with one drop that melts into it.
// Without WebGL 2 the plain white logo stays on the page.
function glass() {
  const hero = document.querySelector(".hero");
  const canvas = document.querySelector(".glass-mark");
  const flat = document.querySelector(".flat-mark");
  const gl = canvas.getContext("webgl2", { alpha: false, antialias: false, powerPreference: "low-power" });
  if (!gl) return;

  // How far each point is from the edge of the logo, in logo units (it is 300 by 238).
  const PAD = 70, S = 1.5, W = Math.round((300 + PAD * 2) * S), H = Math.round((238 + PAD * 2) * S);
  function distances() {
    const c = document.createElement("canvas");
    c.width = W; c.height = H;
    const x = c.getContext("2d", { willReadFrequently: true });
    x.setTransform(S, 0, 0, S, PAD * S, PAD * S);
    for (const p of flat.querySelectorAll("path")) x.fill(new Path2D(p.getAttribute("d")), p.getAttribute("fill-rule") || "nonzero");
    const px = x.getImageData(0, 0, W, H).data, n = W * H, FAR = 1e10;
    const out = new Float64Array(n), inn = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const a = px[i * 4 + 3] / 255;
      out[i] = a === 1 ? 0 : a === 0 ? FAR : Math.max(0, .5 - a) ** 2;
      inn[i] = a === 1 ? FAR : a === 0 ? 0 : Math.max(0, a - .5) ** 2;
    }
    const m = Math.max(W, H), f = new Float64Array(m), v = new Uint16Array(m), z = new Float64Array(m + 1);
    const line = (g, at, step, len) => {
      for (let q = 0; q < len; q++) f[q] = g[at + q * step];
      v[0] = 0; z[0] = -FAR; z[1] = FAR;
      for (let q = 1, k = 0, s; q < len; q++) {
        do { const r = v[k]; s = (f[q] - f[r] + q * q - r * r) / (q - r) / 2; } while (s <= z[k] && --k > -1);
        k++; v[k] = q; z[k] = s; z[k + 1] = FAR;
      }
      for (let q = 0, k = 0; q < len; q++) { while (z[k + 1] < q) k++; g[at + q * step] = f[v[k]] + (q - v[k]) ** 2; }
    };
    for (const g of [out, inn]) {
      for (let i = 0; i < W; i++) line(g, i, W, H);
      for (let j = 0; j < H; j++) line(g, j * W, 1, W);
    }
    const d = new Float32Array(n);
    for (let i = 0; i < n; i++) d[i] = (Math.sqrt(inn[i]) - Math.sqrt(out[i])) / S;
    // A softened copy gives the surface its smooth shape. The sharp one keeps the edge clean.
    let soft = d;
    for (let pass = 0; pass < 3; pass++) for (const [step, len, rows, next] of [[1, W, H, W], [W, H, W, 1]]) {
      const b = new Float32Array(n), R = 4;
      for (let r = 0; r < rows; r++) {
        const at = r * next;
        let sum = 0;
        for (let q = -R; q <= R; q++) sum += soft[at + Math.min(len - 1, Math.max(0, q)) * step];
        for (let q = 0; q < len; q++) {
          b[at + q * step] = sum / (2 * R + 1);
          sum += soft[at + Math.min(len - 1, q + R + 1) * step] - soft[at + Math.max(0, q - R) * step];
        }
      }
      soft = b;
    }
    const both = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) { both[i * 2] = d[i]; both[i * 2 + 1] = soft[i]; }
    return both;
  }

  const FRAG = `#version 300 es
  precision highp float;
  uniform sampler2D field; uniform vec2 size, mid; uniform float unit, time; uniform vec3 drop; uniform vec2 lean;
  out vec4 color;
  float melt(float a, float b, float k) { float h = max(k - abs(a - b), 0.) / k; return max(a, b) + h * h * k * .25; }
  vec2 dist(vec2 p) {
    vec2 q = clamp(p, vec2(-69.), vec2(369., 307.));
    vec2 d = texture(field, (q + 70.) / vec2(440., 378.)).rg - length(p - q);
    float b = drop.z - length(p - drop.xy);
    float m = melt(d.y, b, 34.);
    // Where the drop pulls on the logo, the soft shape makes the edge, so the neck stays smooth.
    return vec2(max(mix(d.x + m - d.y, m, smoothstep(0., 2.5, m - d.y)), b), m);
  }
  float high(vec2 p) {
    float t = clamp((melt(texture(field, (p + 70.) / vec2(440., 378.)).g, drop.z - length(p - drop.xy), 34.) + 1.5) / 19., 0., 1.);
    return 17. * sqrt(1. - (1. - t) * (1. - t));
  }
  float box(vec2 p, vec2 c, vec2 s, float soft) {
    vec2 q = abs(p - c) - s;
    return smoothstep(soft, -soft, max(q.x, q.y));
  }
  // A dark studio with a window above, a strip light at the side and a low light below.
  float room(vec3 r) {
    vec2 p = r.xy / (1. + abs(r.z)) + lean;
    float l = box(p, vec2(-.28, -.62), vec2(.34, .13), .05);
    l += .8 * box(p, vec2(.66, -.1), vec2(.045, .42), .03);
    l += .5 * box(p, vec2(.1, .7), vec2(.5, .06), .08);
    l += .16 * smoothstep(.3, -.9, p.y);
    return l;
  }
  void main() {
    vec2 px = vec2(gl_FragCoord.x, size.y - gl_FragCoord.y);
    vec2 p = (px - mid) / unit + vec2(150., 119.);
    float d = dist(p).x;
    float cover = clamp(d * unit + .5, 0., 1.);
    // Light the glass throws onto the dark behind it.
    float glow = .05 * exp(-max(-d, 0.) / 30.) * smoothstep(-90., 0., d);
    float c = glow;
    if (cover > 0.) {
      const float e = 1.;
      vec2 g = vec2(high(p + vec2(e, 0.)) - high(p - vec2(e, 0.)), high(p + vec2(0., e)) - high(p - vec2(0., e))) / (2. * e);
      vec3 n = normalize(vec3(-g, 1.));
      float rim = pow(1. - n.z, 2.2);
      vec3 mirror = reflect(vec3(0., 0., -1.), n);
      vec3 through = refract(vec3(0., 0., -1.), n, .68);
      // What shows through: the far wall of the glass, bent, and lit from the opposite side.
      vec2 back = p + through.xy * 34.;
      float wall = high(back) / 17.;
      float inside = .15 + .30 * (1. - wall) + .42 * smoothstep(.05, .75, dot(n.xy, normalize(vec2(.45, .9))));
      inside += .10 * sin((back.x + back.y) * .02 + time * .35);
      c = inside + room(mirror) * (.55 + .6 * rim) + rim * .30;
      c = mix(glow, 1. - exp(-c * 2.1), cover);
    }
    c += (fract(sin(dot(px, vec2(12.9898, 78.233))) * 43758.5453) - .5) / 255.;
    color = vec4(vec3(c), 1.);
  }`;
  const VERT = `#version 300 es
  void main() { vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(p * 2. - 1., 0., 1.); }`;

  const prog = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]]) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(prog, s);
  }
  gl.linkProgram(prog);
  // Preparing the glass can take a few seconds on a slow computer, so the plain logo shows until it is ready.
  const ready = gl.getExtension("KHR_parallel_shader_compile");
  const wait = () => {
    if (ready && !gl.getProgramParameter(prog, ready.COMPLETION_STATUS_KHR)) setTimeout(wait, 60);
    else if (gl.getProgramParameter(prog, gl.LINK_STATUS)) start();
  };
  wait();

  function start() {
    gl.useProgram(prog);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG16F, W, H, 0, gl.RG, gl.FLOAT, distances());
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    const u = Object.fromEntries(["size", "mid", "unit", "time", "drop", "lean"].map((n) => [n, gl.getUniformLocation(prog, n)]));

    const still = matchMedia("(prefers-reduced-motion: reduce)");
    let place, pointer = null, x = 330, y = 40, visible = true, frame = 0, last = 0;
    // Sharpness steps down on a slow computer. After the last step the logo stays still.
    const steps = [1.5, 1, .7];
    let step = 0, frames = 0, slow = 0, before = 0, frozen = false;

    function measure() {
      const h = hero.getBoundingClientRect(), f = flat.getBoundingClientRect();
      const dpr = Math.min(devicePixelRatio || 1, steps[step]);
      canvas.width = Math.round(h.width * dpr); canvas.height = Math.round(h.height * dpr);
      gl.viewport(0, 0, canvas.width, canvas.height);
      place = { x: f.left - h.left + f.width / 2, y: f.top - h.top + f.height / 2, unit: f.width / 300, dpr };
      draw(last);
    }
    function draw(ms) {
      const t = ms / 1000;
      // Left alone, the drop circles the logo and dips into it.
      let tx = 150 + 178 * Math.cos(t * .32 - .75), ty = 119 + 132 * Math.sin(t * .32 - .75);
      if (pointer) { tx = (pointer.x - place.x) / place.unit + 150; ty = (pointer.y - place.y) / place.unit + 119; }
      const k = still.matches ? 1 : 1 - Math.exp(-Math.min(ms - last, 60) / (pointer ? 130 : 600));
      x += (tx - x) * k; y += (ty - y) * k; last = ms;
      gl.uniform2f(u.size, canvas.width, canvas.height);
      gl.uniform2f(u.mid, place.x * place.dpr, place.y * place.dpr);
      gl.uniform1f(u.unit, place.unit * place.dpr);
      gl.uniform1f(u.time, t);
      gl.uniform3f(u.drop, x, y, 21);
      gl.uniform2f(u.lean, (x - 150) * .0005, (y - 119) * .0005);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    function loop(ms) {
      draw(ms);
      if (frames++ && ms - before > 34) slow++;
      before = ms;
      if (frames === 40) {
        if (slow > 24) {
          if (step < steps.length - 1) { step++; measure(); } else frozen = true;
        }
        frames = slow = 0;
      }
      if (!frozen) frame = requestAnimationFrame(loop);
    }
    function run() {
      cancelAnimationFrame(frame); frames = slow = 0;
      if (!frozen && visible && !document.hidden && !still.matches) frame = requestAnimationFrame(loop);
    }

    document.documentElement.classList.add("glass");
    new ResizeObserver(measure).observe(hero);
    measure();
    new IntersectionObserver(([e]) => { visible = e.isIntersecting; run(); }).observe(hero);
    document.addEventListener("visibilitychange", run);
    still.addEventListener("change", run);
    hero.addEventListener("pointermove", (e) => {
      if (e.pointerType === "touch" || still.matches) return;
      const h = hero.getBoundingClientRect();
      // Over the words the drop goes back to circling, so it never sits behind text.
      pointer = e.target.closest(".words") ? null : { x: e.clientX - h.left, y: e.clientY - h.top };
    });
    hero.addEventListener("pointerleave", () => { pointer = null; });
    canvas.addEventListener("webglcontextlost", () => { cancelAnimationFrame(frame); document.documentElement.classList.remove("glass"); });
  }
}

// The page comes first. The glass starts once everything else is showing.
const soon = window.requestIdleCallback || ((f) => setTimeout(f, 200));
if (document.readyState === "complete") soon(glass);
else addEventListener("load", () => soon(glass));
