import { useRef, useState, type ChangeEvent } from 'react';
import { Camera, Trash2, Upload } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { useToast } from '../../context/ToastContext.tsx';
import { apiClient, ApiClientError } from '../../services/apiClient.ts';
import { ALLOWED_IMAGE_MIME_TYPES, MAX_IMAGE_UPLOAD_BYTES } from '../../shared/validation.ts';
import { ROLE_MAP } from '../../shared/constants.ts';
import { Button, Modal, UserAvatar } from '../ui/index.ts';

export interface ProfileModalProps {
  open: boolean;
  onClose: () => void;
}

export function ProfileModal({ open, onClose }: ProfileModalProps) {
  const { token, session, updateSessionUser } = useAuth();
  const toast = useToast();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [previewDataUrl, setPreviewDataUrl] = useState<string | null>(null);
  const [selectedFileName, setSelectedFileName] = useState<string | null>(null);
  const [inlineError, setInlineError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState(false);

  if (!session) {
    return null;
  }

  const user = session.user;
  const activeRoleLabels =
    session.activeMembership?.roleKeys.map((rk) => ROLE_MAP[rk]?.label ?? rk).join(', ') ?? 'User';

  const resetSelection = () => {
    setPreviewDataUrl(null);
    setSelectedFileName(null);
    setInlineError(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleClose = () => {
    if (saving || removing) return;
    resetSelection();
    onClose();
  };

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    setInlineError(null);
    const file = event.target.files?.[0];
    if (!file) {
      return;
    }

    const normalizedType = file.type === 'image/jpg' ? 'image/jpeg' : file.type;
    if (!ALLOWED_IMAGE_MIME_TYPES.includes(normalizedType as (typeof ALLOWED_IMAGE_MIME_TYPES)[number])) {
      const msg = 'Please select a JPG, JPEG, PNG, or WebP image file.';
      setInlineError(msg);
      toast.error(msg);
      event.target.value = '';
      return;
    }

    if (file.size > MAX_IMAGE_UPLOAD_BYTES) {
      const msg = 'Profile picture must be 2 MB or smaller.';
      setInlineError(msg);
      toast.error(msg);
      event.target.value = '';
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setPreviewDataUrl(reader.result);
        setSelectedFileName(file.name);
      }
    };
    reader.onerror = () => {
      const msg = 'Could not read the selected image file.';
      setInlineError(msg);
      toast.error(msg);
    };
    reader.readAsDataURL(file);
  };

  const handleUpload = async () => {
    if (!token || !previewDataUrl) return;
    setSaving(true);
    setInlineError(null);
    try {
      const updated = await apiClient.uploadMyAvatar(token, previewDataUrl);
      updateSessionUser(updated);
      resetSelection();
      toast.success('Profile picture updated successfully.');
    } catch (err) {
      const msg =
        err instanceof ApiClientError ? err.message : 'Unable to upload profile picture.';
      setInlineError(msg);
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  };

  const handleRemove = async () => {
    if (!token) return;
    setRemoving(true);
    setInlineError(null);
    try {
      const updated = await apiClient.removeMyAvatar(token);
      updateSessionUser(updated);
      resetSelection();
      toast.success('Profile picture removed.');
    } catch (err) {
      const msg =
        err instanceof ApiClientError ? err.message : 'Unable to remove profile picture.';
      setInlineError(msg);
      toast.error(msg);
    } finally {
      setRemoving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={handleClose}
      title="My Profile & Avatar"
      description="Upload, update, or remove your personal profile picture. Changes appear immediately across your workspace."
      size="md"
      footer={
        <>
          <Button variant="secondary" onClick={handleClose} disabled={saving || removing}>
            Close
          </Button>
          {previewDataUrl && (
            <Button onClick={handleUpload} disabled={saving || removing}>
              <Upload className="h-4 w-4" />
              {saving ? 'Uploading...' : 'Save Picture'}
            </Button>
          )}
        </>
      }
    >
      <div className="space-y-5">
        <div className="flex flex-col items-center gap-4 rounded-xl border border-slate-200 bg-slate-50/70 p-5 sm:flex-row">
          <UserAvatar
            userId={user.id}
            fullName={user.fullName}
            avatarUrl={user.avatarUrl}
            hasAvatar={Boolean(user.avatarObjectKey || user.avatarUrl)}
            previewUrl={previewDataUrl}
            size="xl"
          />
          <div className="min-w-0 flex-1 text-center sm:text-left">
            <p className="truncate text-base font-semibold text-slate-900">{user.fullName}</p>
            <p className="truncate text-sm text-slate-500">{user.email}</p>
            <p className="mt-1.5 inline-flex items-center rounded-md bg-indigo-50 px-2 py-0.5 text-xs font-medium text-indigo-800">
              {activeRoleLabels}
            </p>
            {session.activeMembership?.schoolName && (
              <p className="mt-1 text-xs text-slate-500">
                {session.activeMembership.schoolName}
              </p>
            )}
          </div>
        </div>

        <div className="space-y-3">
          <input
            ref={fileInputRef}
            type="file"
            accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
            onChange={handleFileChange}
            className="hidden"
          />

          <div className="flex flex-wrap items-center gap-2.5">
            <Button
              type="button"
              variant="secondary"
              onClick={() => fileInputRef.current?.click()}
              disabled={saving || removing}
            >
              <Camera className="h-4 w-4" />
              {user.avatarUrl || previewDataUrl ? 'Change Picture' : 'Upload Picture'}
            </Button>

            {previewDataUrl && (
              <Button
                type="button"
                variant="ghost"
                onClick={resetSelection}
                disabled={saving || removing}
              >
                Cancel preview
              </Button>
            )}

            {(user.avatarUrl || user.avatarObjectKey) && !previewDataUrl && (
              <Button
                type="button"
                variant="danger"
                onClick={handleRemove}
                disabled={saving || removing}
              >
                <Trash2 className="h-4 w-4" />
                {removing ? 'Removing...' : 'Remove Picture'}
              </Button>
            )}
          </div>

          {selectedFileName && (
            <p className="text-xs text-slate-600">
              Selected: <span className="font-medium text-slate-800">{selectedFileName}</span> — click{' '}
              <strong>Save Picture</strong> to apply.
            </p>
          )}

          <p className="text-xs text-slate-500">
            Accepted formats: JPG, JPEG, PNG, or WebP. Maximum file size: 2 MB. If no picture is
            uploaded, your circular avatar automatically shows your first-name initial.
          </p>

          {inlineError && (
            <div
              role="alert"
              className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800"
            >
              {inlineError}
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}
