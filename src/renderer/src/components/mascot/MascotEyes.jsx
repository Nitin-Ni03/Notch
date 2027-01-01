/* ============================================================================
 * Win-Notch 2.0 — Minimal Animated Eye Mascot (SVG + Framer Motion)
 *
 * Uses Framer Motion MotionValues + springs for 12fps cursor eye-tracking with
 * zero React re-renders per mouse tick. Supports all 9 required states:
 *   idle | blinking | following_cursor | listening | thinking | speaking |
 *   happy | error | sleeping
 * ========================================================================== */

import useQuietMotion from '../useQuietMotion';
import React, { useEffect, useState } from 'react';
import { motion, useMotionValue, useSpring } from 'framer-motion';
import { useNotchStore } from '../../store/useNotchStore';

export function resolveMascotState({
  tempExpr,
  dnd,
  hovering,
  cursorNear,
  isPlaying,
  activePanel,
  muted,
  volume,
  blinking,
}) {
  if (tempExpr) return tempExpr;
  if (dnd) return 'sleeping';
  if (blinking) return 'blinking';
  if (activePanel === 'ai') return 'idle';
  if (hovering || cursorNear) return 'following_cursor';
  if (isPlaying) return 'dancing';
  if (muted) return 'sleeping';
  if (volume >= 100) return 'happy';
  return 'idle';
}

