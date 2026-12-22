import { Injectable, BadRequestException, ForbiddenException, NotFoundException, Logger, OnModuleInit, OnModuleDestroy, Inject, forwardRef } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ChannelType, MessageDirection, MessageStatus, MessageType } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { WhatsAppService } from '../whatsapp/whatsapp.service';
import { TikTokService } from '../tiktok/tiktok.service';
import { Window24hService } from '../common/window-24h.service';
import { AiService } from '../ai/ai.service';
import { SettingsService } from '../settings/settings.service';
import { ChatGateway } from './chat.gateway';
import { LeadAssignmentService } from '../lead-assignment/lead-assignment.service';
import { StorageService } from '../common/storage.service';
import { normalizePhone } from '../common/phone.util';
import { ensureWhatsAppCompatibleVideo, withMp4Extension, WHATSAPP_VIDEO_MAX_BYTES } from '../common/video-transcode.util';
import { ConversationsQueryService } from './conversations-query.service';
import { FidelMcpClientService } from '../ai/fidel-mcp-client.service';

export interface Message {
  id: string;
  conversationId: string;
  fromUser: boolean;
  text: string;
  timestamp: number;
  fromAi?: boolean;
  type?: string;
  mediaUrl?: string | null;
  mimeType?: string | null;
  fileName?: string | null;
  status?: string;
  referral?: {
    source_url?: string;
    source_id?: string;
    source_type?: string;
    headline?: string;
    body?: string;
    media_type?: string;
    image_url?: string;
    video_url?: string;
    thumbnail_url?: string;
    ctwa_clid?: string;
    [key: string]: any;
  } | null;
  replyTo?: {
    id: string;
    text: string;
    fromUser: boolean;
    type?: string;
    mediaUrl?: string | null;
  } | null;
  /** true si el mensaje es una respuesta/cita a otro, aunque no podamos resolver su contenido (ej. citó un mensaje que no pasó por nuestro sistema). */
  isReply?: boolean;
}

export interface Conversation {
  id: string;
  phone: string;
  name?: string;
  email?: string | null;
  tag?: string | null;
  tagId?: string | null;
  contactId?: string;
  channel?: 'WHATSAPP' | 'TIKTOK';
  externalHandle?: string;
  isSandboxAuthorized?: boolean;
  lastUserMessageAt: number | null;
  lastMessagePreview: string;
  lastMessageAt: number;
  unreadCount: number;
  assignedToUserId?: string | null;
  isNewLead?: boolean;
  isAiActive?: boolean;
  adReferral?: any;
}

