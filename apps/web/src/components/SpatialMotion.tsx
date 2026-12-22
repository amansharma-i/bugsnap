'use client';

import React, { useEffect, useRef, useState } from 'react';
import { motion, useScroll, useSpring } from 'framer-motion';

export const SPATIAL_EASE = [0.22, 1, 0.36, 1] as const;
export const TACTILE_SPRING = { type: 'spring' as const, stiffness: 360, damping: 30, mass: 0.8 };

/** GPU-accelerated top scroll progress rail (transform: scaleX only) */
export function ScrollProgressRail() {
  const { scrollYProgress } = useScroll();
  const scaleX = useSpring(scrollYProgress, { stiffness: 260, damping: 32, restDelta: 0.001 });
  return (
    <motion.div
      aria-hidden="true"
      style={{ scaleX, transformOrigin: '0% 50%' }}
      className="fixed top-0 left-0 right-0 h-[2px] z-50 bg-[var(--accent-primary)] pointer-events-none"
    />
  );
}

/** Elevated Spatial glass card with cursor spotlight sheen and optional HUD corner reticles */
export function SpatialSpotlightCard({
  children,
  className = '',
  delay = 0,
  reticle = false,
}: {
  children: React.ReactNode;
  className?: string;
  delay?: number;
  reticle?: boolean;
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
      initial={{ opacity: 0.9, y: 10 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.01 }}
      transition={{ duration: 0.34, delay, ease: SPATIAL_EASE }}
      className={`neo-surface spatial-spotlight ${reticle ? 'hud-reticle' : ''} ${className}`}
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

/** Maximalist architectural blueprint grid + drifting volumetric orbs */
export function SpatialAmbientBackdrop() {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden -z-10">
      <div className="hud-grid-bg absolute inset-0 opacity-60" />
      <div
        className="spatial-orb-a absolute -top-24 right-[-6%] w-[36rem] h-[36rem] rounded-full blur-[96px]"
        style={{ background: 'var(--orb-1)' }}
      />
      <div
        className="spatial-orb-b absolute top-32 left-[-8%] w-[30rem] h-[30rem] rounded-full blur-[100px]"
        style={{ background: 'var(--orb-2)' }}
      />
    </div>
  );
}
