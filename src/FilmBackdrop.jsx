import React, { useEffect, useRef, useState } from "react";
import { Pause, Play } from "lucide-react";

import { makeFilmMesh } from "./filmMesh";
const WIDTH = 360;
const FRAME = 194;
const clips = 4;
const stillUrl = "/art/reel-still.webp";
const videoUrl = "/art/reel.mp4";

// A contact print with a transparent perforation track on each side.
function makeStock() {
  const stock = document.createElement("canvas");
  stock.width = WIDTH;
  stock.height = FRAME * clips;
  const ctx = stock.getContext("2d");
  const gradient = ctx.createLinearGradient(0, 0, WIDTH, 0);
  [
    [0, "#bb6b30"],
    [0.018, "#55290f"],
    [0.085, "#653519"],
    [0.12, "#2c211b"],
    [0.83, "#332014"],
    [0.95, "#80502b"],
    [0.992, "#cc8949"],
    [1, "#694225"],
  ].forEach(([pos, color]) => gradient.addColorStop(pos, color));
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, WIDTH, stock.height);
  for (let i = 0; i < clips; i++) {
    const top = i * FRAME;
    ctx.fillStyle = "#342118";
    ctx.fillRect(35, top + 6, 290, FRAME - 12);
    ctx.fillStyle = "#e5a468";
    ctx.font = "9px monospace";
    ctx.save();
    ctx.translate(31, top + 24);
    ctx.rotate(Math.PI / 2);
    ctx.fillText(String(i + 17) + " A", 0, 0);
    ctx.restore();
    for (let j = 0; j < 4; j++)
      for (const x of [8, WIDTH - 24]) {
        ctx.beginPath();
        ctx.roundRect(x, top + j * (FRAME / 4) + 12, 16, 21, 3);
        ctx.save();
        ctx.strokeStyle = "#e0ac7090";
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.globalCompositeOperation = "destination-out";
        ctx.fill();
        ctx.restore();
      }
  }
  return stock;
}

function paintFrames(texture, stock, source) {
  const c = texture.getContext("2d");
  c.clearRect(0, 0, WIDTH, texture.height);
  c.drawImage(stock, 0, 0);
  const w = (source.videoWidth || source.naturalWidth) / 2;
  const h = (source.videoHeight || source.naturalHeight) / 2;
  for (let i = 0; i < clips; i++) {
    const top = i * FRAME + 7;
    c.drawImage(
      source,
      (i % 2) * w,
      Math.floor(i / 2) * h,
      w,
      h,
      36,
      top,
      WIDTH - 72,
      FRAME - 14,
    );
    c.fillStyle = "rgba(153,81,22,.18)";
    c.fillRect(36, top, WIDTH - 72, FRAME - 14);
  }
}

