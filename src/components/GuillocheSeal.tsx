import { useMemo } from 'react';

interface GuillocheSealProps {
  className?: string;
  animate?: boolean;
}

export function GuillocheSeal({ className = 'w-48 h-48', animate = true }: GuillocheSealProps) {
  const rings = useMemo(() => {
    const items: { d: string; delay: number }[] = [];
    for (let k = 0; k < 14; k++) {
      let path = '';
      for (let i = 0; i <= 360; i += 1.5) {
        const t = (i * Math.PI) / 180;
        const r = 34 + k * 4.6 + (3 + (k % 4) * 2) * Math.sin(12 * t + k * 0.55);
        const x = (r * Math.cos(t)).toFixed(1);
        const y = (r * Math.sin(t)).toFixed(1);
        path += `${i === 0 ? 'M' : 'L'}${x} ${y}`;
      }
      items.push({ d: path, delay: k * 0.075 });
    }
    return items;
  }, []);

  return (
    <svg
      viewBox="-110 -110 220 220"
      aria-hidden="true"
      className={className}
      style={{ color: 'var(--accent)' }}
    >
      {rings.map((ring, idx) => (
        <path
          key={idx}
          d={ring.d}
          pathLength={1}
          fill="none"
          stroke="currentColor"
          strokeWidth={0.5}
          className={animate ? 'seal-path' : undefined}
          style={animate ? { animationDelay: `${ring.delay}s` } : undefined}
        />
      ))}
      <text
        y="11"
        textAnchor="middle"
        fill="currentColor"
        className="font-serif-display"
        fontSize="32"
      >
        F
      </text>
    </svg>
  );
}
