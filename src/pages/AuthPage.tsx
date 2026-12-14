import React, { useState } from 'react';
import { IonContent, IonPage } from '@ionic/react';
import { AuthUser, loginUser } from '../services/authService';
import RegisterPage from './RegisterPage';

interface AuthPageProps {
  onLoginSuccess: (user: AuthUser) => void;
}

const AuthPage: React.FC<AuthPageProps> = ({ onLoginSuccess }) => {
  const [screen, setScreen] = useState<'login' | 'register'>('login');
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'error' | 'success' | 'info'; text: string } | null>(null);

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setLoading(true);
    try {
      const res = await loginUser(loginEmail, loginPassword);
      if (res.success && res.user) {
        onLoginSuccess(res.user);
      } else {
        setFeedback({ type: 'error', text: res.message || 'Gagal masuk.' });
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

  if (screen === 'register') {
    return (
      <RegisterPage
        onBackToLogin={(prefilledEmail, noticeMessage) => {
          if (typeof prefilledEmail === 'string') {
            setLoginEmail(prefilledEmail);
            setLoginPassword('');
          }
          if (noticeMessage) {
            setFeedback({ type: 'success', text: noticeMessage });
          } else {
            setFeedback(null);
          }
          setScreen('login');
        }}
      />
    );
  }

  return (
    <IonPage>
      <IonContent>
        <div className="pilahin-wrap pilahin-auth-shell">
          <div className="pilahin-ig-card">
            <div className="pilahin-ig-brand-box">
              <div className="pilahin-ig-logo">🌱 Pilah.in</div>
            </div>

            {feedback && (
              <div className={`pilahin-alert ${feedback.type}`}>
                {feedback.text}
              </div>
            )}

            <form onSubmit={handleLoginSubmit}>
              <div className="pilahin-field">
                <input
                  type="email"
                  className="pilahin-input pilahin-ig-input"
                  placeholder="Email"
                  value={loginEmail}
                  onChange={(e) => setLoginEmail(e.target.value)}
                  required
                />
              </div>

              <div className="pilahin-field">
                <input
                  type="password"
                  className="pilahin-input pilahin-ig-input"
                  placeholder="Password"
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  required
                />
              </div>

              <button type="submit" className="pilahin-btn blue pilahin-ig-submit" disabled={loading}>
                {loading ? 'Memproses...' : 'Masuk'}
              </button>
            </form>

            <div className="pilahin-ig-divider">
              <span>ATAU</span>
            </div>
          </div>

          <div className="pilahin-ig-footer-card">
            <span>Belum punya akun?</span>
            <button
              type="button"
              className="pilahin-ig-link-btn"
              onClick={() => {
                setFeedback(null);
                setScreen('register');
              }}
            >
              Daftar
            </button>
          </div>
        </div>
      </IonContent>
    </IonPage>
  );
};

export default AuthPage;