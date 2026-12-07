import { motion } from 'motion/react';

export interface WordSegment {
  text: string;
  italic?: boolean;
  accent?: boolean;
}

interface AnimatedWordsProps {
  text?: string;
  segments?: WordSegment[];
  className?: string;
  as?: 'h1' | 'h2' | 'h3' | 'p' | 'span';
  delay?: number;
  stagger?: number;
}

export function AnimatedWords({
  text,
  segments,
  className = '',
  as = 'h1',
  delay = 0.08,
  stagger = 0.12,
}: AnimatedWordsProps) {
  const Tag = as;

  const resolvedSegments: WordSegment[] =
    segments || (text ? [{ text }] : []);

  const tokens: { word: string; italic?: boolean; accent?: boolean }[] = [];
  resolvedSegments.forEach((seg) => {
    const parts = seg.text.trim().split(/\s+/).filter(Boolean);
    parts.forEach((word) => {
      tokens.push({ word, italic: seg.italic, accent: seg.accent });
    });
  });

  return (
    <Tag className={className}>
      {tokens.map((token, idx) => (
        <motion.span
          key={`${idx}-${token.word}`}
          initial={{ opacity: 0, y: 14, filter: 'blur(6px)' }}
          animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
          transition={{
            duration: 0.78,
            delay: delay + idx * stagger,
            ease: [0.16, 1, 0.3, 1],
          }}
          className="inline-block mr-[0.26em] last:mr-0"
          style={token.accent ? { color: 'var(--accent)' } : undefined}
        >
          {token.italic ? (
            <em style={{ color: 'var(--accent)' }}>{token.word}</em>
          ) : (
            token.word
          )}
        </motion.span>
      ))}
    </Tag>
  );
}
