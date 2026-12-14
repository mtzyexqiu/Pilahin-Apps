export type UserRole = 'warga' | 'petugas' | 'admin';

export interface AuthUser {
  id: number;
  name: string;
  email: string;
  role: UserRole;
  kk_number?: string | null;
  address?: string | null;
  house_number?: string | null;
  latitude?: number | string | null;
  longitude?: number | string | null;
  officer_id_number?: string | null;
  verification_status: 'pending' | 'approved' | 'rejected';
  created_at?: string;
}

export interface RegisterPayload {
  name: string;
  email: string;
  password: string;
  role: 'warga' | 'petugas';
  kk_number?: string;
  address?: string;
  house_number?: string;
  officer_id_number?: string;
}

export const API_BASE_URL = 'http://localhost:8080/pilahin-api';
const SESSION_KEY = 'pilahin_session_user';

export function getStoredUser(): AuthUser | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as AuthUser;
  } catch {
    return null;
  }
}

export function setStoredUser(user: AuthUser | null): void {
  try {
    if (user) {
      localStorage.setItem(SESSION_KEY, JSON.stringify(user));
    } else {
      localStorage.removeItem(SESSION_KEY);
    }
  } catch {
    // abaikan error storage
  }
}

export async function loginUser(
  email: string,
  password: string
): Promise<{ success: boolean; message: string; user?: AuthUser }> {
  const res = await fetch(`${API_BASE_URL}/login.php`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });

  const data = await res.json();
  if (data.success && data.user) {
    setStoredUser(data.user);
  }
  return data;
}

export async function registerUser(
  payload: RegisterPayload
): Promise<{ success: boolean; message: string; verification_status?: string }> {
  const res = await fetch(`${API_BASE_URL}/register.php`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

  return await res.json();
}

export function logoutUser(): void {
  setStoredUser(null);
}