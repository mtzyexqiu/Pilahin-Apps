import React, { useEffect, useState } from 'react';
import { AuthUser, setStoredUser } from '../services/authService';
import LocationPicker from '../components/LocationPicker';
import { isValidCoord, LatLng } from '../services/geoService';
import {
  createWasteItem,
  resolvePhotoUrl,
  WASTE_CATEGORIES,
  WasteCategory,
  WasteItem,
} from '../services/wasteService';
import {
  fetchWargaLogs,
  fetchWargaPickupData,
  NotificationEntry,
  saveHomeLocation,
  triggerPickupAction,
  WasteLogEntry,
} from '../services/workflowService';

interface WargaHomePageProps {
  user: AuthUser;
  onLogout: () => void;
}

type QuestionKey = 'bio' | 'rot' | 'chem' | 'rec' | 'plas' | 'pap' | 'mg' | 'dirty';

interface SampleItem {
  name: string;
  emoji: string;
  category: WasteCategory;
  features: QuestionKey[];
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

export interface ConfirmedPickupRecord {
  wargaId: number;
  wargaName: string;
  confirmedAt: string;
  proofId?: string;
}

interface WargaProfileOverride {
  name?: string;
  phone?: string;
  kkNumber?: string;
  address?: string;
  houseNumber?: string;
}

const WARGA_PROOF_NOTIF_STORAGE_KEY = 'pilahin_warga_proof_notifications';
export const WARGA_PICKUP_CONFIRMED_STORAGE_KEY = 'pilahin_warga_pickup_confirmed';
const WARGA_PROFILE_OVERRIDE_KEY = 'pilahin_warga_profile_override';

const SOFT_COLLAPSE_EASE = '0.32s cubic-bezier(0.22, 1, 0.36, 1)';

function readWargaProfileOverride(): WargaProfileOverride {
  try {
    const raw = localStorage.getItem(WARGA_PROFILE_OVERRIDE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeWargaProfileOverride(next: WargaProfileOverride) {
  try {
    localStorage.setItem(WARGA_PROFILE_OVERRIDE_KEY, JSON.stringify(next));
    window.dispatchEvent(new Event('storage'));
  } catch {
    // Abaikan jika storage penuh
  }
}

function readConfirmedPickups(): ConfirmedPickupRecord[] {
  try {
    const raw = localStorage.getItem(WARGA_PICKUP_CONFIRMED_STORAGE_KEY);
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

function isWargaPickupConfirmed(
  records: ConfirmedPickupRecord[],
  wargaId?: number | string | null,
  wargaName?: string | null
): boolean {
  const normalizedName = String(wargaName || '').trim().toLowerCase();
  const numericId =
    wargaId !== undefined && wargaId !== null && String(wargaId).trim() !== ''
      ? Number(wargaId)
      : NaN;

  return records.some((rec) => {
    const idMatch = !Number.isNaN(numericId) && Number(rec.wargaId) === numericId;
    const nameMatch =
      Boolean(normalizedName) &&
      String(rec.wargaName || '').trim().toLowerCase() === normalizedName;
    return idMatch || nameMatch;
  });
}

function saveConfirmedPickup(record: ConfirmedPickupRecord): ConfirmedPickupRecord[] {
  const targetName = String(record.wargaName || '').trim().toLowerCase();
  const targetId = Number(record.wargaId);

  const current = readConfirmedPickups().filter((rec) => {
    const recName = String(rec.wargaName || '').trim().toLowerCase();
    const sameId = !Number.isNaN(targetId) && Number(rec.wargaId) === targetId;
    const sameName = targetName.length > 0 && recName === targetName;
    return !(sameId || sameName);
  });

  const updated = [record, ...current];
  localStorage.setItem(WARGA_PICKUP_CONFIRMED_STORAGE_KEY, JSON.stringify(updated));
  window.dispatchEvent(new Event('pilahin-pickup-confirmed'));
  return updated;
}

function readProofNotifications(
  wargaId?: number | string | null,
  wargaName?: string | null
): WargaProofNotification[] {
  try {
    const raw = localStorage.getItem(WARGA_PROOF_NOTIF_STORAGE_KEY);
    const list: WargaProofNotification[] = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(list) || list.length === 0) return [];

    const normalizedName = String(wargaName || '').trim().toLowerCase();
    const numericId =
      wargaId !== undefined && wargaId !== null && String(wargaId).trim() !== ''
        ? Number(wargaId)
        : NaN;

    if (Number.isNaN(numericId) && !normalizedName) {
      return [];
    }

    return list.filter((item) => {
      const idMatch = !Number.isNaN(numericId) && Number(item.wargaId) === numericId;
      const nameMatch =
        Boolean(normalizedName) &&
        String(item.wargaName || '').trim().toLowerCase() === normalizedName;
      return idMatch || nameMatch;
    });
  } catch {
    return [];
  }
}

function formatClockLabel(raw?: string): string {
  if (!raw) return 'Baru saja';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return raw;
  return d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
}

type TrackingStepIconKey = 'sorted' | 'approved' | 'heading' | 'picked' | 'done';

const renderTrackingStepIcon = (key: TrackingStepIconKey) => {
  switch (key) {
    case 'sorted':
      return (
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
          <polyline points="14 2 14 8 20 8" />
          <line x1="8" y1="13" x2="16" y2="13" />
          <line x1="8" y1="17" x2="13" y2="17" />
        </svg>
      );
    case 'approved':
      return (
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
          <polyline points="22 4 12 14.01 9 11.01" />
        </svg>
      );
    case 'heading':
      return (
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          <rect x="1" y="3" width="15" height="13" rx="2" />
          <polygon points="16 8 20 8 23 11 23 16 16 16 16 8" />
          <circle cx="5.5" cy="18.5" r="2.5" />
          <circle cx="18.5" cy="18.5" r="2.5" />
        </svg>
      );
    case 'picked':
      return (
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" />
          <polyline points="3.27 6.96 12 12.01 20.73 6.96" />
          <line x1="12" y1="22.08" x2="12" y2="12" />
        </svg>
      );
    case 'done':
    default:
      return (
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
        </svg>
      );
  }
};

const QUESTIONS: Record<QuestionKey, string> = {
  bio: 'Apakah sampah ini berasal dari makhluk hidup (tumbuhan, hewan, sisa makanan)?',
  rot: 'Apakah sampah ini mudah membusuk atau hancur sendiri dalam beberapa hari?',
  chem: 'Apakah sampah ini mengandung bahan kimia atau berbahaya?',
  rec: 'Apakah sampah ini bisa didaur ulang?',
  plas: 'Apakah sampah ini terbuat dari plastik?',
  pap: 'Apakah sampah ini terbuat dari kertas atau kardus?',
  mg: 'Apakah sampah ini terbuat dari logam atau kaca?',
  dirty: 'Apakah sampah ini kotor, basah, atau bercampur bahan lain?',
};

const KNOWLEDGE_DB: SampleItem[] = [
  { name: 'Sisa nasi', emoji: '🍚', category: 'org', features: ['bio', 'rot', 'dirty'] },
  { name: 'Kulit buah', emoji: '🍌', category: 'org', features: ['bio', 'rot'] },
  { name: 'Daun kering', emoji: '🍂', category: 'org', features: ['bio', 'rot'] },
  { name: 'Tulang ikan', emoji: '🐟', category: 'org', features: ['bio', 'rot', 'dirty'] },
  { name: 'Botol plastik', emoji: '🧴', category: 'non', features: ['plas', 'rec'] },
  { name: 'Kardus', emoji: '📦', category: 'non', features: ['pap', 'rec'] },
  { name: 'Kaleng', emoji: '🥫', category: 'non', features: ['mg', 'rec'] },
  { name: 'Botol kaca', emoji: '🍾', category: 'non', features: ['mg', 'rec'] },
  { name: 'Koran bekas', emoji: '📰', category: 'non', features: ['pap', 'rec'] },
  { name: 'Baterai', emoji: '🔋', category: 'res', features: ['chem', 'mg'] },
  { name: 'Popok bekas', emoji: '🧷', category: 'res', features: ['dirty'] },
  { name: 'Tisu bekas', emoji: '🧻', category: 'res', features: ['pap', 'dirty'] },
  { name: 'Styrofoam', emoji: '🥡', category: 'res', features: ['plas'] },
  { name: 'Kemasan sachet', emoji: '🍬', category: 'res', features: ['plas', 'dirty'] },
  { name: 'Lampu bekas', emoji: '💡', category: 'res', features: ['chem', 'mg'] },
  { name: 'Pecahan keramik', emoji: '🏺', category: 'res', features: ['mg'] },
];

const REVIEW_LABELS: Record<'ok' | 'blur' | 'wrong', string> = {
  ok: 'Sudah benar',
  blur: 'Foto buram',
  wrong: 'Jenis sampah tidak benar',
};

interface LibraryEntry {
  id: string;
  name: string;
  emoji: string;
  category: WasteCategory;
  keywords: string[];
  tip: string;
}

const WASTE_LIBRARY: LibraryEntry[] = [
  { id: 'org-1', name: 'Sisa nasi & makanan matang', emoji: '🍚', category: 'org', keywords: ['nasi', 'makanan', 'lauk', 'sisa'], tip: 'Tiriskan air berlebih sebelum masuk wadah organik.' },
  { id: 'org-2', name: 'Kulit buah & sayuran', emoji: '🍌', category: 'org', keywords: ['pisang', 'jeruk', 'apel', 'sayur', 'kulit', 'wortel'], tip: 'Potong kecil agar lebih cepat terurai atau dikompos.' },
  { id: 'org-3', name: 'Daun kering & ranting kecil', emoji: '🍂', category: 'org', keywords: ['daun', 'ranting', 'taman', 'pohon'], tip: 'Cocok jadi bahan karbon untuk kompos.' },
  { id: 'org-4', name: 'Ampas kopi & teh (non-kertas)', emoji: '☕', category: 'org', keywords: ['kopi', 'teh', 'ampas'], tip: 'Pastikan kantong teh celup bukan plastik/nilon.' },
  { id: 'org-5', name: 'Kulit telur', emoji: '🥚', category: 'org', keywords: ['telur', 'cangkang'], tip: 'Bilas sisa cairan dan remukkan sebelum dibuang.' },
  { id: 'org-6', name: 'Tulang ikan & ayam kecil', emoji: '🐟', category: 'org', keywords: ['tulang', 'ikan', 'ayam', 'duri'], tip: 'Bungkus rapat agar tidak mengundang lalat/bau.' },
  { id: 'org-7', name: 'Bunga layu & potongan rumput', emoji: '🌿', category: 'org', keywords: ['bunga', 'rumput', 'tanaman'], tip: 'Pisahkan dari tanah berbatu jika ingin dikompos.' },
  { id: 'org-8', name: 'Roti basi & kue kering', emoji: '🍞', category: 'org', keywords: ['roti', 'kue', 'tepung'], tip: 'Pastikan bebas dari kemasan plastik pembungkus.' },
  { id: 'org-9', name: 'Biji buah & sabut kelapa', emoji: '🥥', category: 'org', keywords: ['kelapa', 'sabut', 'biji', 'mangga'], tip: 'Sabut kelapa bisa dicacah terlebih dahulu.' },
  { id: 'org-10', name: 'Cangkang udang / kepiting / kerang', emoji: '🦐', category: 'org', keywords: ['udang', 'kepiting', 'kerang', 'kulit'], tip: 'Tiriskan agar tidak mudah berbau menyengat.' },
  { id: 'org-11', name: 'Kotoran hewan peliharaan (tanpa pasir)', emoji: '🐾', category: 'org', keywords: ['hewan', 'kucing', 'anjing', 'kotoran'], tip: 'Pisahkan dari pasir/litter penggumpal.' },
  { id: 'org-12', name: 'Sisa bumbu dapur alami', emoji: '🧄', category: 'org', keywords: ['bawang', 'cabai', 'jahe', 'kunyit', 'bumbu'], tip: 'Sisa bahan nabati segar lebih mudah terurai.' },
  { id: 'org-13', name: 'Kulit singkong, ubi & kentang', emoji: '🥔', category: 'org', keywords: ['singkong', 'ubi', 'kentang', 'kulit'], tip: 'Cacah kecil agar cepat terurai di kompos.' },
  { id: 'org-14', name: 'Ampas jus & sisa buah potong', emoji: '🍉', category: 'org', keywords: ['jus', 'buah', 'ampas', 'semangka'], tip: 'Tiriskan air berlebih sebelum dibuang.' },
  { id: 'org-15', name: 'Tongkol & kulit jagung', emoji: '🌽', category: 'org', keywords: ['jagung', 'tongkol', 'kulit'], tip: 'Potong menjadi bagian kecil supaya mudah dikompos.' },
  { id: 'org-16', name: 'Sayuran layu atau busuk', emoji: '🥬', category: 'org', keywords: ['sayur', 'layu', 'busuk', 'bayam', 'kangkung'], tip: 'Pisahkan dari plastik pembungkus sebelum dibuang.' },
  { id: 'org-17', name: 'Ampas tahu, tempe & olahan kedelai', emoji: '🍲', category: 'org', keywords: ['tahu', 'tempe', 'ampas', 'kedelai'], tip: 'Bisa jadi pakan ternak atau bahan kompos.' },
  { id: 'org-18', name: 'Kulit kacang & biji-bijian', emoji: '🥜', category: 'org', keywords: ['kacang', 'biji', 'kulit', 'kuaci'], tip: 'Pastikan tanpa kemasan plastik atau bumbu berminyak.' },
  { id: 'org-19', name: 'Serbuk gergaji & serutan kayu', emoji: '🪵', category: 'org', keywords: ['kayu', 'serbuk', 'gergaji', 'serutan'], tip: 'Gunakan kayu yang tidak dicat atau diawetkan kimia.' },
  { id: 'org-20', name: 'Jerami & sekam padi', emoji: '🌾', category: 'org', keywords: ['jerami', 'sekam', 'padi', 'gabah'], tip: 'Baik sebagai bahan karbon kompos atau mulsa.' },
  { id: 'org-21', name: 'Kulit bawang & tangkai sayur', emoji: '🧅', category: 'org', keywords: ['bawang', 'tangkai', 'batang', 'sayur'], tip: 'Potong pendek agar cepat terurai.' },
  { id: 'org-22', name: 'Kulit semangka & melon', emoji: '🍈', category: 'org', keywords: ['semangka', 'melon', 'kulit', 'buah'], tip: 'Potong kecil karena kulitnya tebal dan berair.' },
  { id: 'org-23', name: 'Kulit nanas & buah berserat', emoji: '🍍', category: 'org', keywords: ['nanas', 'kulit', 'buah', 'salak'], tip: 'Cacah dahulu agar tidak lama terurai.' },
  { id: 'org-24', name: 'Sisa daging mentah & jeroan', emoji: '🥩', category: 'org', keywords: ['daging', 'jeroan', 'sapi', 'ayam', 'mentah'], tip: 'Bungkus rapat dan segera buang agar tidak berbau.' },

  { id: 'non-1', name: 'Botol plastik PET (air mineral)', emoji: '🧴', category: 'non', keywords: ['botol', 'plastik', 'pet', 'minuman'], tip: 'Kosongkan sisa cairan, bilas, lalu pipihkan.' },
  { id: 'non-2', name: 'Gelas plastik minuman', emoji: '🥤', category: 'non', keywords: ['gelas', 'plastik', 'cup'], tip: 'Bilas sisa minuman agar tidak lengket.' },
  { id: 'non-3', name: 'Kardus & boks paket kering', emoji: '📦', category: 'non', keywords: ['kardus', 'boks', 'box', 'paket'], tip: 'Lipat rata dan lepaskan lakban/stiker tebal bila memungkinkan.' },
  { id: 'non-4', name: 'Kertas HVS, buku & koran bekas', emoji: '📰', category: 'non', keywords: ['kertas', 'koran', 'buku', 'hvs', 'majalah'], tip: 'Jaga tetap kering dan tidak berminyak.' },
  { id: 'non-5', name: 'Kaleng makanan & minuman', emoji: '🥫', category: 'non', keywords: ['kaleng', 'sarden', 'soda', 'logam'], tip: 'Bilas bersih dan hati-hati dengan tepi tajam tutup kaleng.' },
  { id: 'non-6', name: 'Botol & toples kaca utuh', emoji: '🍾', category: 'non', keywords: ['kaca', 'botol', 'toples', 'selai'], tip: 'Bilas bersih dan pastikan tidak pecah/retak.' },
  { id: 'non-7', name: 'Jirigen & wadah plastik tebal (HDPE)', emoji: '🛢️', category: 'non', keywords: ['jirigen', 'galon', 'hdpe', 'plastik', 'wadah'], tip: 'Bilas bersih dan pastikan bekas bahan aman.' },
  { id: 'non-8', name: 'Kaleng aerosol kosong', emoji: '💨', category: 'non', keywords: ['aerosol', 'semprot', 'kaleng', 'obat nyamuk'], tip: 'Pastikan isi benar-benar habis dan tidak dilubangi paksa.' },
  { id: 'non-9', name: 'Aluminium foil bersih', emoji: '✨', category: 'non', keywords: ['aluminium', 'foil', 'perak', 'logam'], tip: 'Bersihkan sisa makanan/minyak sebelum dikumpulkan.' },
  { id: 'non-10', name: 'Paper bag / kantong kertas kering', emoji: '🛍️', category: 'non', keywords: ['paper bag', 'kertas', 'tas kertas'], tip: 'Lipat rapi dan hindari terkena air.' },
  { id: 'non-11', name: 'Tutup botol plastik / logam terpilah', emoji: '🔘', category: 'non', keywords: ['tutup', 'botol', 'plastik', 'logam'], tip: 'Kumpulkan terpisah sesuai jenis materialnya.' },
  { id: 'non-12', name: 'Besi / kawat / seng rongsok ringan', emoji: '🔩', category: 'non', keywords: ['besi', 'kawat', 'seng', 'logam'], tip: 'Pastikan ujung tajam terbungkus aman.' },
  { id: 'non-13', name: 'Botol sampo, sabun & deterjen', emoji: '🧼', category: 'non', keywords: ['sampo', 'sabun', 'deterjen', 'botol'], tip: 'Bilas bersih sisa isi, lalu pipihkan.' },
  { id: 'non-14', name: 'Kantong plastik bersih & kering', emoji: '🛒', category: 'non', keywords: ['kresek', 'plastik', 'kantong', 'tas'], tip: 'Kumpulkan dalam satu kantong dan pastikan tidak basah.' },
  { id: 'non-15', name: 'Kemasan karton minuman (Tetra Pak)', emoji: '🧃', category: 'non', keywords: ['tetra pak', 'karton', 'susu', 'kotak', 'jus'], tip: 'Kosongkan, bilas, lalu pipihkan.' },
  { id: 'non-16', name: 'Majalah, brosur & kertas warna', emoji: '📚', category: 'non', keywords: ['majalah', 'brosur', 'kertas', 'warna', 'buku'], tip: 'Pisahkan dari kertas berminyak atau berlapis plastik.' },
  { id: 'non-17', name: 'Kaleng biskuit & kaleng besar', emoji: '🍪', category: 'non', keywords: ['kaleng', 'biskuit', 'besar', 'logam'], tip: 'Bersihkan dan lepaskan penutup plastik.' },
  { id: 'non-18', name: 'Pipa PVC & selang bekas', emoji: '🚰', category: 'non', keywords: ['pipa', 'pvc', 'selang', 'paralon'], tip: 'Potong pendek supaya mudah diangkut.' },
  { id: 'non-19', name: 'Pakaian & kain bekas layak pakai', emoji: '👕', category: 'non', keywords: ['baju', 'pakaian', 'kain', 'celana', 'donasi'], tip: 'Cuci bersih; bisa disumbangkan bila masih layak.' },
  { id: 'non-20', name: 'Sandal & sepatu bekas', emoji: '👟', category: 'non', keywords: ['sandal', 'sepatu', 'alas kaki', 'karet'], tip: 'Bersihkan dari lumpur dan ikat berpasangan.' },
  { id: 'non-21', name: 'Ember, gayung & hanger plastik', emoji: '🪣', category: 'non', keywords: ['ember', 'gayung', 'hanger', 'plastik'], tip: 'Pastikan kering dan bersih sebelum dikumpulkan.' },
  { id: 'non-22', name: 'Karton telur & kemasan karton kering', emoji: '🗃️', category: 'non', keywords: ['karton telur', 'kemasan', 'karton', 'kertas'], tip: 'Jaga tetap kering dan tidak berminyak.' },
  { id: 'non-23', name: 'Mainan plastik bekas', emoji: '🧸', category: 'non', keywords: ['mainan', 'plastik', 'anak', 'boneka'], tip: 'Lepas baterai dan bagian elektroniknya terlebih dahulu.' },
  { id: 'non-24', name: 'CD / DVD & kaset bekas', emoji: '💿', category: 'non', keywords: ['cd', 'dvd', 'kaset', 'disk'], tip: 'Kumpulkan terpisah dari sampah kertas.' },

  { id: 'res-1', name: 'Baterai AA / AAA (alkaline/zinc)', emoji: '🔋', category: 'res', keywords: ['baterai', 'batre', 'aa', 'aaa', 'alkaline', 'remote', 'jam'], tip: 'Jangan dibakar atau dibuang sembarangan; isolasi kutub jika perlu.' },
  { id: 'res-2', name: 'Baterai kancing (coin cell / jam / timbangan)', emoji: '🪙', category: 'res', keywords: ['baterai', 'batre', 'kancing', 'coin', 'jam tangan', 'timbangan'], tip: 'Jauhkan dari jangkauan anak kecil dan hewan peliharaan.' },
  { id: 'res-3', name: 'Baterai lithium / HP / powerbank rusak', emoji: '🔌', category: 'res', keywords: ['baterai', 'batre', 'lithium', 'hp', 'handphone', 'powerbank', 'baterai tanam'], tip: 'Jangan ditusuk atau ditekan karena berisiko memicu panas/api.' },
  { id: 'res-4', name: 'Baterai aki kering / motor kecil', emoji: '⚡', category: 'res', keywords: ['baterai', 'batre', 'aki', 'accu', 'motor'], tip: 'Tangani hati-hati karena mengandung elektrolit/bahan kimia.' },
  { id: 'res-5', name: 'Popok sekali pakai', emoji: '🧷', category: 'res', keywords: ['popok', 'pampers', 'diaper', 'bayi'], tip: 'Buang kotoran padat ke kloset, bilas, lalu bungkus rapat.' },
  { id: 'res-6', name: 'Pembalut & tisu basah/bekas', emoji: '🧻', category: 'res', keywords: ['pembalut', 'tisu', 'tisu basah', 'sanitary'], tip: 'Bungkus tertutup sebelum dimasukkan ke kantong residu.' },
  { id: 'res-7', name: 'Kemasan sachet (kopi, sampo, bumbu)', emoji: '🍬', category: 'res', keywords: ['sachet', 'bungkus', 'kopi', 'sampo', 'bumbu', 'plastik'], tip: 'Multilayer plastik/foil sulit didaur ulang sehingga masuk residu.' },
  { id: 'res-8', name: 'Styrofoam & wadah makanan berminyak', emoji: '🥡', category: 'res', keywords: ['styrofoam', 'gabus', 'box makan', 'mika kotor'], tip: 'Pisahkan dari sampah kering bersih.' },
  { id: 'res-9', name: 'Lampu neon / bohlam / LED mati', emoji: '💡', category: 'res', keywords: ['lampu', 'bohlam', 'neon', 'led', 'penerangan'], tip: 'Bungkus agar tidak pecah saat pengangkutan.' },
  { id: 'res-10', name: 'Pecahan kaca, piring & keramik', emoji: '🏺', category: 'res', keywords: ['pecahan', 'kaca', 'keramik', 'piring', 'gelas pecah'], tip: 'Bungkus tebal dengan kardus/kertas dan beri tanda pecah belah.' },
  { id: 'res-11', name: 'Puntung rokok & abu', emoji: '🚬', category: 'res', keywords: ['rokok', 'puntung', 'abu', 'asbak'], tip: 'Pastikan bara api sudah benar-benar padam.' },
  { id: 'res-12', name: 'Masker medis sekali pakai & spidol kering', emoji: '😷', category: 'res', keywords: ['masker', 'spidol', 'pulpen', 'alat tulis'], tip: 'Gunting tali masker dan bungkus tertutup sebelum dibuang.' },
  { id: 'res-13', name: 'Tisu makan & kertas berminyak', emoji: '🍽️', category: 'res', keywords: ['tisu', 'makan', 'berminyak', 'kertas'], tip: 'Kertas berminyak sulit didaur ulang, jadi masuk residu.' },
  { id: 'res-14', name: 'Struk thermal & kertas kado', emoji: '🎁', category: 'res', keywords: ['struk', 'thermal', 'kado', 'kertas'], tip: 'Kertas berlapis kimia atau metalik tidak bisa didaur ulang.' },
  { id: 'res-15', name: 'Kantong kresek kotor & berminyak', emoji: '🗑️', category: 'res', keywords: ['kresek', 'kotor', 'plastik', 'minyak'], tip: 'Plastik yang tidak bisa dibersihkan masuk residu.' },
  { id: 'res-16', name: 'Pakaian rusak & kain perca', emoji: '🧦', category: 'res', keywords: ['baju', 'kaus kaki', 'kain', 'perca', 'rusak'], tip: 'Bila masih bisa dipakai, sebaiknya disumbangkan.' },
  { id: 'res-17', name: 'Sikat gigi & pisau cukur sekali pakai', emoji: '🪥', category: 'res', keywords: ['sikat gigi', 'cukur', 'silet', 'pisau'], tip: 'Bungkus bagian tajam agar petugas aman.' },
  { id: 'res-18', name: 'Lakban, selotip & karet gelang', emoji: '📎', category: 'res', keywords: ['lakban', 'selotip', 'karet', 'isolasi'], tip: 'Lepaskan dari kardus agar kardus tetap bisa didaur ulang.' },
  { id: 'res-19', name: 'Lilin & korek api', emoji: '🕯️', category: 'res', keywords: ['lilin', 'korek', 'api', 'gas'], tip: 'Pastikan sudah padam dan dingin sebelum dibuang.' },
  { id: 'res-20', name: 'Sedotan & sendok plastik sekali pakai', emoji: '🥄', category: 'res', keywords: ['sedotan', 'sendok', 'garpu', 'plastik'], tip: 'Ukurannya kecil dan ringan sehingga sulit didaur ulang.' },
  { id: 'res-21', name: 'Obat kedaluwarsa & kemasannya', emoji: '💊', category: 'res', keywords: ['obat', 'kedaluwarsa', 'tablet', 'sirup'], tip: 'Jangan dibuang ke saluran air; bungkus rapat.' },
  { id: 'res-22', name: 'Kabel, charger & earphone rusak', emoji: '🔗', category: 'res', keywords: ['kabel', 'charger', 'earphone', 'headset'], tip: 'Kumpulkan terpisah untuk titik e-waste bila tersedia.' },
  { id: 'res-23', name: 'HP & elektronik kecil rusak', emoji: '📱', category: 'res', keywords: ['hp', 'elektronik', 'ponsel', 'rusak'], tip: 'Hapus data pribadi dan serahkan ke tempat e-waste.' },
  { id: 'res-24', name: 'Kemasan snack metalized', emoji: '🍿', category: 'res', keywords: ['snack', 'chiki', 'kemasan', 'metalized', 'bungkus'], tip: 'Plastik berlapis alumunium tidak bisa didaur ulang.' },
  { id: 'res-25', name: 'Pasir kucing bekas', emoji: '🐱', category: 'res', keywords: ['pasir', 'kucing', 'litter', 'hewan'], tip: 'Bungkus rapat agar bau dan debu tidak menyebar.' },
  { id: 'res-26', name: 'Termometer & benda berisi merkuri', emoji: '🌡️', category: 'res', keywords: ['termometer', 'merkuri', 'raksa'], tip: 'Jangan dipecahkan; simpan dalam wadah tertutup.' },
];

function pickNextQuestion(remaining: SampleItem[], asked: QuestionKey[]): QuestionKey | null {
  const distinctCategories = new Set(remaining.map((r) => r.category));
  if (distinctCategories.size <= 1) return null;

  let best: QuestionKey | null = null;
  let bestScore = 999;

  (Object.keys(QUESTIONS) as QuestionKey[]).forEach((key) => {
    if (asked.includes(key)) return;
    const yesCount = remaining.filter((r) => r.features.includes(key)).length;
    if (!yesCount || yesCount === remaining.length) return;
    const score = Math.abs(yesCount - (remaining.length - yesCount));
    if (score < bestScore) {
      bestScore = score;
      best = key;
    }
  });

  return best;
}

const WargaHomePage: React.FC<WargaHomePageProps> = ({ user, onLogout }) => {
  const [activeTab, setActiveTab] = useState<'pilah' | 'dash' | 'ambil' | 'catatan' | 'profil'>('pilah');
  const [dashCat, setDashCat] = useState<WasteCategory>('org');

  const [showPickupSection, setShowPickupSection] = useState(true);
  const [showAllTimeline, setShowAllTimeline] = useState(false);

  const [quickCat, setQuickCat] = useState<WasteCategory | null>(null);
  const [quickPhotoFile, setQuickPhotoFile] = useState<File | null>(null);
  const [quickPhotoPreview, setQuickPhotoPreview] = useState<string | null>(null);
  const [quickName, setQuickName] = useState('');

  const [items, setItems] = useState<WasteItem[]>([]);
  const [logs, setLogs] = useState<WasteLogEntry[]>([]);
  const [notifications, setNotifications] = useState<NotificationEntry[]>([]);
  const [proofNotifications, setProofNotifications] = useState<WargaProofNotification[]>(() =>
    readProofNotifications(user.id, user.name)
  );
  const [confirmedRecords, setConfirmedRecords] = useState<ConfirmedPickupRecord[]>(() =>
    readConfirmedPickups()
  );
  const [loadingItems, setLoadingItems] = useState(false);
  const [saving, setSaving] = useState(false);
  const [confirmingPickup, setConfirmingPickup] = useState(false);
  const [, setBanner] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(null);

  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [started, setStarted] = useState(false);
  const [chooseManual, setChooseManual] = useState(false);
  const [remaining, setRemaining] = useState<SampleItem[]>(KNOWLEDGE_DB);
  const [asked, setAsked] = useState<QuestionKey[]>([]);
  const [stepCount, setStepCount] = useState(0);
  const [currentQ, setCurrentQ] = useState<QuestionKey | null>(null);
  const [guessResult, setGuessResult] = useState<SampleItem | null>(null);
  const [manualFallback, setManualFallback] = useState(false);
  const [showLibrary, setShowLibrary] = useState(false);
  const [libraryQuery, setLibraryQuery] = useState('');
  const [libraryCat, setLibraryCat] = useState<'all' | WasteCategory>('all');
  const [selectedLibraryId, setSelectedLibraryId] = useState<string | null>(null);

  const [profileOverride, setProfileOverride] = useState<WargaProfileOverride>(() =>
    readWargaProfileOverride()
  );
  const [editingSection, setEditingSection] = useState<'none' | 'account' | 'address' | 'location'>('none');
  const [homeLocation, setHomeLocation] = useState<LatLng | null>(() =>
    isValidCoord(user.latitude, user.longitude)
      ? { lat: Number(user.latitude), lng: Number(user.longitude) }
      : null
  );
  const [savingLocation, setSavingLocation] = useState(false);
  const [draftName, setDraftName] = useState('');
  const [draftPhone, setDraftPhone] = useState('');
  const [draftKk, setDraftKk] = useState('');
  const [draftAddress, setDraftAddress] = useState('');
  const [draftHouseNumber, setDraftHouseNumber] = useState('');
  const [, setProfileNotice] = useState('');

  const loadWargaData = async () => {
    setLoadingItems(true);
    try {
      const [pickupRes, logsRes] = await Promise.all([
        fetchWargaPickupData(user.id),
        fetchWargaLogs(user.id),
      ]);

      if (pickupRes.success) {
        setItems(pickupRes.items || []);
        setNotifications(pickupRes.notifications || []);
      } else {
        setBanner({ type: 'error', text: pickupRes.message || 'Gagal memuat data sampah.' });
      }

      if (logsRes.success) {
        setLogs(logsRes.logs || []);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Kesalahan jaringan';
      setBanner({ type: 'error', text: `Gagal memuat data dari server XAMPP: ${msg}` });
    } finally {
      setLoadingItems(false);
    }
  };

  useEffect(() => {
    loadWargaData();
  }, [user.id]);

  useEffect(() => {
    const syncStorageState = () => {
      setProofNotifications(readProofNotifications(user.id, user.name));
      setConfirmedRecords(readConfirmedPickups());
      setProfileOverride(readWargaProfileOverride());
    };
    syncStorageState();
    window.addEventListener('storage', syncStorageState);
    window.addEventListener('pilahin-pickup-confirmed', syncStorageState);
    const intervalId = window.setInterval(syncStorageState, 1000);
    return () => {
      window.removeEventListener('storage', syncStorageState);
      window.removeEventListener('pilahin-pickup-confirmed', syncStorageState);
      window.clearInterval(intervalId);
    };
  }, [user.id, user.name]);

  const isConfirmed = isWargaPickupConfirmed(confirmedRecords, user.id, user.name);

  const handleConfirmPickup = async () => {
    setConfirmingPickup(true);
    setBanner(null);
    try {
      const latestProof = proofNotifications[0];
      const updated = saveConfirmedPickup({
        wargaId: Number(user.id),
        wargaName: user.name,
        confirmedAt: new Date().toISOString(),
        proofId: latestProof?.id,
      });
      setConfirmedRecords(updated);

      if (items.length > 0) {
        try {
          await triggerPickupAction('mark_picked', user.id);
        } catch {
          // Tetap lanjutkan konfirmasi lokal agar section langsung hilang dan icon petugas terhapus
        }
      }

      await loadWargaData();
    } finally {
      setConfirmingPickup(false);
    }
  };

  const resetPhoto = () => {
    if (photoPreview && photoPreview.startsWith('blob:')) {
      URL.revokeObjectURL(photoPreview);
    }
    setPhotoFile(null);
    setPhotoPreview(null);
  };

  const resetQuickAdd = () => {
    if (quickPhotoPreview && quickPhotoPreview.startsWith('blob:')) {
      URL.revokeObjectURL(quickPhotoPreview);
    }
    setQuickCat(null);
    setQuickPhotoFile(null);
    setQuickPhotoPreview(null);
    setQuickName('');
  };

  const openQuickAdd = (cat: WasteCategory) => {
    resetQuickAdd();
    setQuickCat(cat);
    setQuickName(`Sampah ${WASTE_CATEGORIES[cat].name.toLowerCase()}`);
    setBanner(null);
  };

  const handleQuickPhotoChange = (file?: File) => {
    if (!file) return;
    if (quickPhotoPreview && quickPhotoPreview.startsWith('blob:')) {
      URL.revokeObjectURL(quickPhotoPreview);
    }
    const url = URL.createObjectURL(file);
    setQuickPhotoFile(file);
    setQuickPhotoPreview(url);
  };

  const handleQuickSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickCat) return;
    setSaving(true);
    setBanner(null);
    try {
      const catMeta = WASTE_CATEGORIES[quickCat];
      const finalName = quickName.trim() || `Sampah ${catMeta.name.toLowerCase()}`;
      const res = await createWasteItem({
        user_id: user.id,
        name: finalName,
        emoji: catMeta.emoji,
        category: quickCat,
        photo_file: quickPhotoFile,
      });

      if (res.success && res.item) {
        setItems((prev) => [res.item!, ...prev]);
        setBanner({ type: 'success', text: `Masuk ke ${catMeta.name} ✓` });
        setDashCat(quickCat);
        resetQuickAdd();
      } else {
        setBanner({ type: 'error', text: res.message || 'Gagal menyimpan sampah.' });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Kesalahan respons server';
      setBanner({ type: 'error', text: `Gagal menyimpan sampah: ${msg}` });
    } finally {
      setSaving(false);
    }
  };

  const startQuiz = (keepPhoto = true) => {
    const fresh = KNOWLEDGE_DB.slice();
    const firstQ = pickNextQuestion(fresh, []);
    if (!keepPhoto) resetPhoto();
    setStarted(true);
    setChooseManual(false);
    setManualFallback(false);
    setGuessResult(null);
    setRemaining(fresh);
    setAsked([]);
    setStepCount(0);
    setCurrentQ(firstQ);
  };

  const handlePhotoChange = (file?: File) => {
    if (!file) return;
    setBanner(null);
    if (photoPreview && photoPreview.startsWith('blob:')) {
      URL.revokeObjectURL(photoPreview);
    }
    const previewUrl = URL.createObjectURL(file);
    setPhotoFile(file);
    setPhotoPreview(previewUrl);
    setStarted(true);
    setChooseManual(true);
  };

  const handleAnswer = (answerYes: boolean) => {
    if (!currentQ) return;
    const nextAsked = [...asked, currentQ];
    const nextRem = remaining.filter((item) => item.features.includes(currentQ) === answerYes);
    const nextStep = stepCount + 1;

    setAsked(nextAsked);
    setRemaining(nextRem);
    setStepCount(nextStep);

    if (nextRem.length === 0) {
      setCurrentQ(null);
      setManualFallback(true);
      return;
    }

    const nextQ = pickNextQuestion(nextRem, nextAsked);
    if (!nextQ) {
      setCurrentQ(null);
      setGuessResult(nextRem[0]);
    } else {
      setCurrentQ(nextQ);
    }
  };

  const handleSaveWaste = async (name: string, emoji: string, category: WasteCategory) => {
    setSaving(true);
    setBanner(null);
    try {
      const res = await createWasteItem({
        user_id: user.id,
        name,
        emoji,
        category,
        photo_file: photoFile,
      });

      if (res.success && res.item) {
        setItems((prev) => [res.item!, ...prev]);
        setBanner({ type: 'success', text: `Masuk ke ${WASTE_CATEGORIES[category].name} ✓` });
        resetPhoto();
        setStarted(false);
        setChooseManual(false);
        setManualFallback(false);
        setGuessResult(null);
        setCurrentQ(null);
        setDashCat(category);
        setActiveTab('dash');
      } else {
        setBanner({ type: 'error', text: res.message || 'Gagal menyimpan sampah.' });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Kesalahan respons server';
      setBanner({ type: 'error', text: `Gagal menyimpan sampah: ${msg}` });
    } finally {
      setSaving(false);
    }
  };

  const handlePickupAction = async (action: 'submit' | 'cancel' | 'redo_bad' | 'mark_picked') => {
    setSaving(true);
    setBanner(null);
    try {
      const res = await triggerPickupAction(action, user.id);
      if (res.success) {
        setBanner({
          type: 'success',
          text: res.message || 'Status pengambilan diperbarui.',
        });
        await loadWargaData();
        if (action === 'redo_bad') {
          setActiveTab('pilah');
        } else if (action === 'mark_picked') {
          setActiveTab('catatan');
        }
      } else {
        setBanner({ type: 'error', text: res.message || 'Gagal memperbarui status.' });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Kesalahan jaringan';
      setBanner({ type: 'error', text: `Gagal memproses aksi: ${msg}` });
    } finally {
      setSaving(false);
    }
  };

  const getCurrentSubmissionStatus = (): 'draft' | 'pending' | 'returned' | 'approved' => {
    if (!items.length) return 'draft';
    if (items.some((i) => i.submission_status === 'returned')) return 'returned';
    if (items.some((i) => i.submission_status === 'pending')) return 'pending';
    if (items.some((i) => i.submission_status === 'approved')) return 'approved';
    return 'draft';
  };

  const renderPilahTab = () => {
    const photoBox = (
      <div className="pilahin-photo">
        {photoPreview ? <img src={photoPreview} alt="Foto sampah" /> : '📸'}
      </div>
    );

    if (showLibrary) {
      const q = libraryQuery.trim().toLowerCase();
      const filteredLibrary = WASTE_LIBRARY.filter((entry) => {
        const matchCat = libraryCat === 'all' || entry.category === libraryCat;
        if (!matchCat) return false;
        if (!q) return true;
        return (
          entry.name.toLowerCase().includes(q) ||
          entry.tip.toLowerCase().includes(q) ||
          WASTE_CATEGORIES[entry.category].name.toLowerCase().includes(q) ||
          entry.keywords.some((kw) => kw.toLowerCase().includes(q))
        );
      });

      const selectedLibraryEntry = WASTE_LIBRARY.find((entry) => entry.id === selectedLibraryId) || null;

      return (
        <>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}>
            <button
              type="button"
              className="pilahin-lib-icon-btn"
              aria-label="Kembali"
              title="Kembali"
              onClick={() => {
                setSelectedLibraryId(null);
                setShowLibrary(false);
              }}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
                <line x1="19" y1="12" x2="5" y2="12" />
                <polyline points="12 19 5 12 12 5" />
              </svg>
            </button>
            <h2 className="pilahin-title" style={{ margin: 0 }}>Perpustakaan sampah</h2>
          </div>

          <div className="pilahin-field pilahin-lib-search" style={{ marginBottom: 10 }}>
            <svg
              className="pilahin-lib-search-icon"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <circle cx="11" cy="11" r="8" />
              <line x1="21" y1="21" x2="16.65" y2="16.65" />
            </svg>
            <input
              type="search"
              className="pilahin-input"
              placeholder="Cari sampah... misal: baterai, botol, sisa nasi"
              value={libraryQuery}
              onChange={(e) => setLibraryQuery(e.target.value)}
            />
          </div>

          <div className="pilahin-tabs" style={{ marginBottom: 12 }}>
            <button
              type="button"
              className={`pilahin-tab-btn ${libraryCat === 'all' ? 'active' : ''}`}
              onClick={() => setLibraryCat('all')}
            >
              Semua ({WASTE_LIBRARY.length})
            </button>
            {(Object.keys(WASTE_CATEGORIES) as WasteCategory[]).map((cat) => (
              <button
                key={cat}
                type="button"
                className={`pilahin-tab-btn ${libraryCat === cat ? 'active' : ''}`}
                onClick={() => setLibraryCat(cat)}
              >
                {WASTE_CATEGORIES[cat].name}
              </button>
            ))}
          </div>

          {filteredLibrary.length > 0 ? (
            <div className="pilahin-lib-grid">
              {filteredLibrary.map((entry) => (
                <button
                  key={entry.id}
                  type="button"
                  className="pilahin-lib-tile"
                  aria-label={entry.name}
                  title={entry.name}
                  onClick={() => setSelectedLibraryId(entry.id)}
                >
                  <span className="pilahin-lib-tile-emoji">{entry.emoji}</span>
                </button>
              ))}
            </div>
          ) : (
            <div className="pilahin-card" style={{ textAlign: 'center' }}>
              <p className="pilahin-sub" style={{ margin: 0 }}>
                Tidak ada jenis sampah yang cocok dengan “{libraryQuery}”.
              </p>
            </div>
          )}

          {selectedLibraryEntry && (
            <div
              className="pilahin-lib-overlay"
              role="dialog"
              aria-modal="true"
              onClick={() => setSelectedLibraryId(null)}
            >
              <div className="pilahin-lib-detail" onClick={(e) => e.stopPropagation()}>
                <span className="pilahin-lib-detail-emoji">{selectedLibraryEntry.emoji}</span>
                <h3 className="pilahin-lib-detail-name">{selectedLibraryEntry.name}</h3>
                <span className={`pilahin-tag ${selectedLibraryEntry.category}`}>
                  {WASTE_CATEGORIES[selectedLibraryEntry.category].name}
                </span>
                <p className="pilahin-sub" style={{ margin: '12px 0 14px' }}>
                  {selectedLibraryEntry.tip}
                </p>
                <button
                  type="button"
                  className="pilahin-btn blue"
                  onClick={() => setSelectedLibraryId(null)}
                >
                  Tutup
                </button>
              </div>
            </div>
          )}
        </>
      );
    }

    if (!started) {
      return (
        <>
          <div className="pilahin-photo pilahin-photo-home">
            {photoPreview ? (
              <img src={photoPreview} alt="Foto sampah" />
            ) : (
              <span className="pilahin-photo-home-label">Foto Sampah nya</span>
            )}
          </div>
          <label className="pilahin-btn blue">
            Ambil / Pilih Foto
            <input
              type="file"
              accept="image/*"
              capture="environment"
              hidden
              onChange={(e) => handlePhotoChange(e.target.files?.[0])}
            />
          </label>
          <button
            type="button"
            className="pilahin-btn ghost"
            onClick={() => {
              setShowLibrary(true);
              setLibraryQuery('');
              setLibraryCat('all');
            }}
          >
            Perpustakaan
          </button>
        </>
      );
    }

    if (chooseManual) {
      return (
        <>
          {photoBox}
          <div className="pilahin-bubble">Sampah ini termasuk jenis apa?</div>
          <button
            type="button"
            className="pilahin-btn"
            disabled={saving}
            onClick={() => handleSaveWaste('Sampah organik', '🥬', 'org')}
          >
            🥬 Organik
          </button>
          <button
            type="button"
            className="pilahin-btn blue"
            disabled={saving}
            onClick={() => handleSaveWaste('Sampah non-organik', '♻️', 'non')}
          >
            ♻️ Non-organik
          </button>
          <button
            type="button"
            className="pilahin-btn yellow"
            disabled={saving}
            onClick={() => handleSaveWaste('Sampah residu', '🗑️', 'res')}
          >
            🗑️ Residu
          </button>
          <button
            type="button"
            className="pilahin-btn ghost"
            disabled={saving}
            onClick={() => startQuiz(true)}
          >
            🤔 Tidak yakin (Tanya jawab)
          </button>
        </>
      );
    }

    if (manualFallback) {
      return (
        <>
          {photoBox}
          <div className="pilahin-bubble">Aku belum bisa menebaknya. Masukkan ke kategori mana?</div>
          {(Object.keys(WASTE_CATEGORIES) as WasteCategory[]).map((cat) => (
            <button
              key={cat}
              type="button"
              className={`pilahin-btn ${cat === 'non' ? 'blue' : cat === 'res' ? 'yellow' : ''}`}
              disabled={saving}
              onClick={() => handleSaveWaste('Sampah lain', '❓', cat)}
            >
              {WASTE_CATEGORIES[cat].emoji} {WASTE_CATEGORIES[cat].name}
            </button>
          ))}
        </>
      );
    }

    if (guessResult) {
      return (
        <>
          {photoBox}
          <div className="pilahin-bubble">
            Aku tahu! Ini <b>{guessResult.name}</b> {guessResult.emoji}
            <br />
            <br />
            <span className={`pilahin-tag ${guessResult.category}`}>
              {WASTE_CATEGORIES[guessResult.category].name}
            </span>
          </div>
          <button
            type="button"
            className="pilahin-btn"
            disabled={saving}
            onClick={() => handleSaveWaste(guessResult.name, guessResult.emoji, guessResult.category)}
          >
            {saving ? 'Menyimpan...' : 'Simpan ke dashboard'}
          </button>
          <button
            type="button"
            className="pilahin-btn ghost"
            disabled={saving}
            onClick={() => startQuiz(true)}
          >
            Tebakan salah, ulangi
          </button>
        </>
      );
    }

    return (
      <>
        <div className="pilahin-bar">
          <i style={{ width: `${Math.min(95, stepCount * 18)}%` }} />
        </div>
        {photoBox}
        <div className="pilahin-bubble">{currentQ ? QUESTIONS[currentQ] : 'Menyiapkan pertanyaan...'}</div>
        <div className="pilahin-row">
          <button type="button" className="pilahin-btn" disabled={saving} onClick={() => handleAnswer(true)}>
            Ya
          </button>
          <button type="button" className="pilahin-btn red" disabled={saving} onClick={() => handleAnswer(false)}>
            Tidak
          </button>
        </div>
      </>
    );
  };

  const renderDashboardTab = () => {
    const filtered = items.filter((i) => i.category === dashCat);
    const activeCatMeta = WASTE_CATEGORIES[dashCat];

    return (
      <>
        <h2 className="pilahin-title">Dashboard sampahmu</h2>

        <div className="pilahin-tabs">
          {(Object.keys(WASTE_CATEGORIES) as WasteCategory[]).map((cat) => (
            <button
              key={cat}
              type="button"
              className={`pilahin-tab-btn ${dashCat === cat ? 'active' : ''}`}
              onClick={() => {
                setDashCat(cat);
                if (quickCat && quickCat !== cat) {
                  resetQuickAdd();
                }
              }}
            >
              {WASTE_CATEGORIES[cat].name}
            </button>
          ))}
        </div>

        {quickCat === dashCat && (
          <form className="pilahin-card" style={{ borderColor: 'var(--pilahin-blue)' }} onSubmit={handleQuickSave}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
              <b>
                {activeCatMeta.emoji} Tambah Sampah {activeCatMeta.name}
              </b>
              <button
                type="button"
                className="pilahin-tab-btn"
                style={{ flex: '0 0 auto', padding: '5px 10px' }}
                onClick={resetQuickAdd}
              >
                ✕ Batal
              </button>
            </div>

            <div className="pilahin-photo" style={{ aspectRatio: '16 / 10', fontSize: 40 }}>
              {quickPhotoPreview ? <img src={quickPhotoPreview} alt="Preview sampah" /> : activeCatMeta.emoji}
            </div>

            <label className="pilahin-btn blue sm" style={{ marginBottom: 10 }}>
              {quickPhotoFile ? 'Ganti Foto Sampah' : 'Pilih / Ambil Foto'}
              <input
                type="file"
                accept="image/*"
                capture="environment"
                hidden
                onChange={(e) => handleQuickPhotoChange(e.target.files?.[0])}
              />
            </label>

            <div className="pilahin-field">
              <label className="pilahin-label">Nama Sampah</label>
              <input
                type="text"
                className="pilahin-input"
                placeholder={`Contoh: ${activeCatMeta.name === 'Organik' ? 'Kulit pisang' : activeCatMeta.name === 'Non-organik' ? 'Botol plastik' : 'Kemasan sachet'}`}
                value={quickName}
                onChange={(e) => setQuickName(e.target.value)}
                required
              />
            </div>

            <button
              type="submit"
              className={`pilahin-btn ${dashCat === 'non' ? 'blue' : dashCat === 'res' ? 'yellow' : ''}`}
              disabled={saving}
            >
              {saving ? 'Menyimpan...' : `Simpan ke ${activeCatMeta.name}`}
            </button>
          </form>
        )}

        {loadingItems ? (
          <div className="pilahin-card">
            <p className="pilahin-sub" style={{ margin: 0 }}>
              Memuat data sampah...
            </p>
          </div>
        ) : filtered.length > 0 ? (
          <div className="pilahin-grid">
            {filtered.map((item) => {
              const imgUrl = resolvePhotoUrl(item.photo_path);
              return (
                <div key={item.id} className="pilahin-th">
                  {imgUrl ? <img src={imgUrl} alt={item.name} /> : item.emoji}
                  <b>{item.name}</b>
                </div>
              );
            })}
            <button
              type="button"
              className="pilahin-add-tile"
              disabled={saving}
              onClick={() => openQuickAdd(dashCat)}
            >
              <span>＋</span>
              Tambah sampah
            </button>
          </div>
        ) : (
          <div className="pilahin-card" style={{ textAlign: 'center' }}>
            <div className="pilahin-big">{activeCatMeta.emoji}</div>
            <p className="pilahin-sub">
              Belum ada sampah {activeCatMeta.name.toLowerCase()}.
              <br />
              Tambahkan sampah {activeCatMeta.name.toLowerCase()} pertamamu!
            </p>
            <button
              type="button"
              className={`pilahin-btn ${dashCat === 'non' ? 'blue' : dashCat === 'res' ? 'yellow' : ''}`}
              disabled={saving}
              onClick={() => openQuickAdd(dashCat)}
            >
              ＋ Tambah sampah {activeCatMeta.name.toLowerCase()}
            </button>
          </div>
        )}
      </>
    );
  };

  const renderAmbilTab = () => {
    const subStatus = getCurrentSubmissionStatus();
    const etaValue = items.find((i) => i.eta_window)?.eta_window || 'Segera dijadwalkan';
    const badItems = items.filter((i) => i.review_status === 'blur' || i.review_status === 'wrong');

    const latestProof = proofNotifications[0] || null;
    const hasHeadingOut =
      Boolean(latestProof) ||
      notifications.some((n) => String(n.message || '').toLowerCase().includes('menuju'));
    const hasApproved =
      subStatus === 'approved' ||
      hasHeadingOut ||
      notifications.some((n) => String(n.message || '').toLowerCase().includes('disetujui'));
    const hasSubmitted =
      hasApproved || subStatus === 'pending' || subStatus === 'returned' || items.length > 0;

    const showPickupNotificationSection =
      !isConfirmed && (Boolean(latestProof) || hasApproved || hasSubmitted || notifications.length > 0);

    const activeStepIndex = latestProof
      ? 4
      : hasHeadingOut
      ? 2
      : hasApproved
      ? 1
      : hasSubmitted
      ? 0
      : 0;

    const trackingSteps: Array<{
      label: string;
      iconKey: TrackingStepIconKey;
      done: boolean;
    }> = [
      { label: 'Dipilah', iconKey: 'sorted', done: items.length > 0 || hasSubmitted },
      { label: 'Disetujui', iconKey: 'approved', done: hasApproved },
      { label: 'Menuju', iconKey: 'heading', done: hasHeadingOut },
      { label: 'Diangkut', iconKey: 'picked', done: Boolean(latestProof) },
      { label: 'Selesai', iconKey: 'done', done: Boolean(latestProof) },
    ];

    interface TimelineRow {
      id: string;
      time: string;
      title: string;
      detail: string;
      active: boolean;
      proof?: WargaProofNotification;
    }

    const timelineRows: TimelineRow[] = [];

    proofNotifications.forEach((p, idx) => {
      timelineRows.push({
        id: `proof-${p.id}`,
        time: formatClockLabel(p.createdAt),
        title: idx === 0 ? 'Pengangkutan selesai & bukti foto terlampir' : 'Bukti pengangkutan petugas',
        detail: `${p.message} · Petugas: ${p.petugasName} (${p.fileName})`,
        active: idx === 0,
        proof: p,
      });
    });

    notifications.forEach((n, idx) => {
      const nWithTime = n as NotificationEntry & { created_at?: string; time?: string };
      timelineRows.push({
        id: `notif-${n.id}`,
        time: formatClockLabel(nWithTime.created_at || nWithTime.time),
        title: n.message,
        detail: 'Update otomatis dari sistem Pilah.in',
        active: timelineRows.length === 0 && idx === 0,
      });
    });

    if (subStatus === 'approved' && timelineRows.length === 0) {
      timelineRows.push({
        id: 'approved-eta',
        time: 'Jadwal',
        title: `Disetujui admin · Estimasi ${etaValue}`,
        detail: 'Letakkan sampah yang sudah dipilah di depan rumah.',
        active: true,
      });
    }

    const visibleRows = showAllTimeline ? timelineRows : timelineRows.slice(0, 2);

    return (
      <>
        <div>
          <h2 className="pilahin-title" style={{ margin: 0 }}>Pengambilan</h2>
          <p className="pilahin-sub" style={{ margin: '2px 0 10px' }}>
            Pantau perkembangan petugas & aktivitas pengambilanmu.
          </p>
        </div>

        {showPickupNotificationSection && (
          <div
            className="pilahin-card"
            style={{
              borderColor: '#16a34a',
              padding: 12,
              marginBottom: 12,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7, fontSize: 14, fontWeight: 900, color: '#0f172a' }}>
                <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="#16a34a" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="1" y="3" width="15" height="13" rx="2" />
                  <polygon points="16 8 20 8 23 11 23 16 16 16 16 8" />
                  <circle cx="5.5" cy="18.5" r="2.5" />
                  <circle cx="18.5" cy="18.5" r="2.5" />
                </svg>
                Notifikasi Perkembangan Petugas
              </span>
              <span
                style={{
                  fontSize: 11,
                  fontWeight: 800,
                  padding: '3px 8px',
                  borderRadius: 999,
                  background: latestProof ? '#dcfce7' : '#e0f2fe',
                  color: latestProof ? '#166534' : '#0369a1',
                }}
              >
                {latestProof ? 'Selesai' : hasHeadingOut ? 'Dalam Perjalanan' : hasApproved ? 'Disetujui' : 'Menunggu'}
              </span>
            </div>

            <div
              style={{
                position: 'relative',
                display: 'grid',
                gridTemplateColumns: 'repeat(5, 1fr)',
                gap: 4,
                marginTop: 12,
                paddingBottom: 10,
                borderBottom: '1px solid #e2e8f0',
              }}
            >
              {trackingSteps.map((st, idx) => {
                const isReached = st.done || idx <= activeStepIndex;
                return (
                  <div
                    key={st.label}
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      textAlign: 'center',
                      gap: 5,
                    }}
                  >
                    <div
                      style={{
                        width: 32,
                        height: 32,
                        borderRadius: '999px',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        background: isReached ? '#f0fdf4' : '#f8fafc',
                        border: `2px solid ${isReached ? '#16a34a' : '#cbd5e1'}`,
                        color: isReached ? '#15803d' : '#64748b',
                      }}
                    >
                      {renderTrackingStepIcon(st.iconKey)}
                    </div>
                    <span
                      style={{
                        fontSize: 10,
                        fontWeight: isReached ? 800 : 600,
                        color: isReached ? '#15803d' : '#64748b',
                        lineHeight: 1.15,
                      }}
                    >
                      {st.label}
                    </span>
                  </div>
                );
              })}
            </div>

            {visibleRows.length > 0 ? (
              <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
                {visibleRows.map((row) => (
                  <div
                    key={row.id}
                    style={{
                      display: 'flex',
                      alignItems: 'flex-start',
                      gap: 10,
                      padding: '8px 10px',
                      borderRadius: 10,
                      background: row.active ? '#f0fdf4' : '#f8fafc',
                      border: `1px solid ${row.active ? '#86efac' : '#e2e8f0'}`,
                    }}
                  >
                    <div
                      style={{
                        minWidth: 44,
                        fontSize: 10.5,
                        fontWeight: 700,
                        color: row.active ? '#15803d' : '#64748b',
                        paddingTop: 2,
                      }}
                    >
                      {row.time}
                    </div>
                    <div
                      style={{
                        width: 8,
                        height: 8,
                        borderRadius: '999px',
                        marginTop: 5,
                        flexShrink: 0,
                        background: row.active ? '#16a34a' : '#94a3b8',
                      }}
                    />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div
                        style={{
                          fontSize: 12.5,
                          fontWeight: row.active ? 800 : 600,
                          color: row.active ? '#14532d' : '#334155',
                        }}
                      >
                        {row.title}
                      </div>
                      <div style={{ fontSize: 11, color: '#64748b', marginTop: 2 }}>{row.detail}</div>

                      {row.proof && (
                        <img
                          src={row.proof.proofDataUrl}
                          alt={`Bukti pengambilan sampah oleh ${row.proof.petugasName}`}
                          style={{
                            width: '100%',
                            maxHeight: 120,
                            objectFit: 'contain',
                            background: '#ffffff',
                            borderRadius: 8,
                            marginTop: 8,
                            border: '1px solid #bbf7d0',
                            display: 'block',
                          }}
                        />
                      )}
                    </div>
                  </div>
                ))}

                {timelineRows.length > 2 && (
                  <button
                    type="button"
                    onClick={() => setShowAllTimeline((prev) => !prev)}
                    style={{
                      alignSelf: 'flex-start',
                      background: 'transparent',
                      border: 'none',
                      color: '#16a34a',
                      fontSize: 11.5,
                      fontWeight: 800,
                      cursor: 'pointer',
                      padding: '2px 4px',
                    }}
                  >
                    {showAllTimeline ? 'Sembunyikan riwayat ▲' : `Lihat semua (${timelineRows.length}) ▼`}
                  </button>
                )}
              </div>
            ) : (
              <p className="pilahin-sub" style={{ margin: '10px 0 0', fontSize: 12 }}>
                Belum ada update perkembangan petugas.
              </p>
            )}

            {latestProof && (
              <button
                type="button"
                className="pilahin-btn"
                style={{ marginTop: 12, marginBottom: 0 }}
                disabled={confirmingPickup}
                onClick={handleConfirmPickup}
              >
                {confirmingPickup ? 'Mengonfirmasi...' : '✓ Konfirmasi Pengangkutan'}
              </button>
            )}
          </div>
        )}

        <div className="pilahin-card" style={{ padding: 12, marginBottom: 12 }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
            }}
          >
            <div>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7, fontSize: 14, fontWeight: 900 }}>
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" />
                  <polyline points="12 16 12 8" />
                  <polyline points="8.5 11.5 12 8 15.5 11.5" />
                </svg>
                Aktivitas Pengambilan
              </span>
              <div className="pilahin-sub" style={{ margin: '2px 0 0', fontSize: 11.5 }}>
                {items.length > 0
                  ? `${items.length} item sampah aktif siap diproses`
                  : isConfirmed
                  ? 'Pengangkutan sudah dikonfirmasi'
                  : ''}
              </div>
            </div>
          </div>

          {showPickupSection && (
            <div style={{ marginTop: 10 }}>
              {items.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '8px 0 2px' }}>
                  <p className="pilahin-sub" style={{ margin: '0 0 10px', fontSize: 12 }}>
                    Belum ada sampah aktif. Pilah dulu ya!
                  </p>
                  <button
                    type="button"
                    className="pilahin-btn blue"
                    style={{ marginTop: 0 }}
                    onClick={() => setActiveTab('pilah')}
                  >
                    Mulai memilah
                  </button>
                </div>
              ) : (
                <>
                  {(Object.keys(WASTE_CATEGORIES) as WasteCategory[]).map((cat) => {
                    const catItems = items.filter((i) => i.category === cat);
                    if (!catItems.length) return null;
                    return (
                      <div
                        key={cat}
                        style={{
                          padding: '8px 10px',
                          borderRadius: 10,
                          background: '#f8fafc',
                          border: '1px solid #e2e8f0',
                          marginBottom: 8,
                        }}
                      >
                        <b style={{ fontSize: 12.5 }}>
                          {WASTE_CATEGORIES[cat].emoji} {WASTE_CATEGORIES[cat].name} · {catItems.length}
                        </b>
                        <div className="pilahin-grid" style={{ marginTop: 8 }}>
                          {catItems.map((it) => {
                            const imgUrl = resolvePhotoUrl(it.photo_path);
                            return (
                              <div key={it.id} className="pilahin-th">
                                {imgUrl ? <img src={imgUrl} alt={it.name} /> : it.emoji}
                                <b>{it.name}</b>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}

                  {subStatus === 'draft' && (
                    <div style={{ marginTop: 8 }}>
                      <b style={{ fontSize: 12.5 }}>Status sampahmu</b>
                      <p className="pilahin-sub" style={{ margin: '3px 0 10px', fontSize: 11.5 }}>
                        Kalau sudah selesai memilah, kirim ke admin untuk dicek.
                      </p>
                      <div className="pilahin-row">
                        <button
                          type="button"
                          className="pilahin-btn red"
                          disabled={saving}
                          onClick={() =>
                            setBanner({ type: 'info', text: 'Oke, lanjut memilah di tab Pilah ya!' })
                          }
                        >
                          Masih memilah
                        </button>
                        <button
                          type="button"
                          className="pilahin-btn ghost"
                          disabled={saving}
                          onClick={() => handlePickupAction('submit')}
                        >
                          Siap dibuang
                        </button>
                      </div>
                    </div>
                  )}

                  {subStatus === 'pending' && (
                    <div style={{ marginTop: 8 }}>
                      <b style={{ fontSize: 12.5 }}>⏳ Menunggu pengecekan admin</b>
                      <p className="pilahin-sub" style={{ margin: '3px 0 10px', fontSize: 11.5 }}>
                        Petugas baru datang setelah admin menyetujui.
                      </p>
                      <button
                        type="button"
                        className="pilahin-btn ghost"
                        disabled={saving}
                        onClick={() => handlePickupAction('cancel')}
                      >
                        Batalkan pengiriman
                      </button>
                    </div>
                  )}

                  {subStatus === 'returned' && (
                    <div style={{ marginTop: 8 }}>
                      <b style={{ fontSize: 12.5 }}>❌ Dikembalikan admin</b>
                      {badItems.length > 0 ? (
                        badItems.map((b) => (
                          <p
                            key={b.id}
                            className="pilahin-sub"
                            style={{ margin: '4px 0 0', fontSize: 11.5, color: 'var(--pilahin-text)' }}
                          >
                            {b.emoji} {b.name}: <b>{REVIEW_LABELS[b.review_status as 'ok' | 'blur' | 'wrong']}</b>
                          </p>
                        ))
                      ) : (
                        <p className="pilahin-sub" style={{ margin: '4px 0 0', fontSize: 11.5 }}>
                          Ada item yang perlu diperiksa ulang.
                        </p>
                      )}
                      <button
                        type="button"
                        className="pilahin-btn yellow"
                        style={{ marginTop: 10 }}
                        disabled={saving}
                        onClick={() => handlePickupAction('redo_bad')}
                      >
                        Pilah ulang yang bermasalah
                      </button>
                    </div>
                  )}

                  {subStatus === 'approved' && (
                    <div style={{ marginTop: 8 }}>
                      <div
                        style={{
                          padding: 10,
                          borderRadius: 10,
                          border: '1px solid #86efac',
                          background: '#f0fdf4',
                          marginBottom: 8,
                        }}
                      >
                        <b style={{ fontSize: 12.5 }}>🔔 Disetujui admin</b>
                        <p className="pilahin-sub" style={{ margin: '3px 0 0', fontSize: 11.5 }}>
                          Estimasi pengambilan: <b style={{ color: 'var(--pilahin-green)' }}>{etaValue}</b>. Letakkan
                          sampah di depan rumah.
                        </p>
                      </div>
                      <button
                        type="button"
                        className="pilahin-btn blue"
                        disabled={saving}
                        onClick={() => handlePickupAction('mark_picked')}
                      >
                        Sampah sudah diambil
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      </>
    );
  };

  const renderCatatanTab = () => {
    const groupedByDay: Record<string, WasteLogEntry[]> = {};
    const groupedByMonth: Record<
      string,
      { label: string; total: number; org: number; non: number; res: number }
    > = {};

    const monthNames = [
      'Januari',
      'Februari',
      'Maret',
      'April',
      'Mei',
      'Juni',
      'Juli',
      'Agustus',
      'September',
      'Oktober',
      'November',
      'Desember',
    ];

    const extractMonthKey = (entry: WasteLogEntry): { key: string; label: string } => {
      const rawDate =
        (entry as WasteLogEntry & { picked_at?: string; created_at?: string; date?: string }).picked_at ||
        (entry as WasteLogEntry & { picked_at?: string; created_at?: string; date?: string }).created_at ||
        (entry as WasteLogEntry & { picked_at?: string; created_at?: string; date?: string }).date;

      if (rawDate) {
        const parsed = new Date(rawDate);
        if (!Number.isNaN(parsed.getTime())) {
          const y = parsed.getFullYear();
          const m = parsed.getMonth();
          return {
            key: `${y}-${String(m + 1).padStart(2, '0')}`,
            label: `${monthNames[m]} ${y}`,
          };
        }
      }

      const dayLabel = entry.picked_date_label || '';
      const matchedMonth = monthNames.find((mName) =>
        dayLabel.toLowerCase().includes(mName.toLowerCase())
      );
      if (matchedMonth) {
        const yearMatch = dayLabel.match(/\b(20\d{2})\b/);
        const yearStr = yearMatch ? yearMatch[1] : String(new Date().getFullYear());
        return {
          key: `${yearStr}-${matchedMonth}`,
          label: `${matchedMonth} ${yearStr}`,
        };
      }

      return {
        key: 'lainnya',
        label: 'Bulan Lainnya',
      };
    };

    logs.forEach((entry) => {
      const dayKey = entry.picked_date_label || 'Riwayat';
      if (!groupedByDay[dayKey]) groupedByDay[dayKey] = [];
      groupedByDay[dayKey].push(entry);

      const mInfo = extractMonthKey(entry);
      if (!groupedByMonth[mInfo.key]) {
        groupedByMonth[mInfo.key] = {
          label: mInfo.label,
          total: 0,
          org: 0,
          non: 0,
          res: 0,
        };
      }
      groupedByMonth[mInfo.key].total += 1;
      groupedByMonth[mInfo.key][entry.category] += 1;
    });

    const days = Object.keys(groupedByDay);
    const monthlyReports = Object.values(groupedByMonth);

    return (
      <>
        <h2 className="pilahin-title">Catatan sampahmu</h2>
        <p className="pilahin-sub">Riwayat sampah yang sudah terangkut tersimpan di database.</p>

        <div className="pilahin-stat">
          {(Object.keys(WASTE_CATEGORIES) as WasteCategory[]).map((cat) => (
            <div key={cat}>
              <b>{logs.filter((l) => l.category === cat).length}</b>
              {WASTE_CATEGORIES[cat].name}
            </div>
          ))}
        </div>

        {days.length > 0 ? (
          <>
            {days.map((dateLabel) => {
              const dayItems = groupedByDay[dateLabel];
              const dayOrg = dayItems.filter((i) => i.category === 'org').length;
              const dayNon = dayItems.filter((i) => i.category === 'non').length;
              const dayRes = dayItems.filter((i) => i.category === 'res').length;

              return (
                <div key={dateLabel} className="pilahin-card">
                  <b>{dateLabel}</b>
                  <p className="pilahin-sub" style={{ margin: '4px 0 8px', fontSize: 12 }}>
                    Hari ini: <b>{dayOrg}</b> Organik · <b>{dayNon}</b> Non-organik ·{' '}
                    <b>{dayRes}</b> Residu
                  </p>
                  <div>
                    {dayItems.map((logItem) => (
                      <div key={logItem.id} className="pilahin-item">
                        <span style={{ fontSize: 24 }}>{logItem.emoji}</span>
                        <span style={{ flex: 1 }}>{logItem.name}</span>
                        <span className={`pilahin-tag ${logItem.category}`}>
                          {WASTE_CATEGORIES[logItem.category].name}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}

            <h3 className="pilahin-title" style={{ fontSize: 16, marginTop: 18 }}>
              Report sampah per bulan
            </h3>

            {monthlyReports.map((rep) => (
              <div key={rep.label} className="pilahin-card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <b>{rep.label}</b>
                  <span className="pilahin-tag non">{rep.total} item</span>
                </div>
                <p className="pilahin-sub" style={{ margin: '6px 0 0', fontSize: 12 }}>
                  Organik: <b>{rep.org}</b> · Non-organik: <b>{rep.non}</b> · Residu: <b>{rep.res}</b>
                </p>
              </div>
            ))}
          </>
        ) : (
          <div className="pilahin-card" style={{ textAlign: 'center' }}>
            <div className="pilahin-big">📒</div>
            <p className="pilahin-sub">
              Belum ada catatan. Setelah sampah diambil, riwayat muncul di sini.
            </p>
          </div>
        )}
      </>
    );
  };

  const displayName = profileOverride.name ?? user.name;
  const displayPhone = profileOverride.phone ?? (user as any).phone ?? '-';
  const displayKk =
    profileOverride.kkNumber ??
    user.kk_number ??
    (user as any).family_card_number ??
    '-';
  const displayHouse = profileOverride.houseNumber ?? user.house_number ?? '-';
  const displayAddress = profileOverride.address ?? user.address ?? '-';

  const openEditAccount = () => {
    setDraftName(displayName);
    setDraftPhone(displayPhone === '-' ? '' : String(displayPhone));
    setDraftKk(displayKk === '-' ? '' : String(displayKk));
    setProfileNotice('');
    setEditingSection((prev) => (prev === 'account' ? 'none' : 'account'));
  };

  const openEditAddress = () => {
    setDraftAddress(displayAddress === '-' ? '' : String(displayAddress));
    setDraftHouseNumber(displayHouse === '-' ? '' : String(displayHouse));
    setProfileNotice('');
    setEditingSection((prev) => (prev === 'address' ? 'none' : 'address'));
  };

  const handleSaveAccount = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = draftName.trim();
    if (!cleanName) {
      setProfileNotice('Nama lengkap tidak boleh kosong.');
      return;
    }
    const next: WargaProfileOverride = {
      ...profileOverride,
      name: cleanName,
      phone: draftPhone.trim(),
      kkNumber: draftKk.trim(),
    };
    setProfileOverride(next);
    writeWargaProfileOverride(next);
    setEditingSection('none');
    setProfileNotice('Pengaturan akun berhasil disimpan.');
  };

  const openEditLocation = () => {
    setProfileNotice('');
    setEditingSection((prev) => (prev === 'location' ? 'none' : 'location'));
  };

  const handleSaveLocation = async (pos: LatLng) => {
    setSavingLocation(true);
    try {
      const res = await saveHomeLocation(user.id, pos.lat, pos.lng);
      if (res.success) {
        setHomeLocation(pos);
        setStoredUser({ ...user, latitude: pos.lat, longitude: pos.lng });
        setEditingSection('none');
        setProfileNotice('Titik lokasi rumah berhasil disimpan.');
      } else {
        throw new Error(res.message || 'Gagal menyimpan titik lokasi.');
      }
    } catch (err) {
      // Pesan ditampilkan di dalam peta pemilih lokasi
      throw err instanceof Error ? err : new Error('Tidak dapat terhubung ke server untuk menyimpan titik lokasi.');
    } finally {
      setSavingLocation(false);
    }
  };

  const handleSaveAddress = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanAddr = draftAddress.trim();
    if (!cleanAddr) {
      setProfileNotice('Alamat rumah tidak boleh kosong.');
      return;
    }
    const next: WargaProfileOverride = {
      ...profileOverride,
      address: cleanAddr,
      houseNumber: draftHouseNumber.trim(),
    };
    setProfileOverride(next);
    writeWargaProfileOverride(next);
    setEditingSection('none');
    setProfileNotice('Alamat rumah berhasil diperbarui.');
  };

  const renderCollapsibleBody = (isOpen: boolean, children: React.ReactNode) => (
    <div
      style={{
        display: 'grid',
        gridTemplateRows: isOpen ? '1fr' : '0fr',
        opacity: isOpen ? 1 : 0,
        transition: `grid-template-rows ${SOFT_COLLAPSE_EASE}, opacity 0.24s ease`,
      }}
    >
      <div
        style={{
          overflow: 'hidden',
          transform: isOpen ? 'translateY(0)' : 'translateY(-6px)',
          transition: `transform ${SOFT_COLLAPSE_EASE}`,
        }}
      >
        {children}
      </div>
    </div>
  );

  const renderProfilTab = () => {
    const cleanHouse = String(displayHouse || '').replace(/^no\.?\s*/i, '').trim();
    const isAccountOpen = editingSection === 'account';
    const isAddressOpen = editingSection === 'address';
    const isLocationOpen = editingSection === 'location';

    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div className="pilahin-card pilahin-profile-card" style={{ marginBottom: 0, padding: 0, overflow: 'hidden' }}>
          <div className="pilahin-profile-hero">
            <div className="pilahin-profile-avatar" aria-hidden="true">
              {String(displayName || '?').trim().charAt(0).toUpperCase() || '?'}
            </div>
            <div className="pilahin-profile-hero-text">
              <h2 className="pilahin-profile-name">{displayName}</h2>
              <div className="pilahin-profile-pills">
                <span className="pilahin-profile-pill">🏡 WARGA</span>
                <span className="pilahin-profile-pill status">{user.verification_status}</span>
              </div>
            </div>
          </div>

          <div className="pilahin-profile-info">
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

            <div className="pilahin-profile-row">
              <span className="pilahin-profile-row-icon">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.12.9.33 1.78.66 2.62a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.46-1.23a2 2 0 0 1 2.11-.45c.84.33 1.72.54 2.62.66A2 2 0 0 1 22 16.92z" />
                </svg>
              </span>
              <span className="pilahin-profile-row-body">
                <small>No. HP</small>
                <b>{displayPhone || '-'}</b>
              </span>
            </div>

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
                <small>No. KK</small>
                <b>{displayKk || '-'}</b>
              </span>
            </div>

            <div className="pilahin-profile-row">
              <span className="pilahin-profile-row-icon">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M3 11l9-8 9 8" />
                  <path d="M5 10v10h14V10" />
                  <path d="M10 20v-6h4v6" />
                </svg>
              </span>
              <span className="pilahin-profile-row-body">
                <small>Rumah</small>
                <b>
                  {cleanHouse && cleanHouse !== '-' ? `No. ${cleanHouse} — ` : ''}
                  {displayAddress}
                </b>
              </span>
            </div>
          </div>
        </div>

        <div className="pilahin-card pilahin-profile-acc green" style={{ marginBottom: 0, padding: 0, overflow: 'hidden' }}>
          <button
            type="button"
            aria-expanded={isAccountOpen}
            onClick={openEditAccount}
            className="pilahin-profile-acc-btn"
          >
            <span style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <svg
                viewBox="0 0 24 24"
                width="21"
                height="21"
                fill="none"
                stroke="#0f172a"
                strokeWidth="1.9"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M20 21a8 8 0 0 0-16 0" />
                <circle cx="12" cy="7" r="4" />
              </svg>
              <span>
                <b style={{ display: 'block', fontSize: 14, color: '#0f172a' }}>
                  Edit Profil & Nomor
                </b>
                <small style={{ color: '#64748b', fontSize: 12 }}>
                  Ubah nama lengkap, nomor HP, atau No. KK
                </small>
              </span>
            </span>
            <svg
              viewBox="0 0 24 24"
              width="18"
              height="18"
              fill="none"
              stroke="#64748b"
              strokeWidth="1.9"
              strokeLinecap="round"
              strokeLinejoin="round"
              style={{
                transform: isAccountOpen ? 'rotate(180deg)' : 'rotate(0deg)',
                transition: `transform ${SOFT_COLLAPSE_EASE}`,
                flexShrink: 0,
              }}
            >
              <polyline points="6 9 12 15 18 9" />
            </svg>
          </button>

          {renderCollapsibleBody(
            isAccountOpen,
            <form
              onSubmit={handleSaveAccount}
              style={{
                padding: '12px 16px 16px',
                borderTop: '1px solid #e2e8f0',
                background: '#f8fafc',
                display: 'flex',
                flexDirection: 'column',
                gap: 10,
              }}
            >
              <label style={{ fontSize: 12, fontWeight: 700, color: '#334155' }}>
                Nama Lengkap
                <input
                  type="text"
                  className="pilahin-input"
                  value={draftName}
                  onChange={(e) => setDraftName(e.target.value)}
                  placeholder="Masukkan nama lengkap"
                  style={{ marginTop: 4, width: '100%' }}
                />
              </label>

              <label style={{ fontSize: 12, fontWeight: 700, color: '#334155' }}>
                Nomor HP / WhatsApp
                <input
                  type="tel"
                  className="pilahin-input"
                  value={draftPhone}
                  onChange={(e) => setDraftPhone(e.target.value)}
                  placeholder="Contoh: 081234567890"
                  style={{ marginTop: 4, width: '100%' }}
                />
              </label>

              <label style={{ fontSize: 12, fontWeight: 700, color: '#334155' }}>
                No. Kartu Keluarga (KK)
                <input
                  type="text"
                  className="pilahin-input"
                  value={draftKk}
                  onChange={(e) => setDraftKk(e.target.value)}
                  placeholder="16 digit No. KK"
                  style={{ marginTop: 4, width: '100%' }}
                />
              </label>

              <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
                <button
                  type="button"
                  className="pilahin-btn ghost sm"
                  style={{ flex: 1, marginBottom: 0 }}
                  onClick={() => setEditingSection('none')}
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="pilahin-btn sm"
                  style={{ flex: 1, marginBottom: 0 }}
                >
                  Simpan Akun
                </button>
              </div>
            </form>
          )}
        </div>

        <div className="pilahin-card pilahin-profile-acc blue" style={{ marginBottom: 0, padding: 0, overflow: 'hidden' }}>
          <button
            type="button"
            aria-expanded={isAddressOpen}
            onClick={openEditAddress}
            className="pilahin-profile-acc-btn"
          >
            <span style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <svg
                viewBox="0 0 24 24"
                width="21"
                height="21"
                fill="none"
                stroke="#0f172a"
                strokeWidth="1.9"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <polygon points="3 6 9 3 15 6 21 3 21 18 15 21 9 18 3 21" />
                <line x1="9" y1="3" x2="9" y2="18" />
                <line x1="15" y1="6" x2="15" y2="21" />
              </svg>
              <span>
                <b style={{ display: 'block', fontSize: 14, color: '#0f172a' }}>
                  Ganti Alamat Rumah
                </b>
                <small style={{ color: '#64748b', fontSize: 12 }}>
                  Perbarui jalan, RT/RW, kelurahan, atau nomor rumah
                </small>
              </span>
            </span>
            <svg
              viewBox="0 0 24 24"
              width="18"
              height="18"
              fill="none"
              stroke="#64748b"
              strokeWidth="1.9"
              strokeLinecap="round"
              strokeLinejoin="round"
              style={{
                transform: isAddressOpen ? 'rotate(180deg)' : 'rotate(0deg)',
                transition: `transform ${SOFT_COLLAPSE_EASE}`,
                flexShrink: 0,
              }}
            >
              <polyline points="6 9 12 15 18 9" />
            </svg>
          </button>

          {renderCollapsibleBody(
            isAddressOpen,
            <form
              onSubmit={handleSaveAddress}
              style={{
                padding: '12px 16px 16px',
                borderTop: '1px solid #e2e8f0',
                background: '#f8fafc',
                display: 'flex',
                flexDirection: 'column',
                gap: 10,
              }}
            >
              <label style={{ fontSize: 12, fontWeight: 700, color: '#334155' }}>
                Nomor Rumah
                <input
                  type="text"
                  className="pilahin-input"
                  value={draftHouseNumber}
                  onChange={(e) => setDraftHouseNumber(e.target.value)}
                  placeholder="Contoh: 12"
                  style={{ marginTop: 4, width: '100%' }}
                />
              </label>

              <label style={{ fontSize: 12, fontWeight: 700, color: '#334155' }}>
                Alamat Lengkap
                <textarea
                  rows={3}
                  className="pilahin-input"
                  value={draftAddress}
                  onChange={(e) => setDraftAddress(e.target.value)}
                  placeholder="Jl. Kenanga Blok A, RT 03/RW 05..."
                  style={{ marginTop: 4, width: '100%', resize: 'vertical' }}
                />
              </label>

              <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
                <button
                  type="button"
                  className="pilahin-btn ghost sm"
                  style={{ flex: 1, marginBottom: 0 }}
                  onClick={() => setEditingSection('none')}
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="pilahin-btn sm"
                  style={{ flex: 1, marginBottom: 0 }}
                >
                  Simpan Alamat
                </button>
              </div>
            </form>
          )}
        </div>

        <div className="pilahin-card pilahin-profile-acc green" style={{ marginBottom: 0, padding: 0, overflow: 'hidden' }}>
          <button
            type="button"
            aria-expanded={isLocationOpen}
            onClick={openEditLocation}
            className="pilahin-profile-acc-btn"
          >
            <span style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <svg
                viewBox="0 0 24 24"
                width="21"
                height="21"
                fill="none"
                stroke="#0f172a"
                strokeWidth="1.9"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z" />
                <circle cx="12" cy="9.5" r="2.5" />
              </svg>
              <span>
                <b style={{ display: 'block', fontSize: 14, color: '#0f172a' }}>
                  Titik Lokasi Rumah
                </b>
                <small style={{ color: '#64748b', fontSize: 12 }}>
                  {homeLocation
                    ? 'Sudah diatur — ketuk untuk mengubah'
                    : 'Belum diatur — bantu petugas menemukan rumahmu'}
                </small>
              </span>
            </span>
            <svg
              viewBox="0 0 24 24"
              width="18"
              height="18"
              fill="none"
              stroke="#64748b"
              strokeWidth="1.9"
              strokeLinecap="round"
              strokeLinejoin="round"
              style={{
                transform: isLocationOpen ? 'rotate(180deg)' : 'rotate(0deg)',
                transition: `transform ${SOFT_COLLAPSE_EASE}`,
                flexShrink: 0,
              }}
            >
              <polyline points="6 9 12 15 18 9" />
            </svg>
          </button>

          {renderCollapsibleBody(
            isLocationOpen,
            <div
              style={{
                padding: '12px 16px 16px',
                borderTop: '1px solid #e2e8f0',
                background: '#f8fafc',
              }}
            >
              {isLocationOpen && (
                <LocationPicker
                  initial={homeLocation}
                  saving={savingLocation}
                  onSave={handleSaveLocation}
                  onCancel={() => setEditingSection('none')}
                />
              )}
            </div>
          )}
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
  };

  return (
    <div className="pilahin-shell">
      <div className="pilahin-scroll-area">
        <div className="pilahin-wrap">

          {activeTab === 'pilah' && renderPilahTab()}
          {activeTab === 'dash' && renderDashboardTab()}
          {activeTab === 'ambil' && renderAmbilTab()}
          {activeTab === 'catatan' && renderCatatanTab()}
          {activeTab === 'profil' && renderProfilTab()}
        </div>
      </div>

      <nav className="pilahin-nav" aria-label="Navigasi utama">
        <div className="pilahin-nav-inner">
          <button
            type="button"
            className={activeTab === 'pilah' ? 'active' : ''}
            onClick={() => setActiveTab('pilah')}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
              <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
              <circle cx="12" cy="13" r="4" />
            </svg>
            <span>Pilah</span>
          </button>

          <button
            type="button"
            className={activeTab === 'dash' ? 'active' : ''}
            onClick={() => setActiveTab('dash')}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
              <rect x="3" y="3" width="7" height="7" rx="1" />
              <rect x="14" y="3" width="7" height="7" rx="1" />
              <rect x="14" y="14" width="7" height="7" rx="1" />
              <rect x="3" y="14" width="7" height="7" rx="1" />
            </svg>
            <span>Dashboard</span>
          </button>

          <button
            type="button"
            className={activeTab === 'ambil' ? 'active' : ''}
            onClick={() => setActiveTab('ambil')}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
              <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" />
              <polyline points="12 16 12 8" />
              <polyline points="8.5 11.5 12 8 15.5 11.5" />
            </svg>
            <span>Ambil</span>
          </button>

          <button
            type="button"
            className={activeTab === 'catatan' ? 'active' : ''}
            onClick={() => setActiveTab('catatan')}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
              <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
              <polyline points="14 2 14 8 20 8" />
              <line x1="16" y1="13" x2="8" y2="13" />
              <line x1="16" y1="17" x2="8" y2="17" />
            </svg>
            <span>Catatan</span>
          </button>

          <button
            type="button"
            className={activeTab === 'profil' ? 'active' : ''}
            onClick={() => setActiveTab('profil')}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
              <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
              <circle cx="12" cy="7" r="4" />
            </svg>
            <span>Profil</span>
          </button>
        </div>
      </nav>
    </div>
  );
};

export default WargaHomePage;