import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC_KEY = 'caregrid:is_public';
export const REQUIRED_PERMISSIONS_KEY = 'caregrid:required_permissions';
export const IDEMPOTENT_KEY = 'caregrid:idempotent';

export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);
export const RequirePermissions = (...permissions: string[]) =>
  SetMetadata(REQUIRED_PERMISSIONS_KEY, permissions);
export const Idempotent = () => SetMetadata(IDEMPOTENT_KEY, true);
