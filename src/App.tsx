import React, { useCallback, useState } from 'react';
import { IonApp } from '@ionic/react';
import { AuthUser, getStoredUser, logoutUser } from './services/authService';
import AuthPage from './pages/AuthPage';
import WargaHomePage from './pages/WargaHomePage';
import PetugasHomePage from './pages/PetugasHomePage';
import AdminHomePage from './pages/AdminHomePage';
import IntroSplash from './components/IntroSplash';

const App: React.FC = () => {
  const [user, setUser] = useState<AuthUser | null>(() => getStoredUser());
  const [showIntro, setShowIntro] = useState<boolean>(() => !getStoredUser());

  const handleFinishIntro = useCallback(() => {
    setShowIntro(false);
  }, []);

  const handleLogout = () => {
    logoutUser();
    setUser(null);
  };

  return (
    <IonApp>
      {showIntro && !user ? (
        <IntroSplash onFinish={handleFinishIntro} />
      ) : !user ? (
        <AuthPage onLoginSuccess={(loggedInUser) => setUser(loggedInUser)} />
      ) : user.role === 'warga' ? (
        <WargaHomePage user={user} onLogout={handleLogout} />
      ) : user.role === 'petugas' ? (
        <PetugasHomePage user={user} onLogout={handleLogout} />
      ) : (
        <AdminHomePage user={user} onLogout={handleLogout} />
      )}
    </IonApp>
  );
};

export default App;