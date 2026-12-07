import { useRef, useState } from 'react';
import { motion } from 'motion/react';
import { ArrowLeft, ArrowRight, Play } from 'lucide-react';
import { AnimatedWords } from '../AnimatedWords';
import { MapsTitleCinematic } from './MapsTitleCinematic';
import type { FamilyAssetLocation } from '../../types/familyos';

interface MapsLandingIntroProps {
  workspaceName: string;
  assets: FamilyAssetLocation[];
  onComplete: () => void;
  onReturn: () => void;
}

export function MapsLandingIntro({
  workspaceName,
  assets,
  onComplete,
  onReturn,
}: MapsLandingIntroProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const starCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [videoLoaded, setVideoLoaded] = useState(false);

  const handleLoadAndPlayVideo = () => {
    setVideoLoaded(true);
    requestAnimationFrame(() => {
      const v = videoRef.current;
      if (!v) return;
      v.muted = true;
      v.playsInline = true;
      v.play().catch(() => {});
    });
  };

  return (
    <section
      aria-label="MAPS full-screen orbital introduction"
      className="relative h-[100dvh] w-screen bg-[#000000] text-white overflow-hidden select-none"
    >
      {/* Orbital background: static poster by default; 6MB video loads strictly on click */}
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 1.15, ease: [0.16, 1, 0.3, 1] }}
        className="absolute inset-x-0 top-[17dvh] sm:top-[19dvh] bottom-0 z-0 overflow-hidden bg-[#000000]"
      >
        {videoLoaded ? (
          <video
            ref={videoRef}
            poster="/assets/earth-orbit-poster.jpg"
            autoPlay
            loop
            muted
            playsInline
            preload="auto"
            className="w-full h-full object-cover object-center block"
          >
            <source src="/assets/earth-orbit.mp4" type="video/mp4" />
          </video>
        ) : (
          <img
            src="/assets/earth-orbit-poster.jpg"
            alt="Orbital Earth view"
            className="w-full h-full object-cover object-center block"
          />
        )}

        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              'linear-gradient(to bottom, #000000 0%, rgba(0,0,0,0) 18%, rgba(0,0,0,0) 68%, rgba(0,0,0,0.88) 100%)',
          }}
        />
      </motion.div>

      {/* Full-Viewport Star Convergence Layer */}
      <canvas
        ref={starCanvasRef}
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-[5] w-full h-full block"
      />

      <div className="relative z-10 h-full w-full flex flex-col justify-between px-4 sm:px-8 pt-4 sm:pt-6 pb-5 sm:pb-7">
        <header className="shrink-0 w-full max-w-4xl mx-auto flex flex-col items-center text-center relative">
          <motion.p
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.9, delay: 0.45, ease: [0.16, 1, 0.3, 1] }}
            className="text-[10px] sm:text-xs uppercase tracking-[0.32em] mb-1 relative z-10"
            style={{ color: 'rgba(201, 162, 109, 0.92)' }}
          >
            {workspaceName} · Principal Holdings
          </motion.p>

          <MapsTitleCinematic canvasRef={starCanvasRef} videoRef={videoRef} />
        </header>

        <div className="flex-1 flex items-center justify-center pointer-events-none">
          {!videoLoaded && (
            <button
              type="button"
              onClick={handleLoadAndPlayVideo}
              className="pointer-events-auto px-5 py-2.5 rounded-full text-xs font-medium inline-flex items-center gap-2 cursor-pointer transition-all hover:bg-white/15"
              style={{
                backgroundColor: 'rgba(18, 20, 28, 0.85)',
                color: '#ffffff',
                border: '1px solid rgba(255, 255, 255, 0.32)',
              }}
            >
              <Play className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Play orbital view (loads 6 MB video)</span>
            </button>
          )}
        </div>

        <motion.footer
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 1.0, delay: 0.45, ease: [0.16, 1, 0.3, 1] }}
          className="shrink-0 w-full max-w-2xl mx-auto flex flex-col items-center text-center space-y-2.5"
        >
          <AnimatedWords
            text="Every estate, holding, and mandate — held in quiet view."
            as="p"
            className="font-serif-display text-lg sm:text-2xl tracking-tight leading-snug text-white"
            delay={0.45}
            stagger={0.09}
          />

          <p className="text-xs sm:text-sm text-white/75">
            {assets.length} mapped holdings in Principal view
          </p>

          <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
            <button
              type="button"
              onClick={onReturn}
              className="px-6 py-2.5 rounded-full text-xs sm:text-sm font-medium tracking-wider uppercase inline-flex items-center gap-2 cursor-pointer transition-all duration-300 hover:bg-white/15 active:scale-95"
              style={{
                backgroundColor: 'rgba(12, 14, 20, 0.72)',
                color: '#ffffff',
                border: '1px solid rgba(255, 255, 255, 0.32)',
              }}
            >
              <ArrowLeft className="w-4 h-4" aria-hidden="true" />
              <span>RETURN</span>
            </button>

            <button
              type="button"
              onClick={onComplete}
              className="px-7 py-2.5 rounded-full text-sm font-medium inline-flex items-center gap-2.5 cursor-pointer transition-all duration-300 hover:brightness-110 active:scale-95"
              style={{
                backgroundColor: '#ffffff',
                color: '#070709',
                boxShadow: '0 0 28px rgba(255, 255, 255, 0.28)',
              }}
            >
              <span>Click to continue</span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </motion.footer>
      </div>
    </section>
  );
}
