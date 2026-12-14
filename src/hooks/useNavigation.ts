import { useEffect, useMemo, useRef, useState } from 'react';
import {
  bearingDeg,
  buildGeometry,
  haversineMeters,
  lerpAngle,
  lerpLatLng,
  normalizeAngle,
  LatLng,
  pointAtDistance,
  projectOnRoute,
  watchCompass,
  watchFix,
} from '../services/geoService';
import { RouteResult, RouteStep } from '../services/routingService';

export type GpsStatus = 'idle' | 'waiting' | 'ok' | 'denied' | 'unavailable' | 'timeout' | 'unsupported';

export interface NavFrame {
  lat: number;
  lng: number;
  heading: number; // derajat dari utara
}

export interface NavSnapshot {
  position: LatLng | null;
  heading: number;
  distAlong: number;
  remainingMeters: number;
  remainingSec: number;
  progress: number; // 0..1
  nextStep: RouteStep | null;
  afterStep: RouteStep | null;
  distToNextM: number;
  remainingCoords: LatLng[];
  inArrivalArea: boolean;
  offRoute: boolean;
  gpsAccuracy: number | null;
  gpsStatus: GpsStatus;
  compassActive: boolean;
}

interface Options {
  active: boolean;
  route: RouteResult | null;
  destination: LatLng | null;
  arriveRadiusM?: number;
  onFrame?: (frame: NavFrame) => void;
  onOffRoute?: (pos: LatLng) => void;
}

const IDLE: NavSnapshot = {
  position: null,
  heading: 0,
  distAlong: 0,
  remainingMeters: 0,
  remainingSec: 0,
  progress: 0,
  nextStep: null,
  afterStep: null,
  distToNextM: 0,
  remainingCoords: [],
  inArrivalArea: false,
  offRoute: false,
  gpsAccuracy: null,
  gpsStatus: 'idle',
  compassActive: false,
};

const PUBLISH_INTERVAL_MS = 350;
const TAU_POS_S = 0.22; // seberapa cepat ikon mengejar posisi target (detik)
const TAU_HEADING_S = 0.35; // kehalusan putaran arah (detik)
const MAX_PREDICT_S = 1.5; // batas prediksi gerak di antara dua pembaruan GPS
const SNAP_TO_ROUTE_M = 25; // posisi dilekatkan ke jalan bila jaraknya kurang dari ini
const MIN_MOVE_M = 2.5; // pergeseran lebih kecil dianggap goyangan GPS
const TELEPORT_M = 60; // lompatan sejauh ini langsung diikuti tanpa meluncur
const M_PER_DEG_LAT = 111320;
const COMPASS_SPEED_LIMIT_MPS = 2.2; // di atas kecepatan ini arah mengikuti jalan, bukan kompas
const OFF_ROUTE_METERS = 40;
const OFF_ROUTE_FIXES = 3;
const REROUTE_COOLDOWN_MS = 12000;

