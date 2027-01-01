import { useEffect, useState } from 'react';
import { getPresetAvatarFromUrl } from '../lib/avatars';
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

  useEffect(() => {
    setImgFailed(false);
  }, [avatarUrl]);

  const presetMatch = avatarUrl?.match(/^color:(#[0-9a-f]{6})$/i);
  const bgHex = presetMatch ? presetMatch[1] : '#10B981';
  const presetImage = getPresetAvatarFromUrl(avatarUrl);
  const customImage = !presetMatch && isSafeHttpUrl(avatarUrl) ? avatarUrl : null;
  const resolvedImage = !imgFailed ? customImage || presetImage : null;

  if (resolvedImage) {
    return (
      <span
        className={`${SIZE_CLASSES[size]} relative inline-flex shrink-0 overflow-hidden rounded-full border border-[#374151] bg-[#0B0F19]`}
        style={!customImage ? { borderColor: bgHex } : undefined}
      >
        <img
          src={resolvedImage}
          alt={name}
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className={`h-full w-full object-cover object-center ${!customImage ? 'scale-[1.08]' : ''}`}
        />
      </span>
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
