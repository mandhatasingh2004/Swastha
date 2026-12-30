const host = document.querySelector("#object"),
  title = document.querySelector("#letters");
const motion = document.querySelector("#motion"),
  intro = document.querySelector("#intro");
let paused = matchMedia("(prefers-reduced-motion: reduce)").matches;
const setMotion = () => {
  motion.textContent = paused ? "▷  Play motion" : "Ⅱ  Pause motion";
  motion.setAttribute("aria-label", motion.textContent);
  document.body.classList.toggle("paused", paused);
};
motion.onclick = () => {
  paused = !paused;
  setMotion();
  if (!paused) init();
};
setMotion();
let raf = 0,
  visible = false,
  draw;
function refresh() {
  if (visible && !document.hidden && !paused && draw && !raf)
    raf = requestAnimationFrame(loop);
}
function loop(now) {
  raf = 0;
  if (!visible || document.hidden || paused) return;
  draw(now);
  refresh();
}
let loading;
function init() {
  if (!loading) loading = load();
  refresh();
}
new IntersectionObserver(([entry]) => {
  visible = entry.isIntersecting;
  if (visible && !paused) init();
}).observe(intro);
document.addEventListener("visibilitychange", refresh);
async function load() {
  const T = await import("./three.module.js");
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(35, 1, 0.1, 60);
  camera.position.z = 6;
  const light = innerWidth < 760 || navigator.hardwareConcurrency <= 4;
  let renderer;
  try {
    renderer = new T.WebGLRenderer({
      antialias: !light,
      alpha: true,
      powerPreference: "low-power",
    });
  } catch {
    const sheet = new Image();
    sheet.onload = () => {
      const el = document.createElement("div");
      el.className = "sprite";
      el.style.backgroundImage = "url(motion.webp)";
      host.replaceChildren(el);
    };
    sheet.src = "motion.webp";
  }
  renderer?.setPixelRatio(Math.min(devicePixelRatio, light ? 1 : 1.3));
  const resize = () =>
    renderer?.setSize(
      Math.max(host.clientWidth, 1),
      Math.max(host.clientWidth, 1),
      false,
    );
  new ResizeObserver(resize).observe(host);
  resize();
  const pts = [
    [-0.39, 1.29],
    [0.39, 1.29],
    [0.39, 0.39],
    [1.29, 0.39],
    [1.29, -0.39],
    [0.39, -0.39],
    [0.39, -1.29],
    [-0.39, -1.29],
    [-0.39, -0.39],
    [-1.29, -0.39],
    [-1.29, 0.39],
    [-0.39, 0.39],
  ].map((p) => new T.Vector2(...p));
  const path = new T.Shape();
  pts.forEach((p, i) => {
    const a = p.clone().lerp(pts[(i + 11) % 12], 0.25),
      b = p.clone().lerp(pts[(i + 1) % 12], 0.25);
    if (!i) path.moveTo(a.x, a.y);
    else path.lineTo(a.x, a.y);
    path.quadraticCurveTo(p.x, p.y, b.x, b.y);
  });
  path.closePath();
  const geo = new T.ExtrudeGeometry(path, {
    depth: 0.39,
    bevelSegments: light ? 5 : 8,
    bevelSize: 0.139,
    bevelThickness: 0.19,
    curveSegments: light ? 6 : 9,
  });
  geo.center();
  const mat = new T.ShaderMaterial({
    vertexShader: `varying vec3 N; varying vec3 V;
void main(){vec4 p=modelViewMatrix*vec4(position,1.); V=p.xyz; N=normalMatrix*normalize(normal+position*.155);gl_Position=projectionMatrix*p;}`,
    fragmentShader: `varying vec3 N; varying vec3 V;
void main(){
vec3 n=normalize(N),r=reflect(normalize(V),n);
float a=r.y+.24*r.x+.13*sin(4.*r.x);
float f=pow(1.-abs(dot(n,normalize(V))),2.);
float b=smoothstep(-.44,.45,a);
vec3 c=mix(vec3(.10,.15,.025),vec3(.78,1.,.13),b);
c+=vec3(.65,.8,.38)*exp(-40.*pow(abs(a+.52),2.));
c+=vec3(.92,1.,.78)*exp(-170.*pow(abs(a-.53),2.));
c+=vec3(.7,.72,.6)*smoothstep(.82,.99,abs(r.x));
c+=vec3(.6,.76,.31)*f;
c+=.55*exp(-130.*pow(abs(a+.85),2.));
gl_FragColor=vec4(c,1.);}`,
  });
  const cross = new T.Mesh(geo, mat);
  scene.add(cross);
  let x = 0,
    y = 0,
    spin = 0,
    angle = 0,
    t = 0,
    last = 0,
    previous = -1;
  addEventListener("pointermove", (e) => {
    x = e.clientX / innerWidth - 0.5;
    y = e.clientY / innerHeight - 0.5;
  });
  host.addEventListener("click", () => (spin += Math.PI * 2));
  function frame(now) {
    if (now - last < 15) return;
    const dt = Math.min(60, now - last);
    last = now;
    if (!paused) t += dt * 0.001;
    const p = paused
      ? 0
      : Math.max(
          0,
          Math.min(1, scrollY / (intro.offsetHeight - innerHeight || 1)),
        );
    angle += (spin - angle) * 0.08;
    cross.rotation.set(
      0.29 + Math.sin(t) * 0.15 + (paused ? 0 : y * 0.55) + p * 2,
      -0.43 +
        Math.sin(t * 0.76) * 0.36 +
        (paused ? 0 : x * 0.85) +
        angle +
        p * 4,
      0.29 + 0.12 * Math.sin(t * 0.51) + p * 1.8,
    );
    cross.position.y = 0.09 * Math.sin(t * 1.4);
    if (previous !== p) {
      previous = p;
      title.style.transform =
        "translate3d(" + -p * 97 + "vw,0,0) skewY(" + -p * 8 + "deg)";
      host.style.transform =
        "translate3d(" + -p * 34 + "vw,0,0) scale(" + (1 + p * 2.55) + ")";
    }
    if (!renderer) {
      const el = host.querySelector(".sprite");
      if (el) {
        const index =
          (Math.round(t * 15 + angle * 10 + p * 54 + (paused ? 0 : x * 10)) +
            640) %
          64;
        el.style.backgroundPosition =
          ((index % 8) * 100) / 7 +
          "% " +
          (Math.floor(index / 8) * 100) / 7 +
          "%";
        el.style.transform = "rotate(" + (p * 280 + angle * 57.3) + "deg)";
      }
      return;
    }
    renderer.render(scene, camera);
    if (!renderer.domElement.isConnected)
      host.replaceChildren(renderer.domElement);
    if (paused) last = now + 160;
  }
  draw = frame;
  refresh();
}
