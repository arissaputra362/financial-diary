"use client";

import { useEffect, useId, useRef, useState } from "react";
import { triggerHaptic } from "@/lib/haptics";
import { cn } from "@/lib/utils";

export type FinnyAngle =
  | "front"
  | "threeQuarterLeft"
  | "threeQuarterRight"
  | "side"
  | "peeking"
  | "back";

export type FinnyMood = "cheerful" | "mindful" | "celebrate" | "scanning" | "secret";

export interface FinnyMascotProps {
  angle?: FinnyAngle;
  mood?: FinnyMood;
  /** Subtle pupil shift toward an active chart bar or pointer. */
  lookOffset?: { x: number; y: number };
  /** Enables a single-cycle spring bounce and blink when tapped (0% idle CPU). */
  interactive?: boolean;
  /** Accessible label; when omitted, Finny is treated as decorative (`aria-hidden`). */
  label?: string;
  /** Optional click handler fired alongside the built-in tap reaction. */
  onTap?: () => void;
  className?: string;
}

function FinnyDefs({ uid }: { uid: string }) {
  return (
    <defs>
      <radialGradient id={`${uid}-hood`} cx="36%" cy="26%" r="74%">
        <stop offset="0%" stopColor="#C4E1C2" />
        <stop offset="48%" stopColor="#93BC96" />
        <stop offset="100%" stopColor="#66946E" />
      </radialGradient>
      <linearGradient id={`${uid}-hood-rim`} x1="0%" y1="0%" x2="0%" y2="100%">
        <stop offset="0%" stopColor="#5D8964" />
        <stop offset="100%" stopColor="#7EA983" />
      </linearGradient>
      <radialGradient id={`${uid}-face`} cx="46%" cy="34%" r="68%">
        <stop offset="0%" stopColor="#FFFDF6" />
        <stop offset="65%" stopColor="#FAF0D4" />
        <stop offset="100%" stopColor="#EADAB1" />
      </radialGradient>
      <linearGradient id={`${uid}-leaf-l`} x1="15%" y1="10%" x2="85%" y2="90%">
        <stop offset="0%" stopColor="#80E46E" />
        <stop offset="100%" stopColor="#258D51" />
      </linearGradient>
      <linearGradient id={`${uid}-leaf-r`} x1="15%" y1="5%" x2="85%" y2="95%">
        <stop offset="0%" stopColor="#70DC62" />
        <stop offset="100%" stopColor="#1B7A45" />
      </linearGradient>
      <linearGradient id={`${uid}-tunic`} x1="0%" y1="0%" x2="0%" y2="100%">
        <stop offset="0%" stopColor="#379A6B" />
        <stop offset="100%" stopColor="#1B6642" />
      </linearGradient>
      <radialGradient id={`${uid}-paw`} cx="40%" cy="35%" r="65%">
        <stop offset="0%" stopColor="#FFFBF0" />
        <stop offset="100%" stopColor="#E2D1A4" />
      </radialGradient>
      <linearGradient id={`${uid}-coin-rim`} x1="15%" y1="10%" x2="85%" y2="90%">
        <stop offset="0%" stopColor="#FFE066" />
        <stop offset="55%" stopColor="#F3A923" />
        <stop offset="100%" stopColor="#C9730E" />
      </linearGradient>
      <radialGradient id={`${uid}-coin-face`} cx="38%" cy="32%" r="70%">
        <stop offset="0%" stopColor="#FFF3A8" />
        <stop offset="100%" stopColor="#F2AE24" />
      </radialGradient>
    </defs>
  );
}

function CheerRays({ mood, side }: { mood: FinnyMood; side: "left" | "right" }) {
  if (mood !== "celebrate" && mood !== "cheerful") return null;
  const opacity = mood === "celebrate" ? 1 : 0.65;
  if (side === "right") {
    return (
      <g stroke="#F5B82E" strokeWidth="5" strokeLinecap="round" opacity={opacity}>
        <line x1="172" y1="88" x2="185" y2="81" />
        <line x1="176" y1="105" x2="190" y2="105" />
        <line x1="172" y1="122" x2="185" y2="128" />
      </g>
    );
  }
  return (
    <g stroke="#F5B82E" strokeWidth="5" strokeLinecap="round" opacity={opacity}>
      <line x1="27" y1="88" x2="14" y2="81" />
      <line x1="23" y1="105" x2="9" y2="105" />
      <line x1="27" y1="122" x2="14" y2="128" />
    </g>
  );
}

