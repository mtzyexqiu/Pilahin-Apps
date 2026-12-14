import React, { useEffect, useState } from 'react';

interface WargaProofNotification {
  id: string | number;
  message: string;
  petugasName: string;
  fileName: string;
  proofDataUrl: string;
  wargaId?: number | string | null;
  wargaName?: string | null;
}

const getWargaProofNotifications = (
  wargaId?: number | string | null,
  wargaName?: string | null
): WargaProofNotification[] => {
  if (typeof window === 'undefined') {
    return [];
  }

  try {
    const storedNotifications = window.localStorage.getItem('wargaProofNotifications');
    const notifications = storedNotifications ? JSON.parse(storedNotifications) : [];

    if (!Array.isArray(notifications)) {
      return [];
    }

    return notifications.filter((item: WargaProofNotification) => {
      const idMatches =
        wargaId == null ||
        item.wargaId == null ||
        String(item.wargaId) === String(wargaId);
      const nameMatches =
        !wargaName || !item.wargaName || item.wargaName === wargaName;

      return idMatches && nameMatches;
    });
  } catch {
    return [];
  }
};

interface WargaNotificationListProps {
  wargaId?: number | string | null;
  wargaName?: string | null;
}

export const WargaNotificationList: React.FC<WargaNotificationListProps> = ({
  wargaId,
  wargaName,
}) => {
  const [proofItems, setProofItems] = useState<WargaProofNotification[]>(() =>
    getWargaProofNotifications(wargaId, wargaName)
  );

  useEffect(() => {
    const syncProofs = () => {
      setProofItems(getWargaProofNotifications(wargaId, wargaName));
    };

    syncProofs();
    window.addEventListener('storage', syncProofs);
    const intervalId = window.setInterval(syncProofs, 1000);

    return () => {
      window.removeEventListener('storage', syncProofs);
      window.clearInterval(intervalId);
    };
  }, [wargaId, wargaName]);

  if (proofItems.length === 0) {
    return null;
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 10 }}>
      {proofItems.map((item) => (
        <div
          key={item.id}
          style={{
            border: '1.5px solid #22c55e',
            background: '#f0fdf4',
            borderRadius: 12,
            padding: 12,
          }}
        >
          <div style={{ fontSize: 13, fontWeight: 800, color: '#14532d' }}>
            {item.message}
          </div>
          <div style={{ fontSize: 11.5, color: '#475569', marginTop: 2 }}>
            Petugas: <b>{item.petugasName}</b> · {item.fileName}
          </div>
          <img
            src={item.proofDataUrl}
            alt={`Bukti pengambilan sampah oleh ${item.petugasName}`}
            style={{
              width: '100%',
              maxHeight: 240,
              objectFit: 'cover',
              borderRadius: 10,
              marginTop: 10,
              border: '1px solid #bbf7d0',
              display: 'block',
            }}
          />
        </div>
      ))}
    </div>
  );
};