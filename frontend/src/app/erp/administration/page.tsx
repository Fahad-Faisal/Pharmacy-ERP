'use client';

import * as React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, Eye, Pencil, Shield, Trash2, UserX } from 'lucide-react';
import { RouteGuard } from '@/components/shared/route-guard';
import { DataTable, type DataTableColumn } from '@/components/data-display/data-table';
import { EntitySelect } from '@/components/forms/entity-select';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { SearchInput } from '@/components/ui/search-input';
import { Select } from '@/components/ui/select';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Tabs } from '@/components/ui/tabs';
import { Dialog } from '@/components/ui/dialog';
import { ConfirmationDialog } from '@/components/ui/confirmation-dialog';
import { apiRequest } from '@/lib/api/client';
import type { PaginationMeta } from '@/lib/api/errors';
import { usePaginated } from '@/lib/hooks/use-paginated';
import { downloadCsv } from '@/lib/utilities/csv-export';
import type {
  AuditLogRecord,
  OrganizationRecord,
  LocationRecord,
  RoleRecord,
  SystemSettingRecord,
  UserSummaryRecord,
} from '@/lib/api/contracts/types';
import { CAPABILITIES } from '@/lib/permissions/capabilities';
import { queryKeys, SENSITIVE_QUERY_OPTIONS } from '@/lib/query/query-client';
import { formatDateTime } from '@/lib/formatting/date';
import { useAuth } from '@/providers/auth-provider';
import { useToast } from '@/components/ui/toast';

interface OutboxRow {
  id: string;
  eventType: string;
  aggregateType: string;
  status: string;
  attempts: number;
  lastError?: string | null;
  createdAt?: string;
}

interface SecurityEventRow {
  id: string;
  eventType: string;
  userId?: string | null;
  ipAddress?: string | null;
  correlationId?: string | null;
  createdAt?: string;
}

interface UserDetailWithRoles extends UserSummaryRecord {
  roleAssignments: Array<{
    assignmentId: string;
    roleCode: string;
    roleName: string;
    scopeType: string;
    organizationName?: string | null;
    locationName?: string | null;
  }>;
}

interface LicenseRow {
  id: string;
  organizationName?: string;
  locationName?: string | null;
  licenseType: string;
  licenseNumber: string;
  expiryDate: string;
  status: string;
}

interface RecallRow {
  id: string;
  recallNumber: string;
  productBrandName?: string;
  productSku?: string;
  severity: string;
  reason: string;
  status: string;
  initiatedAt?: string;
}

interface ApprovalPolicyRow {
  id: string;
  policyCode: string;
  module: string;
  actionType: string;
  thresholdAmount?: string | null;
  requiredRoleCode: string;
  dualApprovalRequired: boolean;
  isActive: boolean;
}

