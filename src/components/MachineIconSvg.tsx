import React from 'react';
import { ToolType } from '../game/types';

export const ShiftLogoSvg: React.FC<{ compact?: boolean }> = ({ compact = false }) => {
  if (compact) {
    return (
      <svg width="112" height="26" viewBox="0 0 112 26" fill="none" aria-label="SHIFT // 5">
        <rect x="1" y="3" width="20" height="20" rx="4" fill="#1E293B" stroke="#F59E0B" strokeWidth="1.75" />
        <path d="M6 16.5L11 8.5L16 16.5H6Z" fill="#F59E0B" />
        <text
          x="28"
          y="18.5"
          fill="#F8FAFC"
          fontFamily="Archivo, system-ui, sans-serif"
          fontWeight="800"
          fontSize="16"
          letterSpacing="0.06em"
        >
          SHIFT
        </text>
        <path d="M84 19L89 6M91 19L96 6" stroke="#F59E0B" strokeWidth="2.2" strokeLinecap="round" />
        <text
          x="99"
          y="18.5"
          fill="#F59E0B"
          fontFamily="JetBrains Mono, monospace"
          fontWeight="700"
          fontSize="16"
        >
          5
        </text>
      </svg>
    );
  }

  return (
    <svg
      width="320"
      height="74"
      viewBox="0 0 320 74"
      fill="none"
      className="max-w-full h-auto"
      aria-label="SHIFT // 5"
    >
      {/* Blueprint geometric emblem */}
      <rect x="2" y="9" width="54" height="54" rx="10" fill="#131F35" stroke="#F59E0B" strokeWidth="2.5" />
      <path d="M12 22H46M12 36H46M12 50H46" stroke="#1E3354" strokeWidth="1.5" />
      <path d="M16 47L29 21L42 47H16Z" fill="#F59E0B" />
      <circle cx="29" cy="39" r="5" fill="#0F172A" />

      {/* Wordmark */}
      <text
        x="72"
        y="48"
        fill="#F8FAFC"
        fontFamily="Archivo, system-ui, sans-serif"
        fontWeight="800"
        fontSize="44"
        letterSpacing="0.05em"
      >
        SHIFT
      </text>
      <path d="M226 52L241 18M244 52L259 18" stroke="#F59E0B" strokeWidth="5" strokeLinecap="round" />
      <text
        x="266"
        y="50"
        fill="#F59E0B"
        fontFamily="JetBrains Mono, monospace"
        fontWeight="700"
        fontSize="46"
      >
        5
      </text>
      <text
        x="74"
        y="66"
        fill="#94A3B8"
        fontFamily="Plus Jakarta Sans, system-ui, sans-serif"
        fontWeight="600"
        fontSize="11.5"
        letterSpacing="0.16em"
      >
        DAILY 5-MINUTE FACTORY SPRINT
      </text>
    </svg>
  );
};

export const MachineIconSvg: React.FC<{ tool: ToolType; size?: number }> = ({
  tool,
  size = 24,
}) => {
  switch (tool) {
    case 'belt':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <rect x="2" y="5" width="20" height="14" rx="2" fill="#172235" stroke="#64748B" strokeWidth="1.6" />
          <path d="M7 9L10.5 12L7 15M13.5 9L17 12L13.5 15" stroke="#38BDF8" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case 'splitter':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <rect x="3" y="3" width="18" height="18" rx="3" fill="#1E293B" stroke="#F59E0B" strokeWidth="1.6" />
          <path d="M5 12H16M12 6V18" stroke="#FCD34D" strokeWidth="1.8" strokeLinecap="round" />
          <path d="M15 9.5L18.5 12L15 14.5" fill="#F59E0B" />
          <path d="M9.5 7.5L12 4.5L14.5 7.5M9.5 16.5L12 19.5L14.5 16.5" fill="#38BDF8" />
        </svg>
      );
    case 'cutter':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <rect x="5" y="2" width="14" height="20" rx="3" fill="#1E293B" stroke="#FB923C" strokeWidth="1.6" />
          <line x1="7" y1="12" x2="17" y2="12" stroke="#FACC15" strokeWidth="2" strokeDasharray="3 2" />
          <path d="M14 6.5L17.5 8L14 9.5M14 14.5L17.5 16L14 17.5" fill="#FB923C" />
        </svg>
      );
    case 'rotator':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <rect x="3" y="3" width="18" height="18" rx="4" fill="#1E293B" stroke="#38BDF8" strokeWidth="1.6" />
          <path d="M16 12A4.5 4.5 0 1 1 13.5 7.9" stroke="#38BDF8" strokeWidth="2" strokeLinecap="round" />
          <path d="M13.5 5.5L16.5 8L13 10" fill="#38BDF8" />
        </svg>
      );
    case 'painter':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <rect x="3" y="3" width="18" height="18" rx="4" fill="#1E293B" stroke="#A855F7" strokeWidth="1.6" />
          <circle cx="12" cy="12" r="4.2" fill="#A855F7" stroke="#F8FAFC" strokeWidth="1.3" />
          <rect x="10" y="1" width="4" height="3" rx="1" fill="#C084FC" />
          <rect x="10" y="20" width="4" height="3" rx="1" fill="#C084FC" />
        </svg>
      );
    case 'stacker':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <rect x="2" y="5" width="20" height="14" rx="3" fill="#1E293B" stroke="#10B981" strokeWidth="1.6" />
          <line x1="11" y1="6" x2="11" y2="18" stroke="#334155" strokeWidth="1.4" />
          <rect x="13.5" y="8" width="6" height="8" rx="1" stroke="#34D399" strokeWidth="1.5" />
          <rect x="15" y="3" width="3" height="3" rx="0.5" fill="#34D399" />
        </svg>
      );
    case 'trash':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <rect x="3" y="3" width="18" height="18" rx="3" fill="#23161E" stroke="#EF4444" strokeWidth="1.6" />
          <path d="M8 8L16 16M16 8L8 16" stroke="#F87171" strokeWidth="2.1" strokeLinecap="round" />
        </svg>
      );
    case 'bulldoze':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M4 7H20M9 7V5C9 4.45 9.45 4 10 4H14C14.55 4 15 4.45 15 5V7M6 7L7 19C7 19.55 7.45 20 8 20H16C16.55 20 17 19.55 17 19L18 7" stroke="#F87171" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M10 11V16M14 11V16" stroke="#F87171" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
      );
  }
};
