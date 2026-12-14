import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSlideDirection } from '../hooks/useSlideDirection';
import { AuthUser } from '../services/authService';
import {
  fetchPetugasRoutes,
  PetugasRouteStop,
  sendPickupReminderToWarga,
} from '../services/workflowService';
import LiveMap, { LiveMapHandle, LiveMapStop } from '../components/LiveMap';
import ManeuverIcon from '../components/ManeuverIcon';
import { useNavigation } from '../hooks/useNavigation';
import {
  DEFAULT_CENTER,
  formatDistance,
  getCurrentFix,
  isValidCoord,
  LatLng,
  offsetByMeters,
  requestCompassPermission,
} from '../services/geoService';
import { fetchRoute, RouteResult } from '../services/routingService';

interface PetugasHomePageProps {
  user: AuthUser;
  onLogout: () => void;
}

interface WargaProofNotification {
  id: string;
  wargaId: number;
  wargaName: string;
  petugasName: string;
  message: string;
  proofDataUrl: string;
  fileName: string;
  createdAt: string;
}

interface ConfirmedPickupRecord {
  wargaId: number;
  wargaName: string;
  confirmedAt: string;
  proofId?: string;
}

const WARGA_PROOF_NOTIF_STORAGE_KEY = 'pilahin_warga_proof_notifications';
const WARGA_PICKUP_CONFIRMED_STORAGE_KEY = 'pilahin_warga_pickup_confirmed';
const SEEN_NOTIF_STORAGE_KEY = 'pilahin_petugas_seen_notif_id';

// Jarak (meter) dari rumah warga yang dianggap sudah "tiba"
const ARRIVE_RADIUS_M = 30;

// Titik contoh untuk warga yang belum menentukan titik rumahnya (meter dari titik awal petugas)
const DEMO_OFFSETS_M: { e: number; n: number }[] = [
  { e: 260, n: 420 },
  { e: -380, n: 260 },
  { e: 520, n: -140 },
  { e: -210, n: -460 },
  { e: 700, n: 380 },
  { e: -640, n: -120 },
];

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'W';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function formatHouseLabel(houseNumber?: string | null): string {
  if (!houseNumber) return '';
  const clean = String(houseNumber).trim();
  if (!clean) return '';
  return /^no\.?\s*/i.test(clean) ? clean : `No. ${clean}`;
}

// Titik rumah warga: pakai koordinat asli bila sudah diatur, kalau belum pakai titik contoh
function resolveStopLocation(
  stop: PetugasRouteStop,
  anchor: LatLng
): { lat: number; lng: number; isDemo: boolean } {
  if (isValidCoord(stop.latitude, stop.longitude)) {
    return { lat: Number(stop.latitude), lng: Number(stop.longitude), isDemo: false };
  }
  const idNum = Math.abs(Number(stop.id)) || 0;
  const base = DEMO_OFFSETS_M[idNum % DEMO_OFFSETS_M.length];
  const ring = 1 + (Math.floor(idNum / DEMO_OFFSETS_M.length) % 3) * 0.6;
  const p = offsetByMeters(anchor, base.e * ring, base.n * ring);
  return { lat: p.lat, lng: p.lng, isDemo: true };
}