function SproutTop({
  uid,
  shiftX = 0,
  flip = false,
}: {
  uid: string;
  shiftX?: number;
  flip?: boolean;
}) {
  return (
    <g className="finny-sprout" transform={`translate(${shiftX}, 0)`}>
      <g transform={`translate(100,52) scale(${flip ? -1 : 1},1) translate(-100,-52)`}>
        <path
          d="M100 58 Q99 44 101 35"
          stroke="#1E6B45"
          strokeWidth="6.5"
          strokeLinecap="round"
          fill="none"
        />
        <path
          d="M99 44 C73 44, 53 28, 57 10 C82 9, 98 23, 99 44 Z"
          fill={`url(#${uid}-leaf-l)`}
        />
        <path
          d="M95 41 Q78 27 65 17"
          stroke="#185E39"
          strokeWidth="2.3"
          strokeLinecap="round"
          fill="none"
          opacity="0.6"
        />
        <path
          d="M101 44 C106 16, 132 3, 159 11 C154 37, 131 51, 101 44 Z"
          fill={`url(#${uid}-leaf-r)`}
        />
        <path
          d="M106 41 Q128 25 149 16"
          stroke="#145331"
          strokeWidth="2.5"
          strokeLinecap="round"
          fill="none"
          opacity="0.6"
        />
      </g>
    </g>
  );
}

function FaceFeatures({
  mood,
  offsetX = 0,
  scaleLeft = 1,
  scaleRight = 1,
  lookOffset,
}: {
  mood: FinnyMood;
  offsetX?: number;
  scaleLeft?: number;
  scaleRight?: number;
  lookOffset?: { x: number; y: number };
}) {
  const lx = 78 + offsetX;
  const rx = 122 + offsetX;
  const mx = 100 + offsetX;
  const scanShift = mood === "scanning" ? 2.5 : 0;
  const px = lookOffset?.x ?? 0;
  const py = lookOffset?.y ?? 0;

  return (
    <>
      {mood === "mindful" ? (
        <>
          <path d={`M${lx - 6} 91 Q${lx} 88 ${lx + 6} 86`} stroke="#B89F6D" strokeWidth="3.4" strokeLinecap="round" fill="none" />
          <path d={`M${rx - 6} 86 Q${rx} 88 ${rx + 6} 91`} stroke="#B89F6D" strokeWidth="3.4" strokeLinecap="round" fill="none" />
        </>
      ) : mood === "celebrate" ? (
        <>
          <path d={`M${lx - 7} 87 Q${lx} 81 ${lx + 7} 87`} stroke="#C5AF82" strokeWidth="3.4" strokeLinecap="round" fill="none" />
          <path d={`M${rx - 7} 87 Q${rx} 81 ${rx + 7} 87`} stroke="#C5AF82" strokeWidth="3.4" strokeLinecap="round" fill="none" />
        </>
      ) : (
        <>
          <path d={`M${lx - 6} 90 Q${lx} 85 ${lx + 6} 90`} stroke="#C5AF82" strokeWidth="3.2" strokeLinecap="round" fill="none" />
          <path d={`M${rx - 6} 90 Q${rx} 85 ${rx + 6} 90`} stroke="#C5AF82" strokeWidth="3.2" strokeLinecap="round" fill="none" />
        </>
      )}

      <ellipse cx={lx - 10 * scaleLeft} cy="120" rx={Number((10 * scaleLeft).toFixed(1))} ry="5.8" fill="#F4A398" opacity="0.62" />
      <ellipse cx={rx + 10 * scaleRight} cy="120" rx={Number((10 * scaleRight).toFixed(1))} ry="5.8" fill="#F4A398" opacity="0.62" />

      {mood === "secret" ? (
        <g className="finny-eyes">
          <path d={`M${lx - 8} 106 Q${lx} 114 ${lx + 8} 106`} stroke="#182A22" strokeWidth="3.8" strokeLinecap="round" fill="none" />
          <path d={`M${rx - 8} 106 Q${rx} 114 ${rx + 8} 106`} stroke="#182A22" strokeWidth="3.8" strokeLinecap="round" fill="none" />
        </g>
      ) : (
        <g className="finny-eyes">
          <g
            style={{
              transform: `translate(${px}px, ${py}px)`,
              transition: "transform 150ms cubic-bezier(0.22, 1, 0.36, 1)",
            }}
          >
            <ellipse cx={lx + scanShift} cy="107" rx={Number((6.4 * scaleLeft).toFixed(1))} ry="8.5" fill="#182A22" />
            <circle cx={lx - 1.8 * scaleLeft + scanShift} cy="103.5" r={Number((2.5 * scaleLeft).toFixed(1))} fill="#FFFFFF" />
            <circle cx={lx + 2 * scaleLeft + scanShift} cy="110.5" r={Number((1.1 * scaleLeft).toFixed(1))} fill="#FFFFFF" opacity="0.85" />

            <ellipse cx={rx + scanShift} cy="107" rx={Number((6.4 * scaleRight).toFixed(1))} ry="8.5" fill="#182A22" />
            <circle cx={rx - 1.8 * scaleRight + scanShift} cy="103.5" r={Number((2.5 * scaleRight).toFixed(1))} fill="#FFFFFF" />
            <circle cx={rx + 2 * scaleRight + scanShift} cy="110.5" r={Number((1.1 * scaleRight).toFixed(1))} fill="#FFFFFF" opacity="0.85" />
          </g>
        </g>
      )}

      {mood === "mindful" ? (
        <path d={`M${mx - 7} 123 Q${mx} 120 ${mx + 7} 123`} stroke="#21352C" strokeWidth="3.4" strokeLinecap="round" fill="none" />
      ) : mood === "secret" ? (
        <path d={`M${mx - 7} 120 Q${mx} 126 ${mx + 7} 120`} stroke="#21352C" strokeWidth="3.3" strokeLinecap="round" fill="none" />
      ) : mood === "scanning" ? (
        <>
          <ellipse cx={mx + 1} cy="123" rx="4.5" ry="5.2" fill="#21352C" />
          <ellipse cx={mx + 1} cy="124.5" rx="2.8" ry="2.4" fill="#EB7D73" />
        </>
      ) : mood === "celebrate" ? (
        <>
          <path d={`M${mx - 11} 117 C${mx - 11} 134, ${mx + 11} 134, ${mx + 11} 117 Z`} fill="#21352C" />
          <path d={`M${mx - 7.5} 124 Q${mx} 133 ${mx + 7.5} 124 Q${mx} 120 ${mx - 7.5} 124 Z`} fill="#F08278" />
        </>
      ) : (
        <>
          <path d={`M${mx - 9} 118 C${mx - 9} 131, ${mx + 9} 131, ${mx + 9} 118 Z`} fill="#21352C" />
          <path d={`M${mx - 6} 124 Q${mx} 130 ${mx + 6} 124 Q${mx} 121 ${mx - 6} 124 Z`} fill="#EB7D73" />
          <path d={`M${mx - 9.5} 118 Q${mx} 122 ${mx + 9.5} 118`} stroke="#21352C" strokeWidth="3.2" strokeLinecap="round" fill="none" />
        </>
      )}
    </>
  );
}

