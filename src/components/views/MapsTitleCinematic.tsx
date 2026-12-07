import { useEffect, useRef, type RefObject } from 'react';

interface Particle {
  // Normalized [0..1] coordinates inside the 1000x185 MAPS SVG viewBox
  nx: number;
  ny: number;
  // Normalized coordinates relative to the rendered Earth video frame
  sxVideoU: number;
  syDepthFactor: number; // Depth behind Earth's curved limb (> 0 = behind Earth)
  cxVideoU: number;
  cyVideoV: number;
  size: number;
  delay: number;
  brightness: number;
  warmTint: boolean;
}

interface DistantStar {
  xNorm: number;
  yNorm: number;
  r: number;
  alpha: number;
}

interface MapsTitleCinematicProps {
  canvasRef: RefObject<HTMLCanvasElement | null>;
  videoRef: RefObject<HTMLVideoElement | null>;
}

const SVG_W = 1000;
const SVG_H = 185;

// Slower emergence, slower drift from behind Earth, and slower ensemble before 2s still hold
const TOTAL_PUSH_SEC = 5.6;
const PARTICLE_TRAVEL_SEC = 3.65;
const MAX_STAGGER_SEC = 1.85;
const LOGO_FADE_START_SEC = 3.7;
const LOGO_SOLID_SEC = 5.55;
const TOTAL_DURATION_SEC = 7.65;

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}

