import { API_BASE_URL } from './authService';

export type WasteCategory = 'org' | 'non' | 'res';

export interface WasteItem {
  id: number;
  user_id: number;
  name: string;
  emoji: string;
  category: WasteCategory;
  photo_path?: string | null;
  submission_status: 'draft' | 'pending' | 'returned' | 'approved';
  review_status: 'unreviewed' | 'ok' | 'blur' | 'wrong';
  eta_window?: string | null;
  created_at?: string;
}

export const WASTE_CATEGORIES: Record<WasteCategory, { name: string; emoji: string }> = {
  org: { name: 'Organik', emoji: '🥬' },
  non: { name: 'Non-organik', emoji: '♻️' },
  res: { name: 'Residu', emoji: '🗑️' },
};

export function resolvePhotoUrl(photoPath?: string | null): string | null {
  if (!photoPath) return null;
  if (photoPath.startsWith('http') || photoPath.startsWith('data:')) {
    return photoPath;
  }
  return `${API_BASE_URL}/${photoPath}`;
}

export async function fetchWasteItems(
  userId: number
): Promise<{ success: boolean; items: WasteItem[]; message?: string }> {
  const res = await fetch(`${API_BASE_URL}/waste_items.php?user_id=${encodeURIComponent(String(userId))}`);
  return await res.json();
}

export async function createWasteItem(payload: {
  user_id: number;
  name: string;
  emoji: string;
  category: WasteCategory;
  photo_file?: File | null;
  photo_data?: string | null;
}): Promise<{ success: boolean; item?: WasteItem; message?: string }> {
  if (payload.photo_file) {
    const formData = new FormData();
    formData.append('user_id', String(payload.user_id));
    formData.append('name', payload.name);
    formData.append('emoji', payload.emoji);
    formData.append('category', payload.category);
    formData.append('photo', payload.photo_file);

    const res = await fetch(`${API_BASE_URL}/waste_items.php`, {
      method: 'POST',
      body: formData,
    });
    return await res.json();
  }

  const res = await fetch(`${API_BASE_URL}/waste_items.php`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      user_id: payload.user_id,
      name: payload.name,
      emoji: payload.emoji,
      category: payload.category,
      photo_data: payload.photo_data || null,
    }),
  });
  return await res.json();
}