export default function MascotEyes({ mini = false, forcedState = null, onClick }) {
  const showMascot = useNotchStore(s => s.settings.showMascot&&!(s.timer.running&&s.timer.mode==='countdown'));
  const mascotStyle = useNotchStore((s) => s.settings.mascotStyle || 'classic');
  const mascotPreset = useNotchStore((s) => s.settings.mascotPreset || 'playful');
  const mascotIdleDrift = useNotchStore((s) => s.settings.mascotIdleDrift !== false);
  const reducedMotion = useQuietMotion();

  const tempExpr = useNotchStore((s) => s.mascot.tempExpr);
  const cursorNear = useNotchStore((s) => s.mascot.cursorNear);
  const hovering = useNotchStore((s) => s.hovering);
  const dnd = useNotchStore((s) => Boolean(s.bridge.toggles.dnd));
  const isPlaying = useNotchStore((s) => Boolean(s.bridge.media.isPlaying));
  const muted = useNotchStore((s) => Boolean(s.bridge.audio.available && s.bridge.audio.muted));
  const volume = useNotchStore((s) => Number(s.bridge.audio.volume || 0));
  const surfaceMode = useNotchStore((s) => s.surfaceMode);
  const activePanel = useNotchStore((s) => s.activePanel);
  const setCursorNear = useNotchStore((s) => s.setCursorNear);

  const [isBlinking, setIsBlinking] = useState(false);

  // Zero-re-render cursor tracking via Framer MotionValues
  const rawX = useMotionValue(0);
  const rawY = useMotionValue(0);
  const springConfig = mascotPreset === 'energetic'
    ? { stiffness: 360, damping: 22 }
    : mascotPreset === 'calm'
      ? { stiffness: 150, damping: 24 }
      : { stiffness: 260, damping: 24 };
  const eyeX = useSpring(rawX, springConfig);
  const eyeY = useSpring(rawY, springConfig);

  useEffect(() => {
    if (reducedMotion) {
      rawX.set(0);
      rawY.set(0);
      setCursorNear(false);
      return;
    }
    if (!showMascot || forcedState || !window.notch?.onCursorLook) return;
    let lastLookAt = 0;

    const unsub = window.notch.onCursorLook(({ x, y, near }) => {
      lastLookAt = Date.now();
      const rangeX = mini ? 2.1 : 3.4;
      const rangeY = mini ? 1.2 : 1.9;
      rawX.set(reducedMotion ? 0 : x * rangeX);
      rawY.set(reducedMotion ? 0 : y * rangeY);
      setCursorNear(Boolean(near));
    });

    const driftInterval = setInterval(() => {
      if (reducedMotion || !mascotIdleDrift || dnd || Date.now() - lastLookAt < 2800) return;
      const pick = Math.random();
      if (pick < 0.28) {
        rawX.set(mini ? -1.4 : -2.2);
        rawY.set(0);
      } else if (pick < 0.56) {
        rawX.set(mini ? 1.4 : 2.2);
        rawY.set(0);
      } else {
        rawX.set(0);
        rawY.set(0);
      }
    }, 3600);

    return () => {
      unsub();
      clearInterval(driftInterval);
    };
  }, [showMascot, forcedState, mini, reducedMotion, mascotIdleDrift, dnd, rawX, rawY, setCursorNear]);

  // Natural blinking loop
  useEffect(() => {
    if (!showMascot || reducedMotion || forcedState || dnd) return;
    let timer = null;
    let blinkTimeout = null, second, finish;

    const scheduleNext = () => {
      const base = mascotPreset === 'energetic' ? 2100 : mascotPreset === 'calm' ? 4200 : 2900;
      timer = setTimeout(() => {
        setIsBlinking(true);
        blinkTimeout = setTimeout(() => {
          setIsBlinking(false);
          if (mascotPreset !== 'minimal' && Math.random() < 0.2) {
            second=setTimeout(() => {
              setIsBlinking(true);
              finish=setTimeout(() => setIsBlinking(false), 105);
            }, 125);
          }
          scheduleNext();
        }, 120);
      }, base + Math.random() * 2600);
    };

    scheduleNext();
    return () => {
      clearTimeout(timer);
      clearTimeout(blinkTimeout); clearTimeout(second); clearTimeout(finish);
    };
  }, [showMascot, reducedMotion, forcedState, dnd, mascotPreset]);

  const alert=useNotchStore(s=>Boolean(s.transientNotification));

  const low=useNotchStore(s=>s.bridge.system.hasBattery&&!s.bridge.system.charging&&s.bridge.system.batteryPct<=20);
  const bored=useNotchStore(s=>s.bridge.system.idleSeconds>=60)
  const idle=useNotchStore(s=>s.bridge.system.idleSeconds>=180);
  const accessory=useNotchStore(s=>s.settings.accessory);
  const intensity=useNotchStore(s=>(s.settings.expression??60)/100);
  if (!showMascot) return null;
  const reaction = forcedState || (!tempExpr&&!hovering&&!cursorNear&&(low||idle)&&!isPlaying&&"sleeping") || (!tempExpr && alert && !dnd && 'happy') || resolveMascotState({
    tempExpr,
    dnd,
    hovering,
    cursorNear,
    isPlaying,
    activePanel: surfaceMode === 'expanded' ? activePanel : null,
    muted,
    volume,
    blinking: isBlinking,
  });

  const expr=reaction==='idle'&&bored?'bored':reaction==='idle'&&activePanel==='tasks'&&surfaceMode==='expanded'?'focused':reaction
  const isCyber = mascotStyle === 'cyber';
  const isRound = mascotStyle === 'round';
  const eyeW = isRound ? 7.4 : isCyber ? 7.8 : 6.2;
  const eyeH = ({bored:3,focused:5,annoyed:4,relaxed:5,surprised:13,excited:12}[expr])||(isRound ? 7.4 : isCyber ? 5.8 : 9.2);
  const eyeRx = isRound ? 3.7 : isCyber ? 1.8 : 3.1;

  const eyeColor = expr === 'error'
    ? '#f87171'
    : expr === 'listening'
      ? '#c084fc'
      : expr === 'thinking'
        ? '#a78bfa'
        : 'currentColor';

  return (
    <motion.svg
      onClick={onClick}
      viewBox="0 0 56 26"
      className={`${mini ? 'w-8 h-[18px]' : 'w-[44px] h-[21px]'} overflow-visible shrink-0 text-[var(--text)] ${onClick ? 'cursor-pointer' : ''}`}
      animate={
        reducedMotion
          ? { scale: 1, y: 0, rotate:0 }
          : isPlaying && expr==='dancing'
            ? { y:[0,-3*intensity,0],rotate:[-3*intensity,3*intensity,-3*intensity] }
          : expr === 'listening'
            ? { y: [0, -1, 0], scale: 1.03 }
            : expr === 'speaking'
              ? { scale: [1, 1.06, 0.99, 1.04, 1] }
              : expr === 'happy'
                ? { y: -1, scale: 1+.14*intensity }
                : expr === 'error'
                  ? { x: [0, -1.8, 1.8, -1, 0] }
                  : { y: 0, scale: 1, x: 0, rotate:0 }
      }
      transition={
        expr === 'dancing' || expr === 'listening' || expr === 'speaking'
          ? { repeat: reducedMotion ? 0 : Infinity, duration: expr === 'listening' ? 1.25 : 0.75, ease: 'easeInOut' }
          : { type: 'spring', stiffness: 420, damping: 26 }
      }
      aria-hidden={!onClick}
    >
      {(accessory==='headphones'||(isPlaying&&accessory!=='none'))&&
        <g fill="var(--accent)">
          <path d="M5 14 C5 -6 51 -6 51 14" fill="none" stroke="currentColor" strokeWidth="2.5"/>
          <rect x="2" y="10" width="7" height="13" rx="3.5"/>
          <rect x="47" y="10" width="7" height="13" rx="3.5"/>
        </g>}
      {['celebrating','excited'].includes(expr)&&
        <path fill="var(--accent)" d="M6 0l2 4 4 2-4 2-2 4-2-4-4-2 4-2z M50 13l2 4 4 2-4 2-2 4-2-4-4-2 4-2z"/>}
      {expr==='confused'&&<path d="M13 5l10 -3 M34 4h8" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/>}
      {expr==='annoyed'&&<path d="M13 3l10 4 M34 7l9 -4" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/>}
      {/* Soft ambient aura behind eyes during active states */}
      {(expr === 'listening' || expr === 'thinking' || expr === 'speaking') && (
        <ellipse
          cx="28"
          cy="13"
          rx="18"
          ry="8"
          fill="var(--accent-glow)"
          opacity={0.35}
        />
      )}

      <motion.g style={{ x: eyeX, y: eyeY }}>
        {/* Happy ^ ^ Arcs */}
        {(expr === 'happy'||expr==='celebrating') && (
          <>
            <path
              d="M14.5 15 Q18.5 7.5 22.5 15"
              fill="none"
              stroke="var(--accent)"
              strokeWidth="2.5"
              strokeLinecap="round"
            />
            <path
              d="M33.5 15 Q37.5 7.5 41.5 15"
              fill="none"
              stroke="var(--accent)"
              strokeWidth="2.5"
              strokeLinecap="round"
            />
          </>
        )}

        {/* Sleeping Closed Arcs */}
        {expr === 'sleeping' && (
          <>
            <path
              d="M14.5 13.5 Q18.5 16.5 22.5 13.5"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.1"
              strokeLinecap="round"
              opacity={0.78}
            />
            <path
              d="M33.5 13.5 Q37.5 16.5 41.5 13.5"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.1"
              strokeLinecap="round"
              opacity={0.78}
            />
            {!reducedMotion && (
              <motion.text
                x="45"
                y="9.5"
                fontSize="7"
                fontWeight="700"
                fill="var(--accent)"
                animate={{ y: [0, -2.5, 0], opacity: [0.45, 0.95, 0.45] }}
                transition={{ repeat: reducedMotion ? 0 : Infinity, duration: 2.2, ease: 'easeInOut' }}
              >
                z
              </motion.text>
            )}
          </>
        )}

        {/* Error > < Eyes */}
        {expr === 'error' && (
          <>
            <path
              d="M15.5 9.5 L21.5 13 L15.5 16.5"
              fill="none"
              stroke="#f87171"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d="M40.5 9.5 L34.5 13 L40.5 16.5"
              fill="none"
              stroke="#f87171"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </>
        )}

        {/* Primary Expressive Eye Pills (idle, blinking, following_cursor, listening, thinking, speaking) */}
        {expr!=='celebrating' && expr !== 'happy' && expr !== 'sleeping' && expr !== 'error' && (
          <>
            <motion.rect
              x={18.5 - eyeW / 2}
              y={13 - eyeH / 2}
              width={eyeW}
              height={eyeH}
              rx={eyeRx}
              fill={eyeColor}
              style={{ transformOrigin: 'center' }}
              animate={
                reducedMotion ? { scaleY: 1, scaleX: 1, y: 0 } : expr === 'blinking'
                  ? { scaleY: 0.12, scaleX: 1.08 }
                  : expr === 'following_cursor'
                    ? { scaleY: 1.1, scaleX: 1.05 }
                    : expr === 'thinking'
                      ? { scaleY: [1, 0.72, 1], y: -1.4 }
                      : expr === 'speaking'
                        ? { scaleY: [0.85, 1.18, 0.9, 1.12, 0.85] }
                        : expr === 'listening'
                          ? { scaleY: [1, 1.12, 0.95, 1] }
                          : { scaleY: 1, scaleX: 1, y: 0 }
              }
              transition={
                expr === 'thinking' || expr === 'speaking' || expr === 'listening'
                  ? { repeat: reducedMotion ? 0 : Infinity, duration: expr === 'speaking' ? 0.65 : 1.4, ease: 'easeInOut' }
                  : { duration: 0.14 }
              }
            />
            <motion.rect
              x={37.5 - eyeW / 2}
              y={13 - eyeH / 2}
              width={eyeW}
              height={eyeH}
              rx={eyeRx}
              fill={eyeColor}
              style={{ transformOrigin: 'center' }}
              animate={
                reducedMotion ? { scaleY: 1, scaleX: 1, y: 0 } : expr === 'blinking'
                  ? { scaleY: 0.12, scaleX: 1.08 }
                  : expr === 'following_cursor'
                    ? { scaleY: 1.1, scaleX: 1.05 }
                    : expr === 'thinking'
                      ? { scaleY: [0.72, 1, 0.72], y: -1.4 }
                      : expr === 'speaking'
                        ? { scaleY: [1.12, 0.85, 1.18, 0.9, 1.12] }
                        : expr === 'listening'
                          ? { scaleY: [0.95, 1.14, 1, 0.95] }
                          : { scaleY: 1, scaleX: 1, y: 0 }
              }
              transition={
                expr === 'thinking' || expr === 'speaking' || expr === 'listening'
                  ? { repeat: reducedMotion ? 0 : Infinity, duration: expr === 'speaking' ? 0.65 : 1.4, ease: 'easeInOut' }
                  : { duration: 0.14 }
              }
            />

            {/* Subtle Violet Specular Glints */}
            {expr !== 'blinking' && !isCyber && (
              <>
                <circle cx={19.8} cy={10.5} r="1.1" fill="var(--accent)" opacity={0.85} />
                <circle cx={38.8} cy={10.5} r="1.1" fill="var(--accent)" opacity={0.85} />
              </>
            )}
          </>
        )}
      </motion.g>
    </motion.svg>
  );
}
