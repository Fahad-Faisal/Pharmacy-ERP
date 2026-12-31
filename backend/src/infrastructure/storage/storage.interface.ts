export interface StoredObjectResult {
  bucket: string;
  key: string;
  sizeBytes: number;
  sha256: string;
  mimeType: string;
}

export interface SignedUrlResult {
  url: string;
  expiresAt: string;
}

export interface IStorageProvider {
  putPrivateObject(params: {
    bucket: string;
    key: string;
    content: Buffer;
    mimeType: string;
  }): Promise<StoredObjectResult>;

  createSignedReadUrl(params: {
    bucket: string;
    key: string;
    ttlSeconds?: number;
  }): Promise<SignedUrlResult>;

  readLocalObject?(bucket: string, key: string): Promise<Buffer>;
}

export const STORAGE_PROVIDER = Symbol('STORAGE_PROVIDER');
