import { SignJWT, jwtVerify } from "jose";
import { conflict, notFound, unprocessable, walletUnavailable } from "../errors";
import { normalizeInstitutionKey } from "../gmail/email-filter";
import { toGmailConnectionDTO, toGmailWalletRuleDTO } from "../gmail/dto";
import { decryptSecret, encryptSecret } from "../crypto";
import { isGmailConfigured, type GmailApiProvider } from "../providers/gmail";
import type { GmailRepository } from "../repositories/gmail";
import type {
  CreateGmailWalletRuleInput,
  UpdateGmailConnectionInput,
} from "../contracts/gmail";
import type { GmailIntegrationDTO } from "@/types/api";
import type { ServiceResult } from "./types";

export type GmailActor = { userId: string; householdId: string };

export const MAX_GMAIL_CONNECTIONS_PER_USER = 3;

function authSecret(): Uint8Array {
  const value = process.env.AUTH_SECRET;
  if (!value) throw new Error("AUTH_SECRET is not configured.");
  return new TextEncoder().encode(value);
}

const OAUTH_STATE_TTL = "10m";

async function signOAuthState(actor: GmailActor): Promise<string> {
  return new SignJWT({
    purpose: "gmail_oauth",
    userId: actor.userId,
    householdId: actor.householdId,
  })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(OAUTH_STATE_TTL)
    .sign(authSecret());
}

async function verifyOAuthState(state: string, actor: GmailActor): Promise<void> {
  try {
    const { payload } = await jwtVerify(state, authSecret(), { algorithms: ["HS256"] });
    if (
      payload.purpose !== "gmail_oauth" ||
      payload.userId !== actor.userId ||
      payload.householdId !== actor.householdId
    ) {
      throw new Error("OAuth state mismatch.");
    }
  } catch {
    throw unprocessable({ state: ["Sesi izin Google sudah berakhir. Coba hubungkan lagi."] });
  }
}

export class GmailIntegrationService {
  constructor(
    private readonly repo: GmailRepository,
    private readonly provider: GmailApiProvider,
  ) {}

  async createConnectUrl(actor: GmailActor): Promise<string> {
    if (!isGmailConfigured()) {
      throw conflict(
        "GMAIL_NOT_CONFIGURED",
        "Integrasi Gmail belum siap. Hubungi pengelola aplikasi untuk melengkapi pengaturan Google.",
      );
    }
    const state = await signOAuthState(actor);
    return this.provider.buildAuthUrl(state);
  }