export function useNavigation(options: Options): NavSnapshot {
  const [snap, setSnap] = useState<NavSnapshot>(IDLE);
  const optsRef = useRef(options);
  optsRef.current = options;

  const geometry = useMemo(
    () => (options.route ? buildGeometry(options.route.coords) : null),
    [options.route]
  );
  const { active } = options;
  const destLat = options.destination?.lat;
  const destLng = options.destination?.lng;

  useEffect(() => {
    if (!active || !geometry || !optsRef.current.route || geometry.coords.length < 2) {
      setSnap(IDLE);
      return;
    }

    const route = optsRef.current.route;
    const dest = optsRef.current.destination;
    const radius = optsRef.current.arriveRadiusM ?? 30;
    const total = Math.max(1, geometry.total);

    let arrived = false;
    let lastPublish = 0;
    let rafId = 0;
    let stopWatch: (() => void) | null = null;
    let gpsStatus: GpsStatus = 'waiting';
    let gpsAccuracy: number | null = null;
    let compassHeading: number | null = null;
    let offRouteCount = 0;
    let lastReroute = 0;

    const publish = (
      pos: LatLng,
      heading: number,
      distAlong: number,
      segIndex: number,
      projPoint: LatLng,
      offRoute: boolean,
      force = false
    ) => {
      const now = performance.now();
      if (!force && now - lastPublish < PUBLISH_INTERVAL_MS) return;
      lastPublish = now;

      const remaining = Math.max(0, geometry.total - distAlong);
      if (!arrived) {
        const closeByRoute = remaining <= 15;
        const closeByDest = dest ? haversineMeters(pos, dest) <= radius : false;
        if (closeByRoute || closeByDest) arrived = true;
      }

      const next = route.steps.find((s) => s.icon !== 'depart' && s.startDist > distAlong + 3) || null;
      const nextIdx = next ? route.steps.indexOf(next) : -1;
      const after = nextIdx >= 0 ? route.steps[nextIdx + 1] || null : null;

      setSnap({
        position: pos,
        heading,
        distAlong,
        remainingMeters: remaining,
        remainingSec: route.durationSec * (remaining / total),
        progress: Math.min(1, distAlong / total),
        nextStep: next,
        afterStep: after,
        distToNextM: next ? Math.max(0, next.startDist - distAlong) : remaining,
        remainingCoords: [projPoint, ...geometry.coords.slice(segIndex + 1)],
        inArrivalArea: arrived,
        offRoute,
        gpsAccuracy,
        gpsStatus,
        compassActive: compassHeading !== null,
      });
    };

    // ---- GPS asli ----
    // Pembaruan GPS hanya datang ±1x/detik. Supaya gerakan terlihat mulus, posisi di antara dua
    // pembaruan diprediksi dari kecepatan terakhir (dead reckoning), lalu dikejar halus tiap frame.
    let displayed: LatLng | null = null;
    let lastFix: LatLng | null = null;
    let lastFixTime = 0;
    let velE = 0; // m/s ke timur
    let velN = 0; // m/s ke utara
    let heading = pointAtDistance(geometry, 0).bearing;
    let targetHeading = heading;
    let proj = projectOnRoute(geometry, geometry.coords[0]);
    let rawPos: LatLng = geometry.coords[0];
    let hasFix = false;
    let lastFrame = performance.now();

    const stopCompass = watchCompass((deg) => {
      compassHeading = deg;
    });

    stopWatch = watchFix(
      (fix) => {
        const now = performance.now();
        hasFix = true;
        gpsStatus = 'ok';
        gpsAccuracy = fix.accuracy;
        const raw: LatLng = { lat: fix.lat, lng: fix.lng };
        rawPos = raw;

        const deviceMoving = fix.speed !== null && fix.heading !== null && fix.speed > 0.5;
        let accept = true;

        if (lastFix) {
          const dt = (now - lastFixTime) / 1000;
          const dist = haversineMeters(lastFix, raw);
          if (deviceMoving) {
            const hr = ((fix.heading as number) * Math.PI) / 180;
            velE = Math.sin(hr) * (fix.speed as number);
            velN = Math.cos(hr) * (fix.speed as number);
          } else if (dist > MIN_MOVE_M) {
            if (dt > 0.2 && dt < 8) {
              const mLng = M_PER_DEG_LAT * Math.cos((raw.lat * Math.PI) / 180);
              const vE = ((raw.lng - lastFix.lng) * mLng) / dt;
              const vN = ((raw.lat - lastFix.lat) * M_PER_DEG_LAT) / dt;
              velE = velE * 0.4 + vE * 0.6;
              velN = velN * 0.4 + vN * 0.6;
            } else {
              // jeda terlalu lama / terlalu singkat: terima posisi baru, kecepatan belum diketahui
              velE = 0;
              velN = 0;
            }
          } else {
            // praktis diam: abaikan goyangan kecil, pelankan kecepatan
            velE *= 0.5;
            velN *= 0.5;
            accept = false;
          }
          const sp = Math.hypot(velE, velN);
          if (sp > 45) {
            velE *= 45 / sp;
            velN *= 45 / sp;
          } else if (sp < 0.3) {
            velE = 0;
            velN = 0;
          }
        }

        if (accept) {
          lastFix = raw;
          lastFixTime = now;
        }

        proj = projectOnRoute(geometry, raw);
        if (proj.offRouteM > OFF_ROUTE_METERS) {
          offRouteCount += 1;
          if (offRouteCount >= OFF_ROUTE_FIXES && now - lastReroute > REROUTE_COOLDOWN_MS) {
            lastReroute = now;
            optsRef.current.onOffRoute?.(raw);
          }
        } else {
          offRouteCount = 0;
        }
      },
      (err) => {
        gpsStatus = err.code;
        publish(rawPos, heading, proj.distAlong, proj.segIndex, proj.point, false, true);
      }
    );

    const step = (now: number) => {
      const dt = Math.min(0.1, Math.max(0.001, (now - lastFrame) / 1000));
      lastFrame = now;

      try {
        frame(now, dt);
      } catch (err) {
        // jangan biarkan satu galat menghentikan seluruh navigasi
        console.error('Navigasi: galat pada frame', err);
      }
      rafId = window.requestAnimationFrame(step);
    };

    const frame = (now: number, dt: number) => {
      if (hasFix && lastFix) {
        const elapsed = Math.min(MAX_PREDICT_S, (now - lastFixTime) / 1000);
        const mLngBase = M_PER_DEG_LAT * Math.cos((lastFix.lat * Math.PI) / 180);
        const predicted: LatLng = {
          lat: lastFix.lat + (velN * elapsed) / M_PER_DEG_LAT,
          lng: lastFix.lng + (velE * elapsed) / mLngBase,
        };

        // Lekatkan ke jalan bila dekat, supaya gerakan mengikuti garis rute
        const pr = projectOnRoute(geometry, predicted);
        const snapped = pr.offRouteM <= SNAP_TO_ROUTE_M;
        const target = snapped ? pr.point : predicted;

        if (!displayed || haversineMeters(displayed, target) > TELEPORT_M) {
          displayed = target;
        } else {
          const mLngD = M_PER_DEG_LAT * Math.cos((displayed.lat * Math.PI) / 180);
          const ahead: LatLng = {
            lat: displayed.lat + (velN * dt) / M_PER_DEG_LAT,
            lng: displayed.lng + (velE * dt) / mLngD,
          };
          displayed = lerpLatLng(ahead, target, 1 - Math.exp(-dt / TAU_POS_S));
        }

        // Arah: saat diam / pelan ikuti kompas perangkat (kalau ada); saat melaju ikuti arah jalan
        const sp = Math.hypot(velE, velN);
        if (compassHeading !== null && sp <= COMPASS_SPEED_LIMIT_MPS) {
          targetHeading = compassHeading;
        } else if (sp > 1) {
          const motion = ((Math.atan2(velE, velN) * 180) / Math.PI + 360) % 360;
          targetHeading =
            snapped && Math.abs(normalizeAngle(pr.bearing - motion)) < 60 ? pr.bearing : motion;
        }
        heading = lerpAngle(heading, targetHeading, 1 - Math.exp(-dt / TAU_HEADING_S));

        optsRef.current.onFrame?.({ lat: displayed.lat, lng: displayed.lng, heading });
        publish(displayed, heading, pr.distAlong, pr.segIndex, pr.point, offRouteCount >= OFF_ROUTE_FIXES);
      }
    };
    rafId = window.requestAnimationFrame(step);

    // Tampilkan status "mencari GPS" segera
    setSnap({ ...IDLE, gpsStatus: 'waiting', remainingMeters: geometry.total, remainingSec: route.durationSec });

    return () => {
      window.cancelAnimationFrame(rafId);
      if (stopWatch) stopWatch();
      if (stopCompass) stopCompass();
    };
    // Mesin navigasi dimulai ulang hanya bila rute atau tujuan berubah
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, geometry, destLat, destLng]);

  return snap;
}