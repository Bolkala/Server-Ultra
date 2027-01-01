import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  AlertCircle,
  Check,
  Eye,
  EyeOff,
  Loader2,
  Server,
  Upload,
  X,
} from 'lucide-react';
import { api, ApiError } from '../lib/api';
import { formatFileSize } from '../lib/format';
import { getPresetAvatarByHex } from '../lib/avatars';
import { AVATAR_PRESETS, MAX_UPLOAD_BYTES, type AppUser, type SystemSettings } from '../types';
import { UserAvatar } from './UserAvatar';

interface AuthScreenProps {
  onAuthenticated: (user: AppUser) => void;
  sessionNotice?: string | null;
  onDismissNotice?: () => void;
}

export function AuthScreen({
  onAuthenticated,
  sessionNotice,
  onDismissNotice,
}: AuthScreenProps) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [settings, setSettings] = useState<SystemSettings>({
    id: 1,
    allow_login: true,
    allow_register: true,
  });
  const [settingsLoading, setSettingsLoading] = useState(true);

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [selectedColor, setSelectedColor] = useState<string>(AVATAR_PRESETS[0].hex);
  const [uploadedAvatarUrl, setUploadedAvatarUrl] = useState<string | null>(null);
  const [avatarUploading, setAvatarUploading] = useState(false);
  const [avatarFileName, setAvatarFileName] = useState<string | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const loadSettings = async () => {
    setSettingsLoading(true);
    try {
      const data = await api.getSettings();
      setSettings(data);
    } catch {
      // Keep default flags on transient errors so login remains accessible
    } finally {
      setSettingsLoading(false);
    }
  };

  useEffect(() => {
    void loadSettings();
  }, []);

  const handleTabSwitch = (next: 'login' | 'register') => {
    setMode(next);
    setError(null);
    if (next === 'register') {
      void loadSettings();
    }
  };

  const handleAvatarFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);

    if (!file.type.startsWith('image/')) {
      setError('Please select a valid image file (PNG, JPEG, GIF, or WebP).');
      e.target.value = '';
      return;
    }

    if (file.size > MAX_UPLOAD_BYTES) {
      setError(`Avatar image must be 10 MB or smaller (selected ${formatFileSize(file.size)}).`);
      e.target.value = '';
      return;
    }

    setAvatarUploading(true);
    try {
      const result = await api.uploadAvatar(file);
      setUploadedAvatarUrl(result.url);
      setAvatarFileName(file.name);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to upload avatar image.');
    } finally {
      setAvatarUploading(false);
      e.target.value = '';
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    onDismissNotice?.();

    const trimmedName = username.trim();
    if (!trimmedName) {
      setError('Please enter your Name.');
      return;
    }
    if (!password) {
      setError('Please enter your Password.');
      return;
    }

    if (mode === 'register' && !settings.allow_register) {
      setError('Registration is currently closed by Admin.');
      return;
    }

    setSubmitting(true);
    try {
      if (mode === 'login') {
        const res = await api.login({ username: trimmedName, password });
        onAuthenticated(res.user);
      } else {
        const avatarUrl = uploadedAvatarUrl || `color:${selectedColor}`;
        const res = await api.register({
          username: trimmedName,
          password,
          avatar_url: avatarUrl,
        });
        onAuthenticated(res.user);
      }
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError(err instanceof Error ? err.message : 'Authentication failed. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const previewAvatar = uploadedAvatarUrl || `color:${selectedColor}`;
  const registrationClosed = mode === 'register' && !settingsLoading && !settings.allow_register;

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[#0B0F19] px-4 py-10 text-[#F9FAFB]">
      <div className="w-full max-w-md">
        <div className="mb-8 flex flex-col items-center text-center">
          <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-xl border border-[#1F2937] bg-[#111827] text-[#10B981]">
            <Server className="h-6 w-6" aria-hidden="true" />
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-[#F9FAFB]">
            Project Live Server
          </h1>
          <p className="mt-1.5 text-sm text-[#9CA3AF]">
            Sign in or create an account to access the workspace.
          </p>
        </div>

        <div className="overflow-hidden rounded-xl border border-[#1F2937] bg-[#111827]">
          {/* Tab Switcher */}
          <div
            className="grid grid-cols-2 border-b border-[#1F2937] bg-[#0B0F19]/40 p-1.5"
            role="tablist"
            aria-label="Authentication mode"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'login'}
              onClick={() => handleTabSwitch('login')}
              className={`min-h-[42px] rounded-lg px-4 text-sm font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#10B981] ${
                mode === 'login'
                  ? 'bg-[#1E293B] text-[#F9FAFB]'
                  : 'text-[#9CA3AF] hover:text-[#F9FAFB]'
              }`}
            >
              Login
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'register'}
              onClick={() => handleTabSwitch('register')}
              className={`min-h-[42px] rounded-lg px-4 text-sm font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#10B981] ${
                mode === 'register'
                  ? 'bg-[#1E293B] text-[#F9FAFB]'
                  : 'text-[#9CA3AF] hover:text-[#F9FAFB]'
              }`}
            >
              Register
            </button>
          </div>

          <div className="p-6">
            {sessionNotice && (
              <div
                className="mb-5 flex items-start gap-2.5 rounded-lg border border-[#7F1D1D] bg-[#450A0A] px-3.5 py-3 text-sm text-[#FCA5A5]"
                role="alert"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#EF4444]" aria-hidden="true" />
                <span className="flex-1">{sessionNotice}</span>
                {onDismissNotice && (
                  <button
                    type="button"
                    onClick={onDismissNotice}
                    className="shrink-0 text-[#FCA5A5] hover:text-white"
                    aria-label="Dismiss notice"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>
            )}

            {mode === 'login' && !settingsLoading && !settings.allow_login && (
              <div
                className="mb-5 flex items-start gap-2.5 rounded-lg border border-[#78350F] bg-[#451A03]/60 px-3.5 py-3 text-sm text-[#FCD34D]"
                role="status"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#F59E0B]" aria-hidden="true" />
                <span>Logins are currently paused by Admin. Only Admin accounts may sign in.</span>
              </div>
            )}

            {registrationClosed && (
              <div
                className="mb-5 flex items-start gap-2.5 rounded-lg border border-[#7F1D1D] bg-[#450A0A] px-3.5 py-3 text-sm text-[#FCA5A5]"
                role="alert"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#EF4444]" aria-hidden="true" />
                <span>Registration is currently closed by Admin.</span>
              </div>
            )}

            {error && (
              <div
                className="mb-5 flex items-start gap-2.5 rounded-lg border border-[#7F1D1D] bg-[#450A0A] px-3.5 py-3 text-sm text-[#FCA5A5]"
                role="alert"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#EF4444]" aria-hidden="true" />
                <span>{error}</span>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-5" noValidate>
              {mode === 'register' && (
                <div>
                  <label className="mb-2.5 block text-sm font-medium text-[#F9FAFB]">
                    Avatar
                  </label>
                  <div className="flex items-center gap-4">
                    <UserAvatar
                      name={username || 'Me'}
                      avatarUrl={previewAvatar}
                      size="xl"
                    />
                    <div className="flex min-w-0 flex-1 flex-col gap-3">
                      <div className="grid w-fit grid-cols-6 items-center gap-2 sm:gap-2.5">
                        {AVATAR_PRESETS.map((preset) => {
                          const isSelected = !uploadedAvatarUrl && selectedColor === preset.hex;
                          const presetImg = getPresetAvatarByHex(preset.hex);
                          return (
                            <button
                              key={preset.hex}
                              type="button"
                              disabled={registrationClosed}
                              onClick={() => {
                                setUploadedAvatarUrl(null);
                                setAvatarFileName(null);
                                setSelectedColor(preset.hex);
                              }}
                              title={preset.name}
                              aria-label={`Select ${preset.name} avatar`}
                              aria-pressed={isSelected}
                              className={`relative h-9 w-9 shrink-0 rounded-full transition-transform duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#10B981] focus-visible:ring-offset-2 focus-visible:ring-offset-[#111827] disabled:opacity-50 sm:h-10 sm:w-10 ${
                                isSelected
                                  ? 'scale-110 ring-2 ring-[#10B981] ring-offset-2 ring-offset-[#111827]'
                                  : 'border border-[#374151] hover:scale-105'
                              }`}
                            >
                              <span className="block h-full w-full overflow-hidden rounded-full bg-[#0B0F19]">
                                <img
                                  src={presetImg}
                                  alt={`${preset.name} avatar`}
                                  referrerPolicy="no-referrer"
                                  className="h-full w-full scale-[1.08] object-cover object-center"
                                />
                              </span>
                              {isSelected && (
                                <span className="absolute -right-0.5 -bottom-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-[#10B981] text-white ring-2 ring-[#111827]">
                                  <Check className="h-2.5 w-2.5 stroke-[3]" aria-hidden="true" />
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>

                      <div className="flex items-center gap-2.5">
                        <input
                          ref={fileInputRef}
                          type="file"
                          accept="image/png,image/jpeg,image/gif,image/webp"
                          onChange={handleAvatarFileChange}
                          className="hidden"
                          disabled={registrationClosed || avatarUploading}
                        />
                        <button
                          type="button"
                          disabled={registrationClosed || avatarUploading}
                          onClick={() => fileInputRef.current?.click()}
                          className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#374151] bg-[#1F2937] px-3 py-1.5 text-xs font-medium text-[#F9FAFB] transition-colors hover:bg-[#374151] disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          {avatarUploading ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                          ) : (
                            <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                          )}
                          <span>{uploadedAvatarUrl ? 'Change Image' : 'Upload Image'}</span>
                        </button>
                        {uploadedAvatarUrl && (
                          <button
                            type="button"
                            onClick={() => {
                              setUploadedAvatarUrl(null);
                              setAvatarFileName(null);
                            }}
                            className="shrink-0 whitespace-nowrap text-xs text-[#9CA3AF] hover:text-[#F9FAFB]"
                          >
                            Reset
                          </button>
                        )}
                      </div>
                      {avatarFileName && (
                        <p className="truncate text-xs text-[#9CA3AF]" title={avatarFileName}>
                          Uploaded: {avatarFileName}
                        </p>
                      )}
                    </div>
                  </div>
                </div>
              )}

              <div>
                <label
                  htmlFor="auth-username"
                  className="mb-1.5 block text-sm font-medium text-[#F9FAFB]"
                >
                  Name
                </label>
                <input
                  id="auth-username"
                  type="text"
                  autoComplete="username"
                  value={username}
                  disabled={registrationClosed || submitting}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Enter your name"
                  className="w-full rounded-lg border border-[#374151] bg-[#0B0F19] px-3.5 py-2.5 text-sm text-[#F9FAFB] placeholder-[#6B7280] transition-colors focus:border-[#10B981] focus:outline-none focus:ring-1 focus:ring-[#10B981] disabled:cursor-not-allowed disabled:opacity-50"
                />
              </div>

              <div>
                <label
                  htmlFor="auth-password"
                  className="mb-1.5 block text-sm font-medium text-[#F9FAFB]"
                >
                  Password
                </label>
                <div className="relative">
                  <input
                    id="auth-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                    value={password}
                    disabled={registrationClosed || submitting}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter your password"
                    className="w-full rounded-lg border border-[#374151] bg-[#0B0F19] py-2.5 pl-3.5 pr-10 text-sm text-[#F9FAFB] placeholder-[#6B7280] transition-colors focus:border-[#10B981] focus:outline-none focus:ring-1 focus:ring-[#10B981] disabled:cursor-not-allowed disabled:opacity-50"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-[#9CA3AF] hover:text-[#F9FAFB] focus-visible:outline-none"
                  >
                    {showPassword ? (
                      <EyeOff className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <Eye className="h-4 w-4" aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={registrationClosed || submitting || avatarUploading}
                className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-[#10B981] px-4 py-2.5 text-sm font-semibold text-white transition-colors duration-150 hover:bg-[#059669] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#10B981] focus-visible:ring-offset-2 focus-visible:ring-offset-[#111827] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {submitting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                <span>{mode === 'login' ? 'Sign In' : 'Create Account'}</span>
              </button>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}