  async handleOAuthCallback(
    actor: GmailActor,
    code: string,
    state: string,
  ): Promise<{ connectionId: string; gmailEmail: string }> {
    await verifyOAuthState(state, actor);
    if (!isGmailConfigured()) {
      throw conflict(
        "GMAIL_NOT_CONFIGURED",
        "Integrasi Gmail belum siap. Hubungi pengelola aplikasi untuk melengkapi pengaturan Google.",
      );
    }

    const tokens = await this.provider.exchangeCode(code);
    const gmailEmail = tokens.email.trim().toLowerCase();

    const existingUserConnection = await this.repo.findConnectionByUserEmail(
      actor.householdId,
      actor.userId,
      gmailEmail,
    );
    const connections = await this.repo.listConnectionsByUser(actor.householdId, actor.userId);
    const activeConnections = connections.filter((connection) => connection.status !== "DISCONNECTED");
    const isReconnect = activeConnections.some((connection) => connection.gmailEmail === gmailEmail);
    if (!isReconnect && activeConnections.length >= MAX_GMAIL_CONNECTIONS_PER_USER) {
      throw conflict(
        "GMAIL_CONNECTION_LIMIT",
        "Kamu sudah menghubungkan 3 akun Gmail. Putuskan salah satu akun sebelum menambah yang baru.",
      );
    }

    const householdDuplicate = await this.repo.findActiveConnectionByHouseholdEmail(
      actor.householdId,
      gmailEmail,
    );
    if (householdDuplicate && householdDuplicate.userId !== actor.userId) {
      throw conflict(
        "GMAIL_EMAIL_ALREADY_CONNECTED",
        "Alamat Gmail ini sudah terhubung aktif di rumah tangga Anda.",
      );
    }

    const refreshToken = tokens.refreshToken;
    if (!refreshToken && !existingUserConnection?.refreshTokenEnc) {
      throw conflict(
        "GMAIL_REFRESH_TOKEN_MISSING",
        "Google tidak memberikan izin simpan. Coba hubungkan lagi lalu setujui semua izin.",
      );
    }

    let historyId: string | null = null;
    let watchExpiration: Date | null = null;
    let lastErrorCode: string | null = null;
    const topicName = process.env.GMAIL_PUBSUB_TOPIC;
    if (topicName) {
      try {
        const watch = await this.provider.watchInbox(tokens.accessToken, topicName);
        historyId = watch.historyId;
        watchExpiration = watch.expiration;
      } catch (error) {
        console.error("[gmail] watch setup failed", {
          status: error instanceof Error && "statusCode" in error ? (error as { statusCode?: number }).statusCode : null,
        });
        lastErrorCode = "GMAIL_WATCH_FAILED";
      }
    }

    const connection = await this.repo.upsertConnection(actor.householdId, actor.userId, {
      gmailEmail,
      accessTokenEnc: encryptSecret(tokens.accessToken),
      refreshTokenEnc: refreshToken
        ? encryptSecret(refreshToken)
        : existingUserConnection!.refreshTokenEnc,
      tokenExpiresAt: tokens.expiresAt,
      status: "ACTIVE",
      lastHistoryId: historyId,
      watchExpiration,
      lastErrorCode,
      reauthNotifiedAt: null,
    });

    return { connectionId: connection.id, gmailEmail };
  }

  async getStatus(actor: GmailActor): Promise<GmailIntegrationDTO> {
    const [connections, rules, pendingReviewCount] = await Promise.all([
      this.repo.listConnectionsByUser(actor.householdId, actor.userId),
      this.repo.listWalletRulesByUser(actor.householdId, actor.userId),
      this.repo.countPendingReview(actor.householdId, actor.userId),
    ]);
    return {
      connections: connections
        .filter((connection) => connection.status !== "DISCONNECTED")
        .map(toGmailConnectionDTO),
      walletRules: rules.map(toGmailWalletRuleDTO),
      pendingReviewCount,
    };
  }

  async updateSettings(
    actor: GmailActor,
    connectionId: string,
    input: UpdateGmailConnectionInput,
  ): Promise<ServiceResult> {
    const connection = await this.repo.findConnectionById(
      actor.householdId,
      actor.userId,
      connectionId,
    );
    if (!connection || connection.status === "DISCONNECTED") {
      throw notFound("Akun Gmail tidak ditemukan.");
    }

    if (input.fallbackWalletId) {
      const wallet = await this.repo.findAccessibleWallet(
        actor.householdId,
        actor.userId,
        input.fallbackWalletId,
      );
      if (!wallet) throw notFound("Dompet cadangan tidak ditemukan.");
      if (wallet.archivedAt) throw walletUnavailable("Dompet cadangan sudah diarsipkan. Pilih dompet lain.");
    }

    const nextFallbackWalletId =
      input.fallbackWalletId !== undefined ? input.fallbackWalletId : connection.fallbackWalletId;
    const nextUseFallback =
      input.useFallbackWallet !== undefined ? input.useFallbackWallet : connection.useFallbackWallet;
    if (nextUseFallback && !nextFallbackWalletId) {
      throw unprocessable({
        fallbackWalletId: ["Pilih dompet cadangan sebelum mengaktifkan opsi ini."],
      });
    }

    if (input.status === "ACTIVE" && connection.status === "REAUTH_REQUIRED") {
      throw conflict(
        "GMAIL_REAUTH_REQUIRED",
        "Izin Gmail ini sudah berakhir. Hubungkan ulang akun Gmail untuk mengaktifkannya lagi.",
      );
    }

    const updated = await this.repo.updateConnection(connection.id, {
      ...(input.fallbackWalletId !== undefined
        ? { fallbackWalletId: input.fallbackWalletId }
        : {}),
      ...(input.useFallbackWallet !== undefined
        ? { useFallbackWallet: input.useFallbackWallet }
        : {}),
      ...(input.autoSaveEnabled !== undefined
        ? { autoSaveEnabled: input.autoSaveEnabled }
        : {}),
      ...(input.autoSaveMinConfidence !== undefined
        ? { autoSaveMinConfidence: input.autoSaveMinConfidence }
        : {}),
      ...(input.status !== undefined ? { status: input.status } : {}),
    });
    return { status: 200, body: { connection: toGmailConnectionDTO(updated) } };
  }

