'use client';

import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';

export const SPATIAL_EASE = [0.22, 1, 0.36, 1] as const;
export const TACTILE_SPRING = { type: 'spring' as const, stiffness: 360, damping: 30, mass: 0.8 };

/** Elevated Spatial glass card with subtle zero-rerender cursor spotlight sheen */
export function SpatialSpotlightCard({
  children,
  className = '',
  delay = 0,
}: {
  children: React.ReactNode;
  className?: string;
  delay?: number;
}) {
  const ref = useRef<HTMLDivElement | null>(null);

  function handleMove(e: React.MouseEvent<HTMLDivElement>) {
    const el = ref.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    el.style.setProperty('--mx', `${e.clientX - rect.left}px`);
    el.style.setProperty('--my', `${e.clientY - rect.top}px`);
  }

  return (
    <motion.div
      ref={ref}
      onMouseMove={handleMove}
      initial={{ opacity: 0.9, y: 8 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.01 }}
      transition={{ duration: 0.32, delay, ease: SPATIAL_EASE }}
      className={`neo-surface spatial-spotlight ${className}`}
    >
      {children}
    </motion.div>
  );
}

/** Smoothly tweens dashboard numeric counters using requestAnimationFrame */
export function AnimatedNumber({ value, duration = 520 }: { value: number; duration?: number }) {
  const [display, setDisplay] = useState(value);
  const prevRef = useRef(0);

  useEffect(() => {
    const startVal = prevRef.current;
    const diff = value - startVal;
    if (diff === 0) return;

    const start = performance.now();
    let raf = 0;

    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      // easeOutCubic
      const eased = 1 - Math.pow(1 - t, 3);
      setDisplay(Math.round(startVal + diff * eased));
      if (t < 1) {
        raf = requestAnimationFrame(tick);
      } else {
        prevRef.current = value;
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, duration]);

  return <span className="tabular-nums">{display.toLocaleString()}</span>;
}

/** Soft atmospheric Spatial light orbs (ember + silver graphite) for heroes & auth backdrops */
export function SpatialAmbientBackdrop() {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden -z-10">
      <div
        className="spatial-orb-a absolute -top-24 right-[-6%] w-[34rem] h-[34rem] rounded-full blur-[90px]"
        style={{ background: 'var(--orb-1)' }}
      />
      <div
        className="spatial-orb-b absolute top-32 left-[-8%] w-[28rem] h-[28rem] rounded-full blur-[96px]"
        style={{ background: 'var(--orb-2)' }}
      />
    </div>
  );
}
