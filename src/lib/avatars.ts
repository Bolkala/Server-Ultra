import avatarEmerald from '../assets/images/avatar_emerald_1798764849869.jpg';
import avatarBlue from '../assets/images/avatar_blue_1798764849456.jpg';
import avatarPurple from '../assets/images/avatar_purple_1798764850515.jpg';
import avatarAmber from '../assets/images/avatar_amber_1798764851453.jpg';
import avatarCrimson from '../assets/images/avatar_crimson_1798764851347.jpg';
import avatarSlate from '../assets/images/avatar_slate_1798764851065.jpg';

const AVATAR_PRESET_IMAGES: Record<string, string> = {
  '#10b981': avatarEmerald,
  '#0284c7': avatarBlue,
  '#7c3aed': avatarPurple,
  '#d97706': avatarAmber,
  '#e11d48': avatarCrimson,
  '#475569': avatarSlate,
};

export function getPresetAvatarByHex(hex: string): string {
  return AVATAR_PRESET_IMAGES[hex.trim().toLowerCase()] || avatarEmerald;
}

export function getPresetAvatarFromUrl(avatarUrl?: string | null): string | null {
  if (!avatarUrl) return avatarEmerald;
  const match = avatarUrl.match(/^color:(#[0-9a-f]{6})$/i);
  if (!match) return null;
  return getPresetAvatarByHex(match[1]);
}
