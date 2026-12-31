"use client";

import clsx from "clsx";

type Mood = "happy" | "surprise" | "wink" | "judge";

export function Mascot({ mood = "happy", size = 96, className }: { mood?: Mood; size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 120 120"
      className={clsx("animate-floaty", className)}
      role="img"
      aria-label="MoMo 吉祥物"
    >
      <ellipse cx="60" cy="108" rx="34" ry="7" fill="#F2D9E4" />
      <path d="M28 46 L24 18 L48 32 Z" fill="#FF8FB1" stroke="#4A3F5C" strokeWidth="3" strokeLinejoin="round" />
      <path d="M92 46 L96 18 L72 32 Z" fill="#FF8FB1" stroke="#4A3F5C" strokeWidth="3" strokeLinejoin="round" />
      <path d="M32 40 L30 26 L42 34 Z" fill="#FFD1E0" />
      <path d="M88 40 L90 26 L78 34 Z" fill="#FFD1E0" />
      <ellipse cx="60" cy="64" rx="42" ry="38" fill="#FFA9C6" stroke="#4A3F5C" strokeWidth="3" />
      <ellipse cx="60" cy="78" rx="26" ry="19" fill="#FFF2F7" />
      <circle cx="38" cy="68" r="6" fill="#FF709E" opacity="0.7" />
      <circle cx="82" cy="68" r="6" fill="#FF709E" opacity="0.7" />
      {mood === "wink" ? (
        <>
          <path d="M40 58 Q46 52 52 58" fill="none" stroke="#4A3F5C" strokeWidth="3" strokeLinecap="round" />
          <circle cx="74" cy="57" r="4.5" fill="#4A3F5C" />
          <circle cx="75.5" cy="55.5" r="1.4" fill="#FFFFFF" />
        </>
      ) : mood === "surprise" ? (
        <>
          <circle cx="46" cy="57" r="5" fill="#4A3F5C" />
          <circle cx="74" cy="57" r="5" fill="#4A3F5C" />
          <circle cx="47.5" cy="55.5" r="1.6" fill="#FFFFFF" />
          <circle cx="75.5" cy="55.5" r="1.6" fill="#FFFFFF" />
          <ellipse cx="60" cy="75" rx="5" ry="7" fill="#4A3F5C" />
        </>
      ) : mood === "judge" ? (
        <>
          <path d="M40 53 L52 59" stroke="#4A3F5C" strokeWidth="3.5" strokeLinecap="round" />
          <path d="M80 53 L68 59" stroke="#4A3F5C" strokeWidth="3.5" strokeLinecap="round" />
          <circle cx="46" cy="61" r="3" fill="#4A3F5C" />
          <circle cx="74" cy="61" r="3" fill="#4A3F5C" />
          <path d="M54 77 Q60 71 66 77" fill="none" stroke="#4A3F5C" strokeWidth="3" strokeLinecap="round" />
        </>
      ) : (
        <>
          <path d="M40 59 Q46 51 52 59" fill="none" stroke="#4A3F5C" strokeWidth="3.5" strokeLinecap="round" />
          <path d="M68 59 Q74 51 80 59" fill="none" stroke="#4A3F5C" strokeWidth="3.5" strokeLinecap="round" />
          <path d="M53 75 Q60 83 67 75" fill="none" stroke="#4A3F5C" strokeWidth="3" strokeLinecap="round" />
        </>
      )}
      <path d="M60 30 l2.2 5.6 L68 38 l-5.8 2.4 L60 46 l-2.2-5.6 L52 38 l5.8-2.4 Z" fill="#FFD66B" stroke="#4A3F5C" strokeWidth="1.5" strokeLinejoin="round" />
    </svg>
  );
}