// Sample a curved strip in screen space. Each cross-section maps to one slice of the moving film.
function buildStrip(width, height) {
  const narrow = width < 720;
  const points = narrow
    ? [
        [1.16, -0.14],
        [1.1, 0.18],
        [0.9, 0.46],
        [0.75, 0.49],
        [0.38, 0.57],
        [-0.12, 0.49],
        [-0.12, 0.74],
        [-0.12, 0.88],
        [0.04, 1.04],
        [0.19, 1.1],
      ]
    : [
        [1.05, -0.18],
        [0.87, -0.02],
        [0.9, 0.3],
        [0.7, 0.53],
        [0.49, 0.77],
        [0.12, 0.46],
        [0.045, 0.8],
        [-0.015, 0.98],
        [0.035, 1.12],
        [0.13, 1.18],
      ];
  const p = points.map(([x, y]) => [x * width, y * height]);
  const path = [];
  const count = Math.ceil(Math.max(width, height) / 9);
  let distance = 0;
  function at(t, a, b, c, d) {
    const s = 1 - t;
    return (
      s * s * s * a + 3 * s * s * t * b + 3 * s * t * t * c + t * t * t * d
    );
  }
  for (let block = 0; block < 3; block++) {
    for (let i = 0; i <= count; i++) {
      if (block && !i) continue;
      const t = i / count,
        k = block * 3;
      const x = at(t, p[k][0], p[k + 1][0], p[k + 2][0], p[k + 3][0]),
        y = at(t, p[k][1], p[k + 1][1], p[k + 2][1], p[k + 3][1]);
      const prev = path.at(-1);
      if (prev) distance += Math.hypot(x - prev.x, y - prev.y);
      path.push({ x, y, distance });
    }
  }
  let sourceY = 0;
  return path.slice(1).map((b, i) => {
    const a = path[i],
      dy = b.y - a.y,
      dx = b.x - a.x,
      len = b.distance - a.distance;
    const bend = Math.sin((a.distance / distance) * Math.PI * 2 + 0.4);
    const filmWidth =
      (narrow
        ? Math.max(56, width * 0.115)
        : Math.min(234, Math.max(112, width * 0.133))) *
      (0.93 + 0.14 * bend);
    const slice = {
      x: a.x,
      y: a.y,
      nx: dy / len,
      ny: -dx / len,
      tx: dx / len,
      ty: dy / len,
      width: filmWidth,
      len,
      start: sourceY,
      height: (len * WIDTH) / filmWidth,
    };
    sourceY += slice.height;
    return slice;
  });
}
export function FilmBackdrop() {
  const canvas = useRef(null);
  const [moving, setMoving] = useState(
    () =>
      !matchMedia("(prefers-reduced-motion: reduce)").matches &&
      !navigator.connection?.saveData,
  );
  const motion = useRef(moving);
  const playback = useRef(null);
  const [reduced, setReduced] = useState(
    () => matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  useEffect(() => {
    const preference = matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => {
      setReduced(preference.matches);
      setMoving(!preference.matches && !navigator.connection?.saveData);
    };
    preference.addEventListener("change", update);
    return () => preference.removeEventListener("change", update);
  }, []);
  useEffect(() => {
    const surface = canvas.current;
    const mesh = makeFilmMesh(surface, FRAME * clips);
    const ctx = mesh ? null : surface.getContext("2d");
    if (!mesh && !ctx) return;
    const texture = document.createElement("canvas");
    texture.width = WIDTH;
    texture.height = FRAME * clips;
    const stock = makeStock(),
      still = new Image();
    const player = document.createElement("video");
    player.muted = true;
    player.defaultMuted = true;
    player.playsInline = true;
    player.loop = true;
    player.preload = "none";
    let active = true,
      raf = 0,
      previous = -Infinity,
      width = 0,
      height = 0,
      scale = 1,
      strip = [];
    let offset = 0;
    let lastTick = null;
    function draw(now) {
      if (!active || document.hidden) return;
      const source =
        player.readyState >= 2
          ? player
          : still.complete && still.naturalWidth
            ? still
            : null;
      if (!source) return;
      paintFrames(texture, stock, source);
      if (lastTick !== null && motion.current)
        offset += Math.min(120, Math.max(0, now - lastTick)) * 0.014;
      lastTick = now;
      if (mesh) {
        mesh.draw(texture, offset);
        return;
      }
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      ctx.clearRect(0, 0, width, height);
      for (const s of strip) {
        // Skip slices outside the visible canvas.
        if (s.y < -s.width || s.y > height + s.width) continue;
        ctx.setTransform(
          scale * s.nx,
          scale * s.ny,
          scale * s.tx,
          scale * s.ty,
          scale * s.x,
          scale * s.y,
        );
        const sy = (s.start + offset) % texture.height,
          first = Math.min(texture.height - sy, s.height);
        const dest = ((s.len + 0.65) * first) / s.height;
        ctx.drawImage(
          texture,
          0,
          sy,
          WIDTH,
          first,
          -s.width / 2,
          0,
          s.width,
          dest,
        );
        if (first < s.height)
          ctx.drawImage(
            texture,
            0,
            0,
            WIDTH,
            s.height - first,
            -s.width / 2,
            dest,
            s.width,
            s.len + 0.65 - dest,
          );
      }
    }
    function tick(now) {
      if (!active || !motion.current || document.hidden) return;
      if (now - previous >= 64) {
        draw(now);
        previous = now;
      }
      raf = requestAnimationFrame(tick);
    }
    function resize() {
      width = surface.clientWidth;
      height = surface.clientHeight;
      scale = Math.min(window.devicePixelRatio || 1, 1.4);
      surface.width = Math.round(width * scale);
      surface.height = Math.round(height * scale);
      strip = buildStrip(width, height);
      mesh?.resize(strip, width, height);
      draw(performance.now());
    }
    function visibility() {
      cancelAnimationFrame(raf);
      lastTick = null;
      if (!motion.current || document.hidden) {
        player.pause();
        return;
      }
      if (!player.hasAttribute("src")) player.src = videoUrl;
      player.play().catch(() => {});
      raf = requestAnimationFrame(tick);
    }
    still.onload = () => draw(performance.now());
    still.src = stillUrl;
    playback.current = visibility;
    visibility();
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(surface);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      active = false;
      playback.current = null;
      cancelAnimationFrame(raf);
      observer.disconnect();
      document.removeEventListener("visibilitychange", visibility);
      player.pause();
      player.removeAttribute("src");
      player.load();
      still.onload = null;
      mesh?.dispose();
    };
  }, []);
  useEffect(() => {
    motion.current = moving;
    playback.current?.();
  }, [moving]);
  return (
    <>
      <div className="film-environment" aria-hidden="true">
        <canvas ref={canvas} />
      </div>
      {!reduced && (
        <button
          type="button"
          className="reel-control"
          aria-label={
            moving ? "Pause background filmstrip" : "Play background filmstrip"
          }
          title={moving ? "Pause filmstrip" : "Play filmstrip"}
          onClick={() => setMoving(!moving)}
        >
          {moving ? <Pause size={12} /> : <Play size={12} />}
        </button>
      )}
    </>
  );
}
