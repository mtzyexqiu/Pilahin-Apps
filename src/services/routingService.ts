// Rute jalan asli lewat OSRM (https://project-osrm.org).
// Server demo publik cocok untuk uji coba; untuk produksi sebaiknya pakai server sendiri
// atau layanan berkunci (mis. OpenRouteService) — cukup ganti OSRM_BASE_URL.

import { buildGeometry, haversineMeters, LatLng, projectOnRoute } from './geoService';

export const OSRM_BASE_URL = 'https://router.project-osrm.org';

export type ManeuverIcon =
  | 'depart'
  | 'straight'
  | 'left'
  | 'right'
  | 'slight-left'
  | 'slight-right'
  | 'sharp-left'
  | 'sharp-right'
  | 'uturn'
  | 'roundabout'
  | 'arrive';

export interface RouteStep {
  instruction: string; // mis. "Belok kiri ke Jl. Anggrek"
  streetName: string;
  icon: ManeuverIcon;
  distance: number; // meter (panjang langkah ini)
  duration: number; // detik
  startDist: number; // jarak dari awal rute sampai titik manuver
  location: LatLng;
}

export interface RouteResult {
  coords: LatLng[];
  distanceMeters: number;
  durationSec: number;
  steps: RouteStep[];
  source: 'osrm' | 'straight';
}

interface OsrmStep {
  distance: number;
  duration: number;
  name?: string;
  maneuver: {
    type: string;
    modifier?: string;
    location: [number, number];
    exit?: number;
  };
}

function modifierToIcon(modifier?: string): ManeuverIcon {
  switch (modifier) {
    case 'left':
      return 'left';
    case 'right':
      return 'right';
    case 'slight left':
      return 'slight-left';
    case 'slight right':
      return 'slight-right';
    case 'sharp left':
      return 'sharp-left';
    case 'sharp right':
      return 'sharp-right';
    case 'uturn':
      return 'uturn';
    default:
      return 'straight';
  }
}

function modifierToWord(modifier?: string): string {
  switch (modifier) {
    case 'left':
      return 'kiri';
    case 'right':
      return 'kanan';
    case 'slight left':
      return 'serong kiri';
    case 'slight right':
      return 'serong kanan';
    case 'sharp left':
      return 'tajam ke kiri';
    case 'sharp right':
      return 'tajam ke kanan';
    default:
      return 'lurus';
  }
}

function buildInstruction(
  type: string,
  modifier: string | undefined,
  name: string,
  exit?: number
): { text: string; icon: ManeuverIcon } {
  const toRoad = name ? ` ke ${name}` : '';
  const onRoad = name ? ` di ${name}` : '';
  const dir = modifierToWord(modifier);

  switch (type) {
    case 'depart':
      return { text: name ? `Mulai berkendara di ${name}` : 'Mulai berkendara', icon: 'depart' };
    case 'arrive':
      return { text: 'Anda tiba di tujuan', icon: 'arrive' };
    case 'turn':
      if (modifier === 'uturn') return { text: `Putar balik${onRoad}`, icon: 'uturn' };
      if (modifier === 'straight') return { text: `Lurus${onRoad}`, icon: 'straight' };
      return { text: `Belok ${dir}${toRoad}`, icon: modifierToIcon(modifier) };
    case 'end of road':
      return { text: `Di ujung jalan, belok ${dir}${toRoad}`, icon: modifierToIcon(modifier) };
    case 'fork':
      return { text: `Ambil jalur ${dir}${toRoad}`, icon: modifierToIcon(modifier) };
    case 'merge':
      return { text: `Bergabung${toRoad}`, icon: modifierToIcon(modifier) };
    case 'on ramp':
    case 'off ramp':
      return { text: `Ambil jalur ${dir}${toRoad}`, icon: modifierToIcon(modifier) };
    case 'roundabout':
    case 'rotary':
    case 'roundabout turn':
      return {
        text: exit ? `Di bundaran, ambil jalan keluar ke-${exit}${toRoad}` : `Masuk bundaran${toRoad}`,
        icon: 'roundabout',
      };
    case 'new name':
    case 'continue':
      if (modifier && modifier !== 'straight') {
        return { text: `Lanjut ${dir}${toRoad}`, icon: modifierToIcon(modifier) };
      }
      return { text: `Lanjut lurus${onRoad}`, icon: 'straight' };
    default:
      return { text: `Lanjut${onRoad || ' lurus'}`, icon: modifierToIcon(modifier) };
  }
}

// Rute cadangan berupa garis lurus (dipakai bila server routing tidak bisa dihubungi)
export function straightLineRoute(from: LatLng, to: LatLng): RouteResult {
  const dist = haversineMeters(from, to);
  const duration = dist / 6.9; // ±25 km/jam
  return {
    coords: [from, to],
    distanceMeters: dist,
    durationSec: duration,
    source: 'straight',
    steps: [
      {
        instruction: 'Menuju lokasi warga',
        streetName: '',
        icon: 'depart',
        distance: dist,
        duration,
        startDist: 0,
        location: from,
      },
      {
        instruction: 'Anda tiba di tujuan',
        streetName: '',
        icon: 'arrive',
        distance: 0,
        duration: 0,
        startDist: dist,
        location: to,
      },
    ],
  };
}

export async function fetchRoute(
  from: LatLng,
  to: LatLng,
  signal?: AbortSignal
): Promise<RouteResult> {
  const url =
    `${OSRM_BASE_URL}/route/v1/driving/${from.lng},${from.lat};${to.lng},${to.lat}` +
    `?overview=full&geometries=geojson&steps=true&alternatives=false`;

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 9000);
  const onAbort = () => controller.abort();
  signal?.addEventListener('abort', onAbort);

  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) throw new Error(`OSRM ${res.status}`);
    const data = await res.json();
    if (data.code !== 'Ok' || !data.routes?.length) throw new Error('Rute tidak ditemukan');

    const route = data.routes[0];
    const coords: LatLng[] = (route.geometry.coordinates as [number, number][]).map(([lng, lat]) => ({
      lat,
      lng,
    }));
    if (coords.length < 2) throw new Error('Geometri rute kosong');

    const geometry = buildGeometry(coords);
    const rawSteps: OsrmStep[] = (route.legs || []).flatMap((leg: { steps: OsrmStep[] }) => leg.steps || []);

    let lastStart = 0;
    const steps: RouteStep[] = rawSteps.map((st) => {
      const loc: LatLng = { lat: st.maneuver.location[1], lng: st.maneuver.location[0] };
      const name = (st.name || '').trim();
      const { text, icon } = buildInstruction(st.maneuver.type, st.maneuver.modifier, name, st.maneuver.exit);
      let startDist = st.maneuver.type === 'arrive' ? geometry.total : projectOnRoute(geometry, loc).distAlong;
      startDist = Math.max(lastStart, startDist);
      lastStart = startDist;
      return {
        instruction: text,
        streetName: name,
        icon,
        distance: st.distance,
        duration: st.duration,
        startDist,
        location: loc,
      };
    });

    return {
      coords: geometry.coords,
      distanceMeters: geometry.total || route.distance,
      durationSec: route.duration,
      steps,
      source: 'osrm',
    };
  } catch (err) {
    if (signal?.aborted) throw err;
    return straightLineRoute(from, to);
  } finally {
    window.clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}