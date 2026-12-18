import {
  Body,
  Controller,
  Get,
  Headers,
  Inject,
  Logger,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
  forwardRef,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ChannelType, MessageType, UserRole } from '@prisma/client';
import type { Request, Response } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { OrgMemberGuard } from '../auth/org-member.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { AuthUser } from '../auth/auth.types';
import { ChatService } from '../chat/chat.service';
import { TikTokService } from './tiktok.service';

@Controller('tiktok')
export class TikTokController {
  private readonly logger = new Logger(TikTokController.name);

  constructor(
    private readonly tiktok: TikTokService,
    private readonly config: ConfigService,
    @Inject(forwardRef(() => ChatService)) private readonly chat: ChatService,
  ) {}

  @Get('webhook')
  verifyWebhook(
    @Query('challenge') challenge?: string,
    @Query('hub.challenge') hubChallenge?: string,
    @Res() res?: Response,
  ) {
    const token = challenge || hubChallenge || 'ok';
    return res!.status(200).send(token);
  }

  @Post('webhook')
  async handleWebhook(
    @Body() body: Record<string, any>,
    @Headers('x-tiktok-signature') signature: string | undefined,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    if (typeof body?.challenge === 'string') {
      return res.status(200).json({ challenge: body.challenge });
    }

    res.status(200).send('OK');

    void this.processWebhookPayload(body, signature, req).catch((err) => {
      this.logger.error(`Error procesando webhook de TikTok: ${err?.message || err}`);
    });
  }

  private async processWebhookPayload(
    body: Record<string, any>,
    signature: string | undefined,
    req: Request,
  ): Promise<void> {
    const events = this.extractIncomingEvents(body);
    if (events.length === 0) return;

    const rawBody =
      typeof (req as any).rawBody === 'string'
        ? (req as any).rawBody
        : Buffer.isBuffer((req as any).rawBody)
          ? (req as any).rawBody.toString('utf8')
          : JSON.stringify(body);

    for (const evt of events) {
      const organizationId = await this.tiktok.resolveOrganizationByBusinessId(evt.businessId);
      if (!organizationId) {
        this.logger.warn(`Webhook TikTok ignorado: no existe organización para businessId=${evt.businessId}`);
        continue;
      }

      const creds = await this.tiktok.getCredentials(organizationId);
      if (signature && creds.clientSecret) {
        const valid = this.tiktok.verifyWebhookSignature(rawBody, signature, creds.clientSecret);
        if (!valid) {
          this.logger.warn(`Firma X-TikTok-Signature inválida para org=${organizationId}`);
          continue;
        }
      }

      await this.chat.registerIncomingMessage({
        organizationId,
        from: evt.senderId,
        messageId: evt.messageId.startsWith('tt_') ? evt.messageId : `tt_${evt.messageId}`,
        timestamp: evt.timestamp,
        text: evt.text,
        type: evt.type,
        mediaUrl: evt.mediaUrl,
        contactName: evt.senderName,
        channel: ChannelType.TIKTOK,
        externalHandle: evt.senderHandle || evt.senderId,
      });
    }
  }

  private extractIncomingEvents(body: Record<string, any>): Array<{
    businessId: string | null;
    senderId: string;
    senderHandle?: string;
    senderName?: string;
    messageId: string;
    timestamp: number;
    text: string;
    type: MessageType;
    mediaUrl?: string;
  }> {
    const results: Array<{
      businessId: string | null;
      senderId: string;
      senderHandle?: string;
      senderName?: string;
      messageId: string;
      timestamp: number;
      text: string;
      type: MessageType;
      mediaUrl?: string;
    }> = [];

    // Format 1: TikTok Business Messaging v1.3 event object
    let contentObj: Record<string, any> = {};
    if (typeof body?.content === 'string') {
      try {
        contentObj = JSON.parse(body.content);
      } catch {
        contentObj = {};
      }
    } else if (body?.content && typeof body.content === 'object') {
      contentObj = body.content;
    } else if (body?.data && typeof body.data === 'object') {
      contentObj = body.data;
    } else {
      contentObj = body;
    }

    if (contentObj?.from_user_id || contentObj?.sender?.open_id || contentObj?.from) {
      const senderId = String(
        contentObj.from_user_id || contentObj.sender?.open_id || contentObj.from,
      );
      const businessId =
        contentObj.to_user_id ||
        contentObj.business_id ||
        body?.user_openid ||
        null;
      const msgTypeRaw = String(contentObj.message_type || contentObj.type || 'TEXT').toUpperCase();
      const text =
        contentObj.text?.body ||
        contentObj.text ||
        contentObj.message?.text ||
        (msgTypeRaw === 'IMAGE' ? '📷 Imagen de TikTok' : '');
      const mediaUrl = contentObj.image?.media_url || contentObj.media_url || undefined;
      const msgId = String(
        contentObj.message_id ||
          contentObj.msg_id ||
          `${senderId}_${body?.create_time || Date.now()}`,
      );
      const rawTs = Number(contentObj.timestamp || body?.create_time || Date.now());
      const timestamp = rawTs < 1e12 ? rawTs * 1000 : rawTs;

      if (senderId && (text || mediaUrl)) {
        results.push({
          businessId: businessId ? String(businessId) : null,
          senderId,
          senderHandle: contentObj.from_username || contentObj.sender?.username || undefined,
          senderName: contentObj.from_display_name || contentObj.sender?.display_name || undefined,
          messageId: msgId,
          timestamp,
          text: String(text || ''),
          type: msgTypeRaw === 'IMAGE' ? MessageType.IMAGE : MessageType.TEXT,
          mediaUrl,
        });
      }
    }

    return results;
  }

  @Get('oauth/url')
  @UseGuards(JwtAuthGuard, OrgMemberGuard, RolesGuard)
  @Roles(UserRole.ORG_ADMIN)
  async getOAuthUrl(@CurrentUser() user: AuthUser) {
    const url = await this.tiktok.buildOAuthUrl(user.organizationId!);
    return { url };
  }

  @Get('oauth/callback')
  async oauthCallback(
    @Query('code') code: string | undefined,
    @Query('state') state: string | undefined,
    @Query('error') error: string | undefined,
    @Query('error_description') errorDescription: string | undefined,
    @Res() res: Response,
  ) {
    const frontendUrl = (
      this.config.get<string>('FRONTEND_URL') || 'http://localhost:3002'
    ).replace(/\/$/, '');

    if (error || !code || !state) {
      const reason = encodeURIComponent(errorDescription || error || 'Autorización cancelada');
      return res.redirect(`${frontendUrl}/settings/integrations?tiktok=error&reason=${reason}`);
    }

    try {
      await this.tiktok.handleOAuthCallback(code, state);
      return res.redirect(`${frontendUrl}/settings/integrations?tiktok=connected`);
    } catch (err: any) {
      const reason = encodeURIComponent(err?.message || 'Error conectando TikTok');
      return res.redirect(`${frontendUrl}/settings/integrations?tiktok=error&reason=${reason}`);
    }
  }
}
