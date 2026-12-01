import { PrismaService } from '../prisma/prisma.service';
import { ChatService } from '../chat/chat.service';

export interface AudiencePreviewResult {
  total: number;
  unique: number;
  duplicates: number;
  invalid: number;
  blocked: number;
  conversationIds: string[];
}

/**
 * Dado un listado de contactos (puede tener contactId repetido, ej. un mismo contacto
 * en varias listas seleccionadas), calcula la vista previa de audiencia: dedupe, valida
 * teléfonos, asegura que exista una Conversation para cada contacto y cruza contra la
 * ventana de 24h/sandbox para marcar bloqueados.
 */
export async function computeAudiencePreview(
  prisma: PrismaService,
  chat: ChatService,
  organizationId: string,
  contacts: Array<{ contactId: string; phone: string }>,
  userId?: string,
  userRole?: string,
): Promise<AudiencePreviewResult> {
  const uniqueContactIds = [...new Set(contacts.map((c) => c.contactId))];
  const duplicates = contacts.length - uniqueContactIds.length;

  const windowMap = new Map<string, { canSend: boolean; isSandboxAuthorized: boolean }>();
  const conversations = await chat.getConversationsWithWindowStatus(organizationId, userId, userRole);
  for (const conv of conversations) {
    windowMap.set(conv.id, {
      canSend: conv.canSend,
      isSandboxAuthorized: conv.isSandboxAuthorized ?? false,
    });
  }

  const conversationIds: string[] = [];
  let invalid = 0;
  let blocked = 0;

  const validContactIds: string[] = [];
  for (const contactId of uniqueContactIds) {
    const entry = contacts.find((c) => c.contactId === contactId);
    const phone = entry?.phone || '';
    if (!phone || phone.replace(/\D/g, '').length < 7) {
      invalid += 1;
      continue;
    }
    validContactIds.push(contactId);
  }

  if (validContactIds.length > 0) {
    const existingConvs = await prisma.conversation.findMany({
      where: { contactId: { in: validContactIds } },
      select: { id: true, contactId: true },
    });
    const convByContact = new Map(existingConvs.map((c) => [c.contactId, c.id]));
    const missingContactIds = validContactIds.filter((id) => !convByContact.has(id));
    if (missingContactIds.length > 0) {
      const isGlobalAiActive = await chat.getFidelGlobalAiStatus(organizationId);
      await prisma.conversation.createMany({
        data: missingContactIds.map((contactId) => ({ contactId, isAiActive: isGlobalAiActive })),
      });
      const createdConvs = await prisma.conversation.findMany({
        where: { contactId: { in: missingContactIds } },
        select: { id: true, contactId: true },
      });
      for (const c of createdConvs) convByContact.set(c.contactId, c.id);
    }

    for (const contactId of validContactIds) {
      const convId = convByContact.get(contactId);
      if (!convId) continue;
      const status = windowMap.get(convId);
      if (status && !status.canSend && !status.isSandboxAuthorized) {
        blocked += 1;
      }
      conversationIds.push(convId);
    }
  }

  return {
    total: contacts.length,
    unique: uniqueContactIds.length,
    duplicates,
    invalid,
    blocked,
    conversationIds,
  };
}
