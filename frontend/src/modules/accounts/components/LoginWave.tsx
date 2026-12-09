'use client';

import React, { useEffect, useRef } from 'react';

// A field of dots across the whole screen. One wave travels across it from the top-left to the bottom-right and lifts the dots
// it passes: crest = bigger and brighter, with a small trough and ripple behind it.
//
// The sign-in card is an obstacle the wave flows around, modelled as a field of ARRIVAL TIMES: each dot is lit when the crest
// reaches it, and the crest reaches a dot by the shortest way round the card.
//  - In the open the front is a straight line.
//  - It meets the card and is cut in two (nothing is drawn under the card); a thin boundary layer holds the crest back a little
//    next to the card's surface, which is the resistance.
//  - The two halves run along the card's edges. Behind the card they travel round the two silhouette corners (the corners furthest
//    to either side of the travel direction) and meet behind it; from there the front relaxes back to one straight wave.
// Nothing is pulled together, so there is no piling up and no empty gap: dots only shift a little along the flow.
//
// All time-varying terms use whole multiples of the cycle, so the loop restarts without a visible seam.
const CYCLE_MS = 17000; // one pass of the wave; constant speed
const WAVES = 1; // one wave on screen at a time
// Travel direction: from the top-left corner towards the bottom-right.
const DX = Math.SQRT1_2;
const DY = Math.SQRT1_2;
// The "Argus" wordmark above the form: dim (still readable) until the wave first passes, then it keeps its normal highlight colour,
// and every later pass makes it a touch brighter, up to a ceiling (1 = the normal highlight, WORDMARK_MAX = the brightest it gets).
const WORDMARK_DIM = [78, 140, 150];
const WORDMARK_BRIGHT = [168, 255, 240];
const WORDMARK_WHITE = [236, 255, 252];
const WORDMARK_STEP = 0.06;
const WORDMARK_MAX = 1.3;
// Smoothing of the "lit by the wave" response (per second): quick to light up, slow to settle back.
const LIGHT_ATTACK = 5.5;
const LIGHT_RELEASE = 1.1;
const ROWS = 84;
const EXTRA_ROWS = 10; // dot rows kept above and below the screen, so lifted dots never leave a bare strip at the edges
const BUCKETS = 6;
const TAU = Math.PI * 2;

