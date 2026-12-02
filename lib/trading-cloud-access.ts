/**
 * Who may see cloud-only trading data (the private trading calendar) and sync to the
 * cloud workspace. Access belongs to one signed-in user: the workspace access check
 * records which user it was granted to, and a different user (an account switch, a
 * sign-out) has no access until their own check succeeds.
 */
export type CloudAccess = {
  /** Currently signed-in user, or null. */
  userId: string | null | undefined;
  /** User the workspace access check succeeded for, or null. */
  grantedTo: string | null | undefined;
  /** Workspace that check returned, or null. */
  workspaceId: string | null | undefined;
  /** The cloud snapshot for that workspace finished loading. */
  ready: boolean;
};

export function cloudAccessGranted(access: CloudAccess): boolean {
  return Boolean(access.userId && access.ready && access.workspaceId && access.grantedTo === access.userId);
}
