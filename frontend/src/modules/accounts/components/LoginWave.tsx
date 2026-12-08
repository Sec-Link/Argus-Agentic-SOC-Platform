'use client';

import React, { useEffect, useRef } from 'react';

// A field of dots across the whole screen. One straight wave travels across it from the top-left to the bottom-right corner and
// lifts the dots it passes: crest = bigger and brighter, with a small trough and ripple behind it.
// To avoid a mechanical feel the dots are not perfectly regular (small jitter, arrival offset, idle drift and
// twinkle, gentle speed surge), but the wavefront as a whole stays straight and all dots share one size.
// All time-varying terms use whole multiples of the cycle, so the loop restarts without a visible seam.
const CYCLE_MS = 14000;
const WAVES = 1; // one wave on screen at a time; the next enters at the top-left as this one leaves at the bottom-right
const ROWS = 84;
const EXTRA_ROWS = 10; // dot rows kept above and below the screen, so lifted dots never leave a bare strip at the edges
const BUCKETS = 6;
const TAU = Math.PI * 2;

const profile = (u: number) => (u > 3 || u < -3 ? 0 : Math.exp(-(u * u) / 1.4) * Math.cos(2.1 * u));

type Dots = {
  n: number;
  x: Float32Array; y: Float32Array; t: Float32Array;
  ph: Float32Array; sz: Float32Array; off: Float32Array; amp: Float32Array; k: Uint8Array;
};

const LoginWave: React.FC = () => {
  const ref = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    if (typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    let W = 0;
    let H = 0;
    let raf = 0;
    let dots: Dots | null = null;

    const build = () => {
      const gap = H / ROWS;
      const cols = Math.ceil(W / gap) + 2;
      const total = ROWS + 2 * EXTRA_ROWS;
      const n = total * cols;
      const d: Dots = {
        n,
        x: new Float32Array(n), y: new Float32Array(n), t: new Float32Array(n),
        ph: new Float32Array(n), sz: new Float32Array(n), off: new Float32Array(n), amp: new Float32Array(n),
        k: new Uint8Array(n),
      };
      let i = 0;
      for (let r = -EXTRA_ROWS; r < ROWS + EXTRA_ROWS; r += 1) {
        for (let c = 0; c < cols; c += 1) {
          d.x[i] = c * gap + (r % 2) * gap * 0.5 + (Math.random() - 0.5) * gap * 0.35;
          d.y[i] = (r + 0.5) * gap + (Math.random() - 0.5) * gap * 0.35;
          d.t[i] = Math.min(Math.max((r + 0.5) / ROWS, 0), 1);
          d.ph[i] = Math.random() * TAU;
          d.sz[i] = 1;
          d.off[i] = (Math.random() - 0.5) * 0.12; // this dot catches the wave a touch early or late
          d.amp[i] = 0.92 + Math.random() * 0.16;
          d.k[i] = 1 + Math.floor(Math.random() * 3);
          i += 1;
        }
      }
      dots = d;
    };

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      W = canvas.clientWidth;
      H = canvas.clientHeight;
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      build();
    };

    const draw = (now: number) => {
      raf = requestAnimationFrame(draw);
      ctx.clearRect(0, 0, W, H);
      const d = dots;
      if (!W || !H || !d) return;

      const cyc = (now % CYCLE_MS) / CYCLE_MS; // 0..1
      const tau = cyc * TAU;
      const waveW = Math.min(Math.max(W * 0.1, 110), 220) * (1 + 0.06 * Math.sin(2 * tau + 0.7));
      const lift = (H / 36) * 1.15 * (1 + 0.08 * Math.sin(3 * tau + 2.1));
      const DIAG = Math.SQRT1_2; // travel direction: top-left -> bottom-right, wavefront stays a straight line across it
      const span = (W + H) * DIAG; // length of the screen measured along that direction
      const margin = 2 * waveW; // start/end this far outside the screen, where the profile is ~0
      // Constant speed, no pause: wave k is a fixed fraction of the cycle behind wave 0 and wraps around seamlessly.
      const centers: number[] = [];
      for (let k = 0; k < WAVES; k += 1) {
        centers.push(-margin + ((cyc + k / WAVES) % 1) * (span + 2 * margin));
      }
      const paths: Path2D[] = Array.from({ length: BUCKETS }, () => new Path2D());
      const glow = new Path2D();

      for (let i = 0; i < d.n; i += 1) {
        const t = d.t[i];
        const near = 0.75 + 0.5 * t;
                const along = (d.x[i] + d.y[i]) * DIAG;
        let h = 0;
        for (let k = 0; k < WAVES; k += 1) h += profile((along - centers[k]) / waveW + d.off[i]);
        h *= d.amp[i];
        const crest = Math.max(h, 0);
        const sx = d.x[i] + lift * 0.3 * crest * DIAG + 0.9 * Math.sin(2 * tau + d.ph[i]);
        const sy = d.y[i] - h * lift * near + 0.9 * Math.cos(3 * tau + d.ph[i]);
        const twinkle = 0.035 * (0.5 + 0.5 * Math.sin(d.k[i] * tau + d.ph[i]));
        const a = 0.05 + twinkle + 0.94 * Math.pow(crest, 1.3);
        const bk = Math.min(BUCKETS - 1, Math.floor(a * BUCKETS * 1.05));
        const rad = (0.32 + 0.7 * crest) * near * d.sz[i]; // about as fine as the background stripes
        paths[bk].rect(sx - rad, sy - rad, rad * 2, rad * 2);
        if (crest > 0.55) {
          glow.rect(sx - rad * 2.6, sy - rad * 2.6, rad * 5.2, rad * 5.2);
        }
      }

      ctx.fillStyle = 'rgba(90, 190, 255, 0.05)';
      ctx.fill(glow);
      for (let i = 0; i < BUCKETS; i += 1) {
        const k = i / (BUCKETS - 1);
        ctx.fillStyle = `rgba(${Math.round(90 + 60 * k)}, ${Math.round(190 + 35 * k)}, 255, ${0.12 + 0.8 * k})`;
        ctx.fill(paths[i]);
      }
    };

    const start = () => { if (!raf) raf = requestAnimationFrame(draw); };
    const stop = () => { cancelAnimationFrame(raf); raf = 0; };
    const onVisibility = () => (document.hidden ? stop() : start());

    resize();
    start();
    window.addEventListener('resize', resize);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      stop();
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  return <canvas ref={ref} className="login-cyber-wave" aria-hidden="true" />;
};

export default LoginWave;
