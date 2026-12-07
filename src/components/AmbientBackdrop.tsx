import { useEffect } from 'react';
import { motion, useMotionValue, useSpring } from 'motion/react';

export function AmbientBackdrop() {
  const pointerX = useMotionValue(
    typeof window !== 'undefined' ? window.innerWidth * 0.55 : 640
  );
  const pointerY = useMotionValue(
    typeof window !== 'undefined' ? window.innerHeight * 0.42 : 420
  );

  const smoothX = useSpring(pointerX, { stiffness: 36, damping: 28, mass: 1.2 });
  const smoothY = useSpring(pointerY, { stiffness: 36, damping: 28, mass: 1.2 });

  useEffect(() => {
    const handlePointerMove = (e: PointerEvent) => {
      pointerX.set(e.clientX);
      pointerY.set(e.clientY);
    };
    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    return () => window.removeEventListener('pointermove', handlePointerMove);
  }, [pointerX, pointerY]);

  return (
    <div
      aria-hidden="true"
      className="fixed inset-0 -z-10 pointer-events-none overflow-hidden transition-colors duration-1000"
      style={{ background: 'var(--base)' }}
    >
      {/* Drifting Camel Field 1 — top-left behind sidebar / hero */}
      <motion.div
        animate={{
          x: ['-4%', '6%', '-2%'],
          y: ['-3%', '5%', '-3%'],
          scale: [1, 1.1, 0.96],
        }}
        transition={{
          duration: 28,
          repeat: Infinity,
          repeatType: 'mirror',
          ease: 'easeInOut',
        }}
        className="absolute -top-[14vmax] -left-[8vmax] w-[58vmax] h-[58vmax] rounded-full"
        style={{
          background:
            'radial-gradient(circle at center, var(--camel-orb-1) 0%, var(--camel-orb-2) 34%, transparent 66%)',
        }}
      />

      {/* Drifting Camel Field 2 — right-center behind frosted cards */}
      <motion.div
        animate={{
          x: ['4%', '-7%', '3%'],
          y: ['2%', '-6%', '2%'],
          scale: [1.04, 0.94, 1.08],
        }}
        transition={{
          duration: 34,
          repeat: Infinity,
          repeatType: 'mirror',
          ease: 'easeInOut',
        }}
        className="absolute top-[16%] -right-[10vmax] w-[52vmax] h-[52vmax] rounded-full"
        style={{
          background:
            'radial-gradient(circle at center, var(--camel-orb-2) 0%, var(--camel-orb-1) 30%, transparent 64%)',
        }}
      />

      {/* Drifting Camel Field 3 — lower anchor for scrollable water-glass cards */}
      <motion.div
        animate={{
          x: ['-4%', '5%', '-3%'],
          y: ['4%', '-4%', '4%'],
          scale: [0.98, 1.08, 0.98],
        }}
        transition={{
          duration: 38,
          repeat: Infinity,
          repeatType: 'mirror',
          ease: 'easeInOut',
        }}
        className="absolute -bottom-[18vmax] left-[18%] w-[60vmax] h-[54vmax] rounded-full"
        style={{
          background:
            'radial-gradient(circle at center, var(--camel-orb-3) 0%, transparent 64%)',
        }}
      />

      {/* Interactive Pointer-Following Camel Light Field behind water glass */}
      <motion.div
        className="absolute top-0 left-0 w-[42vmax] h-[42vmax] rounded-full -translate-x-1/2 -translate-y-1/2"
        style={{
          x: smoothX,
          y: smoothY,
          background:
            'radial-gradient(circle at center, var(--camel-cursor) 0%, transparent 62%)',
        }}
      />
    </div>
  );
}