function easeSlowOrbital(t: number): number {
  const sine = 0.5 * (1 - Math.cos(Math.PI * t));
  const decel = 1 - Math.pow(1 - t, 2.2);
  return 0.45 * sine + 0.55 * decel;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function seededRand(seed: number) {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Curved Earth horizon height fraction (0..1) inside the 16:9 Earth video frame
function earthHorizonV(u: number): number {
  const d = (u - 0.5) * 2;
  return 0.435 + 0.28 * d * d;
}

export function MapsTitleCinematic({
  canvasRef,
  videoRef,
}: MapsTitleCinematicProps) {
  const pathRef = useRef<SVGPathElement | null>(null);
  const slotRef = useRef<HTMLDivElement | null>(null);
  const logoWrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (prefersReduced) {
      if (logoWrapRef.current) {
        logoWrapRef.current.style.opacity = '1';
        logoWrapRef.current.style.transform = 'scale(1)';
      }
      return;
    }

    let cancelled = false;
    let rafId = 0;

    let stageW = 1280;
    let stageH = 720;
    let svgLeft = 260;
    let svgTop = 48;
    let svgWidth = 760;
    let svgHeight = 140.6;
    let videoOriginX = 0;
    let videoOriginY = 136;
    let renderedW = 1280;
    let renderedH = 720;
    let dpr = 1;

    const measureGeometry = () => {
      const canvas = canvasRef.current;
      const slot = slotRef.current;
      if (!canvas || !slot) return;

      const cRect = canvas.getBoundingClientRect();
      const sRect = slot.getBoundingClientRect();
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      stageW = Math.max(1, cRect.width);
      stageH = Math.max(1, cRect.height);

      const targetW = Math.round(stageW * dpr);
      const targetH = Math.round(stageH * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      svgLeft = sRect.left - cRect.left;
      svgTop = sRect.top - cRect.top;
      svgWidth = sRect.width;
      svgHeight = sRect.height;

      const video = videoRef.current;
      if (video) {
        const vRect = video.getBoundingClientRect();
        const vw = video.videoWidth || 1280;
        const vh = video.videoHeight || 720;
        const coverScale = Math.max(vRect.width / vw, vRect.height / vh);
        renderedW = vw * coverScale;
        renderedH = vh * coverScale;
        videoOriginX = vRect.left - cRect.left + (vRect.width - renderedW) / 2;
        videoOriginY = vRect.top - cRect.top + (vRect.height - renderedH) / 2;
      } else {
        renderedW = stageW;
        renderedH = stageH * 0.81;
        videoOriginX = 0;
        videoOriginY = stageH * 0.19;
      }
    };

    async function init() {
      if (document.fonts?.ready) {
        try {
          await document.fonts.ready;
        } catch {
          // proceed with available font
        }
      }
      if (cancelled) return;

      const canvas = canvasRef.current;
      const pathEl = pathRef.current;
      if (!canvas || !pathEl) return;

      measureGeometry();
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      // Sample exact curved MAPS silhouette from an offscreen canvas matching SVG path
      const maskCanvas = document.createElement('canvas');
      maskCanvas.width = SVG_W;
      maskCanvas.height = SVG_H;
      const mctx = maskCanvas.getContext('2d');
      if (!mctx) return;

      const fontSpec = '500 132px "Bodoni Moda", Didot, "Times New Roman", serif';
      mctx.font = fontSpec;
      mctx.fillStyle = '#ffffff';
      mctx.textBaseline = 'alphabetic';
      mctx.textAlign = 'center';

      const letters = ['M', 'A', 'P', 'S'];
      const letterSpacing = 132 * 0.24;
      const widths = letters.map((ch) => mctx.measureText(ch).width);
      const totalTextWidth =
        widths.reduce((sum, w) => sum + w, 0) + letterSpacing * (letters.length - 1);
      const totalPathLen = pathEl.getTotalLength();
      let cursor = (totalPathLen - totalTextWidth) / 2;

      letters.forEach((ch, idx) => {
        const half = widths[idx] / 2;
        const dist = clamp01((cursor + half) / totalPathLen) * totalPathLen;
        const p1 = pathEl.getPointAtLength(Math.max(0, dist - 1.5));
        const p2 = pathEl.getPointAtLength(Math.min(totalPathLen, dist + 1.5));
        const angle = Math.atan2(p2.y - p1.y, p2.x - p1.x);

        mctx.save();
        mctx.translate(p1.x, p1.y);
        mctx.rotate(angle);
        mctx.fillText(ch, 0, 0);
        mctx.restore();

        cursor += widths[idx] + letterSpacing;
      });

      const img = mctx.getImageData(0, 0, SVG_W, SVG_H).data;
      const rand = seededRand(20261201);
      const particles: Particle[] = [];

      const step = 4;
      for (let y = 0; y < SVG_H; y += step) {
        for (let x = 0; x < SVG_W; x += step) {
          const alpha = img[(y * SVG_W + x) * 4 + 3];
          if (alpha > 110 && rand() > 0.28) {
            const nx = x / SVG_W;
            const ny = y / SVG_H;

            // Every star originates behind the Earth across its different sides
            const sideRoll = rand();
            let sxVideoU: number;
            let syDepthFactor: number;
            let cxVideoU: number;
            let cyVideoV: number;

            if (sideRoll < 0.34) {
              // Behind the left side & western limb of Earth
              sxVideoU = 0.04 + rand() * 0.28;
              syDepthFactor = 0.04 + rand() * 0.14;
              cxVideoU = Math.max(-0.04, sxVideoU - (0.06 + rand() * 0.12));
              cyVideoV = earthHorizonV(sxVideoU) - (0.22 + rand() * 0.22);
            } else if (sideRoll < 0.68) {
              // Behind the right side & eastern limb of Earth
              sxVideoU = 0.68 + rand() * 0.28;
              syDepthFactor = 0.04 + rand() * 0.14;
              cxVideoU = Math.min(1.04, sxVideoU + (0.06 + rand() * 0.12));
              cyVideoV = earthHorizonV(sxVideoU) - (0.22 + rand() * 0.22);
            } else {
              // Behind the central upper horizon of Earth, arcing left or right around it
              sxVideoU = 0.30 + rand() * 0.40;
              syDepthFactor = 0.03 + rand() * 0.11;
              const sideBias = sxVideoU < 0.5 ? -1 : 1;
              cxVideoU = sxVideoU + sideBias * (0.10 + rand() * 0.16);
              cyVideoV = earthHorizonV(sxVideoU) - (0.16 + rand() * 0.20);
            }

            particles.push({
              nx,
              ny,
              sxVideoU,
              syDepthFactor,
              cxVideoU,
              cyVideoV,
              size: 0.85 + rand() * 1.15,
              delay: rand() * MAX_STAGGER_SEC,
              brightness: 0.62 + rand() * 0.38,
              warmTint: rand() < 0.16,
            });
          }
        }
      }

      // Sparse distant stars resting quietly in dark space above Earth
      const stars: DistantStar[] = [];
      for (let i = 0; i < 26; i++) {
        const xNorm = 0.04 + rand() * 0.92;
        const rimLimit = 0.42 + 0.24 * Math.pow((xNorm - 0.5) * 2, 2);
        stars.push({
          xNorm,
          yNorm: 0.03 + rand() * (rimLimit - 0.08),
          r: 0.55 + rand() * 0.8,
          alpha: 0.16 + rand() * 0.3,
        });
      }

      const handleResize = () => {
        measureGeometry();
      };
      window.addEventListener('resize', handleResize);

      const startMs = performance.now();

      const renderFrame = (now: number) => {
        if (cancelled) return;
        const elapsedSec = (now - startMs) / 1000;

        // 1. Very gentle forward camera push (stops smoothly before the 2s still hold)
        const pushProgress = easeOutCubic(clamp01(elapsedSec / TOTAL_PUSH_SEC));
        const currentScale = 0.945 + 0.055 * pushProgress;

        // 2. Slow, crisp reveal of the original glowing white MAPS SVG
        const solidProgress = easeInOutCubic(
          clamp01(
            (elapsedSec - LOGO_FADE_START_SEC) /
              (LOGO_SOLID_SEC - LOGO_FADE_START_SEC)
          )
        );

        const wrap = logoWrapRef.current;
        if (wrap) {
          wrap.style.transform = `scale(${currentScale})`;
          wrap.style.opacity = `${solidProgress}`;
        }

        // 3. Render distant stars + slow starlight emerging from behind Earth
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, stageW, stageH);

        // Static distant stars in upper dark space (gentle push, then still)
        const starPush = 0.975 + 0.025 * pushProgress;
        ctx.save();
        ctx.translate(stageW / 2, stageH * 0.24);
        ctx.scale(starPush, starPush);
        ctx.translate(-stageW / 2, -stageH * 0.24);
        for (let i = 0; i < stars.length; i++) {
          const st = stars[i];
          ctx.fillStyle = `rgba(255, 255, 255, ${st.alpha})`;
          ctx.beginPath();
          ctx.arc(st.xNorm * stageW, st.yNorm * stageH, st.r, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();

        // Fade particles away gently as the crisp solid MAPS lettering takes over
        const particleGlobalFade =
          1 -
          easeInOutCubic(
            clamp01(
              (elapsedSec - (LOGO_FADE_START_SEC + 0.25)) /
                (LOGO_SOLID_SEC - LOGO_FADE_START_SEC)
            )
          );

        if (particleGlobalFade > 0.005) {
          const svgCenterX = svgLeft + svgWidth * 0.5;
          const svgCenterY = svgTop + svgHeight * 0.5;
          const limbSoftBand = Math.max(18, renderedH * 0.042);

          for (let i = 0; i < particles.length; i++) {
            const p = particles[i];
            const localTime = elapsedSec - p.delay;
            if (localTime <= 0) continue;

            const moveT = easeSlowOrbital(clamp01(localTime / PARTICLE_TRAVEL_SEC));

            // Target pixel inside MAPS SVG scaled smoothly with the camera push
            const rawTx = svgLeft + p.nx * svgWidth;
            const rawTy = svgTop + p.ny * svgHeight;
            const tx = svgCenterX + (rawTx - svgCenterX) * currentScale;
            const ty = svgCenterY + (rawTy - svgCenterY) * currentScale;

            const sx = videoOriginX + p.sxVideoU * renderedW;
            const sy =
              videoOriginY +
              (earthHorizonV(p.sxVideoU) + p.syDepthFactor) * renderedH;
            const cx = videoOriginX + p.cxVideoU * renderedW;
            const cy = videoOriginY + p.cyVideoV * renderedH;

            // Slow curved orbital trajectory from behind Earth -> MAPS above Earth
            const inv = 1 - moveT;
            const px = inv * inv * sx + 2 * inv * moveT * cx + moveT * moveT * tx;
            const py = inv * inv * sy + 2 * inv * moveT * cy + moveT * moveT * ty;

            // Occlude behind Earth's curved body; fade smoothly in across the upper atmosphere limb
            const pxVideoU = (px - videoOriginX) / renderedW;
            const limbAtPx =
              videoOriginY + earthHorizonV(pxVideoU) * renderedH;
            const depthBelowLimb = py - limbAtPx;
            const limbReveal = clamp01(1 - depthBelowLimb / limbSoftBand);
            if (limbReveal <= 0.01) continue;

            const appear = clamp01(localTime / 0.75);
            const alpha = appear * limbReveal * particleGlobalFade * p.brightness;
            if (alpha <= 0.01) continue;

            const flightGlow = (1 - moveT * 0.5) * 0.24 * alpha;
            if (flightGlow > 0.015) {
              ctx.fillStyle = p.warmTint
                ? `rgba(255, 240, 214, ${flightGlow})`
                : `rgba(220, 236, 255, ${flightGlow})`;
              ctx.beginPath();
              ctx.arc(px, py, p.size * 2.5, 0, Math.PI * 2);
              ctx.fill();
            }

            ctx.fillStyle = p.warmTint
              ? `rgba(255, 248, 234, ${alpha})`
              : `rgba(255, 255, 255, ${alpha})`;
            ctx.beginPath();
            ctx.arc(px, py, p.size, 0, Math.PI * 2);
            ctx.fill();
          }
        }

        // Stop RAF loop after the still final two-second hold
        if (elapsedSec < TOTAL_DURATION_SEC) {
          rafId = requestAnimationFrame(renderFrame);
        }
      };

      rafId = requestAnimationFrame(renderFrame);

      return () => {
        window.removeEventListener('resize', handleResize);
      };
    }

    let cleanupResize: (() => void) | undefined;
    init().then((fn) => {
      cleanupResize = fn;
    });

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
      cleanupResize?.();
    };
  }, [canvasRef, videoRef]);

  return (
    <div
      ref={slotRef}
      className="relative w-[min(94vw,760px)] mx-auto flex items-center justify-center"
      style={{ aspectRatio: `${SVG_W} / ${SVG_H}` }}
    >
      {/* Exact Original Curved White Glowing MAPS SVG */}
      <div
        ref={logoWrapRef}
        className="w-full h-full flex items-center justify-center pointer-events-none origin-center"
        style={{
          transform: 'scale(0.945)',
          opacity: 0,
        }}
      >
        <svg
          viewBox="0 0 1000 185"
          className="w-full h-auto overflow-visible"
          role="img"
          aria-label="MAPS"
        >
          <defs>
            <path
              ref={pathRef}
              id="maps-curved-horizon"
              d="M 110 174 A 540 225 0 0 1 890 174"
              fill="none"
            />
            <filter
              id="maps-white-glow"
              x="-35%"
              y="-50%"
              width="170%"
              height="200%"
            >
              <feGaussianBlur in="SourceGraphic" stdDeviation="5" result="blurCore" />
              <feGaussianBlur in="SourceGraphic" stdDeviation="16" result="blurAura" />
              <feMerge>
                <feMergeNode in="blurAura" />
                <feMergeNode in="blurCore" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>
          <text
            fill="#ffffff"
            textAnchor="middle"
            filter="url(#maps-white-glow)"
            style={{
              fontFamily: '"Bodoni Moda", Didot, "Times New Roman", serif',
              fontSize: '132px',
              fontWeight: 500,
              letterSpacing: '0.24em',
            }}
          >
            <textPath href="#maps-curved-horizon" startOffset="50%">
              MAPS
            </textPath>
          </text>
        </svg>
      </div>
    </div>
  );
}
