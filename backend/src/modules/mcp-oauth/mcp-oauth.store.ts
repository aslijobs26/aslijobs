import mongoose, { Schema } from "mongoose";

/**
 * Storage for the OAuth server that lets AI apps (ChatGPT, Claude) act for a
 * logged-in job seeker. Only hashes of codes and refresh tokens are stored.
 */

export type OAuthClientRecord = {
  clientId: string;
  clientName: string;
  redirectUris: string[];
  createdAt: Date;
};

export type OAuthRequestRecord = {
  requestId: string;
  clientId: string;
  redirectUri: string;
  state: string;
  codeChallenge: string;
  scope: string;
  resource: string;
  status: "pending" | "approved" | "denied";
  expiresAt: Date;
  jobSeekerId?: string;
  codeHash?: string;
  codeExpiresAt?: Date;
  codeUsedAt?: Date;
};

export type OAuthGrantRecord = {
  grantId: string;
  clientId: string;
  jobSeekerId: string;
  scope: string;
  refreshTokenHash: string;
  refreshExpiresAt: Date;
  /** Hash of the refresh token replaced at the last rotation (reuse detection). */
  previousRefreshTokenHash?: string;
  rotatedAt?: Date;
  revokedAt?: Date;
  lastUsedAt?: Date;
  createdAt: Date;
};

export interface McpOAuthStore {
  createClient(record: OAuthClientRecord): Promise<void>;
  findClient(clientId: string): Promise<OAuthClientRecord | null>;
  createRequest(record: OAuthRequestRecord): Promise<void>;
  findRequest(requestId: string): Promise<OAuthRequestRecord | null>;
  findRequestByCodeHash(codeHash: string): Promise<OAuthRequestRecord | null>;
  updateRequest(requestId: string, patch: Partial<OAuthRequestRecord>): Promise<void>;
  /** Marks the code used only if it was unused; false when already used (replay). */
  markCodeUsed(requestId: string, at: Date): Promise<boolean>;
  createGrant(record: OAuthGrantRecord): Promise<void>;
  findGrant(grantId: string): Promise<OAuthGrantRecord | null>;
  findGrantByRefreshHash(hash: string): Promise<OAuthGrantRecord | null>;
  findGrantByPreviousRefreshHash(hash: string): Promise<OAuthGrantRecord | null>;
  updateGrant(grantId: string, patch: Partial<OAuthGrantRecord>): Promise<void>;
  revokeGrantsForSeeker(jobSeekerId: string, at: Date): Promise<number>;
}

const clientSchema = new Schema<OAuthClientRecord>(
  {
    clientId: { type: String, required: true, unique: true },
    clientName: { type: String, default: "" },
    redirectUris: { type: [String], default: [] },
    createdAt: { type: Date, default: () => new Date() },
  },
  { collection: "mcp_oauth_clients", versionKey: false },
);

const requestSchema = new Schema<OAuthRequestRecord>(
  {
    requestId: { type: String, required: true, unique: true },
    clientId: { type: String, required: true },
    redirectUri: { type: String, required: true },
    state: { type: String, default: "" },
    codeChallenge: { type: String, required: true },
    scope: { type: String, default: "" },
    resource: { type: String, default: "" },
    status: { type: String, enum: ["pending", "approved", "denied"], default: "pending" },
    // Expired requests are removed by MongoDB.
    expiresAt: { type: Date, required: true, index: { expireAfterSeconds: 0 } },
    jobSeekerId: { type: String },
    codeHash: { type: String, index: { unique: true, sparse: true } },
    codeExpiresAt: { type: Date },
    codeUsedAt: { type: Date },
  },
  { collection: "mcp_oauth_requests", versionKey: false },
);

const grantSchema = new Schema<OAuthGrantRecord>(
  {
    grantId: { type: String, required: true, unique: true },
    clientId: { type: String, required: true },
    jobSeekerId: { type: String, required: true, index: true },
    scope: { type: String, default: "" },
    refreshTokenHash: { type: String, required: true, unique: true },
    refreshExpiresAt: { type: Date, required: true },
    previousRefreshTokenHash: { type: String, index: { sparse: true } },
    rotatedAt: { type: Date },
    revokedAt: { type: Date },
    lastUsedAt: { type: Date },
    createdAt: { type: Date, default: () => new Date() },
  },
  { collection: "mcp_oauth_grants", versionKey: false },
);

const ClientModel =
  (mongoose.models.McpOAuthClient as mongoose.Model<OAuthClientRecord> | undefined) ??
  mongoose.model<OAuthClientRecord>("McpOAuthClient", clientSchema);