function CoinRp({
  uid,
  cx,
  cy,
  rx,
  ry,
  edgeShift = 0,
}: {
  uid: string;
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  edgeShift?: number;
}) {
  return (
    <g>
      {edgeShift !== 0 ? (
        <ellipse cx={cx + edgeShift} cy={cy + 1} rx={rx} ry={ry} fill="#B8650A" />
      ) : null}
      <ellipse cx={cx} cy={cy} rx={rx} ry={ry} fill={`url(#${uid}-coin-rim)`} stroke="#C9730E" strokeWidth="2" />
      <ellipse
        cx={cx}
        cy={cy}
        rx={Number((rx * 0.76).toFixed(1))}
        ry={Number((ry * 0.76).toFixed(1))}
        fill={`url(#${uid}-coin-face)`}
        stroke="#FFF3B0"
        strokeWidth="1.5"
      />
      <text
        x={cx}
        y={cy + 6}
        textAnchor="middle"
        fontFamily="var(--font-sans), system-ui, sans-serif"
        fontSize={rx < 21 ? 14 : 16}
        fontWeight="800"
        fill="#8A4B06"
      >
        Rp
      </text>
    </g>
  );
}

/**
 * Multi-angle inline SVG rig for Finny (AC-TACT-10).
 * ~3.8 KB gzipped, zero network image requests, and 0% idle CPU.
 */
