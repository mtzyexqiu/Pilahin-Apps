import React, { useState } from 'react';
import { IonContent, IonPage } from '@ionic/react';
import { registerUser } from '../services/authService';
import { useSlideDirection } from '../hooks/useSlideDirection';

interface RegisterPageProps {
  onBackToLogin: (prefilledEmail?: string, noticeMessage?: string) => void;
}

type RegRole = 'warga' | 'petugas';

// Ikon outline bergaya navbar (viewBox 24, stroke currentColor, ujung garis bulat)
const RoleIcon: React.FC<{ role: RegRole; size?: number; strokeWidth?: number }> = ({
  role,
  size = 56,
  strokeWidth = 1.9,
}) => (
  <svg
    viewBox="0 0 24 24"
    width={size}
    height={size}
    fill="none"
    stroke="currentColor"
    strokeWidth={strokeWidth}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    {role === 'warga' ? (
      <>
        <path d="M3 11l9-8 9 8" />
        <path d="M5 10v10h14V10" />
        <path d="M10 20v-6h4v6" />
      </>
    ) : (
      <>
        <rect x="1" y="6" width="14" height="10" rx="1" />
        <path d="M15 9h4l3 3v4h-7z" />
        <circle cx="6" cy="18" r="2" />
        <circle cx="18" cy="18" r="2" />
      </>
    )}
  </svg>
);

const ROLE_COPY: Record<RegRole, { title: string; sub: string; label: string }> = {
  warga: { title: 'Saya warga', sub: 'Pilah dan setor sampah dari rumah', label: 'Warga' },
  petugas: { title: 'Saya petugas', sub: 'Angkut sampah warga di lapangan', label: 'Petugas' },
};

