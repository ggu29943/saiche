import { STORAGE_PREFIX } from '@/config/constants';
import { getString, setString } from './storage';

// 本地账号的头像：裁成正方形、缩到 128×128 的 JPEG，存在本机（约 5–15 KB），不上传服务器。
const avatarKey = STORAGE_PREFIX + 'avatar.v1';
const SIZE = 128;

export const avatar = () => {
  const value = getString(avatarKey);
  return value?.startsWith('data:image/') ? value : null;
};

export const clearAvatar = () => {
  try { localStorage.removeItem(avatarKey); } catch { /* 存储不可用时忽略 */ }
};

/** 读取用户选的图片，居中裁成正方形后保存。读不出来返回 false。 */
export async function saveAvatar(file: Blob): Promise<boolean> {
  try {
    const bitmap = await createImageBitmap(file);
    const side = Math.min(bitmap.width, bitmap.height);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = SIZE;
    const context = canvas.getContext('2d');
    if (!context || !side) return false;
    context.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, SIZE, SIZE);
    bitmap.close();
    setString(avatarKey, canvas.toDataURL('image/jpeg', 0.85));
    return avatar() !== null;
  } catch {
    return false;
  }
}