@Injectable()
export class ChatService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ChatService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly whatsapp: WhatsAppService,
    @Inject(forwardRef(() => TikTokService)) private readonly tiktok: TikTokService,
    private readonly window24h: Window24hService,
    private readonly ai: AiService,
    private readonly settings: SettingsService,
    private readonly chatGateway: ChatGateway,
    private readonly config: ConfigService,
    private readonly leadAssignment: LeadAssignmentService,
    private readonly storage: StorageService,
    private readonly conversationsQuery: ConversationsQueryService,
    private readonly fidelMcp: FidelMcpClientService,
  ) {}

  async registerIncomingMessage(payload: {
    organizationId: string;
    from: string;
    messageId: string;
    timestamp: number;
    text: string;
    type?: MessageType;
    mediaUrl?: string;
    mimeType?: string;
    fileName?: string;
    contactName?: string;
    replyToWamid?: string;
    quickReply?: boolean;
    referral?: Record<string, any>;
    channel?: ChannelType;
    externalHandle?: string;
  }): Promise<void> {
    const channel = payload.channel ?? ChannelType.WHATSAPP;
    const phone =
      channel === ChannelType.TIKTOK
        ? payload.from.startsWith('tiktok:')
          ? payload.from
          : `tiktok:${payload.from}`
        : normalizePhone(payload.from);

    // Obtener campaña activa (intentando coincidir por titular si el lead viene de un anuncio)
    let matchedCampaign: any = null;
    if (payload.referral?.headline && typeof payload.referral.headline === 'string') {
      matchedCampaign = await this.prisma.campaign.findFirst({
        where: {
          organizationId: payload.organizationId,
          isActive: true,
          name: { contains: payload.referral.headline.trim(), mode: 'insensitive' },
        },
      });
    }

    const activeCampaign = matchedCampaign || (await this.prisma.campaign.findFirst({
      where: { organizationId: payload.organizationId, isActive: true },
    }));
    const activeCampaignId = activeCampaign?.id ?? null;

    const contactUpdateData: any = {};
    if (activeCampaignId) {
      contactUpdateData.campaignId = activeCampaignId;
    }
    if (payload.externalHandle) {
      contactUpdateData.externalHandle = payload.externalHandle;
    }

    const contact = await this.prisma.contact.upsert({
      where: {
        organizationId_phone: {
          organizationId: payload.organizationId,
          phone,
        },
      },
      create: { 
        organizationId: payload.organizationId, 
        phone,
        channel,
        externalHandle: payload.externalHandle || null,
        name: payload.contactName || payload.externalHandle || null,
        campaignId: activeCampaignId,
      },
      update: contactUpdateData,
    });

    let conversation = await this.prisma.conversation.findFirst({
      where: { contactId: contact.id },
      orderBy: { createdAt: 'desc' },
    });
    const isNewConversation = !conversation;

    if (!conversation) {
      const isGlobalAiActive = await this.getFidelGlobalAiStatus(payload.organizationId);
      conversation = await this.prisma.conversation.create({
        data: {
          contactId: contact.id,
          channel,
          lastUserMessageAt: new Date(payload.timestamp),
          campaignId: activeCampaignId,
          adReferral: payload.referral ? (payload.referral as any) : undefined,
          isAiActive: isGlobalAiActive,
        },
      });
    } else {
      const updateData: any = { lastUserMessageAt: new Date(payload.timestamp) };
      if (activeCampaignId && conversation.campaignId !== activeCampaignId) {
        updateData.campaignId = activeCampaignId;
      }
      if (payload.referral) {
        updateData.adReferral = payload.referral as any;
      }
      await this.prisma.conversation.update({
        where: { id: conversation.id },
        data: updateData,
      });
    }

    // Historial en CampaignContact
    if (activeCampaign) {
      await this.prisma.campaignContact.upsert({
        where: {
          campaignId_contactId: {
            campaignId: activeCampaign.id,
            contactId: contact.id,
          },
        },
        create: {
          campaignId: activeCampaign.id,
          contactId: contact.id,
        },
        update: {},
      });
    }

    // Detectar edición: buscar mensaje existente por wamid
    const existingMessage = await this.prisma.message.findUnique({
      where: { whatsappMessageId: payload.messageId },
    });

    if (existingMessage) {
      const bodyChanged = existingMessage.body !== payload.text;
      if (bodyChanged) {
        await this.prisma.messageEditHistory.create({
          data: {
            messageId: existingMessage.id,
            previousBody: existingMessage.body,
          },
        });
        await this.prisma.message.update({
          where: { id: existingMessage.id },
          data: {
            body: payload.text,
            isEdited: true,
            editedAt: new Date(),
            mediaUrl: payload.mediaUrl ?? existingMessage.mediaUrl,
            mimeType: payload.mimeType ?? existingMessage.mimeType,
            fileName: payload.fileName ?? existingMessage.fileName,
          },
        });
        this.chatGateway.emitMessageEdited(
          payload.organizationId,
          conversation.id,
          existingMessage.id,
          payload.text,
        );
      }
    } else {
      let replyToId: string | undefined;
      let replyToSnapshot: Message['replyTo'];
      if (payload.replyToWamid) {
        const quoted = await this.prisma.message.findUnique({
          where: { whatsappMessageId: payload.replyToWamid },
        });
        this.logger.log(
          `registerIncomingMessage: replyToWamid=${payload.replyToWamid} quotedFound=${!!quoted}`,
        );
        if (quoted) {
          replyToId = quoted.id;
          replyToSnapshot = {
            id: quoted.id,
            text: quoted.body,
            fromUser: quoted.direction === MessageDirection.IN,
            type: quoted.type,
            mediaUrl: quoted.mediaUrl,
          };
        }
      }

      // TODO: hacer configurables por plantilla las respuestas, estados y acciones.
      // Por ahora solo esta plantilla cambia el interés y la asignación.
      let interestStatus: 'INTERESTED' | 'NOT_INTERESTED' | null = null;
      if (this.isOptOutMessage(payload.text)) {
        interestStatus = 'NOT_INTERESTED';
      } else if (payload.quickReply && replyToId) {
        const original = await this.prisma.message.findUnique({
          where: { id: replyToId },
          select: { metaTemplateName: true, direction: true },
        });
        const templateKey = original?.metaTemplateName?.toLowerCase().replace(/[^a-z0-9]/g, '');
        if (original?.direction === MessageDirection.OUT && templateKey === 'diplomadoiaparadocentes') {
          const answer = payload.text.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
          if (answer === 'quiero mas informacion') interestStatus = 'INTERESTED';
          if (answer === 'no deseo recibir mas informacion') interestStatus = 'NOT_INTERESTED';
        }
      }

      const created = await this.prisma.message.create({
        data: {
          conversationId: conversation.id,
          channel,
          direction: MessageDirection.IN,
          type: payload.type || MessageType.TEXT,
          status: MessageStatus.RECEIVED,
          body: payload.text,
          mediaUrl: payload.mediaUrl,
          mimeType: payload.mimeType,
          fileName: payload.fileName,
          whatsappMessageId: payload.messageId,
          whatsappTimestamp: new Date(payload.timestamp),
          replyToId,
          replyToWamid: payload.replyToWamid,
          referral: payload.referral ? (payload.referral as any) : undefined,
        },
      });
      this.processedIncomingMsgIds.add(created.id);

      let interestApplied = false;
      if (interestStatus) {
        const result = await this.prisma.contact.updateMany({
          where: {
            id: contact.id,
            OR: [
              { interestRespondedAt: null },
              { interestRespondedAt: { lte: new Date(payload.timestamp) } },
            ],
          },
          data: { interestStatus, interestRespondedAt: new Date(payload.timestamp) },
        });
        interestApplied = result.count > 0;
      }

      if (interestApplied && interestStatus === 'INTERESTED') {
        await this.leadAssignment.assignNewLead(conversation.id, payload.organizationId);
      } else if (isNewConversation && interestStatus === null) {
        await this.leadAssignment.tryAutoAssignNewLead(conversation.id, payload.organizationId);
      }

      this.chatGateway.emitNewMessage(
        payload.organizationId,
        conversation.id,
        {
          id: created.id,
          conversationId: conversation.id,
          fromUser: true,
          text: payload.text,
          timestamp: payload.timestamp,
          mediaUrl: payload.mediaUrl,
          mimeType: payload.mimeType,
          fileName: payload.fileName,
          type: payload.type || MessageType.TEXT,
          replyTo: replyToSnapshot,
          isReply: !!payload.replyToWamid,
          referral: created.referral,
        } as any,
      );

      // Evitar que el poller remoto procese este mismo mensaje si ya vino por Webhook
      this.processedIncomingMsgIds.add(created.id);

      // Respuesta automática de Fidel si la IA está activa
      this.triggerFidelAutoReply(payload.organizationId, conversation.id, contact.phone);
    }
  }


  private async assertConversationInOrg(conversationId: string, organizationId: string): Promise<void> {
    const c = await this.prisma.conversation.findFirst({
      where: { id: conversationId, contact: { organizationId } },
      select: { id: true },
    });
    if (!c) throw new NotFoundException('Conversación no encontrada');
  }

  async getConversations(
    organizationId: string,
    userId?: string,
    userRole?: string,
  ): Promise<Conversation[]> {
    return this.conversationsQuery.getConversations(organizationId, userId, userRole);
  }

  async searchConversationsByMessage(organizationId: string, query: string, userId?: string, userRole?: string) {
    return this.conversationsQuery.searchByMessage(organizationId, query, userId, userRole);
  }

  async markConversationAsRead(
    conversationId: string,
    organizationId: string,
    userId?: string,
    userRole?: string,
  ): Promise<void> {
    const conv = await this.prisma.conversation.findFirst({
      where: { id: conversationId, contact: { organizationId } },
      select: { id: true, assignedToUserId: true },
    });
    if (!conv) throw new NotFoundException('Conversación no encontrada');
    if (
      (userRole === 'SALES_LEADER' || userRole === 'AGENT') &&
      userId &&
      conv.assignedToUserId !== userId
    ) {
      return;
    }
    const latestMessage = await this.prisma.message.findFirst({
      where: { conversationId },
      orderBy: { whatsappTimestamp: 'desc' },
      select: { whatsappTimestamp: true },
    });
    const now = new Date();
    const readTime =
      latestMessage && latestMessage.whatsappTimestamp > now
        ? new Date(latestMessage.whatsappTimestamp.getTime() + 1000)
        : now;
    await this.prisma.conversation.update({
      where: { id: conversationId },
      data: { lastReadAt: readTime },
    });
    this.chatGateway.emitConversationRead(organizationId, conversationId);
  }

  async getConversationsWithWindowStatus(
    organizationId: string,
    userId?: string,
    userRole?: string,
  ): Promise<Array<Conversation & { canSend: boolean; windowSecondsRemaining: number }>> {
    const list = await this.getConversations(organizationId, userId, userRole);
    return list.map((c) => ({
      ...c,
      canSend: this.window24h.canSendFreeMessage(c.lastUserMessageAt),
      windowSecondsRemaining: this.window24h.getSecondsRemaining(c.lastUserMessageAt),
    }));
  }

  async getMessages(
    conversationId: string, 
    organizationId: string, 
    cursor?: string,
    userId?: string,
    userRole?: string,
  ): Promise<{ messages: Message[]; nextCursor: string | null }> {
    await this.assertConversationAccess(conversationId, organizationId, userId, userRole);
    
    const take = 50;
    const rows = await this.prisma.message.findMany({
      where: { conversationId },
      take: take + 1,
      cursor: cursor ? { id: cursor } : undefined,
      orderBy: { whatsappTimestamp: 'desc' },
      include: { replyTo: true },
    });

    let nextCursor: string | null = null;
    if (rows.length > take) {
      const nextItem = rows.pop();
      nextCursor = nextItem!.id;
    }

    const messages = rows.reverse().map((m) => ({
      id: m.id,
      conversationId: m.conversationId,
      fromUser: m.direction === MessageDirection.IN,
      text: m.body,
      timestamp: m.whatsappTimestamp.getTime(),
      fromAi: m.fromAi ?? undefined,
      type: m.type,
      mediaUrl: m.mediaUrl,
      mimeType: m.mimeType,
      fileName: m.fileName,
      status: m.status,
      referral: (m as any).referral ?? undefined,
      replyTo: m.replyTo
        ? {
            id: m.replyTo.id,
            text: m.replyTo.body,
            fromUser: m.replyTo.direction === MessageDirection.IN,
            type: m.replyTo.type,
            mediaUrl: m.replyTo.mediaUrl,
          }
        : undefined,
      isReply: !!(m.replyToId || m.replyToWamid),
    }));

    return { messages, nextCursor };
  }

  async getGallery(
    conversationId: string,
    organizationId: string,
    userId?: string,
    userRole?: string,
    cursor?: string,
  ): Promise<{ items: Message[]; nextCursor: string | null }> {
    await this.assertConversationAccess(conversationId, organizationId, userId, userRole);
    const take = 30;
    const rows = await this.prisma.message.findMany({
      where: {
        conversationId,
        OR: [
          { type: { in: [MessageType.IMAGE, MessageType.VIDEO, MessageType.AUDIO, MessageType.DOCUMENT] } },
          { body: { contains: 'http://', mode: 'insensitive' } },
          { body: { contains: 'https://', mode: 'insensitive' } }
        ]
      },
      take: take + 1,
      cursor: cursor ? { id: cursor } : undefined,
      orderBy: { whatsappTimestamp: 'desc' },
    });

    let nextCursor: string | null = null;
    if (rows.length > take) {
      nextCursor = rows.pop()!.id;
    }

    return {
      items: rows.map((m) => ({
        id: m.id,
        conversationId: m.conversationId,
        fromUser: m.direction === MessageDirection.IN,
        text: m.body,
        timestamp: m.whatsappTimestamp.getTime(),
        fromAi: m.fromAi ?? undefined,
        type: m.type,
        mediaUrl: m.mediaUrl,
        mimeType: m.mimeType,
        fileName: m.fileName,
      })),
      nextCursor,
    };
  }

  async searchMessages(conversationId: string, organizationId: string, query: string, userId?: string, userRole?: string): Promise<Message[]> {
    await this.assertConversationAccess(conversationId, organizationId, userId, userRole);
    if (!query || query.trim().length === 0) return [];
    
    const rows = await this.prisma.message.findMany({
      where: { 
        conversationId,
        body: { contains: query, mode: 'insensitive' },
        type: MessageType.TEXT
      },
      orderBy: { whatsappTimestamp: 'desc' },
    });
    return rows.map((m) => ({
      id: m.id,
      conversationId: m.conversationId,
      fromUser: m.direction === MessageDirection.IN,
      text: m.body,
      timestamp: m.whatsappTimestamp.getTime(),
      fromAi: m.fromAi ?? undefined,
      type: m.type,
    }));
  }

  async getConversation(
    conversationId: string,
    organizationId: string,
    userId?: string,
    userRole?: string,
  ): Promise<Conversation | undefined> {
    return this.conversationsQuery.getConversation(conversationId, organizationId, userId, userRole);
  }

  async canSendToConversation(conversationId: string, organizationId: string): Promise<boolean> {
    await this.assertConversationInOrg(conversationId, organizationId);
    const lastAt = await this.getConversationLastUserMessageAt(conversationId);
    return this.window24h.canSendFreeMessage(lastAt);
  }

  async getWindowSecondsRemaining(conversationId: string, organizationId: string): Promise<number> {
    await this.assertConversationInOrg(conversationId, organizationId);
    const lastAt = await this.getConversationLastUserMessageAt(conversationId);
    return this.window24h.getSecondsRemaining(lastAt);
  }

  private async getConversationLastUserMessageAt(conversationId: string): Promise<Date | null> {
    const c = await this.prisma.conversation.findUnique({
      where: { id: conversationId },
      select: { lastUserMessageAt: true },
    });
    return c?.lastUserMessageAt ?? null;
  }

  private async assertCanSendAndGetConversation(
    organizationId: string,
    conversationId: string,
    options?: {
      userId?: string;
      userRole?: string;
      skipDailyLimit?: boolean;
    },
  ) {
    const conv = await this.prisma.conversation.findFirst({
      where: { id: conversationId, contact: { organizationId } },
      include: { contact: true },
    });
    if (!conv) {
      throw options?.userRole
        ? new NotFoundException('Conversación no encontrada')
        : new BadRequestException('Conversación no encontrada');
    }
    if (
      (options?.userRole === 'AGENT' || options?.userRole === 'SALES_LEADER') &&
      options.userId &&
      conv.assignedToUserId !== options.userId
    ) {
      throw new ForbiddenException('Solo puedes enviar mensajes o modificar chats asignados a ti');
    }
    const isSandbox = this.config.get<string>('WHATSAPP_SANDBOX', 'true') === 'true';
    if (conv.channel !== ChannelType.TIKTOK && isSandbox && !conv.contact.isSandboxAuthorized) {
      throw new ForbiddenException(
        'Este número no está autorizado en Meta (sandbox). Agrégalo en Contactos y márcalo como autorizado.',
      );
    }
    if (!options?.skipDailyLimit) {
      await this.settings.checkDailyLimitOrThrow(conversationId, organizationId);
    }
    return conv;
  }

  private async ensureCampaignAssignment(
    organizationId: string,
    contactId: string,
    conversationId: string,
    knownContactCampaignId?: string | null,
    knownConvCampaignId?: string | null,
  ): Promise<void> {
    const activeCampaign = await this.prisma.campaign.findFirst({
      where: { organizationId, isActive: true },
      select: { id: true },
    });
    if (!activeCampaign) return;

    if (
      knownContactCampaignId === activeCampaign.id &&
      knownConvCampaignId === activeCampaign.id
    ) {
      return;
    }

    const ops: Array<Promise<unknown>> = [
      this.prisma.campaignContact.upsert({
        where: {
          campaignId_contactId: {
            campaignId: activeCampaign.id,
            contactId,
          },
        },
        create: {
          campaignId: activeCampaign.id,
          contactId,
        },
        update: {},
      }),
    ];

    if (knownContactCampaignId !== activeCampaign.id) {
      ops.push(
        this.prisma.contact.update({
          where: { id: contactId },
          data: { campaignId: activeCampaign.id },
        }),
      );
    }

    if (knownConvCampaignId !== activeCampaign.id) {
      ops.push(
        this.prisma.conversation.update({
          where: { id: conversationId },
          data: { campaignId: activeCampaign.id },
        }),
      );
    }

    await Promise.all(ops);
  }

  async sendMessage(params: {
    organizationId: string;
    conversationId: string;
    text: string;
    fromAi?: boolean;
    sentByUserId?: string | null;
    userRole?: string;
    replyToId?: string;
    isBroadcast?: boolean;
  }): Promise<Message> {
    const conv = await this.assertCanSendAndGetConversation(
      params.organizationId,
      params.conversationId,
      {
        userId: params.sentByUserId ?? undefined,
        userRole: params.userRole,
        skipDailyLimit: true,
      },
    );
    const lastUserMessageAt = conv.lastUserMessageAt ? new Date(conv.lastUserMessageAt) : null;

    const [, quoted] = await Promise.all([
      this.settings.checkDailyLimitOrThrow(params.conversationId, params.organizationId),
      params.replyToId
        ? this.prisma.message.findFirst({
            where: { id: params.replyToId, conversationId: params.conversationId },
          })
        : Promise.resolve(null),
    ]);

    let replyToSnapshot: Message['replyTo'];
    let replyToWamid: string | undefined;
    if (quoted) {
      replyToWamid = quoted.whatsappMessageId;
      replyToSnapshot = {
        id: quoted.id,
        text: quoted.body,
        fromUser: quoted.direction === MessageDirection.IN,
        type: quoted.type,
        mediaUrl: quoted.mediaUrl,
      };
    }

    const { messageId } =
      conv.channel === ChannelType.TIKTOK
        ? await this.tiktok.sendTextMessage(
            params.organizationId,
            conv.contact.externalHandle || conv.contact.phone,
            params.text,
          )
        : await this.whatsapp.sendTextMessage(params.organizationId, {
            to: conv.contact.phone,
            text: params.text,
            lastUserMessageAt,
            replyToWamid,
          });
    const now = new Date();
    const shouldDeactivateAi = !params.fromAi && !params.isBroadcast;
    if (shouldDeactivateAi) {
      this.cancelFidelAutoReply(params.conversationId);
    }

    const [created] = await Promise.all([
      this.prisma.message.create({
        data: {
          conversationId: params.conversationId,
          channel: conv.channel,
          direction: MessageDirection.OUT,
          type: MessageType.TEXT,
          status: MessageStatus.SENT,
          body: params.text,
          whatsappMessageId: messageId,
          whatsappTimestamp: now,
          fromAi: params.fromAi ?? false,
          sentByUserId: params.sentByUserId ?? null,
          replyToId: replyToSnapshot?.id,
        },
      }),
      shouldDeactivateAi && conv.isAiActive
        ? this.prisma.conversation.update({
            where: { id: params.conversationId },
            data: { isAiActive: false },
          })
        : Promise.resolve(null),
    ]);

    if (shouldDeactivateAi) {
      void this.fidelMcp.setSessionStatus(params.conversationId, 'HUMAN_ACTIVE');
      this.chatGateway.server?.to(`org:${params.organizationId}`)?.emit('conversation_ai_status_updated', {
        conversationId: params.conversationId,
        isAiActive: false,
      });
    }

    const msg: Message = {
      id: created.id,
      conversationId: created.conversationId,
      fromUser: false,
      text: created.body,
      timestamp: created.whatsappTimestamp.getTime(),
      fromAi: created.fromAi ?? undefined,
      status: created.status,
      replyTo: replyToSnapshot,
      isReply: !!replyToSnapshot,
    };
    this.chatGateway.emitNewMessage(params.organizationId, params.conversationId, msg, {
      broadcastSilentOrg: Boolean(params.isBroadcast),
    });
    void this.ensureCampaignAssignment(
      params.organizationId,
      conv.contact.id,
      params.conversationId,
      conv.contact.campaignId,
      conv.campaignId,
    ).catch((err) => {
      this.logger.warn(
        `No se pudo actualizar atribución de campaña en conv=${params.conversationId}: ${err?.message || err}`,
      );
    });
    return msg;
  }

  async sendMedia(params: {
    organizationId: string;
    conversationId: string;
    mediaUrl: string;
    mimeType: string;
    fileName?: string;
    sentByUserId?: string | null;
  }): Promise<Message> {
    const conv = await this.assertCanSendAndGetConversation(params.organizationId, params.conversationId);
    const lastUserMessageAt = conv.lastUserMessageAt ? new Date(conv.lastUserMessageAt) : null;

    const msgType = params.mimeType.startsWith('image/') ? MessageType.IMAGE
      : params.mimeType.startsWith('video/') ? MessageType.VIDEO
      : params.mimeType.startsWith('audio/') ? MessageType.AUDIO
      : MessageType.DOCUMENT;

    const { messageId } =
      conv.channel === ChannelType.TIKTOK
        ? await this.tiktok.sendMediaMessage(
            params.organizationId,
            conv.contact.externalHandle || conv.contact.phone,
            params.mediaUrl,
            msgType,
            params.fileName,
          )
        : await this.whatsapp.sendMediaRaw(
            params.organizationId,
            conv.contact.phone,
            params.mediaUrl,
            params.mimeType,
            params.fileName,
          );

    const now = new Date();
    const created = await this.prisma.message.create({
      data: {
        conversationId: params.conversationId,
        channel: conv.channel,
        direction: MessageDirection.OUT,
        type: msgType,
        status: MessageStatus.SENT,
        body: params.fileName || '',
        mediaUrl: params.mediaUrl,
        mimeType: params.mimeType,
        fileName: params.fileName || null,
        whatsappMessageId: messageId,
        whatsappTimestamp: now,
        fromAi: false,
        sentByUserId: params.sentByUserId ?? null,
      },
    });
    const msg: Message = {
      id: created.id,
      conversationId: created.conversationId,
      fromUser: false,
      text: created.body,
      timestamp: created.whatsappTimestamp.getTime(),
      type: created.type,
      mediaUrl: created.mediaUrl,
      mimeType: created.mimeType,
      fileName: created.fileName,
      status: created.status,
    };
    this.chatGateway.emitNewMessage(params.organizationId, params.conversationId, msg);
    void this.ensureCampaignAssignment(
      params.organizationId,
      conv.contact.id,
      params.conversationId,
      conv.contact.campaignId,
      conv.campaignId,
    ).catch((err) => {
      this.logger.warn(
        `No se pudo actualizar atribución de campaña en conv=${params.conversationId}: ${err?.message || err}`,
      );
    });
    return msg;
  }

  async sendMediaMessage(params: {
    organizationId: string;
    conversationId: string;
    file: any;
    type: MessageType;
    sentByUserId?: string | null;
    userRole?: string;
  }): Promise<Message> {
    const conv = await this.assertCanSendAndGetConversation(
      params.organizationId,
      params.conversationId,
      {
        userId: params.sentByUserId ?? undefined,
        userRole: params.userRole,
      },
    );

    const { buffer, mimetype, transcoded } = await ensureWhatsAppCompatibleVideo(
      params.file.buffer,
      params.file.mimetype,
    );
    if (mimetype.startsWith('video/') && buffer.length > WHATSAPP_VIDEO_MAX_BYTES) {
      throw new BadRequestException(
        `El video pesa ${(buffer.length / 1024 / 1024).toFixed(1)}MB incluso tras comprimirlo; ` +
          'WhatsApp no permite enviar videos de más de 16MB. Probá con un archivo más corto o de menor resolución.',
      );
    }
    const fileName = transcoded ? withMp4Extension(params.file.originalname) : params.file.originalname;

    const timestamp = Date.now();
    const path = `chats/${params.organizationId}/sent_${timestamp}_${fileName}`;
    const mediaUrl = await this.storage.uploadFile('chat-media', path, buffer, mimetype);
    if (!mediaUrl) {
      throw new BadRequestException('No se pudo subir el archivo multimedia');
    }

    const lastUserMessageAt = conv.lastUserMessageAt ? new Date(conv.lastUserMessageAt) : null;

    const { messageId } =
      conv.channel === ChannelType.TIKTOK
        ? await this.tiktok.sendMediaMessage(
            params.organizationId,
            conv.contact.externalHandle || conv.contact.phone,
            mediaUrl,
            params.type,
            fileName,
          )
        : await this.whatsapp.sendMediaMessage(params.organizationId, {
            to: conv.contact.phone,
            mediaUrl,
            type: params.type as any,
            fileName,
            lastUserMessageAt,
          });

    const now = new Date();
    const created = await this.prisma.message.create({
      data: {
        conversationId: params.conversationId,
        channel: conv.channel,
        direction: MessageDirection.OUT,
        type: params.type,
        status: MessageStatus.SENT,
        body: '',
        whatsappMessageId: messageId,
        whatsappTimestamp: now,
        fromAi: false,
        sentByUserId: params.sentByUserId ?? null,
        mediaUrl,
        mimeType: mimetype,
        fileName,
      },
    });

    const msg: Message = {
      id: created.id,
      conversationId: created.conversationId,
      fromUser: false,
      text: created.body,
      timestamp: created.whatsappTimestamp.getTime(),
      fromAi: created.fromAi ?? undefined,
      type: created.type,
      mediaUrl: created.mediaUrl,
      mimeType: created.mimeType,
      fileName: created.fileName,
    };

    this.chatGateway.emitNewMessage(params.organizationId, params.conversationId, msg);
    void this.ensureCampaignAssignment(
      params.organizationId,
      conv.contact.id,
      params.conversationId,
      conv.contact.campaignId,
      conv.campaignId,
    ).catch((err) => {
      this.logger.warn(
        `No se pudo actualizar atribución de campaña en conv=${params.conversationId}: ${err?.message || err}`,
      );
    });
    return msg;
  }

  async generateAiReply(
    organizationId: string,
    conversationId: string,
    userId?: string,
    userRole?: string,
  ): Promise<{ text: string; usedFallbackModel?: boolean }> {
    if (userRole) {
      await this.assertCanWriteConversation(conversationId, organizationId, userId, userRole);
    } else {
      await this.assertConversationInOrg(conversationId, organizationId);
    }
    
    const rows = await this.prisma.message.findMany({
      where: { conversationId },
      orderBy: { whatsappTimestamp: 'desc' },
      take: 10,
    });
    
    const recent = rows
      .reverse()
      .map((m) => (m.direction === MessageDirection.IN ? `Cliente: ${m.body}` : `Agente: ${m.body}`));
      
    const context = recent.join('\n');
    return this.ai.generateReply(organizationId, context);
  }

  emitMessageStatusUpdate(organizationId: string, conversationId: string, messageId: string, status: string): void {
    this.chatGateway.emitMessageStatusUpdate(organizationId, conversationId, messageId, status);
  }

  emitMessageDeliveryFailed(
    organizationId: string,
    payload: {
      conversationId: string;
      contactPhone: string;
      contactName: string | null;
      category: string;
      label: string;
      detail: string;
    },
  ): void {
    this.chatGateway.emitMessageDeliveryFailed(organizationId, payload);
  }

  async assignConversation(
    conversationId: string,
    organizationId: string,
    assignToUserId: string | null,
    actor?: { userId: string; role: string },
    reason?: string,
  ): Promise<void> {
    const conv = await this.prisma.conversation.findFirst({
      where: { id: conversationId, contact: { organizationId } },
    });
    if (!conv) throw new NotFoundException('Conversación no encontrada');

    const isReassignment =
      Boolean(conv.assignedToUserId) && conv.assignedToUserId !== assignToUserId;
    const isSelfAssignment =
      actor?.role === 'SALES_LEADER' &&
      assignToUserId != null &&
      assignToUserId === actor.userId &&
      conv.assignedToUserId !== assignToUserId;
    const trimmedReason = reason?.trim() || '';

    if (
      actor?.role === 'SALES_LEADER' &&
      (isReassignment || isSelfAssignment) &&
      trimmedReason.length < 3
    ) {
      throw new BadRequestException(
        'Debes indicar un motivo para asignar/reasignar este lead (mínimo 3 caracteres).',
      );
    }

    if (assignToUserId) {
      const user = await this.prisma.user.findFirst({
        where: { id: assignToUserId, organizationId },
      });
      if (!user) throw new BadRequestException('Usuario no encontrado en esta organización');
    }

    await this.prisma.conversation.update({
      where: { id: conversationId },
      data: {
        assignedToUserId: assignToUserId,
        assignedAt: assignToUserId ? new Date() : null,
      },
    });

    if (actor?.userId && conv.assignedToUserId !== assignToUserId) {
      await this.prisma.conversationAssignmentLog.create({
        data: {
          conversationId,
          fromUserId: conv.assignedToUserId,
          toUserId: assignToUserId,
          reassignedByUserId: actor.userId,
          reason: trimmedReason || 'manual',
        },
      });
    }

    this.chatGateway.emitConversationAssigned(
      organizationId,
      conversationId,
      assignToUserId || '',
    );
  }

  private async assertConversationAccess(
    conversationId: string,
    organizationId: string,
    userId?: string,
    userRole?: string,
  ): Promise<void> {
    const conv = await this.prisma.conversation.findFirst({
      where: { id: conversationId, contact: { organizationId } },
      select: { id: true, assignedToUserId: true },
    });
    if (!conv) throw new NotFoundException('Conversación no encontrada');

    if (userRole === 'AGENT' && userId && conv.assignedToUserId !== userId) {
      throw new ForbiddenException('No tienes acceso a esta conversación');
    }
  }

  private async assertCanWriteConversation(
    conversationId: string,
    organizationId: string,
    userId?: string,
    userRole?: string,
  ): Promise<void> {
    const conv = await this.prisma.conversation.findFirst({
      where: { id: conversationId, contact: { organizationId } },
      select: { id: true, assignedToUserId: true },
    });
    if (!conv) throw new NotFoundException('Conversación no encontrada');

    if (
      (userRole === 'AGENT' || userRole === 'SALES_LEADER') &&
      userId &&
      conv.assignedToUserId !== userId
    ) {
      throw new ForbiddenException('Solo puedes enviar mensajes o modificar chats asignados a ti');
    }
  }

  private readonly fidelDebounceTimers = new Map<string, NodeJS.Timeout>();
  private readonly conversationIntelCache = new Map<string, any>();
  private readonly processedIncomingMsgIds = new Set<string>();
  private readonly executingFidelConversations = new Set<string>();
  private readonly repliedIncomingMsgIds = new Set<string>();
  private readonly failedReplyAttempts = new Map<string, { count: number; nextRetryAt: number }>();
  private readonly startedAt = new Date();
  private remotePollerTimer: NodeJS.Timeout | null = null;
  private isPollingRemote = false;
  private followUpPollerTimer: NodeJS.Timeout | null = null;
  private isPollingFollowUps = false;

  onModuleInit(): void {
    this.remotePollerTimer = setInterval(() => {
      void this.pollRemoteIncomingMessages();
    }, 2500);
    this.followUpPollerTimer = setInterval(() => {
      void this.pollFidelFollowUps();
    }, 60_000);
  }

  onModuleDestroy(): void {
    if (this.remotePollerTimer) {
      clearInterval(this.remotePollerTimer);
      this.remotePollerTimer = null;
    }
    if (this.followUpPollerTimer) {
      clearInterval(this.followUpPollerTimer);
      this.followUpPollerTimer = null;
    }
    for (const timer of this.fidelDebounceTimers.values()) {
      clearTimeout(timer);
    }
    this.fidelDebounceTimers.clear();
  }

  private async pollFidelFollowUps(): Promise<void> {
    if (this.isPollingFollowUps) return;
    this.isPollingFollowUps = true;
    try {
      const dueFollowUps = await this.fidelMcp.evaluateFollowUps(10);
      for (const item of dueFollowUps) {
        const conversationId = item.sessionId;
        if (!conversationId || !item.messageText?.trim()) continue;
        if (
          this.executingFidelConversations.has(conversationId) ||
          this.fidelDebounceTimers.has(conversationId)
        ) {
          continue;
        }

        const conv = await this.prisma.conversation.findUnique({
          where: { id: conversationId },
          include: {
            contact: true,
            messages: {
              orderBy: { whatsappTimestamp: 'desc' },
              take: 1,
            },
          },
        });
        if (!conv || !conv.contact || conv.isAiActive !== true) continue;
        if (!this.window24h.canSendFreeMessage(conv.lastUserMessageAt)) continue;

        const lastMsg = conv.messages[0];
        if (!lastMsg || lastMsg.direction !== MessageDirection.OUT) {
          continue;
        }
        if (lastMsg.fromAi !== true) {
          const isBroadcastMsg =
            Boolean(lastMsg.metaTemplateName) ||
            Boolean(
              await this.prisma.broadcastLog.findUnique({
                where: { messageId: lastMsg.id },
                select: { id: true },
              }),
            );
          if (!isBroadcastMsg) {
            continue;
          }
        }

        const text = item.messageText.trim();
        let wamid = `fidel_followup_${item.stage}_${Date.now()}_${Math.random().toString(36).substring(7)}`;
        try {
          const sent =
            conv.channel === ChannelType.TIKTOK
              ? await this.tiktok.sendTextMessage(
                  conv.contact.organizationId,
                  conv.contact.externalHandle || conv.contact.phone,
                  text,
                )
              : await this.whatsapp.sendTextMessageRaw(
                  conv.contact.organizationId,
                  conv.contact.phone,
                  text,
                );
          if (sent?.messageId) wamid = sent.messageId;
        } catch (err: any) {
          this.logger.warn(
            `Seguimiento saliente omitido/fallido (${err?.message || err}), guardando localmente`,
          );
        }

        const created = await this.prisma.message.create({
          data: {
            conversationId,
            channel: conv.channel,
            direction: MessageDirection.OUT,
            type: MessageType.TEXT,
            status: MessageStatus.SENT,
            body: text,
            fromAi: true,
            whatsappMessageId: wamid,
            whatsappTimestamp: new Date(),
          },
        });

        this.chatGateway.emitNewMessage(conv.contact.organizationId, conversationId, {
          id: created.id,
          conversationId,
          fromUser: false,
          text,
          timestamp: created.whatsappTimestamp.getTime(),
          type: MessageType.TEXT,
          fromAi: true,
          status: MessageStatus.SENT,
        } as any);

        this.logger.log(
          `⏰ Seguimiento etapa ${item.stage}/3 enviado para conv=${conversationId}`,
        );
      }
    } catch {
      // Silenciar errores transitorios de polling
    } finally {
      this.isPollingFollowUps = false;
    }
  }

  private async pollRemoteIncomingMessages(): Promise<void> {
    if (this.isPollingRemote) return;
    this.isPollingRemote = true;
    try {
      const recentCutoff = new Date(Date.now() - 60 * 60_000);
      const convs = await this.prisma.conversation.findMany({
        where: {
          OR: [
            { isAiActive: true },
            { lastUserMessageAt: { gte: recentCutoff } },
          ],
        },
        include: {
          contact: true,
          messages: {
            orderBy: { whatsappTimestamp: 'desc' },
            take: 1,
          },
        },
      });

      for (const conv of convs) {
        const lastMsg = conv.messages[0];
        if (!lastMsg) continue;
        if (lastMsg.direction !== MessageDirection.IN) continue;
        if (lastMsg.createdAt < recentCutoff) continue;

        if (!this.processedIncomingMsgIds.has(lastMsg.id)) {
          this.processedIncomingMsgIds.add(lastMsg.id);
          if (lastMsg.createdAt >= this.startedAt) {
            this.chatGateway.emitNewMessage(conv.contact.organizationId, conv.id, {
              id: lastMsg.id,
              conversationId: conv.id,
              fromUser: true,
              text: lastMsg.body,
              timestamp: lastMsg.whatsappTimestamp.getTime(),
              mediaUrl: lastMsg.mediaUrl,
              mimeType: lastMsg.mimeType,
              fileName: lastMsg.fileName,
              type: lastMsg.type,
              status: lastMsg.status,
            } as any);
          }
        }

        // Recuperar mensajes pendientes de respuesta (ej. tras timeout o reinicio del servidor)
        const pendingAgeMs = Date.now() - lastMsg.createdAt.getTime();
        const attemptInfo = this.failedReplyAttempts.get(lastMsg.id);
        const waitingBackoff = attemptInfo ? Date.now() < attemptInfo.nextRetryAt : false;
        if (
          conv.isAiActive === true &&
          pendingAgeMs >= 8_000 &&
          !waitingBackoff &&
          !this.repliedIncomingMsgIds.has(lastMsg.id) &&
          !this.executingFidelConversations.has(conv.id) &&
          !this.fidelDebounceTimers.has(conv.id)
        ) {
          this.logger.log(
            `Mensaje pendiente detectado (${Math.round(pendingAgeMs / 1000)}s) en conv=${conv.id}. Disparando Fidel...`,
          );
          this.triggerFidelAutoReply(conv.contact.organizationId, conv.id, conv.contact.phone, 500);
        }
      }
    } catch (err) {
      // Silenciar errores transitorios de red en polling
    } finally {
      this.isPollingRemote = false;
    }
  }

  private isOptOutMessage(text?: string | null): boolean {
    const norm = (text || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    if (!norm) return false;

    if (
      /^(stop|unsubscribe|baja|darme de baja|darse de baja|salir|cancelar suscripcion|cancelar mensajes)$/.test(
        norm,
      )
    ) {
      return true;
    }

    return /\b(no\s+(deseo|quiero)\s+recibir\s+mas\s+(mensajes\w*|informacion|notificaciones|promociones|publicidad)|no\s+recibir\s+mas\s+(mensajes\w*|informacion|notificaciones|promociones)|ya\s+no\s+(deseo|quiero)\s+(recibir\s+)?mas\s+(mensajes\w*|informacion)|no\s+me\s+(envien|manden|escriban)\s+mas(\s+mensajes\w*|\s+informacion)?|dejen\s+de\s+(escribir\w*|enviar\w*|mandar\w*|molestar\w*)|ya\s+no\s+me\s+(escriban|envien|manden)|dar(me)?\s+de\s+baja|eliminar\s+mi\s+(numero|contacto)|borren\s+mi\s+(numero|contacto))\b/.test(
      norm,
    );
  }

  cancelFidelAutoReply(conversationId: string): void {
    const existing = this.fidelDebounceTimers.get(conversationId);
    if (existing) {
      clearTimeout(existing);
      this.fidelDebounceTimers.delete(conversationId);
    }
  }

  triggerFidelAutoReply(organizationId: string, conversationId: string, contactPhone: string, delayMs = 3000): void {
    this.cancelFidelAutoReply(conversationId);

    const timer = setTimeout(async () => {
      this.fidelDebounceTimers.delete(conversationId);
      try {
        await this.executeFidelReply(organizationId, conversationId, contactPhone);
      } catch (err) {
        this.logger.error(`Error en respuesta automática de Fidel para conv=${conversationId}:`, err);
      }
    }, delayMs);

    this.fidelDebounceTimers.set(conversationId, timer);
  }

  async executeFidelReply(organizationId: string, conversationId: string, contactPhone: string): Promise<Message | null> {
    // 0. Bloqueo de concurrencia: si ya se está procesando un turno para esta conversación, evitar ejecuciones simultáneas
    if (this.executingFidelConversations.has(conversationId)) {
      this.logger.log(`Fidel omitido: ya hay una ejecución en curso para conv=${conversationId}`);
      return null;
    }

    const conv = await this.prisma.conversation.findUnique({
      where: { id: conversationId },
      include: {
        contact: { select: { organizationId: true, phone: true, externalHandle: true } },
        campaign: { select: { name: true } },
      },
    });
    if (!conv || !conv.isAiActive) {
      this.logger.log(`Fidel omitido: la conversación ${conversationId} tiene isAiActive=false`);
      return null;
    }

    const resolvedOrgId = conv.contact?.organizationId || organizationId;
    const resolvedPhone = conv.contact?.phone || contactPhone;

    const rows = await this.prisma.message.findMany({
      where: { conversationId },
      orderBy: { whatsappTimestamp: 'desc' },
      take: 10,
    });

    if (!rows.length) return null;

    const ordered = [...rows].reverse();

    // 1. Si el último mensaje absoluto ya es OUT, significa que el sistema o un asesor ya respondió
    const lastMessage = ordered[ordered.length - 1];
    if (lastMessage && lastMessage.direction === MessageDirection.OUT) {
      this.logger.log(`Fidel omitido: el último mensaje ya es de salida (OUT) en conv=${conversationId}`);
      return null;
    }

    // 2. Encontrar el último mensaje entrante (IN) del cliente
    const lastInIndex = ordered.map((m) => m.direction).lastIndexOf(MessageDirection.IN);
    if (lastInIndex === -1) return null;
    const lastIn = ordered[lastInIndex];
    const customerMessage = lastIn?.body || '';
    const isAudioMessage =
      lastIn?.type === MessageType.AUDIO && Boolean(lastIn?.mediaUrl);
    if (!customerMessage.trim() && !isAudioMessage) return null;

    // 3. Si ya respondimos a este mensaje entrante específicamente, omitir
    if (this.repliedIncomingMsgIds.has(lastIn.id)) {
      this.logger.log(`Fidel omitido: el mensaje entrante ${lastIn.id} ya fue respondido previamente`);
      return null;
    }

    // 4. Si existe algún mensaje OUT posterior a este lastIn, omitir
    const alreadyReplied = ordered.slice(lastInIndex + 1).some((m) => m.direction === MessageDirection.OUT);
    if (alreadyReplied) {
      this.logger.log(`Fidel omitido: ya existe una respuesta saliente posterior a lastIn en conv=${conversationId}`);
      return null;
    }

    // Registrar ejecución en curso (sin marcar aún como respondido hasta confirmar respuesta exitosa)
    this.executingFidelConversations.add(conversationId);
    const markAsReplied = () => {
      this.repliedIncomingMsgIds.add(lastIn.id);
      this.failedReplyAttempts.delete(lastIn.id);
      if (this.repliedIncomingMsgIds.size > 2000) {
        this.repliedIncomingMsgIds.clear();
      }
    };
    const registerFailure = () => {
      const prev = this.failedReplyAttempts.get(lastIn.id);
      const nextCount = (prev?.count ?? 0) + 1;
      if (nextCount >= 3) {
        this.logger.warn(`Fidel agotó 3 reintentos para msg=${lastIn.id} en conv=${conversationId}`);
        markAsReplied();
      } else {
        const delayMs = nextCount === 1 ? 30_000 : 120_000;
        this.failedReplyAttempts.set(lastIn.id, {
          count: nextCount,
          nextRetryAt: Date.now() + delayMs,
        });
      }
    };

    try {
      const recent = ordered.map((m) =>
        m.direction === MessageDirection.IN ? `Cliente: ${m.body}` : `Fidel: ${m.body}`,
      );
      const context = recent.join('\n');

      let replyText = '';

      try {
        const inTraining = await this.isConversationInTrainingMode(conversationId, resolvedOrgId);

        if (!inTraining && this.isOptOutMessage(customerMessage)) {
          await this.prisma.conversation.update({
            where: { id: conversationId },
            data: { isAiActive: false },
          });
          await this.prisma.contact.updateMany({
            where: { id: conv.contactId },
            data: { interestStatus: 'NOT_INTERESTED', interestRespondedAt: new Date() },
          });
          void this.fidelMcp.setSessionStatus(conversationId, 'CLOSED');
          this.chatGateway.server?.to(`org:${resolvedOrgId}`)?.emit('conversation_ai_status_updated', {
            conversationId,
            isAiActive: false,
          });
          replyText =
            'Entendido, hemos registrado tu solicitud y ya no recibirás más mensajes por este medio. ¡Que tengas un excelente día!';
        } else {
          const msgWithRef = ordered.find((m) => (m as any).referral);
          const adRef = ((conv.adReferral as any) || (msgWithRef as any)?.referral || null) as Record<
            string,
            any
          > | null;
          const welcomeText =
            typeof adRef?.welcome_message === 'string'
              ? adRef.welcome_message
              : adRef?.welcome_message?.text;
          const adContext =
            !inTraining && (adRef || conv.campaign?.name)
              ? {
                  sourceId: adRef?.source_id || undefined,
                  headline: adRef?.headline || undefined,
                  body: adRef?.body || undefined,
                  welcomeText: welcomeText || undefined,
                  imageUrl: adRef?.image_url || adRef?.thumbnail_url || undefined,
                  campaignName: conv.campaign?.name || undefined,
                }
              : undefined;

          let broadcastContext: string | undefined;
          if (!inTraining) {
            const prevOut = [...ordered.slice(0, lastInIndex)]
              .reverse()
              .find((m) => m.direction === MessageDirection.OUT);
            if (prevOut && prevOut.fromAi !== true) {
              const broadcastEntry = await this.prisma.broadcastLog.findUnique({
                where: { messageId: prevOut.id },
                select: { id: true, title: true },
              });
              if (prevOut.metaTemplateName || broadcastEntry) {
                const titlePrefix = broadcastEntry?.title
                  ? `[Campaña masiva: ${broadcastEntry.title}] `
                  : prevOut.metaTemplateName
                    ? `[Plantilla masiva: ${prevOut.metaTemplateName}] `
                    : '[Envío masivo] ';
                broadcastContext = `${titlePrefix}${prevOut.body}`.trim();
              }
            }
          }

          // Consumir Fidel MCP Server (Cerebro Central comercial o Entrenamiento)
          const turnPayload = {
            conversationId,
            message: customerMessage || undefined,
            audioUrl: isAudioMessage ? lastIn.mediaUrl || undefined : undefined,
            audioMimeType: isAudioMessage
              ? (lastIn as any).mimeType || undefined
              : undefined,
            trainingMode: inTraining,
            trainerName: 'Entrenador',
            adContext,
            broadcastContext,
          };
          let mcpResult = await this.fidelMcp.sendTurn(turnPayload);

          // Si en Nextline conv.isAiActive === true (ej. tras un envío masivo o reactivación global)
          // pero Fidel MCP quedó con un estado anterior HUMAN_ACTIVE (no CLOSED), sincronizar a AI_ACTIVE y reintentar.
          if (!inTraining && mcpResult.ignoredByAi && mcpResult.status !== 'CLOSED') {
            this.logger.log(
              `Sincronizando sesión Fidel MCP a AI_ACTIVE para conv=${conversationId} (isAiActive=true en BD)`,
            );
            await this.fidelMcp.setSessionStatus(conversationId, 'AI_ACTIVE');
            mcpResult = await this.fidelMcp.sendTurn(turnPayload);
          }

          if (isAudioMessage && mcpResult.transcribedText?.trim() && !customerMessage.trim()) {
            try {
              await this.prisma.message.update({
                where: { id: lastIn.id },
                data: { body: mcpResult.transcribedText.trim() },
              });
            } catch {
              // No bloquear respuesta de Fidel si falla guardar la transcripción en UI
            }
          }

          if (!inTraining && (mcpResult.optedOut === true || mcpResult.status === 'CLOSED')) {
            await this.prisma.conversation.update({
              where: { id: conversationId },
              data: { isAiActive: false },
            });
            await this.prisma.contact.updateMany({
              where: { id: conv.contactId },
              data: { interestStatus: 'NOT_INTERESTED', interestRespondedAt: new Date() },
            });
            this.chatGateway.server?.to(`org:${resolvedOrgId}`)?.emit('conversation_ai_status_updated', {
              conversationId,
              isAiActive: false,
            });
          }

          if (mcpResult.ignoredByAi || !mcpResult.replyText) {
            this.logger.log(`Fidel MCP omitió respuesta (${mcpResult.status}) para conv=${conversationId}`);
            if (mcpResult.ignoredByAi) {
              markAsReplied();
            } else {
              registerFailure();
            }
            return null;
          }

          replyText = mcpResult.replyText.trim();

          if (mcpResult.learnedRule) {
            this.chatGateway.server?.to(`org:${resolvedOrgId}`)?.emit('fidel_rule_learned', {
              conversationId,
              rule: mcpResult.learnedRule,
            });
          }

          const shouldAutoAssign =
            !inTraining &&
            !conv.assignedToUserId &&
            mcpResult.status !== 'CLOSED' &&
            (mcpResult.handoffRequested === true ||
              mcpResult.intentLevel === 'ALTO' ||
              mcpResult.handoffCategory === 'SUPPORT_OR_FRICTION');

          if (shouldAutoAssign) {
            try {
              await this.leadAssignment.assignByFidelRouting(conversationId, resolvedOrgId, {
                detectedProductKey: mcpResult.detectedProductKey,
                handoffCategory: mcpResult.handoffCategory,
              });
            } catch (assignErr: any) {
              this.logger.warn(
                `No se pudo auto-asignar conversación ${conversationId}: ${assignErr?.message || assignErr}`,
              );
            }
          }

          // Guardar en caché el resultado enriquecido del turno comercial
          const intelPayload = {
            conversationId,
            sessionId: conversationId,
            intentLevel: mcpResult.intentLevel,
            intentJustification: mcpResult.intentJustification,
            detectedProductKey: mcpResult.detectedProductKey,
            activeProductKey: mcpResult.detectedProductKey,
            extractedFields: mcpResult.extractedFields,
            mcpExecutions: mcpResult.mcpExecutions,
            nextAction: mcpResult.nextAction,
            incrementalSummary: mcpResult.incrementalSummary,
            status: mcpResult.status,
            timestamp: Date.now(),
          };
          this.conversationIntelCache.set(conversationId, intelPayload);

          // Emitir inteligencia comercial del turno vía WebSocket para la Ficha MCP en ChatControl-Front
          this.chatGateway.server?.to(`org:${resolvedOrgId}`)?.emit('fidel_mcp_intel', intelPayload);
          this.chatGateway.server?.to(`conversation:${conversationId}`)?.emit('fidel_mcp_intel', intelPayload);
        }
      } catch (err: any) {
        this.logger.error(`Error consultando a Fidel MCP para conv=${conversationId}:`, err);
        try {
          const fallback = await this.ai.generateReply(resolvedOrgId, context);
          replyText = fallback.text?.trim() || '';
        } catch {
          registerFailure();
          return null;
        }
      }

      if (!replyText) {
        registerFailure();
        return null;
      }

      // 5. DOBLE CHECK EN BD: Si otra instancia o proceso respondió mientras Fidel MCP pensaba, abortar envío
      const concurrentOut = await this.prisma.message.findFirst({
        where: {
          conversationId,
          direction: MessageDirection.OUT,
          whatsappTimestamp: { gte: lastIn.whatsappTimestamp },
        },
        select: { id: true },
      });
      if (concurrentOut) {
        markAsReplied();
        this.logger.warn(`Fidel cancelado por doble check: otra respuesta ya fue enviada para conv=${conversationId}`);
        return null;
      }

      let wamid = `fidel_${Date.now()}_${Math.random().toString(36).substring(7)}`;

      // Enviar saliente por el canal correspondiente (WhatsApp Cloud API o TikTok)
      try {
        const sent =
          conv.channel === ChannelType.TIKTOK
            ? await this.tiktok.sendTextMessage(
                resolvedOrgId,
                conv.contact.externalHandle || resolvedPhone,
                replyText,
              )
            : await this.whatsapp.sendTextMessageRaw(resolvedOrgId, resolvedPhone, replyText);
        if (sent?.messageId) wamid = sent.messageId;
      } catch (err: any) {
        this.logger.warn(`Envío saliente omitido/fallido (${err?.message || err}), guardando localmente`);
      }

      const created = await this.prisma.message.create({
        data: {
          conversationId,
          channel: conv.channel,
          direction: MessageDirection.OUT,
          type: MessageType.TEXT,
          status: MessageStatus.SENT,
          body: replyText,
          fromAi: true,
          whatsappMessageId: wamid,
          whatsappTimestamp: new Date(),
        },
      });
      markAsReplied();

      const msgPayload: any = {
        id: created.id,
        conversationId,
        fromUser: false,
        text: replyText,
        timestamp: created.whatsappTimestamp.getTime(),
        type: MessageType.TEXT,
        fromAi: true,
        status: MessageStatus.SENT,
      };

      this.chatGateway.emitNewMessage(resolvedOrgId, conversationId, msgPayload);
      return created as any;
    } finally {
      this.executingFidelConversations.delete(conversationId);
    }
  }

  async setConversationAiActive(
    conversationId: string,
    organizationId: string,
    isAiActive: boolean,
    userId?: string,
    userRole?: string,
  ): Promise<boolean> {
    if (userRole) {
      await this.assertCanWriteConversation(conversationId, organizationId, userId, userRole);
    } else {
      await this.assertConversationInOrg(conversationId, organizationId);
    }
    if (!isAiActive) {
      this.cancelFidelAutoReply(conversationId);
      void this.fidelMcp.setSessionStatus(conversationId, 'HUMAN_ACTIVE');
    } else {
      void this.fidelMcp.setSessionStatus(conversationId, 'AI_ACTIVE');
      const lastMsg = await this.prisma.message.findFirst({
        where: { conversationId },
        orderBy: { whatsappTimestamp: 'desc' },
        select: { id: true },
      });
      if (lastMsg) {
        this.processedIncomingMsgIds.add(lastMsg.id);
      }
    }
    await this.prisma.conversation.update({
      where: { id: conversationId },
      data: { isAiActive },
    });
    this.chatGateway.server?.to(`org:${organizationId}`)?.emit('conversation_ai_status_updated', {
      conversationId,
      isAiActive,
    });
    return isAiActive;
  }

  async getFidelGlobalAiStatus(organizationId: string): Promise<boolean> {
    try {
      const row = await this.prisma.organizationSetting.findUnique({
        where: { organizationId_key: { organizationId, key: 'fidel_global_ai_active' } },
      });
      return row?.value === 'true';
    } catch {
      return false;
    }
  }

  async setFidelGlobalAiStatus(
    organizationId: string,
    enabled: boolean,
    applyToExisting = false,
  ): Promise<{ enabled: boolean; updatedCount: number }> {
    await this.prisma.organizationSetting.upsert({
      where: { organizationId_key: { organizationId, key: 'fidel_global_ai_active' } },
      create: { organizationId, key: 'fidel_global_ai_active', value: String(enabled) },
      update: { value: String(enabled) },
    });

    let updatedCount = 0;
    if (applyToExisting) {
      const res = await this.prisma.conversation.updateMany({
        where: { contact: { organizationId } },
        data: { isAiActive: enabled },
      });
      updatedCount = res.count;
    }

    this.chatGateway.server?.to(`org:${organizationId}`)?.emit('fidel_global_ai_status_updated', {
      organizationId,
      enabled,
      applyToExisting,
      updatedCount,
    });

    return { enabled, updatedCount };
  }

  async getFidelConversationIntel(conversationId: string, organizationId: string) {
    await this.assertConversationInOrg(conversationId, organizationId);
    const session = await this.fidelMcp.getSessionState(conversationId);
    const cached = this.conversationIntelCache.get(conversationId);

    const activeProduct =
      cached?.detectedProductKey ||
      cached?.activeProductKey ||
      session?.activeProductKey;

    const extracted =
      session?.extractedFields && session.extractedFields.length > 0
        ? session.extractedFields
        : (cached?.extractedFields || []);

    return {
      ok: true,
      conversationId,
      intel: session || cached
        ? {
            status: session?.status || cached?.status || 'AI_ACTIVE',
            activeProductKey: activeProduct,
            detectedProductKey: activeProduct,
            intentLevel: cached?.intentLevel || (session?.messagesCount && session.messagesCount > 0 ? 'MEDIO' : undefined),
            intentJustification: cached?.intentJustification || (activeProduct === 'custom_software' ? 'Interés en desarrollo a la medida de software con IA.' : undefined),
            extractedFields: extracted,
            mcpExecutions: cached?.mcpExecutions || [],
            nextAction: cached?.nextAction,
            incrementalSummary: session?.incrementalSummary || cached?.incrementalSummary || '',
            messagesCount: session?.messagesCount ?? cached?.messagesCount ?? 0,
            timestamp: cached?.timestamp || Date.now(),
          }
        : null,
    };
  }

  private async getTrainingConversationIds(organizationId: string): Promise<string[]> {
    try {
      const row = await this.prisma.organizationSetting.findUnique({
        where: { organizationId_key: { organizationId, key: 'fidel_training_conversations' } },
      });
      if (!row?.value) return [];
      const parsed = JSON.parse(row.value);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  async isConversationInTrainingMode(conversationId: string, organizationId: string): Promise<boolean> {
    const ids = await this.getTrainingConversationIds(organizationId);
    return ids.includes(conversationId);
  }

  async setConversationTrainingMode(
    conversationId: string,
    organizationId: string,
    isTrainingMode: boolean,
  ): Promise<{ isTrainingMode: boolean; isAiActive: boolean }> {
    await this.assertConversationInOrg(conversationId, organizationId);
    const currentIds = await this.getTrainingConversationIds(organizationId);
    const nextIds = isTrainingMode
      ? Array.from(new Set([...currentIds, conversationId]))
      : currentIds.filter((id) => id !== conversationId);

    await this.prisma.organizationSetting.upsert({
      where: { organizationId_key: { organizationId, key: 'fidel_training_conversations' } },
      create: {
        organizationId,
        key: 'fidel_training_conversations',
        value: JSON.stringify(nextIds),
      },
      update: {
        value: JSON.stringify(nextIds),
      },
    });

    let isAiActive = false;
    if (isTrainingMode) {
      isAiActive = await this.setConversationAiActive(conversationId, organizationId, true);
    } else {
      const c = await this.prisma.conversation.findUnique({
        where: { id: conversationId },
        select: { isAiActive: true },
      });
      isAiActive = c?.isAiActive ?? false;
    }

    this.chatGateway.server?.to(`org:${organizationId}`)?.emit('conversation_training_status_updated', {
      conversationId,
      isTrainingMode,
      isAiActive,
    });

    return { isTrainingMode, isAiActive };
  }

  async getFidelRules(_organizationId: string) {
    return this.fidelMcp.listTrainingRules();
  }

  async addFidelRule(
    organizationId: string,
    params: { instruction: string; category?: string; sourceFeedback?: string; createdByName?: string },
  ) {
    const rule = await this.fidelMcp.createTrainingRule(params);
    this.chatGateway.server?.to(`org:${organizationId}`)?.emit('fidel_rule_learned', { rule });
    return rule;
  }

  async toggleFidelRule(_organizationId: string, ruleId: string, isActive: boolean) {
    return this.fidelMcp.toggleTrainingRule(ruleId, isActive);
  }

  async deleteFidelRule(_organizationId: string, ruleId: string) {
    return this.fidelMcp.deleteTrainingRule(ruleId);
  }

  async runSandboxTrainingTurn(
    organizationId: string,
    history: Array<{ role: 'trainer' | 'fidel'; text: string }>,
    message: string,
    trainerName?: string,
  ) {
    const res = await this.fidelMcp.runSandboxTrainingTurn({
      message,
      history,
      trainerName,
    });
    if (res.learnedRule) {
      this.chatGateway.server?.to(`org:${organizationId}`)?.emit('fidel_rule_learned', {
        rule: res.learnedRule,
      });
    }
    return {
      text: res.text,
      mode: res.mode,
      learnedRule: res.learnedRule,
    };
  }
}

