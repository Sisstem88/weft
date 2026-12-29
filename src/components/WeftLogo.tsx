import React from 'react';

interface WeftLogoProps {
  className?: string;
}

/**
 * Theme-reactive 4-strand woven Weft logo.
 * Each strand maps to a theme colour token (--logo-strand-1..4) so 2-, 3-, and
 * 4-colour Sanzo Wada palettes colour every horizontal weft and vertical warp line.
 */
export const WeftLogo: React.FC<WeftLogoProps> = ({ className = 'w-[30px] h-[30px]' }) => {
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-label="Weft"
      role="img"
    >
      {/* Rounded container tile matching the active surface elevation */}
      <rect
        x="1.5"
        y="1.5"
        width="61"
        height="61"
        rx="13"
        fill="var(--bg-elev)"
        stroke="var(--border-strong)"
        strokeWidth="2.5"
      />

      {/* Strand 2 (Left vertical warp — full base pass) */}
      <path
        d="M22.5 11 C26.5 21 26.5 26 23 33 C19.5 40 19.5 45 23.5 53"
        stroke="var(--logo-strand-2, var(--accent-secondary))"
        strokeWidth="5.8"
        strokeLinecap="round"
      />

      {/* Strand 4 (Right vertical warp — full base pass) */}
      <path
        d="M41.5 11 C45.5 21 45.5 26 42 33 C38.5 40 38.5 45 42.5 53"
        stroke="var(--logo-strand-4, var(--tone-warning))"
        strokeWidth="5.8"
        strokeLinecap="round"
      />

      {/* Cutout + Strand 1 (Top horizontal weft — passes OVER left warp, UNDER right warp) */}
      <path
        d="M11 23 C20 19.5 27 19.5 34 22.8 C40 25.5 46 25.5 53 22.5"
        stroke="var(--bg-elev)"
        strokeWidth="9.2"
        strokeLinecap="round"
      />
      <path
        d="M11 23 C20 19.5 27 19.5 34 22.8 C40 25.5 46 25.5 53 22.5"
        stroke="var(--logo-strand-1, var(--accent-primary))"
        strokeWidth="5.8"
        strokeLinecap="round"
      />

      {/* Right vertical warp crosses OVER top horizontal weft */}
      <path
        d="M44.2 18.5 C44.8 22.2 44.3 25.8 43 29"
        stroke="var(--bg-elev)"
        strokeWidth="9.2"
        strokeLinecap="butt"
      />
      <path
        d="M43.8 17.5 C45 21.5 44.6 26 42.6 30"
        stroke="var(--logo-strand-4, var(--tone-warning))"
        strokeWidth="5.8"
        strokeLinecap="round"
      />

      {/* Cutout + Strand 3 (Bottom horizontal weft — passes UNDER left warp, OVER right warp) */}
      <path
        d="M11 41.5 C20 38 27 38 34 41.2 C40 44 46 44 53 41"
        stroke="var(--bg-elev)"
        strokeWidth="9.2"
        strokeLinecap="round"
      />
      <path
        d="M11 41.5 C20 38 27 38 34 41.2 C40 44 46 44 53 41"
        stroke="var(--logo-strand-3, var(--tone-positive))"
        strokeWidth="5.8"
        strokeLinecap="round"
      />

      {/* Left vertical warp crosses OVER bottom horizontal weft */}
      <path
        d="M21.4 36.2 C20.1 39.8 20.1 43.2 21.6 47"
        stroke="var(--bg-elev)"
        strokeWidth="9.2"
        strokeLinecap="butt"
      />
      <path
        d="M21.8 35.2 C20.1 39.5 20.1 43.8 22 48"
        stroke="var(--logo-strand-2, var(--accent-secondary))"
        strokeWidth="5.8"
        strokeLinecap="round"
      />
    </svg>
  );
};
