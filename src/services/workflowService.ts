import { API_BASE_URL, AuthUser } from './authService';
import { WasteCategory, WasteItem } from './wasteService';

export interface NotificationEntry {
  id: number;
  message: string;
  created_at?: string;
}

export interface WasteLogEntry {
  id: number;
  user_id: number;
  name: string;
  emoji: string;
  category: WasteCategory;
  picked_date_label: string;
  picked_at?: string;
}

export interface WargaSubmission {
  warga_id: number;
  name: string;
  email: string;
  kk_number?: string | null;
  address?: string | null;
  house_number?: string | null;
  submission_status: 'pending' | 'approved' | 'returned';
  eta_window?: string | null;
  items: WasteItem[];
}

export interface PetugasRouteStop {
  id: number;
  name: string;
  address?: string | null;
  house_number?: string | null;
  latitude?: number | string | null;
  longitude?: number | string | null;
  is_approved: number | boolean;
  eta_window?: string | null;
  approved_count: number;
  org_count?: number;
  non_count?: number;
  res_count?: number;
}

export async function fetchWargaPickupData(userId: number): Promise<{
  success: boolean;
  items: WasteItem[];
  notifications: NotificationEntry[];
  message?: string;
}> {
  const res = await fetch(`${API_BASE_URL}/pickup_flow.php?mode=warga&user_id=${encodeURIComponent(String(userId))}`);
  return await res.json();
}

export async function fetchWargaLogs(userId: number): Promise<{
  success: boolean;
  logs: WasteLogEntry[];
  message?: string;
}> {
  const res = await fetch(`${API_BASE_URL}/waste_logs.php?user_id=${encodeURIComponent(String(userId))}`);
  return await res.json();
}

export async function triggerPickupAction(
  action: 'submit' | 'cancel' | 'redo_bad' | 'mark_picked',
  userId: number
): Promise<{ success: boolean; message?: string }> {
  const res = await fetch(`${API_BASE_URL}/pickup_flow.php`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, user_id: userId }),
  });
  return await res.json();
}

export async function sendPickupReminderToWarga(
  wargaId: number
): Promise<{ success: boolean; message?: string }> {
  const res = await fetch(`${API_BASE_URL}/pickup_flow.php`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'remind_warga', warga_id: wargaId }),
  });
  return await res.json();
}

export async function fetchPetugasRoutes(): Promise<{
  success: boolean;
  routes: PetugasRouteStop[];
  notifications: NotificationEntry[];
  message?: string;
}> {
  const res = await fetch(`${API_BASE_URL}/pickup_flow.php?mode=petugas`);
  return await res.json();
}

export async function fetchOfficersForAdmin(): Promise<{
  success: boolean;
  officers: AuthUser[];
  message?: string;
}> {
  const res = await fetch(`${API_BASE_URL}/admin_users.php`);
  return await res.json();
}

export async function verifyOfficerAccount(
  userId: number,
  status: 'approved' | 'rejected'
): Promise<{ success: boolean; message?: string }> {
  const res = await fetch(`${API_BASE_URL}/admin_users.php`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ user_id: userId, status }),
  });
  return await res.json();
}

export async function fetchAdminWasteSubmissions(): Promise<{
  success: boolean;
  submissions: WargaSubmission[];
  message?: string;
}> {
  const res = await fetch(`${API_BASE_URL}/admin_waste.php`);
  return await res.json();
}

export async function rateWasteItemByAdmin(
  itemId: number,
  reviewStatus: 'ok' | 'blur' | 'wrong'
): Promise<{ success: boolean; message?: string }> {
  const res = await fetch(`${API_BASE_URL}/admin_waste.php`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'rate_item', item_id: itemId, review_status: reviewStatus }),
  });
  return await res.json();
}

export async function decideWargaSubmission(
  action: 'approve_warga' | 'return_warga',
  wargaId: number
): Promise<{ success: boolean; message?: string; eta_window?: string }> {
  const res = await fetch(`${API_BASE_URL}/admin_waste.php`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, warga_id: wargaId }),
  });
  return await res.json();
}

export async function saveHomeLocation(
  userId: number,
  latitude: number,
  longitude: number
): Promise<{ success: boolean; message?: string; latitude?: number; longitude?: number }> {
  const res = await fetch(`${API_BASE_URL}/user_location.php`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ user_id: userId, latitude, longitude }),
  });
  return await res.json();
}