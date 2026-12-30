const root = document.querySelector("#journey"),
  stage = root.firstElementChild;
const stories = [
  [
    "Explore",
    "Find care<br>near you.",
    "Compare hospitals, clinics and independent practices.",
    0,
    "#c3ff3c",
  ],
  [
    "Choose",
    "Meet your<br>doctor.",
    "Browse departments, specialties and consultation fees.",
    100,
    "#70f0db",
  ],
  [
    "Request",
    "Pick a<br>date.",
    "Your provider confirms the time. Follow your request in Appointments.",
    50,
    "#b8c5ff",
  ],
];
const layers = stories.map(([label, title, caption, pos, color]) => {
  const el = document.createElement("article");
  el.className = "gate";
  el.style.setProperty("--glow", color);
  el.innerHTML =
    '<div class="gatePhoto" style="background-position:' +
    pos +
    '% center"></div><div class="gateCopy"><span>' +
    label +
    "</span><h2>" +
    title +
    "</h2><p>" +
    caption +
    "</p></div>";
  stage.append(el);
  return el;
});
const ribs = Array.from({ length: 10 }, () => {
  const el = document.createElement("i");
  stage.prepend(el);
  return el;
});
stage.insertAdjacentHTML(
  "beforeend",
  '<nav class="passNav"><a class="primary" href="#find">Find care ↗</a><a href="#services">All services ↓</a></nav>',
);
const clamp = (x) => Math.min(1, Math.max(0, x));
let raf,
  shown = false,
  previous = -1;
function frame() {
  raf = 0;
  const { height, top, bottom } = root.getBoundingClientRect();
  if (
    !height ||
    bottom < 0 ||
    top > innerHeight ||
    document.body.classList.contains("paused")
  )
    return;
  const t = clamp(-top / (height - stage.clientHeight)) * 2.5 - 0.23;
  const current = Math.round(t);
  if (current !== previous) {
    previous = current;
    stage.style.setProperty("--tint", stories[current][4]);
  }
  ribs.forEach((el, i) => {
    const z = (t - i / 2.6 + 0.42) * 960;
    const hidden = z > 510 || z < -1400;
    el.style.visibility = hidden ? "hidden" : "visible";
    if (hidden) return;
    el.style.transform =
      "translate3d(-50%,-50%," +
      z +
      "px) rotate(" +
      Math.sin(i * 0.62 + t) * 8 +
      "deg)";
    el.style.opacity = clamp((z + 1400) / 1200) * clamp((510 - z) / 300) * 0.56;
  });
  layers.forEach((el, i) => {
    const d = t - i,
      z = d * 1260;
    if (d < -0.81 || d > 0.55) {
      el.style.visibility = "hidden";
      return;
    }
    el.style.transform =
      "translate3d(-50%,-50%," +
      z +
      "px) rotateY(" +
      d * (i === 1 ? 25 : -25) +
      "deg)";
    el.style.opacity = clamp((d + 0.81) * 2.6) * clamp((0.55 - d) * 5);
    el.style.visibility = d < -0.81 || d > 0.55 ? "hidden" : "visible";
    el.firstChild.style.transform =
      "translateZ(48px) translateY(" + d * -18 + "%)";
    el.lastChild.style.transform =
      "translateZ(90px) translateX(" + d * -19 + "%)";
  });
}
const update = () => {
  if (shown && !raf) raf = requestAnimationFrame(frame);
};
new IntersectionObserver(
  ([e]) => {
    shown = e.isIntersecting;
    update();
  },
  { rootMargin: "180px" },
).observe(root);
addEventListener("scroll", update, { passive: true });
addEventListener("resize", update);
new ResizeObserver(update).observe(root);
new MutationObserver(update).observe(document.body, {
  attributes: true,
  attributeFilter: ["class"],
});
update();