export function FinnyMascot({
  angle = "front",
  mood = "cheerful",
  lookOffset,
  interactive = false,
  label,
  onTap,
  className,
}: FinnyMascotProps) {
  const rawId = useId();
  const uid = `finny-${rawId.replace(/:/g, "")}`;
  const [bouncing, setBouncing] = useState(false);
  const [blinking, setBlinking] = useState(false);
  const timersRef = useRef<number[]>([]);

  useEffect(() => {
    return () => {
      for (const timer of timersRef.current) window.clearTimeout(timer);
    };
  }, []);

  const triggerReaction = () => {
    if (!interactive) return;
    triggerHaptic(6);
    onTap?.();
    for (const timer of timersRef.current) window.clearTimeout(timer);
    timersRef.current = [];
    setBouncing(false);
    window.requestAnimationFrame(() => {
      setBouncing(true);
      timersRef.current.push(
        window.setTimeout(() => setBlinking(true), 140),
        window.setTimeout(() => setBlinking(false), 270),
        window.setTimeout(() => setBouncing(false), 580),
      );
    });
  };

  const viewBox = angle === "peeking" ? "0 0 200 175" : "0 0 200 200";
  const a11yProps = label
    ? ({ role: "img", "aria-label": label } as const)
    : ({ "aria-hidden": true } as const);

  const svgElement = (
    <svg
      viewBox={viewBox}
      className={cn(
        "overflow-visible select-none",
        bouncing && "finny-bouncing",
        blinking && "finny-blinking",
        !interactive && className,
        interactive && "h-full w-full",
      )}
      {...a11yProps}
    >
      <FinnyDefs uid={uid} />

      {angle === "front" ? (
        <>
          <ellipse cx="100" cy="186" rx="48" ry="7.5" fill="rgba(22,118,79,0.16)" />
          <g className="finny-body-rig">
            <CheerRays mood={mood} side="left" />
            {mood === "celebrate" ? <CheerRays mood={mood} side="right" /> : null}
            <SproutTop uid={uid} />
            <path d="M58 144 C56 168, 68 181, 100 181 C132 181, 144 168, 142 144 Z" fill={`url(#${uid}-tunic)`} />
            <path d="M100 48 C55 48, 34 74, 34 108 C34 142, 58 160, 100 160 C142 160, 166 142, 166 108 C166 74, 145 48, 100 48 Z" fill={`url(#${uid}-hood)`} />
            <path d="M54 67 C70 55, 95 52, 122 55" stroke="#E2F2E4" strokeWidth="3" strokeLinecap="round" fill="none" opacity="0.55" />
            <path d="M100 66 C67 66, 49 85, 49 112 C49 138, 69 152, 100 152 C131 152, 151 138, 151 112 C151 85, 133 66, 100 66 Z" fill={`url(#${uid}-hood-rim)`} />
            <path d="M100 69 C69 69, 52 87, 52 113 C52 137, 71 150, 100 150 C129 150, 148 137, 148 113 C148 87, 131 69, 100 69 Z" fill={`url(#${uid}-face)`} />
            <FaceFeatures mood={mood} lookOffset={lookOffset} />
            {mood === "secret" ? (
              <>
                <path d="M56 150 C52 134, 62 120, 74 114" stroke="#2B865B" strokeWidth="15" strokeLinecap="round" fill="none" />
                <path d="M144 150 C148 134, 138 120, 126 114" stroke="#2B865B" strokeWidth="15" strokeLinecap="round" fill="none" />
                <ellipse cx="76" cy="114" rx="12" ry="9.5" fill={`url(#${uid}-paw)`} stroke="#C8B68A" strokeWidth="1.3" />
                <ellipse cx="124" cy="114" rx="12" ry="9.5" fill={`url(#${uid}-paw)`} stroke="#C8B68A" strokeWidth="1.3" />
              </>
            ) : (
              <>
                <path d="M58 148 C56 162, 74 169, 98 164" stroke="#2B865B" strokeWidth="16" strokeLinecap="round" fill="none" />
                <CoinRp uid={uid} cx={125} cy={158} rx={24} ry={24} />
                <ellipse cx="99" cy="161" rx="10.5" ry="9" fill={`url(#${uid}-paw)`} stroke="#C8B68A" strokeWidth="1.2" />
                <ellipse cx="150" cy="158" rx="9.5" ry="10.5" fill={`url(#${uid}-paw)`} stroke="#C8B68A" strokeWidth="1.2" />
              </>
            )}
          </g>
        </>
      ) : null}

      {angle === "threeQuarterLeft" ? (
        <>
          <ellipse cx="102" cy="186" rx="46" ry="7.5" fill="rgba(22,118,79,0.16)" />
          <g className="finny-body-rig">
            <CheerRays mood={mood} side="left" />
            <SproutTop uid={uid} shiftX={6} flip />
            <path d="M62 144 C60 168, 72 181, 104 181 C136 181, 146 167, 143 144 Z" fill={`url(#${uid}-tunic)`} />
            <path d="M105 48 C60 48, 36 74, 36 108 C36 141, 58 160, 103 160 C146 160, 170 140, 170 107 C170 73, 147 48, 105 48 Z" fill={`url(#${uid}-hood)`} />
            <path d="M148 70 C159 88, 160 124, 146 146" stroke="#588460" strokeWidth="2.2" strokeLinecap="round" fill="none" opacity="0.45" />
            <path d="M89 67 C59 67, 42 86, 42 112 C42 137, 59 151, 89 151 C120 151, 138 137, 138 112 C138 86, 120 67, 89 67 Z" fill={`url(#${uid}-hood-rim)`} />
            <path d="M89 70 C61 70, 44 88, 44 113 C44 136, 61 149, 89 149 C118 149, 135 136, 135 113 C135 88, 118 70, 89 70 Z" fill={`url(#${uid}-face)`} />
            <FaceFeatures mood={mood} offsetX={-14} scaleLeft={0.82} scaleRight={1.05} lookOffset={lookOffset} />
            <CoinRp uid={uid} cx={76} cy={158} rx={20} ry={23.5} edgeShift={4} />
            <path d="M138 149 C132 163, 116 168, 98 163" stroke="#2B865B" strokeWidth="15" strokeLinecap="round" fill="none" />
            <ellipse cx="96" cy="161" rx="10" ry="8.8" fill={`url(#${uid}-paw)`} stroke="#C8B68A" strokeWidth="1.2" />
            <ellipse cx="55" cy="157" rx="8.5" ry="9.8" fill={`url(#${uid}-paw)`} stroke="#C8B68A" strokeWidth="1.2" />
          </g>
        </>
      ) : null}

      {angle === "threeQuarterRight" ? (
        <>
          <ellipse cx="98" cy="186" rx="46" ry="7.5" fill="rgba(22,118,79,0.16)" />
          <g className="finny-body-rig">
            <CheerRays mood={mood} side="right" />
            <SproutTop uid={uid} shiftX={-6} />
            <path d="M57 144 C54 167, 64 181, 96 181 C128 181, 140 168, 138 144 Z" fill={`url(#${uid}-tunic)`} />
            <path d="M95 48 C53 48, 30 73, 30 107 C30 140, 54 160, 97 160 C142 160, 164 141, 164 108 C164 74, 140 48, 95 48 Z" fill={`url(#${uid}-hood)`} />
            <path d="M52 70 C41 88, 40 124, 54 146" stroke="#588460" strokeWidth="2.2" strokeLinecap="round" fill="none" opacity="0.45" />
            <path d="M111 67 C80 67, 62 86, 62 112 C62 137, 80 151, 111 151 C141 151, 158 137, 158 112 C158 86, 141 67, 111 67 Z" fill={`url(#${uid}-hood-rim)`} />
            <path d="M111 70 C82 70, 65 88, 65 113 C65 136, 82 149, 111 149 C139 149, 156 136, 156 113 C156 88, 139 70, 111 70 Z" fill={`url(#${uid}-face)`} />
            <FaceFeatures mood={mood} offsetX={14} scaleLeft={1.05} scaleRight={0.82} lookOffset={lookOffset} />
            <path d="M60 151 C40 145, 29 133, 31 120" stroke="#2D8B5F" strokeWidth="15" strokeLinecap="round" fill="none" />
            <ellipse cx="31" cy="116" rx="9.5" ry="8.8" fill={`url(#${uid}-paw)`} stroke="#C8B68A" strokeWidth="1.2" />
            <path d="M17 111 Q15 120 20 127" stroke="#65C78B" strokeWidth="2.4" strokeLinecap="round" fill="none" opacity="0.75" />
            <CoinRp uid={uid} cx={128} cy={158} rx={20} ry={23.5} edgeShift={-4} />
            <ellipse cx="108" cy="161" rx="10" ry="8.8" fill={`url(#${uid}-paw)`} stroke="#C8B68A" strokeWidth="1.2" />
          </g>
        </>
      ) : null}

      {angle === "side" ? (
        <>
          <ellipse cx="96" cy="186" rx="42" ry="7" fill="rgba(22,118,79,0.16)" />
          <g className="finny-body-rig">
            {mood === "scanning" ? (
              <polygon points="152,110 195,88 195,140" fill="#22C55E" opacity="0.18" />
            ) : null}
            <g className="finny-sprout">
              <path d="M94 54 Q90 40 86 31" stroke="#1E6B45" strokeWidth="6.5" strokeLinecap="round" fill="none" />
              <path d="M88 40 C62 34, 40 18, 43 5 C69 6, 86 19, 88 40 Z" fill={`url(#${uid}-leaf-l)`} />
              <path d="M84 38 Q64 24 51 12" stroke="#185E39" strokeWidth="2.2" strokeLinecap="round" fill="none" opacity="0.6" />
              <path d="M91 42 C95 17, 117 6, 141 13 C135 35, 115 47, 91 42 Z" fill={`url(#${uid}-leaf-r)`} />
            </g>
            <path d="M66 145 C63 168, 72 181, 98 181 C122 181, 130 168, 126 145 Z" fill={`url(#${uid}-tunic)`} />
            <path d="M112 68 C139 70, 152 89, 151 110 C155 116, 153 125, 148 130 C143 143, 129 149, 111 149 Z" fill={`url(#${uid}-face)`} stroke="#DFCE9F" strokeWidth="1.4" />
            <path
              d="M94 48 C50 48, 31 76, 33 110 C35 143, 60 160, 100 160 C114 160, 125 156, 131 148 C113 145, 104 128, 104 108 C104 86, 113 69, 128 65 C120 54, 108 48, 94 48 Z"
              fill={`url(#${uid}-hood)`}
            />
            <path d="M126 66 C111 71, 103 87, 103 108 C103 128, 112 144, 129 148" stroke="#5E8B66" strokeWidth="2.6" strokeLinecap="round" fill="none" />
            <path d="M74 64 C58 90, 58 126, 76 149" stroke="#5B8863" strokeWidth="2.2" strokeLinecap="round" fill="none" opacity="0.45" />
            <path d="M127 90 Q134 85 140 89" stroke="#C5AF82" strokeWidth="3.2" strokeLinecap="round" fill="none" />
            <g className="finny-eyes">
              <ellipse cx="135" cy="106" rx="5.0" ry="8.2" fill="#182A22" />
              <circle cx="137" cy="102.5" r="2.2" fill="#FFFFFF" />
            </g>
            <ellipse cx="138" cy="120" rx="8.2" ry="5.2" fill="#F4A398" opacity="0.65" />
            <path d="M150 121 Q143 127 137 121" stroke="#21352C" strokeWidth="3.1" strokeLinecap="round" fill="none" />
            <path d="M96 156 C112 161, 126 161, 138 156" stroke="#2D8B5F" strokeWidth="15" strokeLinecap="round" fill="none" />
            <CoinRp uid={uid} cx={156} cy={152} rx={19} ry={22} edgeShift={-3} />
            <ellipse cx="139" cy="156" rx="9.5" ry="8.5" fill={`url(#${uid}-paw)`} stroke="#C8B68A" strokeWidth="1.2" />
          </g>
        </>
      ) : null}

      {angle === "peeking" ? (
        <g className="finny-body-rig">
          <SproutTop uid={uid} />
          <clipPath id={`${uid}-ledge-clip`}>
            <rect x="0" y="0" width="200" height="146" />
          </clipPath>
          <g clipPath={`url(#${uid}-ledge-clip)`}>
            <path d="M100 54 C55 54, 34 80, 34 114 C34 148, 58 166, 100 166 C142 166, 166 148, 166 114 C166 80, 145 54, 100 54 Z" fill={`url(#${uid}-hood)`} />
            <path d="M100 72 C68 72, 50 91, 50 118 C50 144, 70 158, 100 158 C130 158, 150 144, 150 118 C150 91, 132 72, 100 72 Z" fill={`url(#${uid}-hood-rim)`} />
            <path d="M100 75 C70 75, 53 93, 53 119 C53 143, 72 156, 100 156 C128 156, 147 143, 147 119 C147 93, 130 75, 100 75 Z" fill={`url(#${uid}-face)`} />
            <path d="M72 99 Q78 94 84 99" stroke="#C5AF82" strokeWidth="3.2" strokeLinecap="round" fill="none" />
            <path d="M116 99 Q122 94 128 99" stroke="#C5AF82" strokeWidth="3.2" strokeLinecap="round" fill="none" />
            <ellipse cx="67" cy="131" rx="10" ry="5.5" fill="#F4A398" opacity="0.65" />
            <ellipse cx="133" cy="131" rx="10" ry="5.5" fill="#F4A398" opacity="0.65" />
            <g className="finny-eyes">
              <ellipse cx="78" cy="117" rx="6.6" ry="8.8" fill="#182A22" />
              <circle cx="76" cy="113.5" r="2.6" fill="#FFFFFF" />
              <circle cx="80" cy="120.5" r="1.1" fill="#FFFFFF" />
              <ellipse cx="122" cy="117" rx="6.6" ry="8.8" fill="#182A22" />
              <circle cx="120" cy="113.5" r="2.6" fill="#FFFFFF" />
              <circle cx="124" cy="120.5" r="1.1" fill="#FFFFFF" />
            </g>
            <path d="M93 132 Q100 138 107 132" stroke="#21352C" strokeWidth="3.2" strokeLinecap="round" fill="none" />
          </g>
          <line x1="18" y1="146" x2="182" y2="146" stroke="currentColor" strokeWidth="3" strokeLinecap="round" opacity="0.28" />
          <ellipse cx="58" cy="147" rx="13" ry="9.5" fill={`url(#${uid}-paw)`} stroke="#C8B68A" strokeWidth="1.4" />
          <line x1="54" y1="149" x2="54" y2="154" stroke="#C8B68A" strokeWidth="1.4" strokeLinecap="round" />
          <line x1="62" y1="149" x2="62" y2="154" stroke="#C8B68A" strokeWidth="1.4" strokeLinecap="round" />
          <ellipse cx="142" cy="147" rx="13" ry="9.5" fill={`url(#${uid}-paw)`} stroke="#C8B68A" strokeWidth="1.4" />
          <line x1="138" y1="149" x2="138" y2="154" stroke="#C8B68A" strokeWidth="1.4" strokeLinecap="round" />
          <line x1="146" y1="149" x2="146" y2="154" stroke="#C8B68A" strokeWidth="1.4" strokeLinecap="round" />
        </g>
      ) : null}

      {angle === "back" ? (
        <>
          <ellipse cx="100" cy="186" rx="46" ry="7.5" fill="rgba(22,118,79,0.16)" />
          <g className="finny-body-rig">
            <SproutTop uid={uid} shiftX={-3} flip />
            <path d="M58 143 C55 167, 67 181, 100 181 C133 181, 145 167, 142 143 Z" fill={`url(#${uid}-tunic)`} />
            <path d="M74 156 Q100 166 126 156" stroke="#65C78B" strokeWidth="4" strokeLinecap="round" fill="none" opacity="0.5" />
            <path d="M145 92 C160 98, 163 122, 149 138 Z" fill={`url(#${uid}-face)`} />
            <ellipse cx="154" cy="121" rx="4.5" ry="3.5" fill="#F4A398" opacity="0.65" />
            <path d="M98 48 C54 48, 33 74, 33 108 C33 142, 57 160, 98 160 C138 160, 159 142, 159 108 C159 74, 139 48, 98 48 Z" fill={`url(#${uid}-hood)`} />
            <path d="M96 52 C90 88, 90 126, 96 158" stroke="#5A8762" strokeWidth="2.6" strokeDasharray="5 4" strokeLinecap="round" fill="none" opacity="0.65" />
            <path d="M54 68 C68 56, 90 53, 114 55" stroke="#E2F2E4" strokeWidth="3" strokeLinecap="round" fill="none" opacity="0.5" />
            <CoinRp uid={uid} cx={148} cy={156} rx={17} ry={20} edgeShift={-3} />
            <path d="M132 148 C140 156, 144 159, 147 158" stroke="#2D8B5F" strokeWidth="13" strokeLinecap="round" fill="none" />
          </g>
        </>
      ) : null}
    </svg>
  );

  if (!interactive) {
    return svgElement;
  }

  return (
    <button
      type="button"
      onClick={triggerReaction}
      aria-label={label ?? "Sapa maskot Finny"}
      className={cn(
        "inline-flex items-center justify-center rounded-2xl transition-transform duration-150 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring",
        className,
      )}
    >
      {svgElement}
    </button>
  );
}
