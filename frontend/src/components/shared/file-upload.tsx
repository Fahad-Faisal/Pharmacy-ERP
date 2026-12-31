'use client';

import * as React from 'react';
import { FileUp, X } from 'lucide-react';
import { cn } from '@/lib/utilities/cn';

const DEFAULT_ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
const DEFAULT_MAX_BYTES = 10 * 1024 * 1024; // 10 MB

export interface FileUploadProps {
  id: string;
  label?: string;
  allowedTypes?: readonly string[];
  maxBytes?: number;
  onFileSelected: (file: File | null) => void;
  className?: string;
}

export function FileUpload({
  id,
  label = 'Upload private document (JPG, PNG, WEBP, or PDF up to 10 MB)',
  allowedTypes = DEFAULT_ALLOWED_TYPES,
  maxBytes = DEFAULT_MAX_BYTES,
  onFileSelected,
  className,
}: FileUploadProps) {
  const [selectedName, setSelectedName] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] ?? null;
    if (!file) {
      setSelectedName(null);
      setError(null);
      onFileSelected(null);
      return;
    }
    if (!allowedTypes.includes(file.type)) {
      setError('Unsupported file format. Please select a JPG, PNG, WEBP, or PDF file.');
      setSelectedName(null);
      onFileSelected(null);
      return;
    }
    if (file.size > maxBytes) {
      setError(`File exceeds maximum size of ${Math.round(maxBytes / (1024 * 1024))} MB.`);
      setSelectedName(null);
      onFileSelected(null);
      return;
    }
    setError(null);
    setSelectedName(file.name);
    onFileSelected(file);
  };

  return (
    <div className={cn('space-y-1.5', className)}>
      <label
        htmlFor={id}
        className="flex cursor-pointer flex-col items-center justify-center rounded-2xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-surface-subtle)]/50 px-4 py-6 text-center transition-colors hover:border-[var(--brand-primary)] hover:bg-[var(--brand-primary-soft)]/60"
      >
        <FileUp className="h-6 w-6 text-[var(--brand-primary)]" aria-hidden="true" />
        <span className="mt-2 text-xs font-semibold text-[var(--text-primary)]">{label}</span>
        <span className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
          Stored privately; backend validates file signatures before storage.
        </span>
        <input
          id={id}
          type="file"
          accept={allowedTypes.join(',')}
          onChange={handleChange}
          className="sr-only"
        />
      </label>
      {selectedName ? (
        <div className="flex items-center justify-between rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-xs">
          <span className="truncate font-medium text-[var(--text-primary)]">{selectedName}</span>
          <button
            type="button"
            aria-label="Remove selected file"
            onClick={() => {
              setSelectedName(null);
              onFileSelected(null);
            }}
            className="rounded-full p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-surface-subtle)]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : null}
      {error ? (
        <p role="alert" className="text-xs font-medium text-[var(--cg-danger-text)]">
          {error}
        </p>
      ) : null}
    </div>
  );
}
