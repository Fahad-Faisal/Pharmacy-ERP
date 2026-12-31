'use client';

import * as React from 'react';
import { Button } from './button';
import { Dialog } from './dialog';
import { FormField } from './form-field';
import { Input } from './input';

export interface ConfirmationDialogProps {
  open: boolean;
  onClose: () => void;
  onConfirm: (reason?: string) => void | Promise<void>;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  requireReason?: boolean;
  reasonLabel?: string;
  isLoading?: boolean;
  isSubmitting?: boolean;
}

export function ConfirmationDialog({
  open,
  onClose,
  onConfirm,
  title,
  description,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  destructive = false,
  requireReason = false,
  reasonLabel = 'Reason for this action',
  isLoading = false,
  isSubmitting = false,
}: ConfirmationDialogProps) {
  const busy = isLoading || isSubmitting;
  const [reason, setReason] = React.useState('');

  const handleClose = () => {
    setReason('');
    onClose();
  };

  const handleConfirm = async () => {
    const captured = requireReason ? reason.trim() : undefined;
    setReason('');
    await onConfirm(captured);
  };

  const canConfirm = !requireReason || reason.trim().length >= 3;

  return (
    <Dialog
      open={open}
      onClose={handleClose}
      title={title}
      description={description}
      footer={
        <>
          <Button variant="outline" onClick={handleClose} disabled={busy}>
            {cancelLabel}
          </Button>
          <Button
            variant={destructive ? 'destructive' : 'primary'}
            isLoading={busy}
            disabled={!canConfirm}
            onClick={() => void handleConfirm()}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      {requireReason ? (
        <FormField
          id="confirm-action-reason"
          label={reasonLabel}
          required
          hint="Recorded in the immutable CareGrid audit log."
        >
          <Input
            id="confirm-action-reason"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Enter clear operational justification..."
          />
        </FormField>
      ) : null}
    </Dialog>
  );
}
