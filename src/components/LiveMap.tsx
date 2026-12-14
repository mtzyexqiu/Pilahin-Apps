import React, { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { LatLng } from '../services/geoService';

// Peta dasar OpenStreetMap (gratis, tanpa kunci API). Cocok untuk pengembangan & pemakaian ringan.
// Untuk pemakaian banyak, ganti ke penyedia tile berkunci (MapTiler, Stadia, Thunderforest, dll.).
export const TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
export const TILE_ATTRIBUTION = '&copy; OpenStreetMap contributors';
export const TILE_OPTIONS = {
  maxZoom: 20,
  maxNativeZoom: 19,
  attribution: TILE_ATTRIBUTION,
  updateWhenIdle: false, // muat tile selagi bergerak
  updateInterval: 100,
  keepBuffer: 4, // simpan tile di sekitar supaya tepi peta tidak kosong
};

const NAV_ZOOM = 18;
const NAV_MARKER_Y = 0.24; // posisi ikon petugas: 24% di bawah tengah layar

export interface LiveMapStop {
  id: number;
  lat: number;
  lng: number;
  label: string;
  approved: boolean;
  selected: boolean;
  dimmed?: boolean;
}

export interface LiveMapHandle {
  // Dipanggil tiap frame saat navigasi: pusatkan peta ke posisi petugas & putar sesuai arah
  setFrame: (lat: number, lng: number, headingDeg: number) => void;
}

interface LiveMapProps {
  mode: 'preview' | 'navigate';
  center: LatLng;
  petugas: LatLng | null;
  stops: LiveMapStop[];
  route: LatLng[] | null;
  fitKey?: string | number;
  inArrivalArea?: boolean;
  onSelectStop?: (id: number) => void;
}

const toLL = (p: LatLng): L.LatLngExpression => [p.lat, p.lng];

const TRUCK_SVG =
  '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="1" y="6" width="14" height="10" rx="1"/><path d="M15 9h4l3 3v4h-7z"/><circle cx="6" cy="18" r="2"/><circle cx="18" cy="18" r="2"/></svg>';

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));
}

function stopIcon(stop: LiveMapStop): L.DivIcon {
  const cls = [
    'pilahin-avatar-circle',
    'pilahin-stop-inner',
    stop.approved ? 'approved' : 'unapproved',
    stop.selected ? 'selected' : '',
  ]
    .filter(Boolean)
    .join(' ');
  return L.divIcon({
    className: 'pilahin-stop-icon',
    html: `<div class="${cls}">${escapeHtml(stop.label)}</div>`,
    iconSize: [40, 40],
    iconAnchor: [20, 20],
  });
}

