/**
 * Self-contained inline CSS for `MaintenanceOrrery` and `MaintenanceStarfield`.
 * Scoped under `.mo-root` with `mo-` prefixed classes/keyframes so static HTML
 * fallback pages run identically without loading the app stylesheet.
 */
export const MAINTENANCE_ORRERY_CSS = `
.mo-root .op-gear-rotor {
  transform-box: fill-box;
  transform-origin: center;
  will-change: transform;
}
.mo-root.mo-animated .op-gear-cw {
  animation: mo-gear-cw var(--gear-dur, 28s) linear infinite;
}
.mo-root.mo-animated .op-gear-ccw {
  animation: mo-gear-ccw var(--gear-dur, 17.5s) linear infinite;
}
.mo-root .op-lock-ring {
  opacity: 0;
}
.mo-root .mo-orbit,
.mo-root .mo-counter,
.mo-root .mo-depth,
.mo-root .mo-front-gate,
.mo-root .mo-ring-cw,
.mo-root .mo-arcs-ccw {
  transform-origin: 0 0;
}
.mo-root .mo-orbit {
  transform: rotate(var(--phase-deg, 0deg));
}
.mo-root .mo-counter {
  transform: rotate(calc(var(--phase-deg, 0deg) * -1));
}
.mo-root .mo-front-gate {
  opacity: var(--static-front, 1);
}
.mo-root .mo-depth {
  opacity: var(--static-opacity, 0.92);
  transform: scale(var(--static-scale, 1));
}
.mo-root.mo-animated .mo-orbit {
  animation: mo-spin var(--period, 60s) linear infinite;
  animation-delay: calc(var(--phase-frac, 0) * -1 * var(--period, 60s));
  will-change: transform;
}
.mo-root.mo-animated .mo-counter {
  animation: mo-spin-rev var(--period, 60s) linear infinite;
  animation-delay: calc(var(--phase-frac, 0) * -1 * var(--period, 60s));
  will-change: transform;
}
.mo-root.mo-animated .mo-depth {
  animation: mo-depth var(--period, 60s) linear infinite;
  animation-delay: calc(var(--phase-frac, 0) * -1 * var(--period, 60s));
  will-change: transform, opacity;
}
.mo-root.mo-animated .mo-front-gate {
  animation: mo-front-gate var(--period, 60s) linear infinite;
  animation-delay: calc(var(--phase-frac, 0) * -1 * var(--period, 60s));
  will-change: opacity;
}
.mo-root.mo-animated .mo-ring-cw {
  animation: mo-spin 180s linear infinite;
  will-change: transform;
}
.mo-root.mo-animated .mo-arcs-ccw {
  animation: mo-spin-rev 120s linear infinite;
  will-change: transform;
}
.mo-root .mo-star {
  opacity: var(--star-op, 0.3);
}
.mo-root.mo-animated .mo-star {
  animation: mo-twinkle var(--tw-dur, 5s) ease-in-out infinite;
  animation-delay: var(--tw-delay, 0s);
  will-change: opacity;
}
.mo-root .mo-const-line {
  stroke-dasharray: 1;
  stroke-dashoffset: 0;
  opacity: 0;
}
.mo-root .mo-const-star {
  opacity: 0;
}
.mo-root:not(.mo-animated) .mo-constellation-static .mo-const-line {
  opacity: 0.28;
}
.mo-root:not(.mo-animated) .mo-constellation-static .mo-const-star {
  opacity: 0.45;
}
.mo-root.mo-animated .mo-const-line {
  animation: mo-const-draw 54s ease-in-out infinite;
  animation-delay: var(--const-delay, 0s);
}
.mo-root.mo-animated .mo-const-star {
  animation: mo-const-star 54s ease-in-out infinite;
  animation-delay: var(--const-delay, 0s);
}

@keyframes mo-spin {
  from { transform: rotate(0deg); }
  to { transform: rotate(360deg); }
}
@keyframes mo-spin-rev {
  from { transform: rotate(0deg); }
  to { transform: rotate(-360deg); }
}
@keyframes mo-gear-cw {
  from { transform: rotate(var(--gear-phase, 0deg)); }
  to { transform: rotate(calc(var(--gear-phase, 0deg) + 360deg)); }
}
@keyframes mo-gear-ccw {
  from { transform: rotate(var(--gear-phase, 0deg)); }
  to { transform: rotate(calc(var(--gear-phase, 0deg) - 360deg)); }
}
@keyframes mo-depth {
  0% { transform: scale(0.95); opacity: 0.88; }
  25% { transform: scale(1.16); opacity: 1; }
  50% { transform: scale(0.95); opacity: 0.88; }
  75% { transform: scale(0.72); opacity: 0.46; }
  100% { transform: scale(0.95); opacity: 0.88; }
}
@keyframes mo-front-gate {
  0%, 49.8% { opacity: 1; }
  50%, 99.8% { opacity: 0; }
  100% { opacity: 1; }
}
@keyframes mo-twinkle {
  0%, 100% { opacity: var(--star-op, 0.3); }
  50% { opacity: calc(var(--star-op, 0.3) * 0.4); }
}
@keyframes mo-const-draw {
  0% { stroke-dashoffset: 1; opacity: 0; }
  1.2% { opacity: 0.46; }
  5.6% { stroke-dashoffset: 0; opacity: 0.46; }
  13% { stroke-dashoffset: 0; opacity: 0.46; }
  16.7% { stroke-dashoffset: 0; opacity: 0; }
  100% { stroke-dashoffset: 1; opacity: 0; }
}
@keyframes mo-const-star {
  0% { opacity: 0; }
  2.2% { opacity: 0.68; }
  13% { opacity: 0.68; }
  16.7% { opacity: 0; }
  100% { opacity: 0; }
}

@media (prefers-reduced-motion: reduce) {
  .mo-root.mo-animated .op-gear-cw,
  .mo-root.mo-animated .op-gear-ccw,
  .mo-root.mo-animated .mo-orbit,
  .mo-root.mo-animated .mo-counter,
  .mo-root.mo-animated .mo-depth,
  .mo-root.mo-animated .mo-front-gate,
  .mo-root.mo-animated .mo-ring-cw,
  .mo-root.mo-animated .mo-arcs-ccw,
  .mo-root.mo-animated .mo-star,
  .mo-root.mo-animated .mo-const-line,
  .mo-root.mo-animated .mo-const-star {
    animation: none !important;
  }
  .mo-root.mo-animated .mo-constellation-static .mo-const-line {
    stroke-dashoffset: 0;
    opacity: 0.28;
  }
  .mo-root.mo-animated .mo-constellation-static .mo-const-star {
    opacity: 0.45;
  }
}
`
