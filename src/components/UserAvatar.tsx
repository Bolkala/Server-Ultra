import { useState } from 'react';
import { getInitials, isSafeHttpUrl } from '../lib/format';

interface UserAvatarProps {
  name: string;
  avatarUrl?: string | null;
  size?: 'sm' | 'md' | 'lg' | 'xl';
}

const SIZE_CLASSES: Record<NonNullable<UserAvatarProps['size']>, string> = {
  sm: 'h-8 w-8 text-xs',
  md: 'h-10 w-10 text-sm',
  lg: 'h-12 w-12 text-base',
  xl: 'h-16 w-16 text-lg',
};

export function UserAvatar({ name, avatarUrl, size = 'md' }: UserAvatarProps) {
  const [imgFailed, setImgFailed] = useState(false);

  const presetMatch = avatarUrl?.match(/^color:(#[0-9a-f]{6})$/i);
  const bgHex = presetMatch ? presetMatch[1] : '#10B981';
  const showImage = !presetMatch && !imgFailed && isSafeHttpUrl(avatarUrl);

  if (showImage && avatarUrl) {
    return (
      <img
        src={avatarUrl}
        alt={name}
        referrerPolicy="no-referrer"
        onError={() => setImgFailed(true)}
        className={`${SIZE_CLASSES[size]} shrink-0 rounded-full border border-[#374151] object-cover`}
      />
    );
  }

  return (
    <span
      className={`${SIZE_CLASSES[size]} inline-flex shrink-0 items-center justify-center rounded-full font-semibold tracking-wide text-white select-none`}
      style={{ backgroundColor: bgHex }}
      aria-label={name}
    >
      {getInitials(name)}
    </span>
  );
}
