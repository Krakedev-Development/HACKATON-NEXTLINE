import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac, timingSafeEqual } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { SecretsCryptoService } from '../common/secrets-crypto.service';

export interface TikTokDecryptedCredentials {
  clientKey: string | null;
  clientSecret: string | null;
  accessToken: string | null;
  refreshToken: string | null;
  tokenExpiresAt: Date | null;
  businessId: string | null;
  handle: string | null;
}

@Injectable()
export class TikTokService {
  private readonly logger = new Logger(TikTokService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly crypto: SecretsCryptoService,
    private readonly config: ConfigService,
  ) {}

  private getStateSigningSecret(): string {
    return (
      this.config.get<string>('JWT_SECRET') ||
      this.config.get<string>('SECRETS_ENCRYPTION_KEY') ||
      'nextline-tiktok-oauth-state-secret'
    );
  }

  private getRedirectUri(): string {
    return (
      this.config.get<string>('TIKTOK_OAUTH_REDIRECT_URI') ||
      'https://hackaton-nextline.onrender.com/api/tiktok/oauth/callback'
    );
  }

  async getCredentials(organizationId: string): Promise<TikTokDecryptedCredentials> {
    const org = await this.prisma.organization.findUnique({
      where: { id: organizationId },
      include: { credentials: true },
    });
    if (!org) throw new NotFoundException('Empresa no encontrada');
    const c = org.credentials;

    return {
      clientKey: c?.tiktokClientKeyEnc ? this.crypto.decrypt(c.tiktokClientKeyEnc) : null,
      clientSecret: c?.tiktokClientSecretEnc ? this.crypto.decrypt(c.tiktokClientSecretEnc) : null,
      accessToken: c?.tiktokAccessTokenEnc ? this.crypto.decrypt(c.tiktokAccessTokenEnc) : null,
      refreshToken: c?.tiktokRefreshTokenEnc ? this.crypto.decrypt(c.tiktokRefreshTokenEnc) : null,
      tokenExpiresAt: c?.tiktokTokenExpiresAt ?? null,
      businessId: org.tiktokBusinessId ?? null,
      handle: org.tiktokHandle ?? null,
    };
  }

  verifyWebhookSignature(
    rawBody: string,
    signatureHeader: string | undefined,
    clientSecret: string | null,
  ): boolean {
    if (!clientSecret) return true;
    if (!signatureHeader) return false;

    // TikTok signature format can be "t=1633...,s=abc..." or plain hex digest
    const parts = signatureHeader.split(',').reduce<Record<string, string>>((acc, part) => {
      const [k, v] = part.split('=');
      if (k && v) acc[k.trim()] = v.trim();
      return acc;
    }, {});

    let expectedHex: string;
    let receivedHex: string;

    if (parts.t && parts.s) {
      expectedHex = createHmac('sha256', clientSecret)
        .update(`${parts.t}.${rawBody}`)
        .digest('hex');
      receivedHex = parts.s;
    } else {
      expectedHex = createHmac('sha256', clientSecret).update(rawBody).digest('hex');
      receivedHex = signatureHeader.replace(/^sha256=/i, '').trim();
    }

    const expectedBuf = Buffer.from(expectedHex, 'utf8');
    const receivedBuf = Buffer.from(receivedHex, 'utf8');
    if (expectedBuf.length !== receivedBuf.length) return false;
    return timingSafeEqual(expectedBuf, receivedBuf);
  }

  async resolveOrganizationByBusinessId(businessId?: string | null): Promise<string | null> {
    if (businessId) {
      const exact = await this.prisma.organization.findFirst({
        where: { tiktokBusinessId: businessId },
        select: { id: true },
      });
      if (exact) return exact.id;
    }

    // Fallback: if only one org has active TikTok credentials configured
    const orgs = await this.prisma.organization.findMany({
      where: {
        credentials: {
          tiktokClientKeyEnc: { not: null },
        },
      },
      select: { id: true },
      take: 2,
    });
    if (orgs.length === 1) return orgs[0].id;
    return null;
  }

  private signState(organizationId: string): string {
    const payload = Buffer.from(
      JSON.stringify({ organizationId, ts: Date.now() }),
      'utf8',
    ).toString('base64url');
    const sig = createHmac('sha256', this.getStateSigningSecret())
      .update(payload)
      .digest('base64url');
    return `${payload}.${sig}`;
  }