const RegisterPage: React.FC<RegisterPageProps> = ({ onBackToLogin }) => {
  const [step, setStep] = useState<'role' | 'form'>('role');
  const stepDirection = useSlideDirection(['role', 'form'] as const, step);
  const [regRole, setRegRole] = useState<RegRole>('warga');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [kkNumber, setKkNumber] = useState('');
  const [address, setAddress] = useState('');
  const [houseNumber, setHouseNumber] = useState('');
  const [officerIdNumber, setOfficerIdNumber] = useState('');

  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'error' | 'success' | 'info'; text: string } | null>(null);

  const chooseRole = (role: RegRole) => {
    setRegRole(role);
    setFeedback(null);
    setStep('form');
  };

  const handleBack = () => {
    if (step === 'form') {
      setFeedback(null);
      setStep('role');
    } else {
      onBackToLogin();
    }
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setLoading(true);
    try {
      const res = await registerUser({
        name,
        email,
        password,
        role: regRole,
        kk_number: regRole === 'warga' ? kkNumber : undefined,
        address: regRole === 'warga' ? address : undefined,
        house_number: regRole === 'warga' ? houseNumber : undefined,
        officer_id_number: regRole === 'petugas' ? officerIdNumber : undefined,
      });

      if (res.success) {
        const targetEmail = email;
        const msg =
          res.message ||
          (regRole === 'petugas'
            ? 'Pendaftaran petugas berhasil. Menunggu persetujuan admin sebelum masuk.'
            : 'Pendaftaran berhasil. Silakan masuk dengan akun kamu.');
        onBackToLogin(targetEmail, msg);
      } else {
        setFeedback({ type: 'error', text: res.message || 'Pendaftaran gagal.' });
      }
    } catch {
      setFeedback({
        type: 'error',
        text: 'Tidak dapat terhubung ke server XAMPP (http://localhost/pilahin-api). Pastikan Apache & MySQL menyala.',
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <IonPage>
      <IonContent>
        <div className="pilahin-wrap pilahin-auth-shell">
          <div className="pilahin-ig-card">
<div className="pilahin-ig-top-bar">
              <button
                type="button"
                className="pilahin-ig-back-icon-btn"
                aria-label={step === 'form' ? 'Kembali ke pilihan peran' : 'Kembali ke halaman masuk'}
                title="Kembali"
                onClick={handleBack}
              >
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M19 12H5" />
                  <path d="M12 19l-7-7 7-7" />
                </svg>
              </button>
            </div>

            <div className="pilahin-ig-brand-box">
              <div className="pilahin-ig-logo">🌱 Pilah.in</div>
<p className="pilahin-ig-caption">
                {step === 'role'
                  ? 'Daftar sebagai apa?'
                  : regRole === 'warga'
                  ? 'Buat akun baru untuk mulai memilah sampah.'
                  : 'Buat akun baru untuk menjadi Petugas'}
              </p>
            </div>

            {feedback && (
              <div className={`pilahin-alert ${feedback.type}`}>
                {feedback.text}
              </div>
            )}

            <div key={step} className={`pilahin-page ${stepDirection === 'back' ? 'back' : ''}`}>
            {step === 'role' ? (
              <div className="pilahin-role-grid">
                {(['warga', 'petugas'] as RegRole[]).map((role) => (
                  <button
                    key={role}
                    type="button"
                    className="pilahin-role-card"
                    onClick={() => chooseRole(role)}
                  >
                    <span className="pilahin-role-art">
                      <RoleIcon role={role} size={56} />
                    </span>
                    <span className="pilahin-role-title">
                      {ROLE_COPY[role].title}
                      <svg
                        viewBox="0 0 24 24"
                        width="16"
                        height="16"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <line x1="5" y1="12" x2="19" y2="12" />
                        <polyline points="12 5 19 12 12 19" />
                      </svg>
                    </span>
                    <span className="pilahin-role-sub">{ROLE_COPY[role].sub}</span>
                  </button>
                ))}
              </div>
            ) : (
            <form onSubmit={handleRegisterSubmit}>
              <div className="pilahin-role-pill">
                <RoleIcon role={regRole} size={18} strokeWidth={2.2} />
              </div>

              <div className="pilahin-field">
                <input
                  type="text"
                  className="pilahin-input pilahin-ig-input"
                  placeholder="Nama lengkap"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                />
              </div>

              <div className="pilahin-field">
                <input
                  type="email"
                  className="pilahin-input pilahin-ig-input"
                  placeholder="Email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />
              </div>

              <div className="pilahin-field">
                <input
                  type="password"
                  className="pilahin-input pilahin-ig-input"
                  placeholder="Password (minimal 6 karakter)"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
              </div>

              {regRole === 'warga' ? (
                <>
                  <div className="pilahin-ig-grid-2">
                    <div className="pilahin-field">
                      <input
                        type="text"
                        className="pilahin-input pilahin-ig-input"
                        placeholder="No. KK"
                        value={kkNumber}
                        onChange={(e) => setKkNumber(e.target.value)}
                        required
                      />
                    </div>

<div className="pilahin-field">
                      <input
                        type="text"
                        className="pilahin-input pilahin-ig-input"
                        placeholder="No. Rumah"
                        value={houseNumber}
                        onFocus={() => {
                          if (!houseNumber.trim()) {
                            setHouseNumber('No. ');
                          }
                        }}
                        onChange={(e) => {
                          const val = e.target.value;
                          if (!val.startsWith('No. ')) {
                            const cleaned = val.replace(/^no\.?\s*/i, '');
                            setHouseNumber(`No. ${cleaned}`);
                          } else {
                            setHouseNumber(val);
                          }
                        }}
                        required
                      />
                    </div>
                  </div>

                  <div className="pilahin-field">
                    <input
                      type="text"
                      className="pilahin-input pilahin-ig-input"
                      placeholder="Alamat / Blok / RT-RW"
                      value={address}
                      onChange={(e) => setAddress(e.target.value)}
                      required
                    />
                  </div>
                </>
              ) : (
                <>
                  <div className="pilahin-field">
                    <input
                      type="text"
                      className="pilahin-input pilahin-ig-input"
                      placeholder="Nomor Identitas Petugas (contoh: PTG-2026-008)"
                      value={officerIdNumber}
                      onChange={(e) => setOfficerIdNumber(e.target.value)}
                      required
                    />
                  </div>
                </>
              )}

              <button type="submit" className="pilahin-btn pilahin-ig-submit" disabled={loading}>
                {loading ? 'Mendaftarkan...' : 'Daftar'}
              </button>
            </form>
            )}
            </div>
          </div>

          <div className="pilahin-ig-footer-card">
            <span>Sudah punya akun?</span>
            <button
              type="button"
              className="pilahin-ig-link-btn"
              onClick={() => onBackToLogin()}
            >
              Masuk
            </button>
          </div>
        </div>
      </IonContent>
    </IonPage>
  );
};

export default RegisterPage;