import React, { useEffect, useRef, useState } from 'react';
import { useSlideDirection } from '../hooks/useSlideDirection';
import { AuthUser } from '../services/authService';
import { resolvePhotoUrl, WASTE_CATEGORIES, WasteCategory } from '../services/wasteService';
import {
  decideWargaSubmission,
  fetchAdminWasteSubmissions,
  fetchOfficersForAdmin,
  rateWasteItemByAdmin,
  verifyOfficerAccount,
  WargaSubmission,
} from '../services/workflowService';

interface AdminHomePageProps {
  user: AuthUser;
  onLogout: () => void;
}

const REVIEW_OPTIONS: Array<{ key: 'ok' | 'blur' | 'wrong'; label: string }> = [
  { key: 'ok', label: 'Sudah benar' },
  { key: 'blur', label: 'Foto buram' },
  { key: 'wrong', label: 'Jenis sampah tidak benar' },
];

const DISMISSED_OFFICERS_KEY = 'pilahin_admin_dismissed_officers';

function readDismissedOfficers(): number[] {
  try {
    const raw = localStorage.getItem(DISMISSED_OFFICERS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.map(Number).filter((n) => Number.isFinite(n)) : [];
  } catch {
    return [];
  }
}

function persistDismissedOfficers(ids: number[]): void {
  try {
    localStorage.setItem(DISMISSED_OFFICERS_KEY, JSON.stringify(ids));
  } catch {
    // abaikan error storage
  }
}

const OFFICER_STATUS_LABEL: Record<string, string> = {
  pending: 'Menunggu',
  approved: 'Disetujui',
  rejected: 'Ditolak',
};

const AdminHomePage: React.FC<AdminHomePageProps> = ({ user, onLogout }) => {
  const [activeTab, setActiveTab] = useState<'sampah' | 'petugas' | 'profil'>('sampah');
  const tabDirection = useSlideDirection(['sampah', 'petugas', 'profil'] as const, activeTab);
  const [submissions, setSubmissions] = useState<WargaSubmission[]>([]);
  const [selectedWargaId, setSelectedWargaId] = useState<string | number | null>(null);
  const [officers, setOfficers] = useState<AuthUser[]>([]);
  const [, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [wargaStatusMap, setWargaStatusMap] = useState<Record<string | number, 'done' | 'pending'>>({});
  const [dismissedWargaMap, setDismissedWargaMap] = useState<Record<string, boolean>>({});
  const [dismissedOfficerIds, setDismissedOfficerIds] = useState<number[]>(readDismissedOfficers);
  const blockAutoOpenRef = useRef<boolean>(false);
  const suppressBannerRef = useRef<boolean>(false);
  const [confirmModal, setConfirmModal] = useState<{
    open: boolean;
    wargaKey: string | number | null;
    wargaId: number;
    wargaName: string;
  }>({
    open: false,
    wargaKey: null,
    wargaId: 0,
    wargaName: 'Warga',
  });

  const loadAdminData = async () => {
    setLoading(true);
    try {
      const [wasteRes, offRes] = await Promise.all([
        fetchAdminWasteSubmissions(),
        fetchOfficersForAdmin(),
      ]);

      if (wasteRes.success) {
        const list = wasteRes.submissions || [];
        setSubmissions(list);
        if (list.length > 0) {
          setSelectedWargaId((prev) => {
            const prevKey = String(prev);
            const matchingSubmission = list.find((submission) =>
              String(prevKey) === `id-${submission.warga_id}` || submission.warga_id === prev
            );
            return matchingSubmission
              ? `id-${matchingSubmission.warga_id}`
              : `id-${list[0].warga_id}`;
          });
        } else {
          setSelectedWargaId(null);
        }
      }

      if (offRes.success) {
        setOfficers(offRes.officers || []);
      }
    } catch {
      // Notifikasi dinonaktifkan
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAdminData();
  }, []);

  const handleRateItem = async (itemId: number, reviewStatus: 'ok' | 'blur' | 'wrong') => {
    setBusy(true);
    try {
      const res = await rateWasteItemByAdmin(itemId, reviewStatus);
      if (res.success) {
        await loadAdminData();
      }
    } catch {
      // Notifikasi dinonaktifkan
    } finally {
      setBusy(false);
    }
  };

  const handleDecision = async (action: 'approve_warga' | 'return_warga', wargaId: number) => {
    setBusy(true);
    try {
      const res = await decideWargaSubmission(action, wargaId);
      if (res.success) {
        await loadAdminData();
      }
    } catch {
      // Notifikasi dinonaktifkan
    } finally {
      setBusy(false);
    }
  };

  const handleOfficerVerification = async (officerId: number, status: 'approved' | 'rejected') => {
    setBusy(true);
    try {
      const res = await verifyOfficerAccount(officerId, status);
      if (res.success) {
        await loadAdminData();
      }
    } catch {
      // Notifikasi dinonaktifkan
    } finally {
      setBusy(false);
    }
  };

  const isWargaPending = (warga: any, wargaKey: string) =>
    wargaStatusMap[wargaKey] === 'pending' ||
    warga?.status === 'pending' ||
    warga?.verification_status === 'pending' ||
    warga?.is_returned === true;

  const isWargaUpdatedAfterReturn = (warga: any) =>
    Boolean(
      warga?.is_updated ||
        warga?.updated_after_return ||
        warga?.resubmitted ||
        warga?.has_update ||
        warga?.items?.some((it: any) => isItemUpdated(it))
    );

  const isItemUpdated = (item: any) =>
    Boolean(
      item?.is_updated ||
        item?.updated_after_return ||
        item?.was_updated ||
        item?.has_new_photo
    );

  const getWargaBadgeText = (warga: any, wargaKey: string) => {
    if (!isWargaPending(warga, wargaKey)) return null;
    return isWargaUpdatedAfterReturn(warga)
      ? 'Update pilah warga'
      : 'Menunggu warga memilah';
  };

  const renderSampahTab = () => {
    const getWargaKey = (warga: any, idx: number): string => {
      if (warga?.warga_id !== undefined && warga?.warga_id !== null && warga?.warga_id !== '') {
        return `id-${warga.warga_id}`;
      }
      if (warga?.id !== undefined && warga?.id !== null && warga?.id !== '') {
        return `row-${warga.id}`;
      }
      return `name-${warga?.name || idx}`;
    };

    const toggleWargaDropdown = (wargaKey: string) => {
      blockAutoOpenRef.current = false;
      setSelectedWargaId((prev) => (prev === wargaKey ? null : wargaKey));
    };

    const handleDismissDoneWarga = (e: React.MouseEvent, wargaKey: string) => {
      e.stopPropagation();
      blockAutoOpenRef.current = true;
      setSelectedWargaId((prev) => (prev === wargaKey ? null : prev));
      setDismissedWargaMap((prev) => ({ ...prev, [wargaKey]: true }));
    };

    const formatAlamat = (address?: string | null, houseNumber?: string | null) => {
      const addr = (address || '-').trim();
      const no = (houseNumber || '').toString().replace(/^no\.?\s*/i, '').trim();
      if (!no) return addr;
      if (new RegExp(`no\\.?\\s*${no}\\b`, 'i').test(addr)) return addr;
      return `${addr}, No. ${no}`;
    };

    const openApproveConfirm = (wargaKey: string, warga: any) => {
      setConfirmModal({
        open: true,
        wargaKey,
        wargaId: warga.warga_id,
        wargaName: warga.name || 'Warga',
      });
    };

    const closeApproveConfirm = () => {
      setConfirmModal((prev) => ({ ...prev, open: false }));
    };

    const handleConfirmApprove = async () => {
      const { wargaKey, wargaId } = confirmModal;
      closeApproveConfirm();

      suppressBannerRef.current = true;
      blockAutoOpenRef.current = true;
      setSelectedWargaId(null);

      if (wargaKey !== null) {
        setWargaStatusMap((prev) => ({ ...prev, [String(wargaKey)]: 'done' }));
      }

      await handleDecision('approve_warga', wargaId);

      setSelectedWargaId(null);

      setTimeout(() => {
        blockAutoOpenRef.current = false;
        suppressBannerRef.current = false;
      }, 400);
    };

    const handleReturnWarga = async (wargaKey: string, wargaId: number) => {
      suppressBannerRef.current = true;
      blockAutoOpenRef.current = true;
      setSelectedWargaId(null);
      setWargaStatusMap((prev) => ({ ...prev, [wargaKey]: 'pending' }));

      await handleDecision('return_warga', wargaId);

      setSelectedWargaId(null);

      setTimeout(() => {
        blockAutoOpenRef.current = false;
        suppressBannerRef.current = false;
      }, 400);
    };

    const visibleSubmissions = submissions.filter(
      (warga: any, idx: number) => !dismissedWargaMap[getWargaKey(warga, idx)]
    );

    return (
      <div>
        <h2 className="pilahin-title">Cek sampah</h2>
        <p className="pilahin-sub">Permintaan verifikasi Warga</p>

        {visibleSubmissions.length === 0 ? (
          <div className="pilahin-card">
            <p className="pilahin-sub" style={{ margin: 0 }}>
              Belum ada permintaan verifikasi sampah.
            </p>
          </div>
        ) : (
          visibleSubmissions.map((warga: any, idx: number) => {
            const wargaKey = getWargaKey(warga, idx);
            const badgeText = getWargaBadgeText(warga, wargaKey);
            const isOpen = !blockAutoOpenRef.current && selectedWargaId === wargaKey;
            const statusTone = wargaStatusMap[wargaKey];
            const isDone = statusTone === 'done';
            const toneClass =
              statusTone === 'done'
                ? 'status-done'
                : statusTone === 'pending'
                ? 'status-pending'
                : '';

            return (
              <div
                key={wargaKey}
                className={`pilahin-card pilahin-warga-accordion ${toneClass} ${isOpen ? 'is-open' : ''}`}
              >
                <div className="pilahin-accordion-header-row">
                  <button
                    type="button"
                    className="pilahin-accordion-trigger"
                    onClick={() => toggleWargaDropdown(wargaKey)}
                    aria-expanded={isOpen}
                  >
                    <span className="pilahin-accordion-title">
                      <span className="pilahin-warga-dot" />
                      <span>{warga.name}</span>
                    </span>

                    {badgeText && (
                      <span
                        className={`pilahin-status-pill ${
                          isWargaUpdatedAfterReturn(warga) ? 'updated' : 'waiting'
                        }`}
                      >
                        {badgeText}
                      </span>
                    )}

                    {!isDone && (
                      <span className={`pilahin-accordion-chevron ${isOpen ? 'open' : ''}`}>
                        <svg
                          viewBox="0 0 24 24"
                          width="18"
                          height="18"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <polyline points="6 9 12 15 18 9" />
                        </svg>
                      </span>
                    )}
                  </button>

                  {isDone && (
                    <button
                      type="button"
                      className="pilahin-accordion-close-btn"
                      aria-label={`Tutup data ${warga.name}`}
                      title="Tutup section"
                      onClick={(e) => handleDismissDoneWarga(e, wargaKey)}
                    >
                      <svg
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <line x1="18" y1="6" x2="6" y2="18" />
                        <line x1="6" y1="6" x2="18" y2="18" />
                      </svg>
                    </button>
                  )}
                </div>

                <div className={`pilahin-accordion-collapse ${isOpen ? 'open' : ''}`}>
                  <div className="pilahin-accordion-collapse-inner">
                    <div className="pilahin-accordion-panel">
                      <div className="pilahin-warga-detail">
                        <div className="pilahin-sub" style={{ marginBottom: 0 }}>
                          {formatAlamat(warga.address, warga.house_number)}
                        </div>
                      </div>

                      {warga.items.length === 0 ? (
                        <p className="pilahin-sub">Belum ada data sampah dari warga ini.</p>
                      ) : (
                        warga.items.map((item: any) => {
                          const categoryKey: WasteCategory =
                            typeof item.category === 'string' && item.category in WASTE_CATEGORIES
                              ? (item.category as WasteCategory)
                              : 'res';
                          const category = WASTE_CATEGORIES[categoryKey];
                          const photoUrl = resolvePhotoUrl(item.photo_path);
                          const itemUpdated = isItemUpdated(item);
                          const effectiveReviewStatus =
                            item.review_status || (!itemUpdated ? 'ok' : undefined);

                          return (
                            <React.Fragment key={item.id}>
                              {itemUpdated && (
                                <div className="pilahin-item-update-notice">
                                  Sampah ini sudah diperbarui oleh warga
                                </div>
                              )}

                              <div className="pilahin-card" style={{ marginBottom: 12 }}>
                                <div style={{ fontWeight: 900, marginBottom: 10 }}>
                                  {item.emoji || category.emoji} {item.name || category.name}
                                </div>

                                <div className="pilahin-rv">
                                  <div className="pilahin-th">
                                    {photoUrl ? <img src={photoUrl} alt={item.name} /> : '🗑️'}
                                    <b>{category.name}</b>
                                  </div>

                                  <div className="pilahin-opts">
                                    {REVIEW_OPTIONS.map((option) => (
                                      <button
                                        key={option.key}
                                        type="button"
                                        className={`pilahin-opt ${option.key} ${effectiveReviewStatus === option.key ? 'on' : ''}`}
                                        disabled={busy}
                                        onClick={() => handleRateItem(item.id, option.key)}
                                      >
                                        {option.key === 'ok' ? '✓ ' : ''}{option.label}
                                      </button>
                                    ))}
                                  </div>
                                </div>
                              </div>
                            </React.Fragment>
                          );
                        })
                      )}

                      <div className="pilahin-row">
                        <button
                          type="button"
                          className="pilahin-btn"
                          disabled={busy}
                          onClick={() => openApproveConfirm(wargaKey, warga)}
                        >
                          SETUJUI
                        </button>
                        <button
                          type="button"
                          className="pilahin-btn red"
                          disabled={busy}
                          onClick={() => handleReturnWarga(wargaKey, warga.warga_id)}
                        >
                          Kembalikan
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            );
          })
        )}

        {confirmModal.open && (
          <div
            className="pilahin-confirm-backdrop"
            role="dialog"
            aria-modal="true"
            aria-labelledby="pilahin-confirm-title"
            onClick={closeApproveConfirm}
          >
            <div className="pilahin-confirm-card" onClick={(e) => e.stopPropagation()}>
              <h3 id="pilahin-confirm-title" className="pilahin-title" style={{ marginBottom: 6 }}>
                Anda yakin
              </h3>
              <p className="pilahin-sub" style={{ marginBottom: 16 }}>
                Setujui dan kirim notifikasi untuk verifikasi sampah <b>{confirmModal.wargaName}</b>?
              </p>
              <div className="pilahin-row">
                <button
                  type="button"
                  className="pilahin-btn ghost"
                  style={{ marginBottom: 0 }}
                  onClick={closeApproveConfirm}
                >
                  Batal
                </button>
                <button
                  type="button"
                  className="pilahin-btn"
                  style={{ marginBottom: 0 }}
                  disabled={busy}
                  onClick={handleConfirmApprove}
                >
                  Ya, Setujui
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  };

  const dismissOfficer = (officerId: number) => {
    setDismissedOfficerIds((prev) => {
      const next = prev.includes(officerId) ? prev : [...prev, officerId];
      persistDismissedOfficers(next);
      return next;
    });
  };

  const restoreDismissedOfficers = () => {
    setDismissedOfficerIds([]);
    persistDismissedOfficers([]);
  };

  const renderPetugasTab = () => {
    const pendingOfficers = officers.filter((o) => o.verification_status === 'pending');
    const visibleOfficers = officers.filter((o) => !dismissedOfficerIds.includes(o.id));
    const hiddenCount = officers.length - visibleOfficers.length;

    return (
      <>
        <h2 className="pilahin-title">Verifikasi akun petugas</h2>
        <p className="pilahin-sub">
          Menunggu persetujuan: <b>{pendingOfficers.length}</b> petugas
        </p>

        {visibleOfficers.length === 0 ? (
          <div className="pilahin-card">
            <p className="pilahin-sub" style={{ margin: 0 }}>
              {officers.length === 0
                ? 'Belum ada pendaftar dengan role Petugas.'
                : 'Tidak ada kartu petugas yang ditampilkan.'}
            </p>
          </div>
        ) : (
          visibleOfficers.map((off) => {
            const status = off.verification_status;
            const decided = status === 'approved' || status === 'rejected';
            return (
              <div key={off.id} className="pilahin-card pilahin-officer-card">
                <div className="pilahin-officer-head">
                  <span className="pilahin-officer-avatar" aria-hidden="true">
                    {String(off.name || '?').trim().charAt(0).toUpperCase() || '?'}
                  </span>
                  <div className="pilahin-officer-title">
                    <b>{off.name}</b>
                    <span className={`pilahin-officer-status ${status}`}>
                      {OFFICER_STATUS_LABEL[status] || status}
                    </span>
                  </div>

                  {decided && (
                    <button
                      type="button"
                      className="pilahin-officer-del"
                      aria-label={`Hapus kartu ${off.name}`}
                      title="Hapus kartu"
                      disabled={busy}
                      onClick={() => dismissOfficer(off.id)}
                    >
                      <svg
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.9"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <polyline points="3 6 5 6 21 6" />
                        <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
                        <path d="M10 11v6" />
                        <path d="M14 11v6" />
                        <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
                      </svg>
                    </button>
                  )}
                </div>

                <div className="pilahin-officer-meta">
                  <div>
                    <small>No. Identitas</small>
                    <b>{off.officer_id_number || '-'}</b>
                  </div>
                  <div>
                    <small>Email</small>
                    <b>{off.email}</b>
                  </div>
                </div>

                <div className="pilahin-row">
                  <button
                    type="button"
                    className="pilahin-btn sm"
                    style={{ marginBottom: 0 }}
                    disabled={busy || status === 'approved'}
                    onClick={() => handleOfficerVerification(off.id, 'approved')}
                  >
                    Setujui
                  </button>
                  <button
                    type="button"
                    className="pilahin-btn sm red"
                    style={{ marginBottom: 0 }}
                    disabled={busy || status === 'rejected'}
                    onClick={() => handleOfficerVerification(off.id, 'rejected')}
                  >
                    Tolak
                  </button>
                </div>
              </div>
            );
          })
        )}

        {hiddenCount > 0 && (
          <button type="button" className="pilahin-officer-restore" onClick={restoreDismissedOfficers}>
            {hiddenCount} kartu disembunyikan · Tampilkan lagi
          </button>
        )}
      </>
    );
  };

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
            {activeTab === 'sampah' && renderSampahTab()}
            {activeTab === 'petugas' && renderPetugasTab()}
            {activeTab === 'profil' && renderProfilTab()}
          </div>
        </div>
      </div>

      <nav className="pilahin-nav" aria-label="Navigasi admin">
        <div className="pilahin-nav-inner">
          <button
            type="button"
            className={activeTab === 'sampah' ? 'active' : ''}
            onClick={() => setActiveTab('sampah')}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
              <polyline points="9 12 11 14 15 10" />
            </svg>
            <span>Cek Sampah</span>
          </button>

          <button
            type="button"
            className={activeTab === 'petugas' ? 'active' : ''}
            onClick={() => setActiveTab('petugas')}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
              <rect x="3" y="4" width="18" height="16" rx="2" />
              <circle cx="9" cy="10" r="2" />
              <path d="M15 8h2" />
              <path d="M15 12h2" />
              <path d="M7 16h10" />
            </svg>
            <span>Petugas</span>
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
            <span>Akun</span>
          </button>
        </div>
      </nav>
    </div>
  );
};

export default AdminHomePage;