  private verifyState(state: string): { organizationId: string; ts: number } {
    const [payload, sig] = state.split('.');
    if (!payload || !sig) throw new BadRequestException('Estado OAuth inválido');
    const expectedSig = createHmac('sha256', this.getStateSigningSecret())
      .update(payload)
      .digest('base64url');
    const expectedBuf = Buffer.from(expectedSig, 'utf8');
    const sigBuf = Buffer.from(sig, 'utf8');
    if (expectedBuf.length !== sigBuf.length || !timingSafeEqual(expectedBuf, sigBuf)) {
      throw new BadRequestException('Firma de estado OAuth inválida');
    }
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      organizationId: string;
      ts: number;
    };
    if (!decoded.organizationId) throw new BadRequestException('Organización faltante en state');
    if (Date.now() - decoded.ts > 15 * 60 * 1000) {
      throw new BadRequestException('El enlace de autorización OAuth expiró');
    }
    return decoded;
  }

  async buildOAuthUrl(organizationId: string): Promise<string> {
    const creds = await this.getCredentials(organizationId);
    if (!creds.clientKey) {
      throw new BadRequestException(
        'Primero guarda tu TikTok Client Key y Client Secret en Integraciones API.',
      );
    }
    const state = this.signState(organizationId);
    const params = new URLSearchParams({
      client_key: creds.clientKey,
      response_type: 'code',
      scope: 'user.info.basic,im.chat,im.message',
      redirect_uri: this.getRedirectUri(),
      state,
    });
    return `https://www.tiktok.com/v2/auth/authorize/?${params.toString()}`;
  }

  async handleOAuthCallback(code: string, state: string): Promise<{ organizationId: string }> {
    const { organizationId } = this.verifyState(state);
    const creds = await this.getCredentials(organizationId);
    if (!creds.clientKey || !creds.clientSecret) {
      throw new BadRequestException('Faltan Client Key o Client Secret para esta organización');
    }

    const body = new URLSearchParams({
      client_key: creds.clientKey,
      client_secret: creds.clientSecret,
      code,
      grant_type: 'authorization_code',
      redirect_uri: this.getRedirectUri(),
    });

    const res = await fetch('https://open.tiktokapis.com/v2/oauth/token/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });

    const data = (await res.json().catch(() => ({}))) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
      open_id?: string;
      error?: string;
      error_description?: string;
    };

    if (!res.ok || !data.access_token) {
      const reason = data.error_description || data.error || `HTTP ${res.status}`;
      throw new BadRequestException(`Error intercambiando código OAuth de TikTok: ${reason}`);
    }

    const expiresAt = data.expires_in
      ? new Date(Date.now() + data.expires_in * 1000)
      : new Date(Date.now() + 24 * 3600 * 1000);

    await this.prisma.organizationCredentials.upsert({
      where: { organizationId },
      create: {
        organizationId,
        tiktokAccessTokenEnc: this.crypto.encrypt(data.access_token),
        tiktokRefreshTokenEnc: data.refresh_token
          ? this.crypto.encrypt(data.refresh_token)
          : undefined,
        tiktokTokenExpiresAt: expiresAt,
      },
      update: {
        tiktokAccessTokenEnc: this.crypto.encrypt(data.access_token),
        ...(data.refresh_token
          ? { tiktokRefreshTokenEnc: this.crypto.encrypt(data.refresh_token) }
          : {}),
        tiktokTokenExpiresAt: expiresAt,
      },
    });

    if (data.open_id && !creds.businessId) {
      await this.prisma.organization.update({
        where: { id: organizationId },
        data: { tiktokBusinessId: data.open_id },
      });
    }

    return { organizationId };
  }

  async getValidAccessToken(organizationId: string): Promise<string> {
    const creds = await this.getCredentials(organizationId);
    if (!creds.accessToken && !creds.refreshToken) {
      throw new BadRequestException(
        'La cuenta de TikTok no está conectada. Autorízala desde Integraciones API.',
      );
    }

    const needsRefresh =
      !creds.accessToken ||
      (creds.tokenExpiresAt != null &&
        creds.tokenExpiresAt.getTime() - Date.now() < 5 * 60 * 1000);

    if (!needsRefresh && creds.accessToken) {
      return creds.accessToken;
    }

    if (!creds.refreshToken || !creds.clientKey || !creds.clientSecret) {
      if (creds.accessToken) return creds.accessToken;
      throw new BadRequestException('No hay refresh_token válido para renovar sesión de TikTok.');
    }

    const body = new URLSearchParams({
      client_key: creds.clientKey,
      client_secret: creds.clientSecret,
      grant_type: 'refresh_token',
      refresh_token: creds.refreshToken,
    });

    const res = await fetch('https://open.tiktokapis.com/v2/oauth/token/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });
    const data = (await res.json().catch(() => ({}))) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
      error_description?: string;
      error?: string;
    };

    if (!res.ok || !data.access_token) {
      this.logger.warn(
        `No se pudo refrescar token de TikTok (${data.error_description || data.error || res.status})`,
      );
      if (creds.accessToken) return creds.accessToken;
      throw new BadRequestException('Falló la renovación del token de TikTok.');
    }

    const expiresAt = data.expires_in
      ? new Date(Date.now() + data.expires_in * 1000)
      : new Date(Date.now() + 24 * 3600 * 1000);

    await this.prisma.organizationCredentials.update({
      where: { organizationId },
      data: {
        tiktokAccessTokenEnc: this.crypto.encrypt(data.access_token),
        ...(data.refresh_token
          ? { tiktokRefreshTokenEnc: this.crypto.encrypt(data.refresh_token) }
          : {}),
        tiktokTokenExpiresAt: expiresAt,
      },
    });

    return data.access_token;
  }

  async sendTextMessage(
    organizationId: string,
    recipientOpenId: string,
    text: string,
  ): Promise<{ messageId: string }> {
    const accessToken = await this.getValidAccessToken(organizationId);
    const creds = await this.getCredentials(organizationId);

    const cleanRecipient = recipientOpenId.replace(/^tiktok:/i, '');
    const payload = {
      business_id: creds.businessId || undefined,
      recipient_type: 'CONVERSATION',
      recipient: cleanRecipient,
      message_type: 'TEXT',
      text: { body: text },
    };

    const res = await fetch(
      'https://business-api.tiktok.com/open_api/v1.3/business/message/send/',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Access-Token': accessToken,
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify(payload),
      },
    );

    const data = (await res.json().catch(() => ({}))) as {
      code?: number;
      message?: string;
      data?: { message_id?: string };
    };

    if (!res.ok || (data.code !== undefined && data.code !== 0)) {
      const reason = data.message || `HTTP ${res.status}`;
      this.logger.warn(`Error enviando DM a TikTok (${cleanRecipient}): ${reason}`);
      throw new BadRequestException(`Error enviando mensaje por TikTok: ${reason}`);
    }

    const rawId = data.data?.message_id || `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    return { messageId: rawId.startsWith('tt_') ? rawId : `tt_${rawId}` };
  }

  async sendMediaMessage(
    organizationId: string,
    recipientOpenId: string,
    mediaUrl: string,
    type: string,
    caption?: string,
  ): Promise<{ messageId: string }> {
    const accessToken = await this.getValidAccessToken(organizationId);
    const creds = await this.getCredentials(organizationId);

    const cleanRecipient = recipientOpenId.replace(/^tiktok:/i, '');
    const normalizedType = type.toUpperCase();

    const payload: Record<string, unknown> = {
      business_id: creds.businessId || undefined,
      recipient_type: 'CONVERSATION',
      recipient: cleanRecipient,
      message_type: normalizedType === 'IMAGE' ? 'IMAGE' : 'TEXT',
      ...(normalizedType === 'IMAGE'
        ? { image: { media_url: mediaUrl } }
        : { text: { body: caption ? `${caption}\n${mediaUrl}` : mediaUrl } }),
    };

    const res = await fetch(
      'https://business-api.tiktok.com/open_api/v1.3/business/message/send/',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Access-Token': accessToken,
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify(payload),
      },
    );

    const data = (await res.json().catch(() => ({}))) as {
      code?: number;
      message?: string;
      data?: { message_id?: string };
    };

    if (!res.ok || (data.code !== undefined && data.code !== 0)) {
      const reason = data.message || `HTTP ${res.status}`;
      this.logger.warn(`Error enviando media a TikTok (${cleanRecipient}): ${reason}`);
      throw new BadRequestException(`Error enviando archivo por TikTok: ${reason}`);
    }

    const rawId = data.data?.message_id || `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    return { messageId: rawId.startsWith('tt_') ? rawId : `tt_${rawId}` };
  }
}