  async disconnect(actor: GmailActor, connectionId: string): Promise<ServiceResult> {
    const connection = await this.repo.findConnectionById(
      actor.householdId,
      actor.userId,
      connectionId,
    );
    if (!connection || connection.status === "DISCONNECTED") {
      throw notFound("Akun Gmail tidak ditemukan.");
    }

    let accessToken: string | null = null;
    let refreshToken: string | null = null;
    try {
      accessToken = connection.accessTokenEnc ? decryptSecret(connection.accessTokenEnc) : null;
      refreshToken = connection.refreshTokenEnc ? decryptSecret(connection.refreshTokenEnc) : null;
    } catch {
      accessToken = null;
      refreshToken = null;
    }
    if (accessToken) {
      try {
        await this.provider.stopWatch(accessToken);
      } catch {
        /* Best-effort stop; token revocation below is the security boundary. */
      }
    }
    if (refreshToken || accessToken) {
      try {
        await this.provider.revokeToken(refreshToken ?? accessToken!);
      } catch {
        /* Disconnect still completes locally even when Google revoked already. */
      }
    }

    await this.repo.updateConnection(connection.id, {
      status: "DISCONNECTED",
      accessTokenEnc: "",
      refreshTokenEnc: "",
      tokenExpiresAt: new Date(0),
      watchExpiration: null,
      lastHistoryId: null,
      lastErrorCode: null,
      reauthNotifiedAt: null,
    });
    return { status: 200, body: { disconnected: true } };
  }

  async createWalletRule(
    actor: GmailActor,
    input: CreateGmailWalletRuleInput,
  ): Promise<ServiceResult> {
    const wallet = await this.repo.findAccessibleWallet(
      actor.householdId,
      actor.userId,
      input.targetWalletId,
    );
    if (!wallet) throw notFound("Dompet tujuan tidak ditemukan.");
    if (wallet.archivedAt) throw walletUnavailable("Dompet tujuan sudah diarsipkan. Pilih dompet lain.");

    const institutionKey = normalizeInstitutionKey(input.institutionKey);
    if (!institutionKey) {
      throw unprocessable({ institutionKey: ["Nama bank atau dompet digital wajib diisi."] });
    }
    const rule = await this.repo.upsertWalletRule(actor.householdId, actor.userId, {
      institutionKey,
      senderDomain: input.senderDomain?.trim().toLowerCase() || null,
      accountLast4: input.accountLast4?.trim() || null,
      targetWalletId: input.targetWalletId,
    });
    return { status: 201, body: { rule: toGmailWalletRuleDTO(rule) } };
  }

  async deleteWalletRule(actor: GmailActor, ruleId: string): Promise<ServiceResult> {
    const deleted = await this.repo.deleteWalletRule(actor.householdId, actor.userId, ruleId);
    if (!deleted) throw notFound("Aturan dompet tidak ditemukan.");
    return { status: 200, body: { deleted: true } };
  }
}
