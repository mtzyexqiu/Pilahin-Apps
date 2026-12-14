import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { DEFAULT_CENTER, getCurrentFix, LatLng } from '../services/geoService';
import { TILE_OPTIONS, TILE_URL } from './LiveMap';

interface LocationPickerProps {
  initial: LatLng | null;
  saving?: boolean;
  onSave: (pos: LatLng) => void | Promise<void>;
  onCancel?: () => void;
}

const PIN_HTML =
  '<div class="pilahin-home-pin"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 11l9-8 9 8"/><path d="M5 10v10h14V10"/></svg></div>';

// Peta mini untuk warga menentukan titik rumahnya: geser pin, ketuk peta, atau pakai GPS.
const LocationPicker: React.FC<LocationPickerProps> = ({ initial, saving, onSave, onCancel }) => {
  const elRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markerRef = useRef<L.Marker | null>(null);
  const [pos, setPos] = useState<LatLng | null>(initial);
  const [status, setStatus] = useState('');
  const [locating, setLocating] = useState(false);

  const placeMarker = (p: LatLng, pan: boolean) => {
    const map = mapRef.current;
    if (!map) return;
    if (!markerRef.current) {
      const marker = L.marker([p.lat, p.lng], {
        draggable: true,
        icon: L.divIcon({ className: 'pilahin-stop-icon', html: PIN_HTML, iconSize: [40, 40], iconAnchor: [20, 38] }),
      }).addTo(map);
      marker.on('dragend', () => {
        const ll = marker.getLatLng();
        setPos({ lat: ll.lat, lng: ll.lng });
      });
      markerRef.current = marker;
    } else {
      markerRef.current.setLatLng([p.lat, p.lng]);
    }
    if (pan) map.setView([p.lat, p.lng], Math.max(map.getZoom(), 17), { animate: true });
  };

  useEffect(() => {
    if (!elRef.current) return;
    const start = initial || DEFAULT_CENTER;
    const map = L.map(elRef.current, { center: [start.lat, start.lng], zoom: initial ? 17 : 15, maxZoom: 20 });
    L.tileLayer(TILE_URL, TILE_OPTIONS).addTo(map);
    mapRef.current = map;
    if (initial) placeMarker(initial, false);

    map.on('click', (e: L.LeafletMouseEvent) => {
      const p = { lat: e.latlng.lat, lng: e.latlng.lng };
      setPos(p);
      placeMarker(p, false);
    });

    // Peta berada di dalam panel yang dibuka-tutup, jadi ukuran perlu dihitung ulang
    const ro = new ResizeObserver(() => map.invalidateSize(false));
    ro.observe(elRef.current);

    return () => {
      ro.disconnect();
      map.remove();
      mapRef.current = null;
      markerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const useMyLocation = async () => {
    setLocating(true);
    setStatus('Mencari lokasimu...');
    try {
      const fix = await getCurrentFix({ timeoutMs: 12000 });
      const p = { lat: fix.lat, lng: fix.lng };
      setPos(p);
      placeMarker(p, true);
      setStatus(`Lokasi ditemukan (akurasi ±${Math.round(fix.accuracy)} m). Geser pin bila perlu.`);
    } catch (err) {
      setStatus((err as { message?: string })?.message || 'Gagal mengambil lokasi.');
    } finally {
      setLocating(false);
    }
  };

  return (
    <div className="pilahin-picker">
      <div className="pilahin-picker-map">
        <div ref={elRef} style={{ position: 'absolute', inset: 0 }} />
      </div>

      <p className="pilahin-picker-hint">
        Ketuk peta atau geser pin ke depan rumahmu supaya petugas bisa menemukan lokasi dengan tepat.
      </p>

      <button type="button" className="pilahin-btn blue sm" onClick={useMyLocation} disabled={locating}>
        {locating ? 'Mencari lokasi...' : 'Gunakan lokasi saya'}
      </button>

      {pos && (
        <div className="pilahin-picker-coord">
          {pos.lat.toFixed(6)}, {pos.lng.toFixed(6)}
        </div>
      )}
      {status && <div className="pilahin-picker-status">{status}</div>}

      <div style={{ display: 'flex', gap: 8 }}>
        {onCancel && (
          <button type="button" className="pilahin-btn ghost sm" style={{ flex: 1, marginBottom: 0 }} onClick={onCancel}>
            Batal
          </button>
        )}
        <button
          type="button"
          className="pilahin-btn sm"
          style={{ flex: 1, marginBottom: 0 }}
          disabled={!pos || saving}
          onClick={async () => {
            if (!pos) return;
            try {
              await onSave(pos);
            } catch (err) {
              setStatus((err as Error)?.message || 'Gagal menyimpan titik lokasi.');
            }
          }}
        >
          {saving ? 'Menyimpan...' : 'Simpan Titik Rumah'}
        </button>
      </div>
    </div>
  );
};

export default LocationPicker;