function readConfirmedPickups(): ConfirmedPickupRecord[] {
  try {
    const raw = localStorage.getItem(WARGA_PICKUP_CONFIRMED_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function isPickupConfirmedForStop(
  records: ConfirmedPickupRecord[],
  stop: PetugasRouteStop
): boolean {
  const targetName = String(stop.name || '').trim().toLowerCase();
  const targetId = Number(stop.id);
  return records.some((rec) => {
    const sameId = !Number.isNaN(targetId) && Number(rec.wargaId) === targetId;
    const sameName =
      targetName.length > 0 &&
      String(rec.wargaName || '').trim().toLowerCase() === targetName;
    return sameId || sameName;
  });
}

function appendProofNotification(entry: WargaProofNotification) {
  try {
    const raw = localStorage.getItem(WARGA_PROOF_NOTIF_STORAGE_KEY);
    const existing: WargaProofNotification[] = raw ? JSON.parse(raw) : [];
    const next = [entry, ...(Array.isArray(existing) ? existing : [])];
    localStorage.setItem(WARGA_PROOF_NOTIF_STORAGE_KEY, JSON.stringify(next));
    window.dispatchEvent(new Event('storage'));
  } catch {
    // Abaikan jika storage penuh
  }
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Gagal membaca file gambar bukti.'));
    reader.readAsDataURL(file);
  });
}

const PetugasHomePage: React.FC<PetugasHomePageProps> = ({ user, onLogout }) => {
  const [activeTab, setActiveTab] = useState<'rute' | 'profil'>('rute');
  const tabDirection = useSlideDirection(['rute', 'profil'] as const, activeTab);
  const [routes, setRoutes] = useState<PetugasRouteStop[]>([]);
  const [hasUnreadNotif, setHasUnreadNotif] = useState(false);
  const [confirmedPickups, setConfirmedPickups] = useState<ConfirmedPickupRecord[]>(() =>
    readConfirmedPickups()
  );
  const [selectedWargaId, setSelectedWargaId] = useState<number | null>(null);
  const [navigatingWargaId, setNavigatingWargaId] = useState<number | null>(null);

  // Posisi & rute
  const [petugasPos, setPetugasPos] = useState<LatLng | null>(null);
  const [anchor, setAnchor] = useState<LatLng>(DEFAULT_CENTER);
  const [previewRoute, setPreviewRoute] = useState<RouteResult | null>(null);
  const [navRoute, setNavRoute] = useState<RouteResult | null>(null);
  const [routeLoading, setRouteLoading] = useState(false);
  const [gpsNotice, setGpsNotice] = useState('');

  const [slideOffset, setSlideOffset] = useState(0);
  const [isDraggingSlide, setIsDraggingSlide] = useState(false);
  const [arrivedConfirmed, setArrivedConfirmed] = useState(false);
  const [proofFile, setProofFile] = useState<File | null>(null);
  const [proofPreview, setProofPreview] = useState<string>('');
  const [sendingProof, setSendingProof] = useState(false);
  const [loading, setLoading] = useState(false);
  const [sendingReminder, setSendingReminder] = useState(false);
  const [banner, setBanner] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(null);

  const slideTrackRef = useRef<HTMLDivElement | null>(null);
  const dragStartXRef = useRef<number | null>(null);
  const mapHandleRef = useRef<LiveMapHandle | null>(null);
  const petugasPosRef = useRef<LatLng | null>(null);
  petugasPosRef.current = petugasPos;
  const destRef = useRef<LatLng | null>(null);

  const loadRoutes = async () => {
    setLoading(true);
    setBanner(null);
    try {
      const res = await fetchPetugasRoutes();
      if (res.success) {
        const list = res.routes || [];
        const notifList = res.notifications || [];
        setRoutes(list);

        const latestId = notifList.length > 0 ? Number(notifList[0].id) : 0;
        const lastSeenId = Number(localStorage.getItem(SEEN_NOTIF_STORAGE_KEY) || '0');
        setHasUnreadNotif(latestId > 0 && latestId > lastSeenId);

        setSelectedWargaId((prev) =>
          prev !== null && list.some((r) => r.id === prev) ? prev : null
        );
        setNavigatingWargaId((prev) =>
          prev !== null && list.some((r) => r.id === prev) ? prev : null
        );
      } else {
        setBanner({ type: 'error', text: res.message || 'Gagal memuat rute petugas.' });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Kesalahan jaringan';
      setBanner({ type: 'error', text: `Gagal memuat rute dari server XAMPP: ${msg}` });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadRoutes();
  }, []);

  // Posisi awal petugas (sekali saat halaman dibuka) — dipakai sebagai titik awal rute & pusat peta
  useEffect(() => {
    let cancelled = false;
    getCurrentFix({ timeoutMs: 8000, highAccuracy: false })
      .then((fix) => {
        if (cancelled) return;
        setPetugasPos({ lat: fix.lat, lng: fix.lng });
        setAnchor({ lat: fix.lat, lng: fix.lng });
      })
      .catch(() => {
        if (!cancelled) setPetugasPos((prev) => prev ?? DEFAULT_CENTER);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const syncConfirmed = () => {
      setConfirmedPickups(readConfirmedPickups());
    };
    syncConfirmed();
    window.addEventListener('storage', syncConfirmed);
    window.addEventListener('pilahin-pickup-confirmed', syncConfirmed);
    const intervalId = window.setInterval(syncConfirmed, 1000);
    return () => {
      window.removeEventListener('storage', syncConfirmed);
      window.removeEventListener('pilahin-pickup-confirmed', syncConfirmed);
      window.clearInterval(intervalId);
    };
  }, []);

  const remainingRoutes = routes.filter((r) => !isPickupConfirmedForStop(confirmedPickups, r));
  const visibleStops = remainingRoutes;
  const approvedRoutes = remainingRoutes.filter((r) => Boolean(Number(r.is_approved)));
  const skippedCount = remainingRoutes.length - approvedRoutes.length;

  const isNavigatingMode = navigatingWargaId !== null;
  const activeTargetId = isNavigatingMode ? navigatingWargaId : selectedWargaId;

  const targetIndex =
    activeTargetId !== null ? visibleStops.findIndex((r) => r.id === activeTargetId) : -1;
  const selectedStop = targetIndex >= 0 ? visibleStops[targetIndex] : null;
  const selectedGeo = selectedStop ? resolveStopLocation(selectedStop, anchor) : null;
  const destCoord: LatLng | null = selectedGeo ? { lat: selectedGeo.lat, lng: selectedGeo.lng } : null;
  destRef.current = destCoord;

  const previewMeta = previewRoute
    ? {
        minutes: Math.max(1, Math.round(previewRoute.durationSec / 60)),
        km: (previewRoute.distanceMeters / 1000).toFixed(1).replace('.', ','),
      }
    : null;

  // Daftar marker warga (distabilkan agar peta tidak menggambar ulang tiap detik)
  const confirmedSig = confirmedPickups.map((r) => `${r.wargaId}:${r.wargaName}`).join('|');
  const liveStops: LiveMapStop[] = useMemo(
    () =>
      routes
        .filter((r) => !isPickupConfirmedForStop(confirmedPickups, r))
        .map((stop) => {
          const geo = resolveStopLocation(stop, anchor);
          const selected = activeTargetId === stop.id;
          return {
            id: stop.id,
            lat: geo.lat,
            lng: geo.lng,
            label: getInitials(stop.name),
            approved: Boolean(Number(stop.is_approved)),
            selected,
            dimmed: isNavigatingMode && !selected,
          };
        }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [routes, confirmedSig, anchor, activeTargetId, isNavigatingMode]
  );

  // Rute pratinjau (dari posisi petugas ke warga yang dipilih)
  useEffect(() => {
    if (isNavigatingMode || !destCoord) {
      setPreviewRoute(null);
      return;
    }
    setPreviewRoute(null);
    const start = petugasPosRef.current ?? anchor;
    const ctrl = new AbortController();
    let cancelled = false;
    fetchRoute(start, destCoord, ctrl.signal)
      .then((r) => {
        if (!cancelled) setPreviewRoute(r);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
      ctrl.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isNavigatingMode, selectedStop?.id, destCoord?.lat, destCoord?.lng, petugasPos?.lat, petugasPos?.lng]);

  // Rute navigasi: dihitung dari posisi GPS petugas saat tombol "Ambil sekarang" ditekan
  useEffect(() => {
    if (!isNavigatingMode || !destCoord) {
      setNavRoute(null);
      setRouteLoading(false);
      return;
    }
    let cancelled = false;
    const ctrl = new AbortController();
    const dest = destCoord;

    (async () => {
      setRouteLoading(true);
      setNavRoute(null);
      setGpsNotice('');
      let start: LatLng = petugasPosRef.current ?? anchor;

      try {
        const fix = await getCurrentFix({ timeoutMs: 10000 });
        start = { lat: fix.lat, lng: fix.lng };
        if (!cancelled) setPetugasPos(start);
      } catch (err) {
        if (cancelled) return;
        const e = err as { code?: string; message?: string };
        if (e.code !== 'timeout') {
          setGpsNotice(`${e.message || 'GPS tidak tersedia.'} Aktifkan izin lokasi lalu coba lagi.`);
        }
      }

      try {
        const route = await fetchRoute(start, dest, ctrl.signal);
        if (!cancelled) setNavRoute(route);
      } catch {
        // dibatalkan
      } finally {
        if (!cancelled) setRouteLoading(false);
      }
    })();

    return () => {
      cancelled = true;
      ctrl.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isNavigatingMode, selectedStop?.id, destCoord?.lat, destCoord?.lng]);

  // Hitung ulang rute bila petugas keluar jalur (mode GPS)
  const handleOffRoute = useCallback((pos: LatLng) => {
    const dest = destRef.current;
    if (!dest) return;
    fetchRoute(pos, dest)
      .then((r) => setNavRoute(r))
      .catch(() => undefined);
  }, []);

  const navSnap = useNavigation({
    active: isNavigatingMode && !!navRoute,
    route: navRoute,
    destination: destCoord,
    arriveRadiusM: ARRIVE_RADIUS_M,
    onFrame: (f) => mapHandleRef.current?.setFrame(f.lat, f.lng, f.heading),
    onOffRoute: handleOffRoute,
  });
  const inWargaArea = isNavigatingMode && navSnap.inArrivalArea;

  // Pesan bila GPS ditolak / tidak tersedia saat navigasi berjalan
  useEffect(() => {
    if (!isNavigatingMode) return;
    if (['denied', 'unavailable', 'unsupported'].includes(navSnap.gpsStatus)) {
      setGpsNotice('GPS tidak aktif. Izinkan akses lokasi di browser agar posisimu terlacak.');
    }
  }, [isNavigatingMode, navSnap.gpsStatus]);

  // Setiap kali navigasi ke warga baru dimulai, reset tampilan geser & bukti
  useEffect(() => {
    setSlideOffset(0);
    setArrivedConfirmed(false);
    setProofFile(null);
    setProofPreview('');
    setGpsNotice('');
  }, [navigatingWargaId]);

  const handleBellClick = async () => {
    setHasUnreadNotif(false);
    await loadRoutes();
  };

  const handleSelectWargaIcon = (wargaId: number) => {
    if (navigatingWargaId !== null && navigatingWargaId !== wargaId) {
      setNavigatingWargaId(wargaId);
      setSelectedWargaId(wargaId);
      return;
    }
    setSelectedWargaId((prev) => (prev === wargaId ? null : wargaId));
  };

  const handleAmbilSekarang = async (stop: PetugasRouteStop) => {
    // Izin kompas (iOS) harus diminta langsung dari ketukan pengguna, sebelum ada await lain
    void requestCompassPermission();
    setSendingReminder(true);
    setBanner(null);
    try {
      const res = await sendPickupReminderToWarga(stop.id);
      if (res.success) {
        setSelectedWargaId(stop.id);
        setNavigatingWargaId(stop.id);
      } else {
        setBanner({ type: 'error', text: res.message || 'Gagal mengirim notifikasi ke warga.' });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Kesalahan jaringan';
      setBanner({ type: 'error', text: `Gagal mengirim notifikasi: ${msg}` });
    } finally {
      setSendingReminder(false);
    }
  };

  const handleExitNavigation = () => {
    if (navSnap.position) setPetugasPos(navSnap.position);
    setNavigatingWargaId(null);
    setSlideOffset(0);
    setArrivedConfirmed(false);
  };

  const completeSlideToArrive = () => {
    const trackWidth = slideTrackRef.current?.clientWidth || 280;
    const knobWidth = 46;
    const maxOffset = Math.max(40, trackWidth - knobWidth - 8);
    setSlideOffset(maxOffset);
    setArrivedConfirmed(true);
    setIsDraggingSlide(false);
    dragStartXRef.current = null;
  };

  const handleSlidePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!inWargaArea || arrivedConfirmed) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsDraggingSlide(true);
    dragStartXRef.current = e.clientX - slideOffset;
  };

  const handleSlidePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDraggingSlide || dragStartXRef.current === null || arrivedConfirmed) return;
    const trackWidth = slideTrackRef.current?.clientWidth || 280;
    const knobWidth = 46;
    const maxOffset = Math.max(40, trackWidth - knobWidth - 8);
    const nextOffset = Math.max(0, Math.min(maxOffset, e.clientX - dragStartXRef.current));
    setSlideOffset(nextOffset);

    if (nextOffset >= maxOffset * 0.78) {
      completeSlideToArrive();
    }
  };

  const handleSlidePointerUp = () => {
    if (!isDraggingSlide) return;
    setIsDraggingSlide(false);
    dragStartXRef.current = null;
    if (!arrivedConfirmed) {
      setSlideOffset(0);
    }
  };

  const handleProofFileChange = async (file?: File) => {
    if (!file) return;
    try {
      const dataUrl = await readFileAsDataUrl(file);
      setProofFile(file);
      setProofPreview(dataUrl);
      setBanner(null);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal membaca file bukti';
      setBanner({ type: 'error', text: msg });
    }
  };

  const handleSendProof = () => {
    if (!selectedStop) return;
    if (!proofFile || !proofPreview) {
      setBanner({
        type: 'error',
        text: 'Pilih foto bukti pengangkutan terlebih dahulu.',
      });
      return;
    }

    setSendingProof(true);
    try {
      const proofEntry: WargaProofNotification = {
        id: `${selectedStop.id}-${Date.now()}`,
        wargaId: Number(selectedStop.id),
        wargaName: selectedStop.name,
        petugasName: user.name,
        message: `Pengangkutan sampah oleh ${user.name} selesai. Bukti foto terlampir.`,
        proofDataUrl: proofPreview,
        fileName: proofFile.name,
        createdAt: new Date().toISOString(),
      };

      appendProofNotification(proofEntry);
      if (navSnap.position) setPetugasPos(navSnap.position);
      setNavigatingWargaId(null);
      setSelectedWargaId(null);
      setSlideOffset(0);
      setArrivedConfirmed(false);
      setProofFile(null);
      setProofPreview('');
      setBanner({
        type: 'success',
        text: `Pengangkutan ${selectedStop.name} selesai & bukti gambar terkirim ke warga.`,
      });
    } finally {
      setSendingProof(false);
    }
  };

  const renderMapCanvas = (fullHeight: boolean) => (
    <div
      className="pilahin-map-box"
      style={
        fullHeight
          ? {
              height: '100%',
              minHeight: '100%',
              aspectRatio: 'auto',
              borderRadius: 0,
              border: 'none',
              marginBottom: 0,
            }
          : undefined
      }
    >
      <LiveMap
        ref={mapHandleRef}
        mode={fullHeight ? 'navigate' : 'preview'}
        center={navRoute?.coords[0] ?? petugasPos ?? anchor}
        petugas={petugasPos}
        stops={liveStops}
        route={
          fullHeight
            ? navSnap.remainingCoords.length > 1
              ? navSnap.remainingCoords
              : navRoute?.coords ?? null
            : previewRoute?.coords ?? null
        }
        fitKey={`${selectedStop?.id ?? 'all'}-${previewRoute ? 'r' : 'n'}-${liveStops.length}-${petugasPos ? 'p' : 'x'}`}
        inArrivalArea={inWargaArea}
        onSelectStop={handleSelectWargaIcon}
      />

      {!fullHeight && (
        <>
          <div
            className="pilahin-map-label"
            style={{
              maxWidth: previewMeta ? 'calc(100% - 128px)' : 'calc(100% - 20px)',
              zIndex: 4,
            }}
          >
            <svg
              viewBox="0 0 24 24"
              width="15"
              height="15"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
              style={{ flexShrink: 0 }}
            >
              <path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z" />
              <circle cx="12" cy="9.5" r="2.5" />
            </svg>
            <span className="pilahin-map-label-text">
              Live Petugas{selectedStop ? ` · ${selectedStop.name}` : ''}
            </span>
          </div>

          {selectedStop && previewMeta && (
            <div className="pilahin-map-eta" style={{ zIndex: 4 }}>
              <b>{previewMeta.minutes} mnt</b>
              <span>{previewMeta.km} km</span>
            </div>
          )}

          <div className="pilahin-map-legend" style={{ zIndex: 4 }}>
            <span>
              <i className="dot green" /> Disetujui Admin
            </span>
            <span>
              <i className="dot blue" /> Petugas
            </span>
          </div>
        </>
      )}
    </div>
  );

  // Layar penuh ala "Mulai" Google Maps / Pokémon GO saat tombol "Ambil sekarang" diklik
  if (activeTab === 'rute' && isNavigatingMode && selectedStop) {
    const houseText = formatHouseLabel(selectedStop.house_number);
    const remainingKmText = formatDistance(navSnap.remainingMeters);
    const nextStep = navSnap.nextStep;
    const bannerTitle = routeLoading || !navRoute
      ? 'Menyiapkan rute...'
      : inWargaArea
      ? 'Anda tiba di tujuan'
      : nextStep?.instruction || 'Lanjut lurus';
    const bannerIcon = inWargaArea ? 'arrive' : nextStep?.icon || 'straight';
    const afterText = navSnap.afterStep?.instruction || 'Angkut Sampah Warga';

    return (
      <div
        className="pilahin-wrap"
        style={{
          padding: 0,
          gap: 0,
          height: '100dvh',
          maxHeight: '100dvh',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
      >
        {/* Top Turn-by-Turn Banner Hijau Ala Google Maps */}
        <div
          style={{
            background: '#1b7a34',
            color: '#ffffff',
            padding: '12px 14px',
            boxShadow: '0 3px 10px rgba(0, 0, 0, 0.16)',
            zIndex: 10,
            flexShrink: 0,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                minWidth: 44,
                paddingTop: 2,
              }}
            >
              <ManeuverIcon kind={bannerIcon} size={28} />
              <span style={{ fontSize: 13, fontWeight: 900, marginTop: 2 }}>
                {inWargaArea ? '0 m' : formatDistance(navSnap.distToNextM)}
              </span>
            </div>

            <div style={{ flex: 1, minWidth: 0 }}>
              <div
                style={{
                  fontSize: 19,
                  fontWeight: 900,
                  lineHeight: 1.2,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {bannerTitle}
              </div>
              <div
                style={{
                  fontSize: 13,
                  fontWeight: 600,
                  opacity: 0.94,
                  marginTop: 2,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                Tujuan: {selectedStop.name}
                {houseText ? ` · ${houseText}` : ''}
                {selectedStop.address ? ` · ${selectedStop.address}` : ''}
              </div>
            </div>
          </div>

          <div
            style={{
              marginTop: 8,
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              background: '#145a26',
              borderRadius: 8,
              padding: '4px 10px',
              fontSize: 11.5,
              fontWeight: 800,
            }}
          >
            <span>Lalu</span>
            <svg
              viewBox="0 0 24 24"
              width="14"
              height="14"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <line x1="5" y1="12" x2="19" y2="12" />
              <polyline points="12 5 19 12 12 19" />
            </svg>
            <span>{afterText}</span>
          </div>
        </div>

        {/* Peta Navigasi Penuh */}
        <main
          style={{
            flex: '1 1 auto',
            minHeight: 0,
            position: 'relative',
            overflow: 'hidden',
          }}
        >
          {renderMapCanvas(true)}

          <div className="pilahin-nav-mode-btn status">
            <i className={`dot ${navSnap.gpsStatus === 'ok' ? 'gps' : 'wait'}`} />
            {navSnap.gpsStatus === 'ok'
              ? `GPS aktif${navSnap.gpsAccuracy ? ` · ±${Math.round(navSnap.gpsAccuracy)} m` : ''}${navSnap.compassActive ? ' · Kompas' : ''}`
              : navSnap.gpsStatus === 'waiting'
              ? 'Mencari GPS...'
              : 'GPS tidak aktif'}
          </div>

          {(routeLoading || navSnap.gpsStatus === 'waiting' || gpsNotice) && (
            <div className="pilahin-nav-toast">
              {routeLoading
                ? 'Menyiapkan rute...'
                : gpsNotice
                ? gpsNotice
                : 'Mencari sinyal GPS...'}
            </div>
          )}
        </main>

        {/* Bottom Navigation Bar + Slide Button "Sampai tujuan" + Upload Foto Bukti */}
        <div
          style={{
            background: '#ffffff',
            borderTop: '1px solid #e2e8f0',
            boxShadow: '0 -4px 16px rgba(15, 23, 42, 0.1)',
            zIndex: 10,
            flexShrink: 0,
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '10px 14px 8px',
              gap: 12,
            }}
          >
            <button
              type="button"
              aria-label="Keluar dari navigasi"
              onClick={handleExitNavigation}
              style={{
                width: 42,
                height: 42,
                borderRadius: 999,
                border: '1.5px solid #cbd5e1',
                background: '#ffffff',
                color: '#0f172a',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                flexShrink: 0,
              }}
            >
              <svg
                viewBox="0 0 24 24"
                width="19"
                height="19"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <line x1="18" y1="6" x2="6" y2="18" />
                <line x1="6" y1="6" x2="18" y2="18" />
              </svg>
            </button>

            <div style={{ flex: 1, minWidth: 0, textAlign: 'center', paddingRight: 42 }}>
              <div style={{ fontSize: 19, fontWeight: 900, color: '#15803d', lineHeight: 1.15 }}>
                {inWargaArea
                  ? 'Di area warga'
                  : navRoute
                  ? `${Math.max(1, Math.ceil(navSnap.remainingSec / 60))} mnt`
                  : '...'}
              </div>
              <div
                style={{
                  fontSize: 11.5,
                  color: '#64748b',
                  fontWeight: 700,
                  marginTop: 2,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {remainingKmText} · {selectedStop.name}
              </div>
            </div>
          </div>

          {/* Tombol geser "Sampai tujuan" saat area warga masuk ke radar petugas */}
          {inWargaArea && !arrivedConfirmed && (
            <div
              style={{
                padding: '4px 14px 12px',
                animation: 'pilahinSlideUpIn 0.25s ease-out',
              }}
            >
              <div
                ref={slideTrackRef}
                onPointerMove={handleSlidePointerMove}
                onPointerUp={handleSlidePointerUp}
                onPointerCancel={handleSlidePointerUp}
                style={{
                  position: 'relative',
                  height: 54,
                  borderRadius: 999,
                  background: '#22a02b',
                  padding: 4,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  userSelect: 'none',
                  touchAction: 'none',
                  boxShadow: '0 4px 12px rgba(34, 160, 43, 0.28)',
                }}
              >
                <div
                  onPointerDown={handleSlidePointerDown}
                  onClick={completeSlideToArrive}
                  role="button"
                  tabIndex={0}
                  aria-label="Geser untuk konfirmasi sampai tujuan"
                  style={{
                    position: 'absolute',
                    left: 4,
                    transform: `translateX(${slideOffset}px)`,
                    transition: isDraggingSlide ? 'none' : 'transform 0.24s cubic-bezier(0.22, 1, 0.36, 1)',
                    width: 46,
                    height: 46,
                    borderRadius: 999,
                    background: '#ffffff',
                    color: '#1b7a34',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'grab',
                    boxShadow: '0 2px 6px rgba(0,0,0,0.2)',
                    zIndex: 2,
                  }}
                >
                  <svg
                    viewBox="0 0 24 24"
                    width="20"
                    height="20"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.3"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <polyline points="13 17 18 12 13 7" />
                    <polyline points="6 17 11 12 6 7" />
                  </svg>
                </div>
                <span
                  style={{
                    color: '#ffffff',
                    fontSize: 14.5,
                    fontWeight: 900,
                    letterSpacing: '0.01em',
                    pointerEvents: 'none',
                  }}
                >
                  Sampai tujuan
                </span>
              </div>
            </div>
          )}

          {/* Pilihan upload foto bukti langsung setelah tombol digeser sampai tujuan */}
          {arrivedConfirmed && (
            <div
              style={{
                padding: '14px 16px 16px',
                borderTop: '1px solid #e2e8f0',
                background: '#f8fafc',
                animation: 'pilahinSlideUpIn 0.28s ease-out',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  fontSize: 13.5,
                  fontWeight: 800,
                  color: '#15803d',
                  marginBottom: 12,
                }}
              >
                <svg
                  viewBox="0 0 24 24"
                  width="17"
                  height="17"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.1"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  style={{ flexShrink: 0 }}
                >
                  <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
                  <circle cx="12" cy="13" r="4" />
                </svg>
                <span>Upload Foto Bukti Pengangkutan ({selectedStop.name})</span>
              </div>

              <label
                className="pilahin-btn blue sm"
                style={{
                  width: '100%',
                  marginBottom: 10,
                  padding: '12px 16px',
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 10,
                }}
              >
                <svg
                  viewBox="0 0 24 24"
                  width="17"
                  height="17"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  style={{ flexShrink: 0 }}
                >
                  <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                  <polyline points="17 8 12 3 7 8" />
                  <line x1="12" y1="3" x2="12" y2="15" />
                </svg>
                <span>{proofFile ? `Ganti Foto (${proofFile.name})` : 'Pilih / Ambil Foto Bukti'}</span>
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  hidden
                  onChange={(e) => handleProofFileChange(e.target.files?.[0])}
                />
              </label>

              {proofPreview && (
                <div style={{ marginTop: 4, marginBottom: 12 }}>
                  <img
                    src={proofPreview}
                    alt="Bukti pengangkutan sampah"
                    style={{
                      width: '100%',
                      maxHeight: 140,
                      objectFit: 'cover',
                      borderRadius: 10,
                      border: '1px solid #cbd5e1',
                      display: 'block',
                    }}
                  />
                </div>
              )}

              {banner && (
                <div className={`pilahin-alert ${banner.type}`} style={{ marginBottom: 10 }}>
                  {banner.text}
                </div>
              )}

              <button
                type="button"
                className="pilahin-btn sm"
                style={{
                  width: '100%',
                  padding: '12px 16px',
                  marginTop: 2,
                }}
                disabled={!proofFile || sendingProof}
                onClick={handleSendProof}
              >
                {sendingProof ? 'Mengirim Bukti...' : 'Kirim Bukti & Selesaikan'}
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }

  const renderRuteTab = () => (
    <>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 12 }}>
        <h2 className="pilahin-title" style={{ margin: 0 }}>
          Live Maps Rute
        </h2>
        <button
          type="button"
          className="pilahin-bell-btn"
          aria-label="Notifikasi"
          onClick={handleBellClick}
        >
          <svg
            viewBox="0 0 24 24"
            width="20"
            height="20"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
            <path d="M13.73 21a2 2 0 0 1-3.46 0" />
          </svg>
          {hasUnreadNotif && <span className="pilahin-bell-dot" />}
        </button>
      </div>

      {banner && <div className={`pilahin-alert ${banner.type}`}>{banner.text}</div>}

      <div className="pilahin-stat">
        <div>
          <b style={{ color: 'var(--pilahin-green)' }}>{approvedRoutes.length}</b>
          Siap angkut
        </div>
        <div>
          <b style={{ color: 'var(--pilahin-red)' }}>{skippedCount}</b>
          Belum siap
        </div>
      </div>

      <div className="pilahin-card">
        {renderMapCanvas(false)}

        {selectedStop ? (
          <div key={selectedStop.id} className="pilahin-warga-detail">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <b style={{ fontSize: 15, display: 'block' }}>{selectedStop.name}</b>
                <div style={{ fontSize: 12, color: 'var(--pilahin-mute)', marginTop: 3, lineHeight: 1.4 }}> <b style={{ color: 'var(--pilahin-text)' }}>{selectedStop.address || '-'}</b>
                  {formatHouseLabel(selectedStop.house_number)
                    ? ` · ${formatHouseLabel(selectedStop.house_number)}`
                    : ''}
                </div>
              </div>
              <span
                className="pilahin-tag"
                style={{
                  flexShrink: 0,
                  whiteSpace: 'nowrap',
                  borderRadius: 99,
                  padding: '5px 10px',
                  fontSize: 11,
                  lineHeight: 1.2,
                  background: Boolean(Number(selectedStop.is_approved))
                    ? 'var(--pilahin-green)'
                    : 'var(--pilahin-mute)',
                }}
              >
                {Boolean(Number(selectedStop.is_approved)) ? 'Siap Diambil' : 'Belum Disetujui'}
              </span>
            </div>

            {selectedGeo?.isDemo && (
              <p className="pilahin-sub" style={{ margin: '8px 0 0', fontSize: 11.5 }}>

              </p>
            )}

            <div className="pilahin-stat" style={{ marginTop: 10, marginBottom: 10 }}>
              <div>
                <b style={{ color: 'var(--pilahin-green)', fontSize: 17 }}>{Number(selectedStop.org_count || 0)}</b>
                Organik
              </div>
              <div>
                <b style={{ color: 'var(--pilahin-blue)', fontSize: 17 }}>{Number(selectedStop.non_count || 0)}</b>
                Non-organik
              </div>
              <div>
                <b style={{ color: 'var(--pilahin-yellow-d)', fontSize: 17 }}>{Number(selectedStop.res_count || 0)}</b>
                Residu
              </div>
            </div>

            <button
              type="button"
              className="pilahin-btn sm"
              disabled={sendingReminder || !Boolean(Number(selectedStop.is_approved))}
              onClick={() => handleAmbilSekarang(selectedStop)}
            >
              {sendingReminder
                ? 'Memulai rute...'
                : Boolean(Number(selectedStop.is_approved))
                ? 'Ambil sekarang'
                : 'Menunggu konfirmasi admin'}
            </button>
          </div>
        ) : null}

        {loading && (
          <p className="pilahin-sub" style={{ margin: 0, fontSize: 12 }}>
            Memperbarui data peta...
          </p>
        )}
      </div>
    </>
  );

  const renderProfilTab = () => (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div className="pilahin-card pilahin-profile-card" style={{ marginBottom: 0, padding: 0, overflow: 'hidden' }}>
        <div className="pilahin-profile-hero">
          <div className="pilahin-profile-avatar" aria-hidden="true">
            {String(user.name || '?').trim().charAt(0).toUpperCase() || '?'}
          </div>
          <div className="pilahin-profile-hero-text">
            <h2 className="pilahin-profile-name" style={{ marginBottom: 0 }}>
              {user.name}
            </h2>
          </div>
        </div>

        <div className="pilahin-profile-info">
          <div className="pilahin-profile-row">
            <span className="pilahin-profile-row-icon">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                <rect x="3" y="4" width="18" height="16" rx="2" />
                <circle cx="9" cy="11" r="2" />
                <path d="M6 16a3 3 0 0 1 6 0" />
                <line x1="14" y1="9" x2="18" y2="9" />
                <line x1="14" y1="13" x2="18" y2="13" />
              </svg>
            </span>
            <span className="pilahin-profile-row-body">
              <small>No. Identitas Petugas</small>
              <b>{user.officer_id_number || '-'}</b>
            </span>
          </div>

          <div className="pilahin-profile-row">
            <span className="pilahin-profile-row-icon">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                <rect x="3" y="5" width="18" height="14" rx="2" />
                <polyline points="3 7 12 13 21 7" />
              </svg>
            </span>
            <span className="pilahin-profile-row-body">
              <small>Email</small>
              <b>{user.email}</b>
            </span>
          </div>
        </div>
      </div>

      <button
        type="button"
        className="pilahin-btn red"
        onClick={onLogout}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 8,
        }}
      >
        <svg
          viewBox="0 0 24 24"
          width="20"
          height="20"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.9"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
          <polyline points="16 17 21 12 16 7" />
          <line x1="21" y1="12" x2="9" y2="12" />
        </svg>
        <span>Keluar</span>
      </button>
    </div>
  );

  return (
    <div className="pilahin-shell">
      <div className="pilahin-scroll-area">
        <div className="pilahin-wrap">
          <div key={activeTab} className={`pilahin-page ${tabDirection === 'back' ? 'back' : ''}`}>
            {activeTab === 'rute' && renderRuteTab()}
            {activeTab === 'profil' && renderProfilTab()}
          </div>
        </div>
      </div>

      <nav className="pilahin-nav" aria-label="Navigasi Petugas">
        <div className="pilahin-nav-inner">
          <button
            type="button"
            className={activeTab === 'rute' ? 'active' : ''}
            onClick={() => setActiveTab('rute')}
          >
            <svg
              viewBox="0 0 24 24"
              width="21"
              height="21"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.9"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <polygon points="3 6 9 3 15 6 21 3 21 18 15 21 9 18 3 21" />
              <line x1="9" y1="3" x2="9" y2="18" />
              <line x1="15" y1="6" x2="15" y2="21" />
            </svg>
            <span>Rute</span>
          </button>
          <button
            type="button"
            className={activeTab === 'profil' ? 'active' : ''}
            onClick={() => setActiveTab('profil')}
          >
            <svg
              viewBox="0 0 24 24"
              width="21"
              height="21"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.9"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M20 21a8 8 0 0 0-16 0" />
              <circle cx="12" cy="7" r="4" />
            </svg>
            <span>Akun</span>
          </button>
        </div>
      </nav>
    </div>
  );
};

export default PetugasHomePage;