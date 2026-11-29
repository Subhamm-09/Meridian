import React, { useEffect, useRef } from "react";

function lerpColor(a, b, t) {
  const clamped = Math.max(0, Math.min(1, t));
  const r = Math.round(a[0] + (b[0] - a[0]) * clamped);
  const g = Math.round(a[1] + (b[1] - a[1]) * clamped);
  const bl = Math.round(a[2] + (b[2] - a[2]) * clamped);
  return `rgb(${r}, ${g}, ${bl})`;
}

export function GenerativeRing() {
  const canvasRef = useRef(null);
  const wrapRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const reducedMotion =
      window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const GREY = [140, 127, 114]; // #8C7F72
    const VERMILION = [238, 91, 43]; // #EE5B2B
    const STROKES = 220;
    const REV_MS = 90000;

    let dpr = Math.min(2, window.devicePixelRatio || 1);
    let size = wrap.clientWidth || 260;
    let isVisible = true;
    let isTabVisible = !document.hidden;
    let raf = 0;
    let parallaxX = 0;
    let parallaxY = 0;
    let targetPX = 0;
    let targetPY = 0;

    function resize() {
      dpr = Math.min(2, window.devicePixelRatio || 1);
      size = wrap.clientWidth || 260;
      canvas.width = Math.round(size * dpr);
      canvas.height = Math.round(size * dpr);
      canvas.style.width = `${size}px`;
      canvas.style.height = `${size}px`;
    }
    resize();

    function drawFrame(nowMs) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, size, size);

      parallaxX += (targetPX - parallaxX) * 0.08;
      parallaxY += (targetPY - parallaxY) * 0.08;

      const cx = size / 2 + parallaxX;
      const cy = size / 2 + parallaxY;
      const rx = size * 0.36;
      const ry = size * 0.19;
      const baseRot = reducedMotion ? 0 : ((nowMs % REV_MS) / REV_MS) * Math.PI * 2;

      ctx.lineWidth = 0.7;

      for (let i = 0; i < STROKES; i++) {
        const u = i / STROKES;
        const angle = baseRot + u * Math.PI * 2;
        const twist = Math.sin(u * Math.PI * 3 + baseRot * 0.5) * 0.42;

        // Interpolate to vermilion across ~1/3 of the ring
        const arcPos = u;
        let t = 0;
        if (arcPos < 0.33) {
          t = Math.sin((arcPos / 0.33) * Math.PI);
        }

        ctx.strokeStyle = lerpColor(GREY, VERMILION, t);
        ctx.beginPath();
        ctx.ellipse(
          cx + Math.cos(angle) * (size * 0.045),
          cy + Math.sin(angle) * (size * 0.045),
          rx,
          ry,
          angle + twist,
          0,
          Math.PI * 2
        );
        ctx.stroke();
      }
    }

    function loop(now) {
      if (isVisible && isTabVisible) {
        drawFrame(now);
      }
      if (!reducedMotion && isVisible && isTabVisible) {
        raf = requestAnimationFrame(loop);
      } else {
        raf = 0;
      }
    }

    function startIfNeeded() {
      if (reducedMotion) {
        drawFrame(0);
        return;
      }
      if (!raf && isVisible && isTabVisible) {
        raf = requestAnimationFrame(loop);
      }
    }

    const observer = new IntersectionObserver(
      (entries) => {
        isVisible = entries[0]?.isIntersecting ?? true;
        if (isVisible) startIfNeeded();
      },
      { threshold: 0.05 }
    );
    observer.observe(wrap);

    const onVisibility = () => {
      isTabVisible = !document.hidden;
      if (isTabVisible) startIfNeeded();
    };
    document.addEventListener("visibilitychange", onVisibility);

    const onMouseMove = (e) => {
      if (reducedMotion) return;
      const nx = (e.clientX / Math.max(1, window.innerWidth)) * 2 - 1;
      const ny = (e.clientY / Math.max(1, window.innerHeight)) * 2 - 1;
      targetPX = nx * 6;
      targetPY = ny * 6;
    };
    window.addEventListener("mousemove", onMouseMove, { passive: true });
    window.addEventListener("resize", resize);

    startIfNeeded();

    return () => {
      if (raf) cancelAnimationFrame(raf);
      observer.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("resize", resize);
    };
  }, []);

  return (
    <div ref={wrapRef} className="ring-wrap" aria-hidden="true">
      <canvas ref={canvasRef} />
    </div>
  );
}