function ErpAdministrationContent() {
  const { activeScope, hasPermission } = useAuth();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [tab, setTab] = React.useState('users');
  const userPaging = usePaginated({ initialLimit: 25 });
  const auditPaging = usePaginated({ initialLimit: 30 });
  const [auditActionFilter, setAuditActionFilter] = React.useState('');
  const [auditResTypeFilter, setAuditResTypeFilter] = React.useState('');
  const [auditResIdFilter, setAuditResIdFilter] = React.useState('');
  const [diffAuditRow, setDiffAuditRow] = React.useState<
    (AuditLogRecord & { beforeState?: Record<string, unknown> | null; afterState?: Record<string, unknown> | null }) | null
  >(null);
  const scopeKey = { orgId: activeScope.organizationId, locId: activeScope.locationId };

  // Provision staff/partner/rider user
  const [newEmail, setNewEmail] = React.useState('');
  const [newFullName, setNewFullName] = React.useState('');
  const [newExtAuthId, setNewExtAuthId] = React.useState('');
  const [newUserType, setNewUserType] = React.useState('STAFF');

  // Assign scoped role
  const [assignUserId, setAssignUserId] = React.useState('');
  const [assignRoleCode, setAssignRoleCode] = React.useState('PHARMACIST');
  const [assignScopeType, setAssignScopeType] = React.useState('ORGANIZATION');
  const [assignOrgId, setAssignOrgId] = React.useState('');
  const [assignLocId, setAssignLocId] = React.useState('');

  // Inspect user roles & edit user
  const [inspectUserId, setInspectUserId] = React.useState<string | null>(null);
  const [editUser, setEditUser] = React.useState<UserSummaryRecord | null>(null);
  const [editUserName, setEditUserName] = React.useState('');
  const [editUserPhone, setEditUserPhone] = React.useState('');

  // Custom role create/edit
  const [roleDialogOpen, setRoleDialogOpen] = React.useState(false);
  const [editingRole, setEditingRole] = React.useState<RoleRecord | null>(null);
  const [roleCode, setRoleCode] = React.useState('');
  const [roleName, setRoleName] = React.useState('');
  const [roleDesc, setRoleDesc] = React.useState('');
  const [deleteRoleTarget, setDeleteRoleTarget] = React.useState<RoleRecord | null>(null);

  // Register License
  const [licOrgId, setLicOrgId] = React.useState('');
  const [licType, setLicType] = React.useState('DGDA_PHARMACY');
  const [licNumber, setLicNumber] = React.useState('');
  const [licIssued, setLicIssued] = React.useState('');
  const [licExpiry, setLicExpiry] = React.useState('');

  // Initiate Recall
  const [recProdId, setRecProdId] = React.useState('');
  const [recSeverity, setRecSeverity] = React.useState('CLASS_II');
  const [recReason, setRecReason] = React.useState('');
  const [recRef, setRecRef] = React.useState('');

  // Upsert System Setting
  const [setKey, setSetKey] = React.useState('');
  const [setCategory, setSetCategory] = React.useState('GENERAL');
  const [setValueJson, setSetValueJson] = React.useState('{}');

  // Create Approval Policy
  const [polCode, setPolCode] = React.useState('');
  const [polModule, setPolModule] = React.useState('procurement');
  const [polAction, setPolAction] = React.useState('APPROVE_PO');
  const [polRole, setPolRole] = React.useState('FINANCE_MANAGER');
  const [polThreshold, setPolThreshold] = React.useState('50000.00');
  const [polDual, setPolDual] = React.useState(false);

  // Edit License & Setting & Policy
  const [editLicense, setEditLicense] = React.useState<LicenseRow | null>(null);
  const [editLicNumber, setEditLicNumber] = React.useState('');
  const [editLicExpiry, setEditLicExpiry] = React.useState('');
  const [editLicStatus, setEditLicStatus] = React.useState('ACTIVE');
  const [revokeLicTarget, setRevokeLicTarget] = React.useState<LicenseRow | null>(null);

  const [editSetting, setEditSetting] = React.useState<SystemSettingRecord | null>(null);
  const [editSettingVal, setEditSettingVal] = React.useState('');
  const [deleteSettingTarget, setDeleteSettingTarget] = React.useState<SystemSettingRecord | null>(null);

  const [replayEventId, setReplayEventId] = React.useState<string | null>(null);

  const usersQuery = useQuery({
    queryKey: [
      'identity',
      'users',
      scopeKey,
      { search: userPaging.search, page: userPaging.page, limit: userPaging.limit },
    ] as const,
    queryFn: () =>
      apiRequest<{ items?: UserSummaryRecord[] } | UserSummaryRecord[], PaginationMeta | null>(
        '/identity/users',
        {
          query: {
            page: userPaging.page,
            limit: userPaging.limit,
            search: userPaging.search.trim() || undefined,
          },
          scope: activeScope,
        },
      ),
    ...SENSITIVE_QUERY_OPTIONS,
    enabled: tab === 'users' && hasPermission(CAPABILITIES.IDENTITY_USERS_READ),
  });

  const inspectUserQuery = useQuery({
    queryKey: ['identity', 'users', 'detail', inspectUserId] as const,
    queryFn: () =>
      apiRequest<UserDetailWithRoles>(`/identity/users/${inspectUserId}`, { scope: activeScope }),
    ...SENSITIVE_QUERY_OPTIONS,
    enabled: Boolean(inspectUserId),
  });

  const rolesQuery = useQuery({
    queryKey: queryKeys.identity.roles(),
    queryFn: () => apiRequest<RoleRecord[]>('/identity/roles', { scope: activeScope }),
    ...SENSITIVE_QUERY_OPTIONS,
    enabled: tab === 'users' && hasPermission(CAPABILITIES.IDENTITY_ROLES_READ),
  });

  const orgsQuery = useQuery({
    queryKey: queryKeys.organizations.list(scopeKey, { page: 1, limit: 50 }),
    queryFn: () =>
      apiRequest<{ items?: OrganizationRecord[] } | OrganizationRecord[]>('/organizations', {
        query: { page: 1, limit: 50 },
        scope: activeScope,
      }),
    enabled: tab === 'users' && hasPermission(CAPABILITIES.ORGANIZATIONS_READ),
  });

  const locsQuery = useQuery({
    queryKey: queryKeys.organizations.locations(scopeKey, { page: 1, limit: 50 }),
    queryFn: () =>
      apiRequest<{ items?: LocationRecord[] } | LocationRecord[]>('/organizations/locations', {
        query: { page: 1, limit: 50 },
        scope: activeScope,
      }),
    enabled: tab === 'users' && hasPermission(CAPABILITIES.LOCATIONS_READ),
  });

  const auditQuery = useQuery({
    queryKey: [
      'administration',
      'audit-logs',
      scopeKey,
      {
        page: auditPaging.page,
        limit: auditPaging.limit,
        action: auditActionFilter,
        resourceType: auditResTypeFilter,
        resourceId: auditResIdFilter,
      },
    ] as const,
    queryFn: () =>
      apiRequest<{ items?: AuditLogRecord[] } | AuditLogRecord[], PaginationMeta | null>(
        '/audit/logs',
        {
          query: {
            page: auditPaging.page,
            limit: auditPaging.limit,
            action: auditActionFilter.trim() || undefined,
            resourceType: auditResTypeFilter.trim() || undefined,
            resourceId: auditResIdFilter.trim() || undefined,
          },
          scope: activeScope,
        },
      ),
    ...SENSITIVE_QUERY_OPTIONS,
    enabled: tab === 'audit' && hasPermission(CAPABILITIES.AUDIT_READ),
  });

  const securityEventsQuery = useQuery({
    queryKey: ['identity', 'security-events', scopeKey] as const,
    queryFn: () => apiRequest<SecurityEventRow[]>('/identity/security-events', { scope: activeScope }),
    ...SENSITIVE_QUERY_OPTIONS,
    enabled: tab === 'security' && hasPermission(CAPABILITIES.AUDIT_READ),
  });

  const licensesQuery = useQuery({
    queryKey: ['administration', 'licenses', 'all', scopeKey] as const,
    queryFn: () =>
      apiRequest<LicenseRow[]>('/administration/compliance/licenses', { scope: activeScope }),
    ...SENSITIVE_QUERY_OPTIONS,
    enabled: tab === 'compliance' && hasPermission(CAPABILITIES.COMPLIANCE_READ),
  });

  const recallsQuery = useQuery({
    queryKey: ['administration', 'recalls', scopeKey] as const,
    queryFn: () =>
      apiRequest<RecallRow[]>('/administration/compliance/recalls', { scope: activeScope }),
    ...SENSITIVE_QUERY_OPTIONS,
    enabled: tab === 'recalls' && hasPermission(CAPABILITIES.COMPLIANCE_READ),
  });

  const policiesQuery = useQuery({
    queryKey: ['administration', 'approval-policies', scopeKey] as const,
    queryFn: () =>
      apiRequest<ApprovalPolicyRow[]>('/administration/approval-policies', { scope: activeScope }),
    ...SENSITIVE_QUERY_OPTIONS,
    enabled: tab === 'policies' && hasPermission(CAPABILITIES.ADMIN_SETTINGS_READ),
  });

  const settingsQuery = useQuery({
    queryKey: queryKeys.administration.settings(scopeKey),
    queryFn: () =>
      apiRequest<SystemSettingRecord[]>('/administration/settings', { scope: activeScope }),
    ...SENSITIVE_QUERY_OPTIONS,
    enabled: tab === 'settings' && hasPermission(CAPABILITIES.ADMIN_SETTINGS_READ),
  });

  const outboxQuery = useQuery({
    queryKey: ['administration', 'outbox', scopeKey] as const,
    queryFn: () =>
      apiRequest<OutboxRow[]>('/administration/outbox/deliveries', { scope: activeScope }),
    ...SENSITIVE_QUERY_OPTIONS,
    enabled: tab === 'outbox' && hasPermission(CAPABILITIES.AUDIT_READ),
  });

  const createUserMutation = useMutation({
    mutationFn: () =>
      apiRequest<UserSummaryRecord>('/identity/users', {
        method: 'POST',
        body: {
          email: newEmail.trim(),
          fullName: newFullName.trim(),
          userType: newUserType,
          externalAuthId: newExtAuthId.trim() || undefined,
        },
        scope: activeScope,
      }),
    onSuccess: (res) => {
      setNewEmail('');
      setNewFullName('');
      setNewExtAuthId('');
      if (res.data?.id) setAssignUserId(res.data.id);
      void queryClient.invalidateQueries({ queryKey: ['identity', 'users'] });
      toast({ variant: 'success', title: 'User provisioned', description: 'Now assign a scoped role below.' });
    },
    onError: (e) => toast({ variant: 'error', title: 'User creation failed', description: e instanceof Error ? e.message : '' }),
  });

  const updateUserMutation = useMutation({
    mutationFn: () => {
      if (!editUser) throw new Error('No user selected');
      return apiRequest(`/identity/users/${editUser.id}`, {
        method: 'PATCH',
        body: {
          fullName: editUserName.trim() || undefined,
          phone: editUserPhone.trim() || undefined,
        },
        scope: activeScope,
      });
    },
    onSuccess: () => {
      setEditUser(null);
      void queryClient.invalidateQueries({ queryKey: ['identity', 'users'] });
      toast({ variant: 'success', title: 'User updated' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Update failed', description: e instanceof Error ? e.message : '' }),
  });

  const assignRoleMutation = useMutation({
    mutationFn: () =>
      apiRequest(`/identity/users/${assignUserId.trim()}/roles`, {
        method: 'POST',
        body: {
          roleCode: assignRoleCode,
          scopeType: assignScopeType,
          organizationId:
            assignScopeType === 'ORGANIZATION' || assignScopeType === 'PARTNER'
              ? assignOrgId.trim() || undefined
              : undefined,
          locationId: assignScopeType === 'LOCATION' ? assignLocId.trim() || undefined : undefined,
        },
        scope: activeScope,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['identity', 'users'] });
      toast({ variant: 'success', title: `Assigned ${assignRoleCode} (${assignScopeType})` });
    },
    onError: (e) => toast({ variant: 'error', title: 'Role assignment failed', description: e instanceof Error ? e.message : '' }),
  });

  const revokeRoleMutation = useMutation({
    mutationFn: ({ userId, assignmentId }: { userId: string; assignmentId: string }) =>
      apiRequest(`/identity/users/${userId}/roles/${assignmentId}`, {
        method: 'DELETE',
        scope: activeScope,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['identity', 'users'] });
      toast({ variant: 'success', title: 'Role assignment revoked' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Revoke failed', description: e instanceof Error ? e.message : '' }),
  });

  const toggleStatusMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: 'ACTIVE' | 'SUSPENDED' | 'DEACTIVATED' }) =>
      apiRequest(`/identity/users/${id}/status`, {
        method: 'PATCH',
        body: { status },
        scope: activeScope,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['identity', 'users'] });
      toast({ variant: 'success', title: 'User status updated' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Status update failed', description: e instanceof Error ? e.message : '' }),
  });

  const saveRoleMutation = useMutation({
    mutationFn: () => {
      if (editingRole) {
        return apiRequest(`/identity/roles/${editingRole.id}`, {
          method: 'PATCH',
          body: { name: roleName.trim() || undefined, description: roleDesc.trim() || undefined },
          scope: activeScope,
        });
      }
      return apiRequest('/identity/roles', {
        method: 'POST',
        body: { code: roleCode.trim().toUpperCase(), name: roleName.trim(), description: roleDesc.trim() || undefined },
        scope: activeScope,
      });
    },
    onSuccess: () => {
      setRoleDialogOpen(false);
      setEditingRole(null);
      setRoleCode('');
      setRoleName('');
      setRoleDesc('');
      void queryClient.invalidateQueries({ queryKey: queryKeys.identity.roles() });
      toast({ variant: 'success', title: editingRole ? 'Role updated' : 'Custom role created' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Role save failed', description: e instanceof Error ? e.message : '' }),
  });

  const deleteRoleMutation = useMutation({
    mutationFn: (id: string) => apiRequest(`/identity/roles/${id}`, { method: 'DELETE', scope: activeScope }),
    onSuccess: () => {
      setDeleteRoleTarget(null);
      void queryClient.invalidateQueries({ queryKey: queryKeys.identity.roles() });
      toast({ variant: 'success', title: 'Custom role deleted' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Delete failed', description: e instanceof Error ? e.message : '' }),
  });

  const registerLicenseMutation = useMutation({
    mutationFn: () =>
      apiRequest('/administration/compliance/licenses', {
        method: 'POST',
        body: {
          organizationId: licOrgId,
          licenseType: licType,
          licenseNumber: licNumber.trim(),
          issuedDate: licIssued,
          expiryDate: licExpiry,
        },
        scope: activeScope,
      }),
    onSuccess: () => {
      setLicNumber('');
      void queryClient.invalidateQueries({ queryKey: ['administration'] });
      toast({ variant: 'success', title: 'Compliance license registered' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Registration failed', description: e instanceof Error ? e.message : '' }),
  });

  const updateLicenseMutation = useMutation({
    mutationFn: () => {
      if (!editLicense) throw new Error('No license selected');
      return apiRequest(`/administration/compliance/licenses/${editLicense.id}`, {
        method: 'PATCH',
        body: {
          licenseNumber: editLicNumber.trim() || undefined,
          expiryDate: editLicExpiry || undefined,
          status: editLicStatus,
        },
        scope: activeScope,
      });
    },
    onSuccess: () => {
      setEditLicense(null);
      void queryClient.invalidateQueries({ queryKey: ['administration'] });
      toast({ variant: 'success', title: 'Compliance license updated' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Update failed', description: e instanceof Error ? e.message : '' }),
  });

  const revokeLicenseMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/administration/compliance/licenses/${id}`, { method: 'DELETE', scope: activeScope }),
    onSuccess: () => {
      setRevokeLicTarget(null);
      void queryClient.invalidateQueries({ queryKey: ['administration'] });
      toast({ variant: 'success', title: 'Compliance license revoked' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Revoke failed', description: e instanceof Error ? e.message : '' }),
  });

  const initiateRecallMutation = useMutation({
    mutationFn: () =>
      apiRequest('/administration/compliance/recalls', {
        method: 'POST',
        body: {
          productId: recProdId,
          severity: recSeverity,
          reason: recReason.trim(),
          regulatoryReference: recRef.trim() || undefined,
        },
        scope: activeScope,
      }),
    onSuccess: () => {
      setRecReason('');
      setRecRef('');
      void queryClient.invalidateQueries({ queryKey: ['administration', 'recalls'] });
      toast({ variant: 'success', title: 'Product recall initiated' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Recall failed', description: e instanceof Error ? e.message : '' }),
  });

  const resolveRecallMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: 'CONTAINED' | 'CLOSED' }) =>
      apiRequest(`/administration/compliance/recalls/${id}/resolve`, {
        method: 'POST',
        body: { status },
        scope: activeScope,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['administration', 'recalls'] });
      toast({ variant: 'success', title: 'Recall status updated' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Update failed', description: e instanceof Error ? e.message : '' }),
  });

  const createPolicyMutation = useMutation({
    mutationFn: () =>
      apiRequest('/administration/approval-policies', {
        method: 'POST',
        body: {
          policyCode: polCode.trim(),
          module: polModule.trim(),
          actionType: polAction.trim(),
          requiredRoleCode: polRole.trim(),
          thresholdAmount: polThreshold.trim() || undefined,
          dualApprovalRequired: polDual,
        },
        scope: activeScope,
      }),
    onSuccess: () => {
      setPolCode('');
      void queryClient.invalidateQueries({ queryKey: ['administration', 'approval-policies'] });
      toast({ variant: 'success', title: 'Approval policy created' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Create failed', description: e instanceof Error ? e.message : '' }),
  });

  const deactivatePolicyMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/administration/approval-policies/${id}`, { method: 'DELETE', scope: activeScope }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['administration', 'approval-policies'] });
      toast({ variant: 'success', title: 'Approval policy deactivated' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Failed', description: e instanceof Error ? e.message : '' }),
  });

  const upsertSettingMutation = useMutation({
    mutationFn: () => {
      const parsed = JSON.parse(setValueJson) as Record<string, unknown>;
      return apiRequest('/administration/settings', {
        method: 'POST',
        body: { key: setKey.trim(), category: setCategory.trim() || 'GENERAL', value: parsed },
        scope: activeScope,
      });
    },
    onSuccess: () => {
      setSetKey('');
      setSetValueJson('{}');
      void queryClient.invalidateQueries({ queryKey: ['administration'] });
      toast({ variant: 'success', title: 'System setting saved' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Save failed', description: e instanceof Error ? e.message : 'Check JSON format.' }),
  });

  const updateSettingMutation = useMutation({
    mutationFn: () => {
      if (!editSetting) throw new Error('No setting selected');
      const parsed = JSON.parse(editSettingVal) as Record<string, unknown>;
      return apiRequest(`/administration/settings/${encodeURIComponent(editSetting.key)}`, {
        method: 'PATCH',
        body: { value: parsed },
        scope: activeScope,
      });
    },
    onSuccess: () => {
      setEditSetting(null);
      void queryClient.invalidateQueries({ queryKey: ['administration'] });
      toast({ variant: 'success', title: 'System setting updated' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Update failed', description: e instanceof Error ? e.message : 'Check JSON format.' }),
  });

  const deleteSettingMutation = useMutation({
    mutationFn: (key: string) =>
      apiRequest(`/administration/settings/${encodeURIComponent(key)}`, { method: 'DELETE', scope: activeScope }),
    onSuccess: () => {
      setDeleteSettingTarget(null);
      void queryClient.invalidateQueries({ queryKey: ['administration'] });
      toast({ variant: 'success', title: 'System setting deleted' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Delete failed', description: e instanceof Error ? e.message : '' }),
  });

  const replayOutboxMutation = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) =>
      apiRequest(`/administration/outbox/deliveries/${id}/replay`, {
        method: 'POST',
        body: { reason },
        scope: activeScope,
      }),
    onSuccess: () => {
      setReplayEventId(null);
      void queryClient.invalidateQueries({ queryKey: ['administration', 'outbox'] });
      toast({ variant: 'success', title: 'Outbox event re-queued for delivery' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Replay failed', description: e instanceof Error ? e.message : '' }),
  });

  const users: UserSummaryRecord[] = Array.isArray(usersQuery.data?.data)
    ? usersQuery.data.data
    : (usersQuery.data?.data?.items ?? []);
  const roles = Array.isArray(rolesQuery.data?.data) ? rolesQuery.data.data : [];
  const orgs: OrganizationRecord[] = Array.isArray(orgsQuery.data?.data)
    ? orgsQuery.data.data
    : (orgsQuery.data?.data?.items ?? []);
  const locs: LocationRecord[] = Array.isArray(locsQuery.data?.data)
    ? locsQuery.data.data
    : (locsQuery.data?.data?.items ?? []);
  const auditLogs: AuditLogRecord[] = Array.isArray(auditQuery.data?.data)
    ? auditQuery.data.data
    : (auditQuery.data?.data?.items ?? []);
  const securityEvents = Array.isArray(securityEventsQuery.data?.data) ? securityEventsQuery.data.data : [];
  const licenses = Array.isArray(licensesQuery.data?.data) ? licensesQuery.data.data : [];
  const recalls = Array.isArray(recallsQuery.data?.data) ? recallsQuery.data.data : [];
  const policies = Array.isArray(policiesQuery.data?.data) ? policiesQuery.data.data : [];
  const settings = Array.isArray(settingsQuery.data?.data) ? settingsQuery.data.data : [];
  const outboxEvents = Array.isArray(outboxQuery.data?.data) ? outboxQuery.data.data : [];

  const canManageUsers = hasPermission(CAPABILITIES.IDENTITY_USERS_MANAGE);
  const canAssignRoles = hasPermission(CAPABILITIES.IDENTITY_ROLES_ASSIGN);
  const canManageRoles = hasPermission(CAPABILITIES.IDENTITY_ROLES_MANAGE);
  const canManageCompliance = hasPermission(CAPABILITIES.COMPLIANCE_MANAGE);
  const canInitiateRecall = hasPermission(CAPABILITIES.COMPLIANCE_RECALL);
  const canManageSettings = hasPermission(CAPABILITIES.ADMIN_SETTINGS_MANAGE);
  const hasUserForms = canManageUsers || canAssignRoles;

  const userCols: DataTableColumn<UserSummaryRecord>[] = [
    { id: 'name', header: 'Full Name', accessor: (r) => <span className="font-semibold text-[var(--text-primary)]">{r.fullName}</span> },
    { id: 'email', header: 'Email', accessor: (r) => r.email },
    { id: 'type', header: 'User Type', accessor: (r) => <Badge variant="neutral">{r.userType}</Badge> },
    { id: 'status', header: 'Status', accessor: (r) => <Badge variant={r.status === 'ACTIVE' ? 'positive' : 'negative'}>{r.status}</Badge> },
    {
      id: 'act',
      header: 'Actions',
      accessor: (r) => (
        <div className="flex flex-wrap gap-1">
          <Button variant="outline" size="sm" onClick={() => setInspectUserId(r.id)}>
            <Shield className="h-3 w-3" /> Roles
          </Button>
          {canManageUsers ? (
            <>
              <Button variant="ghost" size="sm" aria-label={`Edit ${r.fullName}`} onClick={() => { setEditUser(r); setEditUserName(r.fullName); setEditUserPhone((r as UserSummaryRecord & { phone?: string | null }).phone || ''); }}>
                <Pencil className="h-3.5 w-3.5" />
              </Button>
              <Button variant="ghost" size="sm" onClick={() => toggleStatusMutation.mutate({ id: r.id, status: r.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE' })}>
                {r.status === 'ACTIVE' ? 'Suspend' : 'Activate'}
              </Button>
              {r.status !== 'DEACTIVATED' ? (
                <Button variant="ghost" size="sm" aria-label={`Deactivate ${r.fullName}`} onClick={() => toggleStatusMutation.mutate({ id: r.id, status: 'DEACTIVATED' })}>
                  <UserX className="h-3.5 w-3.5 text-rose-600 dark:text-rose-400" />
                </Button>
              ) : null}
            </>
          ) : null}
        </div>
      ),
    },
  ];

  const auditCols: DataTableColumn<AuditLogRecord>[] = [
    { id: 'time', header: 'Timestamp', accessor: (r) => <span className="tabular-nums">{formatDateTime(r.createdAt)}</span> },
    { id: 'action', header: 'Action', accessor: (r) => <span className="font-mono text-xs">{r.action}</span> },
    { id: 'res', header: 'Resource', accessor: (r) => <span className="font-mono text-xs">{r.resourceType} {r.resourceId ? `(${r.resourceId.slice(0, 8)})` : ''}</span> },
    { id: 'corr', header: 'Correlation ID', accessor: (r) => <span className="font-mono text-[11px]">{r.correlationId?.slice(0, 8) || '—'}</span> },
    {
      id: 'diff',
      header: 'Diff',
      accessor: (r) => (
        <Button
          variant="ghost"
          size="sm"
          onClick={() =>
            setDiffAuditRow(
              r as AuditLogRecord & {
                beforeState?: Record<string, unknown> | null;
                afterState?: Record<string, unknown> | null;
              },
            )
          }
        >
          <Eye className="h-3.5 w-3.5" /> Inspect
        </Button>
      ),
    },
  ];

  const secCols: DataTableColumn<SecurityEventRow>[] = [
    { id: 'time', header: 'Timestamp', accessor: (r) => <span className="tabular-nums">{formatDateTime(r.createdAt)}</span> },
    { id: 'evt', header: 'Event Type', accessor: (r) => <Badge variant="warning">{r.eventType}</Badge> },
    { id: 'ip', header: 'IP Address', accessor: (r) => <span className="font-mono text-xs">{r.ipAddress || '—'}</span> },
    { id: 'corr', header: 'Correlation ID', accessor: (r) => <span className="font-mono text-[11px]">{r.correlationId?.slice(0, 8) || '—'}</span> },
  ];

  const licCols: DataTableColumn<LicenseRow>[] = [
    { id: 'type', header: 'Type', accessor: (r) => <Badge variant="brand">{r.licenseType}</Badge> },
    { id: 'num', header: 'License #', accessor: (r) => <span className="font-mono text-xs">{r.licenseNumber}</span> },
    { id: 'org', header: 'Organization', accessor: (r) => r.organizationName || '—' },
    { id: 'exp', header: 'Expiry', accessor: (r) => <span className="tabular-nums">{r.expiryDate?.slice(0, 10)}</span> },
    { id: 'status', header: 'Status', accessor: (r) => <Badge variant={r.status === 'ACTIVE' ? 'positive' : 'negative'}>{r.status}</Badge> },
    ...(canManageCompliance
      ? [
          {
            id: 'act',
            header: 'Actions',
            accessor: (r: LicenseRow) => (
              <div className="flex items-center gap-1">
                <Button variant="ghost" size="sm" onClick={() => { setEditLicense(r); setEditLicNumber(r.licenseNumber); setEditLicExpiry(r.expiryDate?.slice(0, 10) || ''); setEditLicStatus(r.status); }}>
                  <Pencil className="h-3.5 w-3.5" />
                </Button>
                {r.status !== 'REVOKED' ? (
                  <Button variant="ghost" size="sm" onClick={() => setRevokeLicTarget(r)}>
                    <Trash2 className="h-3.5 w-3.5 text-rose-600 dark:text-rose-400" />
                  </Button>
                ) : null}
              </div>
            ),
          },
        ]
      : []),
  ];

  const recallCols: DataTableColumn<RecallRow>[] = [
    { id: 'num', header: 'Recall #', accessor: (r) => <span className="font-mono text-xs">{r.recallNumber}</span> },
    { id: 'prod', header: 'Product', accessor: (r) => <span className="font-semibold text-[var(--text-primary)]">{r.productBrandName || r.productSku || '—'}</span> },
    { id: 'sev', header: 'Severity', accessor: (r) => <Badge variant={r.severity === 'CLASS_I' ? 'negative' : 'warning'}>{r.severity}</Badge> },
    { id: 'status', header: 'Status', accessor: (r) => <Badge variant={r.status === 'CLOSED' ? 'positive' : 'warning'}>{r.status}</Badge> },
    { id: 'reason', header: 'Reason', accessor: (r) => r.reason },
    ...(canInitiateRecall
      ? [
          {
            id: 'act',
            header: 'Resolve',
            accessor: (r: RecallRow) =>
              r.status !== 'CLOSED' ? (
                <div className="flex gap-1">
                  {r.status === 'ACTIVE' ? (
                    <Button variant="outline" size="sm" onClick={() => resolveRecallMutation.mutate({ id: r.id, status: 'CONTAINED' })}>Contain</Button>
                  ) : null}
                  <Button variant="primary" size="sm" onClick={() => resolveRecallMutation.mutate({ id: r.id, status: 'CLOSED' })}>Close</Button>
                </div>
              ) : (
                <span className="text-xs text-[var(--text-secondary)]">Closed</span>
              ),
          },
        ]
      : []),
  ];

  const policyCols: DataTableColumn<ApprovalPolicyRow>[] = [
    { id: 'code', header: 'Policy Code', accessor: (r) => <span className="font-mono text-xs font-semibold">{r.policyCode}</span> },
    { id: 'mod', header: 'Module / Action', accessor: (r) => `${r.module} • ${r.actionType}` },
    { id: 'role', header: 'Required Role', accessor: (r) => <Badge variant="brand">{r.requiredRoleCode}</Badge> },
    { id: 'thr', header: 'Threshold (BDT)', align: 'right', accessor: (r) => <span className="tabular-nums font-mono">{r.thresholdAmount || 'Any'}</span> },
    { id: 'dual', header: 'Dual Approval', accessor: (r) => (r.dualApprovalRequired ? <Badge variant="warning">Dual</Badge> : 'Single') },
    { id: 'status', header: 'Status', accessor: (r) => <Badge variant={r.isActive ? 'positive' : 'negative'}>{r.isActive ? 'ACTIVE' : 'INACTIVE'}</Badge> },
    ...(canManageSettings
      ? [
          {
            id: 'act',
            header: 'Actions',
            accessor: (r: ApprovalPolicyRow) =>
              r.isActive ? (
                <Button variant="ghost" size="sm" onClick={() => deactivatePolicyMutation.mutate(r.id)}>
                  <Trash2 className="h-3.5 w-3.5 text-rose-600 dark:text-rose-400" />
                </Button>
              ) : null,
          },
        ]
      : []),
  ];

  const settingCols: DataTableColumn<SystemSettingRecord>[] = [
    { id: 'key', header: 'Key', accessor: (r) => <span className="font-mono text-xs font-semibold">{r.key}</span> },
    { id: 'cat', header: 'Category', accessor: (r) => <Badge variant="neutral">{r.category || 'GENERAL'}</Badge> },
    { id: 'val', header: 'Value', accessor: (r) => <span className="font-mono text-xs">{JSON.stringify(r.value)}</span> },
    ...(canManageSettings
      ? [
          {
            id: 'act',
            header: 'Actions',
            accessor: (r: SystemSettingRecord) => (
              <div className="flex items-center gap-1">
                <Button variant="ghost" size="sm" onClick={() => { setEditSetting(r); setEditSettingVal(JSON.stringify(r.value, null, 2)); }}>
                  <Pencil className="h-3.5 w-3.5" />
                </Button>
                <Button variant="ghost" size="sm" onClick={() => setDeleteSettingTarget(r)}>
                  <Trash2 className="h-3.5 w-3.5 text-rose-600 dark:text-rose-400" />
                </Button>
              </div>
            ),
          },
        ]
      : []),
  ];

  const outboxCols: DataTableColumn<OutboxRow>[] = [
    { id: 'evt', header: 'Event Type', accessor: (r) => <span className="font-mono text-xs">{r.eventType}</span> },
    { id: 'agg', header: 'Aggregate', accessor: (r) => r.aggregateType },
    { id: 'status', header: 'Status', accessor: (r) => <Badge variant={r.status === 'PROCESSED' ? 'positive' : r.status === 'FAILED' ? 'negative' : 'warning'}>{r.status}</Badge> },
    { id: 'att', header: 'Attempts', align: 'right', accessor: (r) => <span className="tabular-nums font-mono">{String(r.attempts)}</span> },
    { id: 'err', header: 'Last Error', accessor: (r) => r.lastError || '—' },
    {
      id: 'act',
      header: 'Replay',
      accessor: (r) =>
        hasPermission(CAPABILITIES.OUTBOX_REPLAY) && r.status !== 'PROCESSED' ? (
          <Button variant="outline" size="sm" onClick={() => setReplayEventId(r.id)}>Replay</Button>
        ) : (
          <span className="text-xs text-[var(--text-secondary)]">—</span>
        ),
    },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-[var(--text-primary)]">
            Administration, RBAC, Compliance, Recalls &amp; Governance
          </h1>
          <p className="text-xs text-[var(--text-secondary)]">
            Manage users, scoped roles, DGDA compliance licenses, product recalls, approval policies, settings, audit logs, and outbox replay.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Badge variant="brand" className="tabular-nums">
            {users.length} Users • {roles.length} Roles
          </Badge>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              if (tab === 'audit') {
                downloadCsv(
                  'caregrid-audit-logs.csv',
                  ['Timestamp', 'Action', 'Resource Type', 'Resource ID', 'Correlation ID'],
                  auditLogs.map((a) => [a.createdAt ?? '', a.action, a.resourceType, a.resourceId ?? '', a.correlationId ?? '']),
                );
              } else if (tab === 'compliance') {
                downloadCsv(
                  'caregrid-compliance-licenses.csv',
                  ['Type', 'License Number', 'Organization', 'Expiry Date', 'Status'],
                  licenses.map((l) => [l.licenseType, l.licenseNumber, l.organizationName ?? '', l.expiryDate, l.status]),
                );
              } else {
                downloadCsv(
                  'caregrid-users.csv',
                  ['Full Name', 'Email', 'User Type', 'Status'],
                  users.map((u) => [u.fullName, u.email, u.userType, u.status]),
                );
              }
            }}
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            Export CSV
          </Button>
        </div>
      </div>

      <Tabs
        activeTab={tab}
        onChange={setTab}
        items={[
          { id: 'users', label: 'Users & Roles', badge: users.length },
          { id: 'compliance', label: 'Licenses' },
          { id: 'recalls', label: 'Product Recalls' },
          { id: 'policies', label: 'Approval Policies' },
          { id: 'settings', label: 'Settings' },
          { id: 'audit', label: 'Audit Logs' },
          { id: 'security', label: 'Security Events' },
          { id: 'outbox', label: 'Outbox' },
        ]}
      />

      {tab === 'users' ? (
        <div className={hasUserForms ? 'grid grid-cols-1 gap-5 lg:grid-cols-3' : 'space-y-5'}>
          <div className={hasUserForms ? 'space-y-5 lg:col-span-2' : 'space-y-5'}>
            <SearchInput value={userPaging.search} onChange={(e) => userPaging.setSearch(e.target.value)} onClear={() => userPaging.setSearch('')} placeholder="Search users by name, email, or phone..." />
            <DataTable
              columns={userCols}
              rows={users}
              getRowId={(r) => r.id}
              isLoading={usersQuery.isLoading}
              page={userPaging.page}
              totalPages={usersQuery.data?.meta?.totalPages ?? 1}
              onPageChange={userPaging.setPage}
              emptyTitle="No users returned"
            />

            <Card>
              <CardHeader>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <CardTitle>RBAC Roles ({roles.length})</CardTitle>
                    <CardDescription>System and custom CareGrid roles stored in PostgreSQL.</CardDescription>
                  </div>
                  {canManageRoles ? (
                    <Button variant="outline" size="sm" onClick={() => { setEditingRole(null); setRoleCode(''); setRoleName(''); setRoleDesc(''); setRoleDialogOpen(true); }}>
                      Create Custom Role
                    </Button>
                  ) : null}
                </div>
              </CardHeader>
              <CardContent className="space-y-2">
                {roles.map((role) => {
                  const isSys = (role as RoleRecord & { isSystemRole?: boolean }).isSystemRole;
                  return (
                    <div key={role.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs">
                      <div>
                        <span className="font-mono font-semibold text-[var(--text-primary)]">{role.code}</span>
                        <span className="ml-2 text-[var(--text-secondary)]">{role.name}</span>
                        {isSys ? <Badge variant="neutral" className="ml-2">System</Badge> : <Badge variant="brand" className="ml-2">Custom</Badge>}
                      </div>
                      {canManageRoles && !isSys ? (
                        <div className="flex items-center gap-1">
                          <Button variant="ghost" size="sm" onClick={() => { setEditingRole(role); setRoleCode(role.code); setRoleName(role.name); setRoleDesc(role.description || ''); setRoleDialogOpen(true); }}>
                            <Pencil className="h-3.5 w-3.5" />
                          </Button>
                          <Button variant="ghost" size="sm" onClick={() => setDeleteRoleTarget(role)}>
                            <Trash2 className="h-3.5 w-3.5 text-rose-600 dark:text-rose-400" />
                          </Button>
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </CardContent>
            </Card>
          </div>

          {hasUserForms ? (
            <div className="space-y-5 lg:sticky lg:top-20 lg:h-fit">
              {canManageUsers ? (
                <Card>
                  <CardHeader><CardTitle>Provision Staff / Partner / Rider</CardTitle></CardHeader>
                  <CardContent className="space-y-3">
                    <FormField id="adm-email" label="Email Address" required><Input id="adm-email" type="email" value={newEmail} onChange={(e) => setNewEmail(e.target.value)} /></FormField>
                    <FormField id="adm-name" label="Full Name" required><Input id="adm-name" value={newFullName} onChange={(e) => setNewFullName(e.target.value)} /></FormField>
                    <FormField id="adm-type" label="User Type" required>
                      <Select id="adm-type" value={newUserType} onChange={(e) => setNewUserType(e.target.value)} options={[
                        { value: 'STAFF', label: 'STAFF' },
                        { value: 'PARTNER_USER', label: 'PARTNER_USER' },
                        { value: 'RIDER', label: 'RIDER' },
                      ]} />
                    </FormField>
                    <FormField id="adm-ext" label="External Auth UID (optional)"><Input id="adm-ext" className="font-mono" value={newExtAuthId} onChange={(e) => setNewExtAuthId(e.target.value)} /></FormField>
                    <Button variant="primary" className="w-full" disabled={!newEmail.trim() || !newFullName.trim()} onClick={() => createUserMutation.mutate()} isLoading={createUserMutation.isPending}>Provision User</Button>
                  </CardContent>
                </Card>
              ) : null}

              {canAssignRoles ? (
                <Card>
                  <CardHeader><CardTitle>Assign Scoped Role</CardTitle></CardHeader>
                  <CardContent className="space-y-3">
                    <FormField id="asgn-user" label="Target User" required>
                      <Select id="asgn-user" value={assignUserId} onChange={(e) => setAssignUserId(e.target.value)} options={[{ value: '', label: 'Select user...' }, ...users.map((u) => ({ value: u.id, label: `${u.fullName} (${u.email})` }))]} />
                    </FormField>
                    <FormField id="asgn-role" label="Role" required>
                      <Select id="asgn-role" value={assignRoleCode} onChange={(e) => setAssignRoleCode(e.target.value)} options={roles.length > 0 ? roles.map((r) => ({ value: r.code, label: `${r.code} — ${r.name}` })) : [{ value: 'PHARMACIST', label: 'PHARMACIST' }]} />
                    </FormField>
                    <FormField id="asgn-scope" label="Scope Type" required>
                      <Select id="asgn-scope" value={assignScopeType} onChange={(e) => setAssignScopeType(e.target.value)} options={[
                        { value: 'ORGANIZATION', label: 'ORGANIZATION' },
                        { value: 'LOCATION', label: 'LOCATION' },
                        { value: 'PARTNER', label: 'PARTNER' },
                        { value: 'SELF', label: 'SELF' },
                        { value: 'GLOBAL', label: 'GLOBAL (Admin only)' },
                      ]} />
                    </FormField>
                    {assignScopeType === 'ORGANIZATION' || assignScopeType === 'PARTNER' ? (
                      <FormField id="asgn-org" label="Organization" required>
                        <Select id="asgn-org" value={assignOrgId} onChange={(e) => setAssignOrgId(e.target.value)} options={[{ value: '', label: 'Select organization...' }, ...orgs.map((o) => ({ value: o.id, label: `${o.code} — ${o.name}` }))]} />
                      </FormField>
                    ) : null}
                    {assignScopeType === 'LOCATION' ? (
                      <FormField id="asgn-loc" label="Location" required>
                        <Select id="asgn-loc" value={assignLocId} onChange={(e) => setAssignLocId(e.target.value)} options={[{ value: '', label: 'Select warehouse/branch...' }, ...locs.map((l) => ({ value: l.id, label: `${l.code} — ${l.name}` }))]} />
                      </FormField>
                    ) : null}
                    <Button variant="primary" className="w-full" disabled={!assignUserId} onClick={() => assignRoleMutation.mutate()} isLoading={assignRoleMutation.isPending}>Assign Role</Button>
                  </CardContent>
                </Card>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}

      {tab === 'compliance' ? (
        <div className={canManageCompliance ? 'grid grid-cols-1 gap-5 lg:grid-cols-3' : 'space-y-4'}>
          <div className={canManageCompliance ? 'lg:col-span-2' : undefined}>
            <DataTable columns={licCols} rows={licenses} getRowId={(r) => r.id} isLoading={licensesQuery.isLoading} emptyTitle="No compliance licenses registered" />
          </div>
          {canManageCompliance ? (
            <Card className="h-fit">
              <CardHeader><CardTitle>Register Compliance License</CardTitle></CardHeader>
              <CardContent className="space-y-3">
                <FormField id="nl-org" label="Organization" required>
                  <EntitySelect endpoint="/organizations" value={licOrgId} onChange={setLicOrgId} placeholder="Select organization…" />
                </FormField>
                <FormField id="nl-type" label="License Type" required>
                  <Select id="nl-type" value={licType} onChange={(e) => setLicType(e.target.value)} options={[
                    { value: 'DGDA_PHARMACY', label: 'DGDA Pharmacy License' },
                    { value: 'DGDA_WAREHOUSE', label: 'DGDA Warehouse License' },
                    { value: 'TRADE_LICENSE', label: 'Trade License' },
                    { value: 'NARCOTICS_PERMIT', label: 'Narcotics Permit' },
                    { value: 'COLD_CHAIN_CERT', label: 'Cold Chain Certificate' },
                  ]} />
                </FormField>
                <FormField id="nl-num" label="License Number" required><Input id="nl-num" className="font-mono" value={licNumber} onChange={(e) => setLicNumber(e.target.value)} /></FormField>
                <div className="grid grid-cols-2 gap-2">
                  <FormField id="nl-iss" label="Issued Date" required><Input id="nl-iss" type="date" value={licIssued} onChange={(e) => setLicIssued(e.target.value)} /></FormField>
                  <FormField id="nl-exp" label="Expiry Date" required><Input id="nl-exp" type="date" value={licExpiry} onChange={(e) => setLicExpiry(e.target.value)} /></FormField>
                </div>
                <Button variant="primary" className="w-full" disabled={!licOrgId || !licNumber.trim() || !licIssued || !licExpiry} onClick={() => registerLicenseMutation.mutate()} isLoading={registerLicenseMutation.isPending}>Register License</Button>
              </CardContent>
            </Card>
          ) : null}
        </div>
      ) : null}

      {tab === 'recalls' ? (
        <div className={canInitiateRecall ? 'grid grid-cols-1 gap-5 lg:grid-cols-3' : 'space-y-4'}>
          <div className={canInitiateRecall ? 'lg:col-span-2' : undefined}>
            <DataTable columns={recallCols} rows={recalls} getRowId={(r) => r.id} isLoading={recallsQuery.isLoading} emptyTitle="No product recalls recorded" />
          </div>
          {canInitiateRecall ? (
            <Card className="h-fit">
              <CardHeader><CardTitle>Initiate Product Recall</CardTitle></CardHeader>
              <CardContent className="space-y-3">
                <FormField id="rc-prod" label="Medicine Product" required>
                  <EntitySelect endpoint="/catalog/products" serverSearch value={recProdId} onChange={setRecProdId} placeholder="Select medicine…" />
                </FormField>
                <FormField id="rc-sev" label="Severity" required>
                  <Select id="rc-sev" value={recSeverity} onChange={(e) => setRecSeverity(e.target.value)} options={[
                    { value: 'CLASS_I', label: 'CLASS_I (Critical)' },
                    { value: 'CLASS_II', label: 'CLASS_II (Major)' },
                    { value: 'CLASS_III', label: 'CLASS_III (Minor)' },
                  ]} />
                </FormField>
                <FormField id="rc-reason" label="Reason" required><Input id="rc-reason" value={recReason} onChange={(e) => setRecReason(e.target.value)} /></FormField>
                <FormField id="rc-ref" label="Regulatory Reference"><Input id="rc-ref" className="font-mono" value={recRef} onChange={(e) => setRecRef(e.target.value)} placeholder="DGDA-2026-..." /></FormField>
                <Button variant="danger" className="w-full" disabled={!recProdId || !recReason.trim()} onClick={() => initiateRecallMutation.mutate()} isLoading={initiateRecallMutation.isPending}>Initiate Recall</Button>
              </CardContent>
            </Card>
          ) : null}
        </div>
      ) : null}

      {tab === 'policies' ? (
        <div className={canManageSettings ? 'grid grid-cols-1 gap-5 lg:grid-cols-3' : 'space-y-4'}>
          <div className={canManageSettings ? 'lg:col-span-2' : undefined}>
            <DataTable columns={policyCols} rows={policies} getRowId={(r) => r.id} isLoading={policiesQuery.isLoading} emptyTitle="No approval policies configured" />
          </div>
          {canManageSettings ? (
            <Card className="h-fit">
              <CardHeader><CardTitle>Create Approval Policy</CardTitle></CardHeader>
              <CardContent className="space-y-3">
                <FormField id="ap-code" label="Policy Code" required><Input id="ap-code" className="font-mono" value={polCode} onChange={(e) => setPolCode(e.target.value)} placeholder="PO_HIGH_VALUE" /></FormField>
                <div className="grid grid-cols-2 gap-2">
                  <FormField id="ap-mod" label="Module" required><Input id="ap-mod" value={polModule} onChange={(e) => setPolModule(e.target.value)} /></FormField>
                  <FormField id="ap-act" label="Action Type" required><Input id="ap-act" value={polAction} onChange={(e) => setPolAction(e.target.value)} /></FormField>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <FormField id="ap-role" label="Required Role" required><Input id="ap-role" className="font-mono" value={polRole} onChange={(e) => setPolRole(e.target.value)} /></FormField>
                  <FormField id="ap-thr" label="Threshold (BDT)"><Input id="ap-thr" className="tabular-nums" value={polThreshold} onChange={(e) => setPolThreshold(e.target.value)} /></FormField>
                </div>
                <label className="flex items-center gap-2 text-xs text-[var(--text-primary)]">
                  <input type="checkbox" checked={polDual} onChange={(e) => setPolDual(e.target.checked)} />
                  Require Dual Approval
                </label>
                <Button variant="primary" className="w-full" disabled={!polCode.trim() || !polModule.trim() || !polAction.trim() || !polRole.trim()} onClick={() => createPolicyMutation.mutate()} isLoading={createPolicyMutation.isPending}>Create Policy</Button>
              </CardContent>
            </Card>
          ) : null}
        </div>
      ) : null}

      {tab === 'settings' ? (
        <div className={canManageSettings ? 'grid grid-cols-1 gap-5 lg:grid-cols-3' : 'space-y-4'}>
          <div className={canManageSettings ? 'lg:col-span-2' : undefined}>
            <DataTable columns={settingCols} rows={settings} getRowId={(r) => r.key} isLoading={settingsQuery.isLoading} emptyTitle="No system settings found" />
          </div>
          {canManageSettings ? (
            <Card className="h-fit">
              <CardHeader><CardTitle>Upsert System Setting</CardTitle></CardHeader>
              <CardContent className="space-y-3">
                <FormField id="ns-key" label="Setting Key" required><Input id="ns-key" className="font-mono" value={setKey} onChange={(e) => setSetKey(e.target.value)} placeholder="delivery.max_radius_km" /></FormField>
                <FormField id="ns-cat" label="Category"><Input id="ns-cat" value={setCategory} onChange={(e) => setSetCategory(e.target.value)} /></FormField>
                <FormField id="ns-val" label="JSON Value" required>
                  <textarea id="ns-val" rows={4} value={setValueJson} onChange={(e) => setSetValueJson(e.target.value)} className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2 font-mono text-xs text-[var(--text-primary)]" />
                </FormField>
                <Button variant="primary" className="w-full" disabled={!setKey.trim()} onClick={() => upsertSettingMutation.mutate()} isLoading={upsertSettingMutation.isPending}>Save Setting</Button>
              </CardContent>
            </Card>
          ) : null}
        </div>
      ) : null}

      {tab === 'audit' ? (
        <div className="space-y-3">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <Input
              aria-label="Filter by audit action"
              className="font-mono text-xs"
              value={auditActionFilter}
              onChange={(e) => {
                setAuditActionFilter(e.target.value);
                auditPaging.setPage(1);
              }}
              placeholder="Action (e.g. ROLE_ASSIGNED)"
            />
            <Input
              aria-label="Filter by resource type"
              className="font-mono text-xs"
              value={auditResTypeFilter}
              onChange={(e) => {
                setAuditResTypeFilter(e.target.value);
                auditPaging.setPage(1);
              }}
              placeholder="Resource type (e.g. user, order)"
            />
            <Input
              aria-label="Filter by resource ID"
              className="font-mono text-xs"
              value={auditResIdFilter}
              onChange={(e) => {
                setAuditResIdFilter(e.target.value);
                auditPaging.setPage(1);
              }}
              placeholder="Resource ID"
            />
          </div>
          <DataTable
            columns={auditCols}
            rows={auditLogs}
            getRowId={(r) => r.id}
            isLoading={auditQuery.isLoading}
            page={auditPaging.page}
            totalPages={auditQuery.data?.meta?.totalPages ?? 1}
            onPageChange={auditPaging.setPage}
            emptyTitle="No audit events returned"
          />
        </div>
      ) : null}

      {tab === 'security' ? (
        <DataTable columns={secCols} rows={securityEvents} getRowId={(r) => r.id} isLoading={securityEventsQuery.isLoading} emptyTitle="No security events recorded yet" />
      ) : null}

      {tab === 'outbox' ? (
        <DataTable columns={outboxCols} rows={outboxEvents} getRowId={(r) => r.id} isLoading={outboxQuery.isLoading} emptyTitle="No transactional outbox events yet" />
      ) : null}

      {/* Audit Before / After Diff Viewer Dialog */}
      <Dialog
        open={Boolean(diffAuditRow)}
        onClose={() => setDiffAuditRow(null)}
        title={`Audit Entry — ${diffAuditRow?.action ?? ''}`}
        description={`${diffAuditRow?.resourceType ?? ''} ${diffAuditRow?.resourceId ? `(${diffAuditRow.resourceId})` : ''}`}
      >
        {diffAuditRow ? (
          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3">
                <p className="mb-2 font-semibold text-[var(--text-secondary)]">Before State</p>
                {diffAuditRow.beforeState && Object.keys(diffAuditRow.beforeState).length > 0 ? (
                  <dl className="space-y-1">
                    {Object.entries(diffAuditRow.beforeState).map(([k, v]) => (
                      <div key={k} className="flex justify-between gap-2">
                        <dt className="font-mono text-[var(--text-secondary)]">{k}</dt>
                        <dd className="truncate font-mono text-[var(--text-primary)]">{typeof v === 'object' ? JSON.stringify(v) : String(v ?? '—')}</dd>
                      </div>
                    ))}
                  </dl>
                ) : (
                  <p className="text-[var(--text-secondary)]">None recorded</p>
                )}
              </div>
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3">
                <p className="mb-2 font-semibold text-[var(--text-secondary)]">After State</p>
                {diffAuditRow.afterState && Object.keys(diffAuditRow.afterState).length > 0 ? (
                  <dl className="space-y-1">
                    {Object.entries(diffAuditRow.afterState).map(([k, v]) => (
                      <div key={k} className="flex justify-between gap-2">
                        <dt className="font-mono text-[var(--text-secondary)]">{k}</dt>
                        <dd className="truncate font-mono text-[var(--text-primary)]">{typeof v === 'object' ? JSON.stringify(v) : String(v ?? '—')}</dd>
                      </div>
                    ))}
                  </dl>
                ) : (
                  <p className="text-[var(--text-secondary)]">None recorded</p>
                )}
              </div>
            </div>
          </div>
        ) : null}
      </Dialog>

      {/* Dialogs */}
      <Dialog open={Boolean(inspectUserId)} onClose={() => setInspectUserId(null)} title={`Assigned Roles — ${inspectUserQuery.data?.data?.fullName ?? ''}`}>
        <div className="space-y-2">
          {inspectUserQuery.isLoading ? (
            <p className="text-xs text-[var(--text-secondary)]">Loading role assignments…</p>
          ) : (inspectUserQuery.data?.data?.roleAssignments ?? []).length === 0 ? (
            <p className="text-xs text-[var(--text-secondary)]">No active role assignments.</p>
          ) : (
            (inspectUserQuery.data?.data?.roleAssignments ?? []).map((ra) => (
              <div key={ra.assignmentId} className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2.5 text-xs">
                <div>
                  <div className="font-mono font-semibold text-[var(--text-primary)]">{ra.roleCode}</div>
                  <div className="text-[var(--text-secondary)]">{ra.scopeType}{ra.organizationName ? ` • ${ra.organizationName}` : ''}{ra.locationName ? ` • ${ra.locationName}` : ''}</div>
                </div>
                {canAssignRoles && inspectUserId ? (
                  <Button variant="danger" size="sm" isLoading={revokeRoleMutation.isPending} onClick={() => revokeRoleMutation.mutate({ userId: inspectUserId, assignmentId: ra.assignmentId })}>Revoke</Button>
                ) : null}
              </div>
            ))
          )}
        </div>
      </Dialog>

      <Dialog open={Boolean(editUser)} onClose={() => setEditUser(null)} title="Edit User">
        <div className="space-y-3">
          <FormField id="eu-name" label="Full Name"><Input id="eu-name" value={editUserName} onChange={(e) => setEditUserName(e.target.value)} /></FormField>
          <FormField id="eu-phone" label="Phone"><Input id="eu-phone" value={editUserPhone} onChange={(e) => setEditUserPhone(e.target.value)} /></FormField>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" size="sm" onClick={() => setEditUser(null)}>Cancel</Button>
            <Button variant="primary" size="sm" isLoading={updateUserMutation.isPending} onClick={() => updateUserMutation.mutate()}>Save</Button>
          </div>
        </div>
      </Dialog>

      <Dialog open={roleDialogOpen} onClose={() => setRoleDialogOpen(false)} title={editingRole ? 'Edit Custom Role' : 'Create Custom Role'}>
        <div className="space-y-3">
          {!editingRole ? (
            <FormField id="rc-code" label="Role Code" required><Input id="rc-code" className="font-mono" value={roleCode} onChange={(e) => setRoleCode(e.target.value)} placeholder="CLINICAL_AUDITOR" /></FormField>
          ) : null}
          <FormField id="rc-name" label="Role Name" required><Input id="rc-name" value={roleName} onChange={(e) => setRoleName(e.target.value)} /></FormField>
          <FormField id="rc-desc" label="Description"><Input id="rc-desc" value={roleDesc} onChange={(e) => setRoleDesc(e.target.value)} /></FormField>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" size="sm" onClick={() => setRoleDialogOpen(false)}>Cancel</Button>
            <Button variant="primary" size="sm" isLoading={saveRoleMutation.isPending} onClick={() => saveRoleMutation.mutate()}>Save Role</Button>
          </div>
        </div>
      </Dialog>

      <Dialog open={Boolean(editLicense)} onClose={() => setEditLicense(null)} title="Edit Compliance License">
        <div className="space-y-3">
          <FormField id="el-num" label="License Number"><Input id="el-num" className="font-mono" value={editLicNumber} onChange={(e) => setEditLicNumber(e.target.value)} /></FormField>
          <FormField id="el-exp" label="Expiry Date"><Input id="el-exp" type="date" value={editLicExpiry} onChange={(e) => setEditLicExpiry(e.target.value)} /></FormField>
          <FormField id="el-st" label="Status">
            <Select id="el-st" value={editLicStatus} onChange={(e) => setEditLicStatus(e.target.value)} options={[
              { value: 'ACTIVE', label: 'ACTIVE' },
              { value: 'EXPIRING_SOON', label: 'EXPIRING_SOON' },
              { value: 'EXPIRED', label: 'EXPIRED' },
              { value: 'SUSPENDED', label: 'SUSPENDED' },
              { value: 'REVOKED', label: 'REVOKED' },
            ]} />
          </FormField>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" size="sm" onClick={() => setEditLicense(null)}>Cancel</Button>
            <Button variant="primary" size="sm" isLoading={updateLicenseMutation.isPending} onClick={() => updateLicenseMutation.mutate()}>Save</Button>
          </div>
        </div>
      </Dialog>

      <Dialog open={Boolean(editSetting)} onClose={() => setEditSetting(null)} title={`Edit Setting: ${editSetting?.key ?? ''}`}>
        <div className="space-y-3">
          <FormField id="es-val" label="JSON Value">
            <textarea id="es-val" rows={5} value={editSettingVal} onChange={(e) => setEditSettingVal(e.target.value)} className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2 font-mono text-xs text-[var(--text-primary)]" />
          </FormField>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" size="sm" onClick={() => setEditSetting(null)}>Cancel</Button>
            <Button variant="primary" size="sm" isLoading={updateSettingMutation.isPending} onClick={() => updateSettingMutation.mutate()}>Save</Button>
          </div>
        </div>
      </Dialog>

      <ConfirmationDialog open={Boolean(deleteRoleTarget)} onClose={() => setDeleteRoleTarget(null)} title={`Delete role ${deleteRoleTarget?.code ?? ''}?`} description="Only unused custom roles can be deleted." confirmLabel="Delete Role" destructive isSubmitting={deleteRoleMutation.isPending} onConfirm={() => { if (deleteRoleTarget) deleteRoleMutation.mutate(deleteRoleTarget.id); }} />
      <ConfirmationDialog open={Boolean(revokeLicTarget)} onClose={() => setRevokeLicTarget(null)} title={`Revoke license ${revokeLicTarget?.licenseNumber ?? ''}?`} description="Marks this compliance license as REVOKED in the audit trail." confirmLabel="Revoke" destructive isSubmitting={revokeLicenseMutation.isPending} onConfirm={() => { if (revokeLicTarget) revokeLicenseMutation.mutate(revokeLicTarget.id); }} />
      <ConfirmationDialog open={Boolean(deleteSettingTarget)} onClose={() => setDeleteSettingTarget(null)} title={`Delete setting "${deleteSettingTarget?.key ?? ''}"?`} description="Removes this configuration key and records an audit entry." confirmLabel="Delete Setting" destructive isSubmitting={deleteSettingMutation.isPending} onConfirm={() => { if (deleteSettingTarget) deleteSettingMutation.mutate(deleteSettingTarget.key); }} />
      <ConfirmationDialog open={Boolean(replayEventId)} onClose={() => setReplayEventId(null)} title="Replay Outbox Event?" description="Re-queues this failed/dead-lettered domain event for worker processing and logs an audit entry." confirmLabel="Confirm Replay" requireReason reasonLabel="Mandatory operational reason for replay" isSubmitting={replayOutboxMutation.isPending} onConfirm={(reason) => { if (replayEventId) replayOutboxMutation.mutate({ id: replayEventId, reason: reason || 'Manual admin replay' }); }} />
    </div>
  );
}

export default function ErpAdministrationPage() {
  return (
    <RouteGuard
      predicate={{
        capability: {
          anyOf: [
            CAPABILITIES.IDENTITY_USERS_READ,
            CAPABILITIES.AUDIT_READ,
            CAPABILITIES.COMPLIANCE_READ,
            CAPABILITIES.ADMIN_SETTINGS_READ,
            CAPABILITIES.OUTBOX_REPLAY,
          ],
        },
        allowedScopes: ['ORGANIZATION', 'GLOBAL_ADMIN'],
        denyCustomerOnly: true,
      }}
      requiredLabel="identity:users:read OR audit:read OR compliance:read OR admin:settings:read OR outbox:replay"
    >
      <ErpAdministrationContent />
    </RouteGuard>
  );
}
