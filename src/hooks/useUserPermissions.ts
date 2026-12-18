import { useState, useEffect, useCallback } from 'react';
import { SystemUser } from '../types';
import { hasUserFunctionPermission } from '../lib/permissionsCatalog';

export const USER_PERMISSIONS_UPDATED_EVENT = 'erp-user-updated';

export function readStoredCurrentUser(): SystemUser | null {
  try {
    const raw = localStorage.getItem('erp_current_user');
    if (!raw) return null;
    return JSON.parse(raw) as SystemUser;
  } catch {
    return null;
  }
}

export function notifyUserPermissionsChanged(): void {
  try {
    window.dispatchEvent(new Event(USER_PERMISSIONS_UPDATED_EVENT));
  } catch {}
}

export function canUserPerform(fnId: string, explicitUser?: SystemUser | null): boolean {
  const target = explicitUser !== undefined ? explicitUser : readStoredCurrentUser();
  return hasUserFunctionPermission(target, fnId);
}

export function useUserPermissions() {
  const [currentUser, setCurrentUser] = useState<SystemUser | null>(() => readStoredCurrentUser());

  useEffect(() => {
    const sync = () => setCurrentUser(readStoredCurrentUser());
    window.addEventListener(USER_PERMISSIONS_UPDATED_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(USER_PERMISSIONS_UPDATED_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  const can = useCallback(
    (fnId: string): boolean => hasUserFunctionPermission(currentUser, fnId),
    [currentUser]
  );

  const canAny = useCallback(
    (...fnIds: string[]): boolean => fnIds.some((id) => hasUserFunctionPermission(currentUser, id)),
    [currentUser]
  );

  const isAdmin = Boolean(
    currentUser &&
      (String(currentUser.role || '').toUpperCase() === 'ADMINISTRADOR' ||
        String(currentUser.serverRole || '').toUpperCase() === 'ADMINISTRADOR')
  );

  return { currentUser, can, canAny, isAdmin };
}
