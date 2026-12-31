/**
 * Explicit CareGrid API request/response contract types aligned strictly with
 * openapi.generated.json and backend service DTOs.
 */

export interface PaginatedResponse<T> {
  items: T[];
}

export interface OperationalRegion {
  id: string;
  code: string;
  name: string;
  division: string;
  district: string;
  status?: string;
}

export interface OrganizationRecord {
  id: string;
  code: string;
  name: string;
  orgType: string;
  legalName?: string | null;
  status?: string;
  createdAt?: string;
}

export interface LocationRecord {
  id: string;
  organizationId: string;
  regionId?: string | null;
  code: string;
  name: string;
  locationType: string;
  addressLine1: string;
  area?: string | null;
  city: string;
  district: string;
  latitude?: number | null;
  longitude?: number | null;
  supportsColdChain?: boolean;
  supportsPickup?: boolean;
  status?: string;
}

export interface ProductRecord {
  id: string;
  sku: string;
  barcode?: string | null;
  brandName: string;
  genericId?: string | null;
  genericName?: string | null;
  manufacturerName?: string | null;
  categoryName?: string | null;
  dosageForm: string;
  strength?: string | null;
  packSize?: number | null;
  unitOfMeasure?: string | null;
  prescriptionClassification: 'OTC' | 'RX_REQUIRED' | 'CONTROLLED' | string;
  storageRequirement?: string | null;
  dgdaDarNo?: string | null;
  allowSubstitution?: boolean;
  sellingPrice?: string | null;
  mrpAmount?: string | null;
  status?: string;
}

export interface PriceCalculationResult {
  productId: string;
  quantity: number;
  unitPrice: string;
  mrpAmount?: string;
  discountAmount?: string;
  lineTotal: string;
  currency: string;
}

export interface InventoryBalanceRecord {
  id: string;
  locationId: string;
  locationName?: string;
  productId: string;
  brandName?: string;
  sku?: string;
  batchId?: string;
  batchNumber?: string;
  expiryDate?: string;
  ownerOrganizationId: string;
  ownershipType?: string;
  availableQty: string;
  reservedQty: string;
  quarantinedQty?: string;
  damagedQty?: string;
  unitCost?: string;
  batchStatus?: string;
}

export interface CustomerProfileRecord {
  id: string;
  userId?: string;
  email?: string;
  fullName?: string;
  phone?: string | null;
  loyaltyTier?: string | null;
  createdAt?: string;
}

export interface PatientRecord {
  id: string;
  fullName: string;
  relationshipToCustomer: string;
  dateOfBirth?: string | null;
  gender?: string | null;
  knownAllergiesSummary?: string | null;
}

export interface CustomerAddressRecord {
  id: string;
  label: string;
  recipientName: string;
  recipientPhone: string;
  addressLine1: string;
  area?: string | null;
  city: string;
  district: string;
  latitude?: number | null;
  longitude?: number | null;
  isDefault?: boolean;
}

export interface PrescriptionDocumentRecord {
  id: string;
  mimeType: string;
  fileSizeBytes?: number;
  createdAt?: string;
}

export interface PrescriptionRecord {
  id: string;
  prescriptionNumber?: string;
  patientId: string;
  patientName?: string;
  prescriberName?: string | null;
  prescriberBmdcNo?: string | null;
  facilityName?: string | null;
  status: string;
  issuedDate?: string | null;
  validUntil?: string | null;
  reviewNotes?: string | null;
  rejectionReason?: string | null;
  documents?: PrescriptionDocumentRecord[];
  createdAt?: string;
}

export interface OrderLineRecord {
  id: string;
  productId: string;
  brandName?: string;
  sku?: string;
  quantity: string;
  unitPrice: string;
  lineTotal: string;
  allocatedQty?: string;
}

export interface OrderRecord {
  id: string;
  orderNumber?: string;
  status: string;
  deliveryMode: string;
  paymentCollectionMode?: string;
  subtotalAmount?: string;
  deliveryFeeAmount?: string;
  discountAmount?: string;
  totalAmount: string;
  currency?: string;
  prescriptionId?: string | null;
  availabilityProposalVersion?: number | null;
  lines?: OrderLineRecord[];
  createdAt?: string;
}

export interface SupplierRecord {
  id: string;
  code: string;
  name: string;
  supplierType: string;
  paymentTermsDays?: number | null;
  address?: string | null;
  status?: string;
}

export interface AccountRecord {
  id: string;
  accountCode: string;
  accountName: string;
  accountType: string;
  normalBalance: string;
  status?: string;
}

export interface NotificationRecord {
  id: string;
  channel: string;
  title: string;
  body: string;
  status: string;
  readAt?: string | null;
  createdAt?: string;
}

export interface AuditLogRecord {
  id: string;
  actorUserId?: string | null;
  action: string;
  resourceType: string;
  resourceId?: string | null;
  organizationId?: string | null;
  correlationId?: string | null;
  createdAt: string;
}

export interface UserSummaryRecord {
  id: string;
  email: string;
  phone?: string | null;
  fullName: string;
  userType: string;
  status: string;
  mfaEnabled?: boolean;
  createdAt?: string;
}

export interface RoleRecord {
  id: string;
  code: string;
  name: string;
  description?: string | null;
  permissions?: string[];
}

export interface SystemSettingRecord {
  key: string;
  value: Record<string, unknown>;
  category?: string;
  isSensitive?: boolean;
  updatedAt?: string;
}