const CARD_RADIUS = 14;
const LAYER = 70; // px: thickness of the boundary layer next to the card's surface (wide and soft: no visible rows)
const LAYER_LAG = 34; // px of wave travel by which the crest is held back right at the surface (a gentle resistance)
const WAKE = 120; // px behind the card over which that hold-back fades out
const RECOVER = 230; // px behind the card over which the two halves have re-formed into one straight front
const CROWD = 9; // px: how far dots close to the surface are drawn in towards it while the crest passes (they crowd along the edge)
const DRIFT = 18; // px: how far a crest dot is carried along the surface by the flow
const SPLIT = 20; // px: how far dots in front of the card are nudged towards its sides (zero on the centre line)
const PILE = 0.4; // extra crest height where the wave meets the card (reads as depth)
const EDGE_GLOW_RGB = '143, 235, 238'; // the logo icon's bright aqua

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
    if (typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      // No animation: show the wordmark in its final highlight colour.
      const w = document.querySelector('.argus-brand-wordmark-login-accent') as HTMLElement | null;
      if (w) { w.style.color = 'rgb(168, 255, 240)'; w.style.textShadow = '0 0 5px rgba(0, 255, 210, 0.28), 0 0 14px rgba(41, 216, 255, 0.16)'; }
      return;
    }

    let W = 0;
    let H = 0;
    let raf = 0;
    let dots: Dots | null = null;
    let wordLevel = 0; // smoothed "the crest is over it" response
    let wordShown = 0; // brightness of the resting colour as displayed (eases up to wordTarget, never down)
    let wordTarget = 0; // resting brightness it is heading for: 0 before the first pass, 1 after it, then creeping up to WORDMARK_MAX
    let wordArmed = false; // the crest is currently over the wordmark
    let logoLevel = 0;
    let lastNow = 0;
    const wordmark = document.querySelector('.argus-brand-wordmark-login-accent') as HTMLElement | null;
    const logo = document.querySelector('.login-brand-logo') as HTMLElement | null;
    const paintLogo = (level: number) => {
      if (!logo) return;
      // The logo's resting filter (see .login-brand-logo) with a cyan lift while the wave passes.
      logo.style.filter = `brightness(${(1.6 + 0.55 * level).toFixed(3)}) drop-shadow(0 6px 16px rgba(46, 118, 232, 0.28)) drop-shadow(0 0 ${(18 * level).toFixed(1)}px rgba(110, 255, 230, ${(0.6 * level).toFixed(3)}))`;
    };
    const paintWordmark = (level: number) => {
      if (!wordmark) return;
      // 0..1 goes from dim to the normal highlight; above 1 the colour drifts towards white and the glow grows.
      const base = Math.min(level, 1);
      const whiten = Math.min(Math.max(level - 1, 0), 0.5) * 1.2;
      const mix = (i: number) => {
        const c = WORDMARK_DIM[i] + (WORDMARK_BRIGHT[i] - WORDMARK_DIM[i]) * base;
        return Math.round(c + (WORDMARK_WHITE[i] - c) * whiten);
      };
      wordmark.style.color = `rgb(${mix(0)}, ${mix(1)}, ${mix(2)})`;
      wordmark.style.textShadow = `0 0 5px rgba(0, 255, 210, ${(0.28 * level).toFixed(3)}), 0 0 14px rgba(41, 216, 255, ${(0.16 * level).toFixed(3)})`;
    };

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
      const waveW = Math.min(Math.max(W * 0.145, 150), 300) * (1 + 0.06 * Math.sin(2 * tau + 0.7));
      const lift = (H / 36) * 0.85 * (1 + 0.08 * Math.sin(3 * tau + 2.1));
      const dx = DX;
      const dy = DY;
      const nx0 = -dy; // across the travel direction
      const ny0 = dx;
      const projections = [0, W * dx, H * dy, W * dx + H * dy];
      const lo = Math.min(...projections);
      const hi = Math.max(...projections);
      const margin = 2 * waveW; // start/end this far outside the screen, where the profile is ~0

      // Card rectangle in canvas coordinates (measured each frame: it can change height between login modes).
      const cardEl = document.querySelector('.login-cyber-card') as HTMLElement | null;
      const box = canvas.getBoundingClientRect();
      const cr = cardEl ? cardEl.getBoundingClientRect() : null;
      const cx = cr ? cr.left - box.left + cr.width / 2 : 0;
      const cy = cr ? cr.top - box.top + cr.height / 2 : 0;
      const bx = cr ? cr.width / 2 : 0;
      const by = cr ? cr.height / 2 : 0;
      const L = cx - bx;
      const R = cx + bx;
      const T = cy - by;
      const B = cy + by;

      // The wave crosses the whole screen at a constant speed, starting and ending off-screen.
      const span = hi - lo + 2 * margin;
      const centers: number[] = [];
      for (let k = 0; k < WAVES; k += 1) {
        centers.push(lo - margin + ((cyc + k / WAVES) % 1) * span);
      }

      // The card seen along and across the travel direction: its corners, the two silhouette corners, and how far it reaches.
      const corners = cr
        ? [[L, T], [R, T], [L, B], [R, B]].map(([x, y]) => ({ x, y, a: x * dx + y * dy, p: x * nx0 + y * ny0 }))
        : [];
      const silhouette = (sign: number) => {
        let best = corners[0];
        for (const c of corners) {
          if (sign * c.p > sign * best.p + 0.5 || (Math.abs(c.p - best.p) <= 0.5 && c.a > best.a)) best = c;
        }
        return best;
      };
      const sideLo = cr ? silhouette(-1) : null;
      const sideHi = cr ? silhouette(1) : null;
      const cardA = cx * dx + cy * dy; // card centre along the travel direction
      const cardP = cx * nx0 + cy * ny0; // ... and across it
      const cardBack = cr ? Math.max(...corners.map((c) => c.a)) : 0; // furthest the card reaches along the travel direction
      const cardHalfP = sideLo && sideHi ? (sideHi.p - sideLo.p) / 2 : 1;

      // Signed distance to the rounded card (negative inside).
      const cardDistance = (x: number, y: number) => {
        const qx = Math.abs(x - cx) - (bx - CARD_RADIUS);
        const qy = Math.abs(y - cy) - (by - CARD_RADIUS);
        return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - CARD_RADIUS;
      };
      // When the crest reaches (x, y): in the open that is the position along the travel direction; in the card's shadow the two
      // halves arrive round the silhouette corners (a pair of arcs meeting behind the card) and then relax back to a straight front.
      const arrival = (x: number, y: number) => {
        const a = x * dx + y * dy;
        if (!sideLo || !sideHi || a <= cardA) return a;
        const p = x * nx0 + y * ny0;
        if (p <= sideLo.p || p >= sideHi.p) return a;
        const around = Math.min(sideLo.a + Math.hypot(x - sideLo.x, y - sideLo.y), sideHi.a + Math.hypot(x - sideHi.x, y - sideHi.y));
        return a + (Math.max(around, a) - a) * Math.exp(-Math.max(a - cardBack, 0) / RECOVER);
      };

      const paths: Path2D[] = Array.from({ length: BUCKETS }, () => new Path2D());
      const glow = new Path2D();

      for (let i = 0; i < d.n; i += 1) {
        const t = d.t[i];
        const near = 0.75 + 0.5 * t;
        const x0 = d.x[i];
        const y0 = d.y[i];
        const a0 = x0 * dx + y0 * dy;
        let along = arrival(x0, y0);
        let layer = 0; // 1 right at the card's surface, fading with distance
        let driftX = 0;
        let driftY = 0;
        let driftNx = 0;
        let driftNy = 0;
        let pile = 1;

        if (cr) {
          const sd = cardDistance(x0, y0);
          if (sd < 6) continue; // under (or hugging) the card: nothing is drawn
          if (sd < LAYER * 4) {
            layer = Math.exp(-(sd - 6) / LAYER);
            // Boundary layer: the crest is held back next to the surface, less and less once past the card.
            const wake = a0 > cardBack ? Math.exp(-(a0 - cardBack) / WAKE) : 1;
            along -= LAYER_LAG * layer * wake;
            const front = a0 < cardA;
            if (front) {
              // In front of the card the flow splits: dots are nudged towards its two sides (zero on the centre line),
              // and the swell rises against it.
              const split = Math.tanh(((x0 * nx0 + y0 * ny0) - cardP) / (cardHalfP * 0.35 + 1)) * SPLIT * layer;
              driftX = nx0 * split;
              driftY = ny0 * split;
              pile = 1 + PILE * layer;
            }
            // Along the sides the water is carried forward, and the dots crowd gently in towards the surface.
            const carry = DRIFT * layer * (front ? 0.4 : 1);
            driftX += dx * carry;
            driftY += dy * carry;
            const nxs = Math.min(Math.max(x0, L), R);
            const nys = Math.min(Math.max(y0, T), B);
            const ox = x0 - nxs;
            const oy = y0 - nys;
            const ol = Math.hypot(ox, oy) || 1;
            driftNx = -ox / ol;
            driftNy = -oy / ol;
          }
        }

        let h = 0;
        for (let k = 0; k < WAVES; k += 1) h += profile((along - centers[k]) / waveW + d.off[i]);
        h *= d.amp[i] * pile;
        const crest = Math.max(h, 0);
        // Next to the card the water follows its surface instead of rising off it: the vertical lift fades out with the boundary
        // layer (otherwise the crest lifts dots away from the top edge and into the card at the bottom, leaving a gap).
        const surfaceLift = 1 - 0.9 * layer;
        let sx = x0 + lift * 0.3 * crest * dx + 0.9 * Math.sin(2 * tau + d.ph[i]) + driftX * crest + driftNx * CROWD * layer * crest;
        let sy = y0 - h * lift * surfaceLift * near + 0.9 * Math.cos(3 * tau + d.ph[i]) + driftY * crest + driftNy * CROWD * layer * crest;
        if (cr && layer > 0.02 && sx > L - 3 && sx < R + 3 && sy > T - 3 && sy < B + 3) {
          // A dot that would land on the card is laid against the nearest face instead (in a thin soft band), so it keeps flowing
          // along the edge rather than disappearing.
          const rest = 3 + (d.ph[i] % 1) * 6;
          const toL = sx - (L - 3);
          const toR = (R + 3) - sx;
          const toT = sy - (T - 3);
          const toB = (B + 3) - sy;
          const m = Math.min(toL, toR, toT, toB);
          if (m === toT) sy = T - rest;
          else if (m === toB) sy = B + rest;
          else if (m === toL) sx = L - rest;
          else sx = R + rest;
        }
        const twinkle = 0.035 * (0.5 + 0.5 * Math.sin(d.k[i] * tau + d.ph[i]));
        const a = 0.04 + twinkle + 0.8 * Math.min(Math.pow(crest, 1.3), 1.25);
        const bk = Math.min(BUCKETS - 1, Math.floor(a * BUCKETS * 1.05));
        const rad = (0.3 + 0.5 * crest) * near * d.sz[i]; // about as fine as the background stripes
        paths[bk].rect(sx - rad, sy - rad, rad * 2, rad * 2);
        if (crest > 0.7) {
          glow.rect(sx - rad * 2.6, sy - rad * 2.6, rad * 5.2, rad * 5.2);
        }
      }

      // The card's edge lights up where the crest passes along it: a thin bright line with a soft halo, in the logo's colour.
      // The light runs along the two sides and meets behind the card, like the wave itself.
      if (cr) {
        const r0 = CARD_RADIUS;
        const pts: Array<[number, number]> = [];
        const STEP = 5;
        const arc = (ox: number, oy: number, a0r: number) => {
          const n = Math.max(2, Math.round((Math.PI / 2) * r0 / STEP));
          for (let q = 0; q <= n; q += 1) {
            const ang = a0r + (q / n) * (Math.PI / 2);
            pts.push([ox + Math.cos(ang) * r0, oy + Math.sin(ang) * r0]);
          }
        };
        const line = (x0: number, y0: number, x1: number, y1: number) => {
          const n = Math.max(1, Math.round(Math.hypot(x1 - x0, y1 - y0) / STEP));
          for (let q = 0; q <= n; q += 1) pts.push([x0 + ((x1 - x0) * q) / n, y0 + ((y1 - y0) * q) / n]);
        };
        line(L + r0, T, R - r0, T); arc(R - r0, T + r0, -Math.PI / 2);
        line(R, T + r0, R, B - r0); arc(R - r0, B - r0, 0);
        line(R - r0, B, L + r0, B); arc(L + r0, B - r0, Math.PI / 2);
        line(L, B - r0, L, T + r0); arc(L + r0, T + r0, Math.PI);
        // One short stroke per step with its own smoothly varying brightness (no quantised levels, so no dashes): a wide soft halo
        // under a thin bright core. Butt caps, so neighbouring steps never double up at the joints.
        ctx.lineCap = 'butt';
        for (let q = 1; q < pts.length; q += 1) {
          const mx = (pts[q][0] + pts[q - 1][0]) / 2;
          const my = (pts[q][1] + pts[q - 1][1]) / 2;
          // Faces turned away from the wave are reached last, via the silhouette corners: look just behind the surface.
          const a = arrival(mx + dx * 1.5, my + dy * 1.5);
          let e = 0;
          for (let k = 0; k < WAVES; k += 1) e += profile((a - centers[k]) / (waveW * 1.1));
          e = Math.min(Math.max(e, 0), 1);
          if (e < 0.03) continue;
          const eased = e * e * (3 - 2 * e);
          ctx.beginPath();
          ctx.moveTo(pts[q - 1][0], pts[q - 1][1]);
          ctx.lineTo(pts[q][0], pts[q][1]);
          ctx.strokeStyle = `rgba(${EDGE_GLOW_RGB}, ${(0.16 * eased).toFixed(3)})`;
          ctx.lineWidth = 12;
          ctx.stroke();
          ctx.strokeStyle = `rgba(${EDGE_GLOW_RGB}, ${(0.6 * eased).toFixed(3)})`;
          ctx.lineWidth = 1.5;
          ctx.stroke();
        }
      }

      // Light the wordmark and the logo as the crest passes over them. The response is smoothed (fast attack, slow release),
      // so a crest that only grazes an element still lights it and the light never flickers.
      const dt = lastNow ? Math.min((now - lastNow) / 1000, 0.1) : 0;
      const respond = (el: HTMLElement | null, level: number) => {
        if (!el) return level;
        const r = el.getBoundingClientRect();
        const elAlong = (r.left - box.left + r.width / 2) * dx + (r.top - box.top + r.height / 2) * dy;
        let wc = 0;
        // Slightly wider than the wave's own profile, so the crest "touches" an element a little before and after it is on top of it.
        for (let k = 0; k < WAVES; k += 1) wc += profile((elAlong - centers[k]) / (waveW * 1.25));
        const target = Math.min(1, Math.max(wc, 0) ** 0.85);
        const rate = target > level ? LIGHT_ATTACK : LIGHT_RELEASE;
        return level + (target - level) * (1 - Math.exp(-rate * dt));
      };
      if (wordmark) {
        wordLevel = respond(wordmark, wordLevel);
        // A pass is counted the moment the crest arrives over the wordmark: the resting level it is heading for goes up straight away
        // (normal highlight the first time, a little more each later time, up to the ceiling) and is never lowered, so it cannot dip
        // while the crest is still over it.
        if (wordLevel > 0.5 && !wordArmed) {
          wordArmed = true;
          wordTarget = wordTarget === 0 ? 1 : Math.min(WORDMARK_MAX, wordTarget + WORDMARK_STEP);
        } else if (wordLevel < 0.15) {
          wordArmed = false;
        }
        if (wordTarget > wordShown) wordShown += (wordTarget - wordShown) * (1 - Math.exp(-LIGHT_ATTACK * dt));
        // While the crest is over it, flash a little above the resting level (once it has a resting level).
        const flash = wordTarget > 0 ? wordLevel * 0.2 : 0;
        paintWordmark(Math.max(wordShown, wordLevel) + flash);
      }
      if (logo) { logoLevel = respond(logo, logoLevel); paintLogo(logoLevel); }
      lastNow = now;

      ctx.fillStyle = 'rgba(143, 235, 238, 0.03)';
      ctx.fill(glow);
      for (let i = 0; i < BUCKETS; i += 1) {
        const k = i / (BUCKETS - 1);
        // Same cyan as the logo icon: dim teal -> the icon's bright aqua.
        ctx.fillStyle = `rgba(${Math.round(70 + 73 * k)}, ${Math.round(170 + 65 * k)}, ${Math.round(190 + 48 * k)}, ${0.06 + 0.5 * k})`;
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
      if (wordmark) { wordmark.style.color = ''; wordmark.style.textShadow = ''; }
      if (logo) logo.style.filter = '';
    };
  }, []);

  return <canvas ref={ref} className="login-cyber-wave" aria-hidden="true" />;
};

export default LoginWave;
