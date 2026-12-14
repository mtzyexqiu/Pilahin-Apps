import React from 'react';
import { ManeuverIcon as ManeuverKind } from '../services/routingService';

interface Props {
  kind: ManeuverKind;
  size?: number;
  color?: string;
}

const ManeuverIcon: React.FC<Props> = ({ kind, size = 26, color = '#ffffff' }) => {
  const common = {
    viewBox: '0 0 24 24',
    width: size,
    height: size,
    fill: 'none',
    stroke: color,
    strokeWidth: 2.4,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
  };

  switch (kind) {
    case 'left':
    case 'sharp-left':
      return (
        <svg {...common}>
          <polyline points="9 14 4 9 9 4" />
          <path d="M20 20v-7a4 4 0 0 0-4-4H4" />
        </svg>
      );
    case 'right':
    case 'sharp-right':
      return (
        <svg {...common}>
          <polyline points="15 14 20 9 15 4" />
          <path d="M4 20v-7a4 4 0 0 1 4-4h12" />
        </svg>
      );
    case 'slight-left':
      return (
        <svg {...common}>
          <g transform="rotate(-35 12 12)">
            <line x1="12" y1="20" x2="12" y2="5" />
            <polyline points="6 11 12 5 18 11" />
          </g>
        </svg>
      );
    case 'slight-right':
      return (
        <svg {...common}>
          <g transform="rotate(35 12 12)">
            <line x1="12" y1="20" x2="12" y2="5" />
            <polyline points="6 11 12 5 18 11" />
          </g>
        </svg>
      );
    case 'uturn':
      return (
        <svg {...common}>
          <path d="M7 21V9a5 5 0 0 1 10 0v5" />
          <polyline points="13 10 17 14 21 10" />
        </svg>
      );
    case 'roundabout':
      return (
        <svg {...common}>
          <circle cx="12" cy="14" r="4" />
          <line x1="12" y1="18" x2="12" y2="22" />
          <line x1="12" y1="10" x2="12" y2="3" />
          <polyline points="8 6 12 2 16 6" />
        </svg>
      );
    case 'arrive':
      return (
        <svg {...common}>
          <path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z" />
          <circle cx="12" cy="9.5" r="2.5" />
        </svg>
      );
    case 'depart':
    case 'straight':
    default:
      return (
        <svg {...common}>
          <line x1="12" y1="20" x2="12" y2="5" />
          <polyline points="6 11 12 5 18 11" />
        </svg>
      );
  }
};

export default ManeuverIcon;