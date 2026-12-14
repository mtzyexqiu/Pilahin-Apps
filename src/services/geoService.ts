// Utilitas GPS & geometri untuk navigasi petugas.
// Semua jarak dalam meter, semua sudut dalam derajat (0 = utara, searah jarum jam).

export interface LatLng {
  lat: number;
  lng: number;
}

export interface GpsFix extends LatLng {
  accuracy: number; // meter
  heading: number | null; // derajat dari utara, null bila tidak diketahui
  speed: number | null; // m/s
  timestamp: number;
}

// Titik cadangan bila GPS tidak tersedia / izin ditolak (pusat Kota Banjar, Jawa Barat)
export const DEFAULT_CENTER: LatLng = { lat: -7.3707, lng: 108.5339 };

const EARTH_RADIUS_M = 6371000;
const toRad = (d: number) => (d * Math.PI) / 180;
const toDeg = (r: number) => (r * 180) / Math.PI;

export function haversineMeters(a: LatLng, b: LatLng): number {
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function bearingDeg(a: LatLng, b: LatLng): number {
  const y = Math.sin(toRad(b.lng - a.lng)) * Math.cos(toRad(b.lat));
  const x =
    Math.cos(toRad(a.lat)) * Math.sin(toRad(b.lat)) -
    Math.sin(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.cos(toRad(b.lng - a.lng));
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

export function offsetByMeters(origin: LatLng, eastM: number, northM: number): LatLng {
  const dLat = toDeg(northM / EARTH_RADIUS_M);
  const dLng = toDeg(eastM / (EARTH_RADIUS_M * Math.cos(toRad(origin.lat))));
  return { lat: origin.lat + dLat, lng: origin.lng + dLng };
}

export function normalizeAngle(deg: number): number {
  let d = deg % 360;
  if (d > 180) d -= 360;
  if (d <= -180) d += 360;
  return d;
}

// Interpolasi sudut lewat jalur terpendek, hasil 0..360
export function lerpAngle(from: number, to: number, t: number): number {
  const diff = normalizeAngle(to - from);
  return (from + diff * t + 360) % 360;
}

export function lerpLatLng(a: LatLng, b: LatLng, t: number): LatLng {
  return { lat: a.lat + (b.lat - a.lat) * t, lng: a.lng + (b.lng - a.lng) * t };
}

export function isValidCoord(lat: unknown, lng: unknown): boolean {
  const la = typeof lat === 'string' ? parseFloat(lat) : (lat as number);
  const ln = typeof lng === 'string' ? parseFloat(lng) : (lng as number);
  if (typeof la !== 'number' || typeof ln !== 'number') return false;
  if (!Number.isFinite(la) || !Number.isFinite(ln)) return false;
  if (la < -90 || la > 90 || ln < -180 || ln > 180) return false;
  if (la === 0 && ln === 0) return false;
  return true;
}

// ---------------------------------------------------------------------------
// Geometri rute
// ---------------------------------------------------------------------------

export interface RouteGeometry {
  coords: LatLng[];
  cum: number[]; // jarak kumulatif (meter) di tiap titik
  total: number;
}

export function buildGeometry(coords: LatLng[]): RouteGeometry {
  const clean: LatLng[] = [];
  for (const c of coords) {
    const last = clean[clean.length - 1];
    if (!last || last.lat !== c.lat || last.lng !== c.lng) clean.push(c);
  }
  const cum: number[] = [0];
  for (let i = 1; i < clean.length; i++) {
    cum.push(cum[i - 1] + haversineMeters(clean[i - 1], clean[i]));
  }
  return { coords: clean, cum, total: cum[cum.length - 1] || 0 };
}

export interface RouteProjection {
  point: LatLng; // titik terdekat di rute
  segIndex: number; // indeks segmen (titik awal segmen)
  distAlong: number; // jarak dari awal rute sampai titik proyeksi
  offRouteM: number; // jarak posisi ke rute
  bearing: number; // arah segmen
}

export function projectOnRoute(g: RouteGeometry, p: LatLng): RouteProjection {
  if (g.coords.length < 2) {
    return { point: g.coords[0] || p, segIndex: 0, distAlong: 0, offRouteM: 0, bearing: 0 };
  }
  const mLat = 111320;
  const mLng = 111320 * Math.cos(toRad(p.lat));
  let best: RouteProjection | null = null;
  let bestDist = Infinity;

  for (let i = 0; i < g.coords.length - 1; i++) {
    const a = g.coords[i];
    const b = g.coords[i + 1];
    const ax = (a.lng - p.lng) * mLng;
    const ay = (a.lat - p.lat) * mLat;
    const bx = (b.lng - p.lng) * mLng;
    const by = (b.lat - p.lat) * mLat;
    const dx = bx - ax;
    const dy = by - ay;
    const len2 = dx * dx + dy * dy;
    let t = len2 > 0 ? -(ax * dx + ay * dy) / len2 : 0;
    t = Math.max(0, Math.min(1, t));
    const cx = ax + dx * t;
    const cy = ay + dy * t;
    const d = Math.hypot(cx, cy);
    if (d < bestDist) {
      bestDist = d;
      best = {
        point: lerpLatLng(a, b, t),
        segIndex: i,
        distAlong: g.cum[i] + (g.cum[i + 1] - g.cum[i]) * t,
        offRouteM: d,
        bearing: bearingDeg(a, b),
      };
    }
  }
  return best as RouteProjection;
}

export function pointAtDistance(
  g: RouteGeometry,
  dist: number
): { point: LatLng; segIndex: number; bearing: number } {
  if (g.coords.length < 2) {
    return { point: g.coords[0], segIndex: 0, bearing: 0 };
  }
  const d = Math.max(0, Math.min(g.total, dist));
  let lo = 0;
  let hi = g.cum.length - 1;
  while (lo < hi - 1) {
    const mid = (lo + hi) >> 1;
    if (g.cum[mid] <= d) lo = mid;
    else hi = mid;
  }
  const segLen = g.cum[lo + 1] - g.cum[lo];
  const t = segLen > 0 ? (d - g.cum[lo]) / segLen : 0;
  return {
    point: lerpLatLng(g.coords[lo], g.coords[lo + 1], t),
    segIndex: lo,
    bearing: bearingDeg(g.coords[lo], g.coords[lo + 1]),
  };
}

// ---------------------------------------------------------------------------
// GPS (Geolocation API)
// ---------------------------------------------------------------------------

export type GeoErrorCode = 'denied' | 'unavailable' | 'timeout' | 'unsupported';

export interface GeoError {
  code: GeoErrorCode;
  message: string;
}

export function isGeolocationSupported(): boolean {
  return typeof navigator !== 'undefined' && 'geolocation' in navigator;
}

export function describeGeoError(err: unknown): GeoError {
  const e = err as Partial<GeolocationPositionError> | undefined;
  if (e && typeof e.code === 'number') {
    if (e.code === 1) {
      return { code: 'denied', message: 'Izin lokasi ditolak. Aktifkan izin lokasi di pengaturan browser.' };
    }
    if (e.code === 3) {
      return { code: 'timeout', message: 'Sinyal GPS belum didapat (waktu habis).' };
    }
    return { code: 'unavailable', message: 'Lokasi perangkat tidak tersedia.' };
  }
  return { code: 'unsupported', message: 'Perangkat ini tidak mendukung GPS.' };
}

function toFix(pos: GeolocationPosition): GpsFix {
  const c = pos.coords;
  return {
    lat: c.latitude,
    lng: c.longitude,
    accuracy: c.accuracy,
    heading: typeof c.heading === 'number' && Number.isFinite(c.heading) ? c.heading : null,
    speed: typeof c.speed === 'number' && Number.isFinite(c.speed) ? c.speed : null,
    timestamp: pos.timestamp,
  };
}

export function getCurrentFix(opts?: { timeoutMs?: number; highAccuracy?: boolean }): Promise<GpsFix> {
  return new Promise((resolve, reject) => {
    if (!isGeolocationSupported()) {
      reject(describeGeoError(undefined));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve(toFix(pos)),
      (err) => reject(describeGeoError(err)),
      {
        enableHighAccuracy: opts?.highAccuracy ?? true,
        timeout: opts?.timeoutMs ?? 10000,
        maximumAge: 0,
      }
    );
  });
}

// Mengembalikan fungsi untuk berhenti memantau
export function watchFix(
  onFix: (fix: GpsFix) => void,
  onError: (err: GeoError) => void
): () => void {
  if (!isGeolocationSupported()) {
    onError(describeGeoError(undefined));
    return () => undefined;
  }
  const id = navigator.geolocation.watchPosition(
    (pos) => onFix(toFix(pos)),
    (err) => onError(describeGeoError(err)),
    { enableHighAccuracy: true, timeout: 15000, maximumAge: 1000 }
  );
  return () => navigator.geolocation.clearWatch(id);
}

export function formatDistance(meters: number): string {
  if (!Number.isFinite(meters) || meters < 0) return '0 m';
  if (meters < 950) return `${Math.max(5, Math.round(meters / 5) * 5)} m`;
  return `${(meters / 1000).toFixed(1).replace('.', ',')} km`;
}

// ---------------------------------------------------------------------------
// Kompas perangkat (DeviceOrientation)
// ---------------------------------------------------------------------------

// iOS (Safari) mewajibkan izin sensor yang diminta dari ketukan pengguna.
// Panggil fungsi ini langsung di dalam handler klik, sebelum ada `await` lain.
export async function requestCompassPermission(): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  const DOE = (window as unknown as { DeviceOrientationEvent?: { requestPermission?: () => Promise<string> } })
    .DeviceOrientationEvent;
  if (!DOE) return false;
  if (typeof DOE.requestPermission === 'function') {
    try {
      return (await DOE.requestPermission()) === 'granted';
    } catch {
      return false;
    }
  }
  return true;
}

// Arah (derajat dari utara) yang ditunjuk bagian belakang perangkat, memperhitungkan kemiringan
function compassFromEuler(alpha: number, beta: number, gamma: number): number {
  // Perangkat hampir datar (mis. laptop / HP di meja): arah = ke mana sisi atas perangkat menghadap
  if (Math.abs(beta) < 20 && Math.abs(gamma) < 20) {
    return (360 - alpha + 360) % 360;
  }
  const rad = Math.PI / 180;
  const x = beta * rad;
  const y = gamma * rad;
  const z = alpha * rad;
  const cY = Math.cos(y);
  const cZ = Math.cos(z);
  const sX = Math.sin(x);
  const sY = Math.sin(y);
  const sZ = Math.sin(z);
  const vx = -cZ * sY - sZ * sX * cY;
  const vy = -sZ * sY + cZ * sX * cY;
  let h = Math.atan(vx / vy);
  if (vy < 0) h += Math.PI;
  else if (vx < 0) h += 2 * Math.PI;
  return ((h * 180) / Math.PI + 360) % 360;
}

// Mengembalikan fungsi untuk berhenti. Tidak melakukan apa-apa bila perangkat tidak punya kompas.
export function watchCompass(onHeading: (deg: number) => void): () => void {
  if (typeof window === 'undefined' || !('DeviceOrientationEvent' in window)) return () => undefined;

  let gotAbsolute = false;
  const startedAt = Date.now();

  const handle = (e: DeviceOrientationEvent, fromAbsoluteEvent: boolean) => {
    const ios = (e as DeviceOrientationEvent & { webkitCompassHeading?: number }).webkitCompassHeading;
    if (typeof ios === 'number' && Number.isFinite(ios)) {
      onHeading((ios + 360) % 360);
      return;
    }
    if (e.alpha === null || e.beta === null || e.gamma === null) return; // perangkat tanpa sensor

    if (fromAbsoluteEvent || e.absolute) {
      gotAbsolute = true;
      onHeading(compassFromEuler(e.alpha, e.beta, e.gamma));
      return;
    }
    // Cadangan: bila tidak ada event absolut dalam 1,5 detik, pakai event biasa
    // (mis. simulasi orientasi di DevTools). Pada HP, event absolut hampir selalu tersedia.
    if (!gotAbsolute && Date.now() - startedAt > 1500) {
      onHeading(compassFromEuler(e.alpha, e.beta, e.gamma));
    }
  };

  const onAbs = (e: Event) => handle(e as DeviceOrientationEvent, true);
  const onRel = (e: Event) => handle(e as DeviceOrientationEvent, false);
  window.addEventListener('deviceorientationabsolute', onAbs as EventListener);
  window.addEventListener('deviceorientation', onRel as EventListener);
  return () => {
    window.removeEventListener('deviceorientationabsolute', onAbs as EventListener);
    window.removeEventListener('deviceorientation', onRel as EventListener);
  };
}