const RequestModel =
  (mongoose.models.McpOAuthRequest as mongoose.Model<OAuthRequestRecord> | undefined) ??
  mongoose.model<OAuthRequestRecord>("McpOAuthRequest", requestSchema);
const GrantModel =
  (mongoose.models.McpOAuthGrant as mongoose.Model<OAuthGrantRecord> | undefined) ??
  mongoose.model<OAuthGrantRecord>("McpOAuthGrant", grantSchema);

const lean = { _id: 0 } as const;

export const mongoMcpOAuthStore: McpOAuthStore = {
  async createClient(record) {
    await ClientModel.create(record);
  },
  async findClient(clientId) {
    return ClientModel.findOne({ clientId }, lean).lean<OAuthClientRecord>();
  },
  async createRequest(record) {
    await RequestModel.create(record);
  },
  async findRequest(requestId) {
    return RequestModel.findOne({ requestId }, lean).lean<OAuthRequestRecord>();
  },
  async findRequestByCodeHash(codeHash) {
    return RequestModel.findOne({ codeHash }, lean).lean<OAuthRequestRecord>();
  },
  async updateRequest(requestId, patch) {
    await RequestModel.updateOne({ requestId }, { $set: patch });
  },
  async markCodeUsed(requestId, at) {
    const result = await RequestModel.updateOne(
      { requestId, codeUsedAt: { $exists: false } },
      { $set: { codeUsedAt: at } },
    );
    return result.modifiedCount === 1;
  },
  async createGrant(record) {
    await GrantModel.create(record);
  },
  async findGrant(grantId) {
    return GrantModel.findOne({ grantId }, lean).lean<OAuthGrantRecord>();
  },
  async findGrantByRefreshHash(hash) {
    return GrantModel.findOne({ refreshTokenHash: hash }, lean).lean<OAuthGrantRecord>();
  },
  async findGrantByPreviousRefreshHash(hash) {
    return GrantModel.findOne({ previousRefreshTokenHash: hash }, lean).lean<OAuthGrantRecord>();
  },
  async updateGrant(grantId, patch) {
    await GrantModel.updateOne({ grantId }, { $set: patch });
  },
  async revokeGrantsForSeeker(jobSeekerId, at) {
    const result = await GrantModel.updateMany(
      { jobSeekerId, revokedAt: { $exists: false } },
      { $set: { revokedAt: at } },
    );
    return result.modifiedCount;
  },
};

/** In-memory store for tests. */
export function createMemoryMcpOAuthStore(): McpOAuthStore & {
  clients: Map<string, OAuthClientRecord>;
  requests: Map<string, OAuthRequestRecord>;
  grants: Map<string, OAuthGrantRecord>;
} {
  const clients = new Map<string, OAuthClientRecord>();
  const requests = new Map<string, OAuthRequestRecord>();
  const grants = new Map<string, OAuthGrantRecord>();
  return {
    clients,
    requests,
    grants,
    async createClient(record) {
      clients.set(record.clientId, { ...record });
    },
    async findClient(clientId) {
      return clients.get(clientId) ?? null;
    },
    async createRequest(record) {
      requests.set(record.requestId, { ...record });
    },
    async findRequest(requestId) {
      return requests.get(requestId) ?? null;
    },
    async findRequestByCodeHash(codeHash) {
      return [...requests.values()].find((row) => row.codeHash === codeHash) ?? null;
    },
    async updateRequest(requestId, patch) {
      const row = requests.get(requestId);
      if (row) requests.set(requestId, { ...row, ...patch });
    },
    async markCodeUsed(requestId, at) {
      const row = requests.get(requestId);
      if (!row || row.codeUsedAt) return false;
      requests.set(requestId, { ...row, codeUsedAt: at });
      return true;
    },
    async createGrant(record) {
      grants.set(record.grantId, { ...record });
    },
    async findGrant(grantId) {
      return grants.get(grantId) ?? null;
    },
    async findGrantByRefreshHash(hash) {
      return [...grants.values()].find((row) => row.refreshTokenHash === hash) ?? null;
    },
    async findGrantByPreviousRefreshHash(hash) {
      return [...grants.values()].find((row) => row.previousRefreshTokenHash === hash) ?? null;
    },
    async updateGrant(grantId, patch) {
      const row = grants.get(grantId);
      if (row) grants.set(grantId, { ...row, ...patch });
    },
    async revokeGrantsForSeeker(jobSeekerId, at) {
      let count = 0;
      for (const [id, row] of grants) {
        if (row.jobSeekerId === jobSeekerId && !row.revokedAt) {
          grants.set(id, { ...row, revokedAt: at });
          count += 1;
        }
      }
      return count;
    },
  };
}