const LiveMap = forwardRef<LiveMapHandle, LiveMapProps>(function LiveMap(props, ref) {
  const { mode, center, petugas, stops, route, fitKey, inArrivalArea, onSelectStop } = props;
  const isNav = mode === 'navigate';

  const outerRef = useRef<HTMLDivElement | null>(null);
  const rotRef = useRef<HTMLDivElement | null>(null);
  const mapElRef = useRef<HTMLDivElement | null>(null);
  const navMarkerRef = useRef<HTMLDivElement | null>(null);

  const mapRef = useRef<L.Map | null>(null);
  const stopLayerRef = useRef<Map<number, L.Marker>>(new Map());
  const routeCasingRef = useRef<L.Polyline | null>(null);
  const routeLineRef = useRef<L.Polyline | null>(null);
  const petugasMarkerRef = useRef<L.Marker | null>(null);
  const offsetRef = useRef(0);

  const latest = useRef(props);
  latest.current = props;

  useImperativeHandle(ref, () => ({
    setFrame(lat, lng, headingDeg) {
      const map = mapRef.current;
      const rot = rotRef.current;
      if (!map || !rot) return;
      // Leaflet hanya bisa menggeser peta per 1 piksel bulat. Sisa pecahan piksel ditutup dengan
      // menggeser wadah peta (CSS) supaya gerakan benar-benar mulus, bahkan saat berjalan pelan.
      map.panTo([lat, lng], { animate: false });
      const target = map.project([lat, lng], map.getZoom());
      const center = map.getPixelBounds().getCenter();
      const rx = target.x - center.x;
      const ry = target.y - center.y;
      rot.style.transform =
        `translate(0px, ${offsetRef.current}px) rotate(${-headingDeg}deg) translate(${-rx}px, ${-ry}px)`;
      rot.style.setProperty('--map-heading', String(headingDeg));
    },
  }));

  // ---- buat & hancurkan peta ----
  useEffect(() => {
    const el = mapElRef.current;
    if (!el) return;

    // Mode navigasi: wadah peta dibuat lebih besar dari layar supaya tidak terlihat tepi saat diputar
    const layoutNav = () => {
      const outer = outerRef.current;
      const rot = rotRef.current;
      if (!outer || !rot) return;
      const w = outer.clientWidth;
      const h = outer.clientHeight;
      const offset = Math.round(h * NAV_MARKER_Y);
      offsetRef.current = offset;
      const size = Math.ceil(Math.hypot(w, h) + offset * 2 + 60);
      rot.style.width = `${size}px`;
      rot.style.height = `${size}px`;
      rot.style.left = `${Math.round((w - size) / 2)}px`;
      rot.style.top = `${Math.round((h - size) / 2)}px`;
      if (navMarkerRef.current) navMarkerRef.current.style.top = `${Math.round(h / 2 + offset)}px`;
      rot.style.transform = `translate(0px, ${offset}px)`;
    };
    if (isNav) layoutNav();

    const map = L.map(el, {
      center: toLL(latest.current.center),
      zoom: isNav ? NAV_ZOOM : 16,
      zoomControl: !isNav,
      attributionControl: !isNav,
      dragging: !isNav,
      touchZoom: !isNav,
      scrollWheelZoom: !isNav,
      doubleClickZoom: !isNav,
      boxZoom: !isNav,
      keyboard: !isNav,
      zoomAnimation: !isNav,
      maxZoom: 20,
    });
    L.tileLayer(TILE_URL, TILE_OPTIONS).addTo(map);
    if (!isNav) L.control.scale({ imperial: false, position: 'bottomright' }).addTo(map);
    mapRef.current = map;

    const stopLayers = stopLayerRef.current;
    const ro = new ResizeObserver(() => {
      if (isNav) layoutNav();
      map.invalidateSize(false);
    });
    if (outerRef.current) ro.observe(outerRef.current);

    return () => {
      ro.disconnect();
      map.remove();
      mapRef.current = null;
      stopLayers.clear();
      routeCasingRef.current = null;
      routeLineRef.current = null;
      petugasMarkerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isNav]);

  // ---- marker petugas (mode preview) ----
  useEffect(() => {
    const map = mapRef.current;
    if (!map || isNav) return;
    if (!petugas) {
      petugasMarkerRef.current?.remove();
      petugasMarkerRef.current = null;
      return;
    }
    if (!petugasMarkerRef.current) {
      petugasMarkerRef.current = L.marker(toLL(petugas), {
        icon: L.divIcon({
          className: 'pilahin-stop-icon',
          html: `<div class="pilahin-petugas-pin">${TRUCK_SVG}</div>`,
          iconSize: [40, 40],
          iconAnchor: [20, 20],
        }),
        zIndexOffset: 900,
        interactive: false,
      }).addTo(map);
    } else {
      petugasMarkerRef.current.setLatLng(toLL(petugas));
    }
  }, [petugas, isNav]);

  // ---- marker warga ----
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const layers = stopLayerRef.current;
    const seen = new Set<number>();

    stops.forEach((stop) => {
      seen.add(stop.id);
      let marker = layers.get(stop.id);
      if (!marker) {
        marker = L.marker([stop.lat, stop.lng], { icon: stopIcon(stop), keyboard: false }).addTo(map);
        marker.on('click', () => latest.current.onSelectStop?.(stop.id));
        layers.set(stop.id, marker);
      } else {
        marker.setLatLng([stop.lat, stop.lng]);
        marker.setIcon(stopIcon(stop));
      }
      marker.setZIndexOffset(stop.selected ? 1000 : 0);
      marker.setOpacity(stop.dimmed ? 0.35 : 1);
    });

    layers.forEach((marker, id) => {
      if (!seen.has(id)) {
        marker.remove();
        layers.delete(id);
      }
    });
  }, [stops, isNav]);

  // ---- garis rute ----
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (!route || route.length < 2) {
      routeCasingRef.current?.remove();
      routeLineRef.current?.remove();
      routeCasingRef.current = null;
      routeLineRef.current = null;
      return;
    }
    const latlngs = route.map(toLL);
    if (!routeCasingRef.current || !routeLineRef.current) {
      routeCasingRef.current = L.polyline(latlngs, {
        color: '#ffffff',
        weight: isNav ? 12 : 9,
        opacity: 1,
        lineCap: 'round',
        lineJoin: 'round',
        interactive: false,
      }).addTo(map);
      routeLineRef.current = L.polyline(latlngs, {
        color: '#1a73e8',
        weight: isNav ? 8 : 5,
        opacity: 1,
        lineCap: 'round',
        lineJoin: 'round',
        interactive: false,
      }).addTo(map);
    } else {
      routeCasingRef.current.setLatLngs(latlngs);
      routeLineRef.current.setLatLngs(latlngs);
    }
  }, [route, isNav]);

  // ---- bingkai peta (mode preview) ----
  useEffect(() => {
    const map = mapRef.current;
    if (!map || isNav) return;
    const cur = latest.current;
    const points: L.LatLngExpression[] = [];
    if (cur.route && cur.route.length >= 2) {
      cur.route.forEach((p) => points.push(toLL(p)));
    } else {
      cur.stops.forEach((s) => points.push([s.lat, s.lng]));
      if (cur.petugas) points.push(toLL(cur.petugas));
    }
    if (points.length === 0) {
      map.setView(toLL(cur.center), 16);
    } else if (points.length === 1) {
      map.setView(points[0], 16);
    } else {
      map.fitBounds(L.latLngBounds(points), { padding: [48, 48], maxZoom: 17, animate: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitKey, isNav]);

  if (!isNav) {
    return (
      <div className="pilahin-livemap" ref={outerRef}>
        <div ref={mapElRef} style={{ position: 'absolute', inset: 0 }} />
      </div>
    );
  }

  return (
    <div className="pilahin-livemap nav" ref={outerRef}>
      <div ref={rotRef} className="pilahin-livemap-rot">
        <div ref={mapElRef} style={{ position: 'absolute', inset: 0 }} />
      </div>

      <div ref={navMarkerRef} className={`pilahin-nav-marker ${inArrivalArea ? 'arrived' : ''}`}>
        <span className="pilahin-nav-radar" />
        <span className="pilahin-nav-ring" />
        <div className="pilahin-nav-dot">
          <svg viewBox="0 0 24 24" width="22" height="22" fill="#ffffff" stroke="#ffffff" strokeWidth="1.5" strokeLinejoin="round">
            <polygon points="12 3 20 21 12 17 4 21" />
          </svg>
        </div>
      </div>

      <div className="pilahin-livemap-attr">© OpenStreetMap contributors</div>
    </div>
  );
});

export default LiveMap;