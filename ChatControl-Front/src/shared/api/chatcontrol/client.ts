/**
 * Cliente API para el backend ChatControl.
 * Tokens NUNCA se exponen aquí; el JWT se envía en Authorization.
 */

const BASE = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001';

function getToken(): string | null {
  if (typeof window === 'undefined') return null;
  return localStorage.getItem('chatcontrol_token');
}

function getRefreshToken(): string | null {
  if (typeof window === 'undefined') return null;
  return localStorage.getItem('chatcontrol_refresh_token');
}

function setTokens(access: string, refresh?: string) {
  if (typeof window === 'undefined') return;
  localStorage.setItem('chatcontrol_token', access);
  if (refresh) localStorage.setItem('chatcontrol_refresh_token', refresh);
}

export async function api<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const token = getToken();
  const headers: HeadersInit = {
    'Content-Type': 'application/json',
    ...options.headers,
  };
  if (token) (headers as Record<string, string>)['Authorization'] = `Bearer ${token}`;
  
  let res = await fetch(`${BASE}${path}`, { ...options, headers });
  
  if (res.status === 401 && path !== '/auth/login' && path !== '/auth/refresh') {
    const refreshToken = getRefreshToken();
    if (refreshToken) {
      const refreshRes = await fetch(`${BASE}/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken }),
      });
      if (refreshRes.ok) {
        const refData = await refreshRes.json();
        setTokens(refData.access_token, refData.refresh_token);
        (headers as Record<string, string>)['Authorization'] = `Bearer ${refData.access_token}`;
        // Retry the original request
        res = await fetch(`${BASE}${path}`, { ...options, headers });
      } else {
        logout();
      }
    } else {
      logout();
    }
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || data.error?.message || res.statusText);
  return data as T;
}

export type UserRole = 'SUPER_ADMIN' | 'ORG_ADMIN' | 'SALES_LEADER' | 'AGENT';

export interface MeResponse {
  id: string;
  email: string;
  displayName: string | null;
  role: UserRole;
  organizationId: string | null;
  organizationName: string | null;
  isSandbox?: boolean;
  hasCrm?: boolean;
}

// Auth: email + contraseña (usuarios en BD)
export async function login(email: string, password: string) {
  const data = await api<{ access_token: string; refresh_token: string }>('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: email.trim().toLowerCase(), password }),
  });
  setTokens(data.access_token, data.refresh_token);
  return data;
}

/** Compatibilidad MVP: teléfono + APP_LOGIN_PASSWORD (usuario seed legacy) */
export async function loginLegacy(phone: string, password: string) {
  const data = await api<{ access_token: string; refresh_token?: string }>('/auth/login-legacy', {
    method: 'POST',
    body: JSON.stringify({ phone, password }),
  });
  setTokens(data.access_token, data.refresh_token);
  return data;
}

export async function getMe(): Promise<MeResponse> {
  return api<MeResponse>('/auth/me');
}

export function logout() {
  if (typeof window !== 'undefined') {
    localStorage.removeItem('chatcontrol_token');
    localStorage.removeItem('chatcontrol_refresh_token');
    window.location.href = '/login'; // Redirect to login on logout
  }
}

export function isLoggedIn(): boolean {
  return !!getToken();
}

export interface AdReferral {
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
  welcome_message?: {
    text?: string;
    [key: string]: any;
  } | string;
  [key: string]: any;
}

// Chat
export interface Conversation {
  id: string;
  phone: string;
  name?: string;
  email?: string | null;
  tag?: string | null;
  tagId?: string | null;
  contactId?: string;
  channel?: 'WHATSAPP' | 'TIKTOK';
  externalHandle?: string | null;
  /** Solo pruebas: número autorizado en Meta (sandbox). Si false, no se puede enviar en modo sandbox. */
  isSandboxAuthorized?: boolean;
  lastUserMessageAt: number | null;
  lastMessagePreview: string;
  lastMessageAt: number;
  /** Número de mensajes entrantes no leídos. */
  unreadCount?: number;
  assignedToUserId?: string | null;
  isNewLead?: boolean;
  isAiActive?: boolean;
  adReferral?: AdReferral | null;
}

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
  referral?: AdReferral | null;
  replyTo?: {
    id: string;
    text: string;
    fromUser: boolean;
    type?: string;
    mediaUrl?: string | null;
  } | null;
  /** true si el mensaje es una respuesta a otro, aunque no podamos mostrar su contenido (ej. citó un mensaje ajeno a la plataforma). */
  isReply?: boolean;
}

/** Payload del evento WebSocket new_message (emitido por el backend al guardar un mensaje) */
export interface NewMessagePayload {
  conversationId: string;
  message: Message;
  companyId?: string;
}

export interface MessageStatusPayload {
  conversationId: string;
  messageId: string;
  status: string;
}

export async function getConversations(): Promise<Conversation[]> {
  return api<Conversation[]>('/chat/conversations');
}

export async function searchConversationsByMessage(query: string): Promise<Array<{ conversationId: string; message: string }>> {
  return api(`/chat/conversations/search?q=${encodeURIComponent(query)}`);
}

export async function getConversation(id: string): Promise<{
  ok: boolean;
  conversation: Conversation | null;
  canSend: boolean;
  windowSecondsRemaining: number;
}> {
  return api(`/chat/conversations/${id}`);
}

export async function getMessages(conversationId: string, cursor?: string): Promise<{messages: Message[], nextCursor: string | null}> {
  const q = cursor ? `?cursor=${cursor}` : '';
  return api<{messages: Message[], nextCursor: string | null}>(`/chat/conversations/${conversationId}/messages${q}`);
}

export async function getGallery(conversationId: string, cursor?: string): Promise<{ items: Message[]; nextCursor: string | null }> {
  const q = cursor ? `?cursor=${cursor}` : '';
  return api<{ items: Message[]; nextCursor: string | null }>(`/chat/conversations/${conversationId}/gallery${q}`);
}

export async function searchMessages(conversationId: string, query: string): Promise<Message[]> {
  return api<Message[]>(`/chat/conversations/${conversationId}/search?q=${encodeURIComponent(query)}`);
}

export async function markConversationAsRead(conversationId: string): Promise<void> {
  await api<{ ok: boolean }>(`/chat/conversations/${conversationId}/read`, { method: 'PATCH' });
}

export async function canSend(conversationId: string): Promise<{
  canSend: boolean;
  windowSecondsRemaining: number;
}> {
  return api(`/chat/conversations/${conversationId}/can-send`);
}

export async function sendMessage(
  conversationId: string,
  text: string,
  replyToId?: string,
): Promise<{ ok: boolean; message: Message }> {
  return api(`/chat/conversations/${conversationId}/send`, {
    method: 'POST',
    body: JSON.stringify({ text, replyToId }),
  });
}

export async function assignConversation(
  conversationId: string,
  assignToUserId: string | null,
  reason?: string,
): Promise<{ ok: boolean }> {
  return api(`/chat/conversations/${conversationId}/assign`, {
    method: 'POST',
    body: JSON.stringify({
      assignToUserId,
      ...(reason ? { reason } : {}),
    }),
  });
}

export async function backfillAssignments(): Promise<{ assigned: number; total: number }> {
  return api('/chat/conversations/backfill-assignment', { method: 'POST' });
}

export async function getNextAgent(): Promise<{ id: string; displayName: string | null; email: string } | null> {
  return api('/chat/lead-assignment/next-agent');
}

export async function sendMedia(
  conversationId: string,
  file: File,
): Promise<{ ok: boolean; message: Message }> {
  const token = getToken();
  const formData = new FormData();
  formData.append('file', file);
  const res = await fetch(`${BASE}/chat/conversations/${conversationId}/send-media`, {
    method: 'POST',
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body: formData,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ message: 'Error al enviar archivo' }));
    throw new Error(err.message || err.error?.message || 'Error al enviar archivo');
  }
  return res.json();
}

export async function generateReply(
  conversationId: string,
): Promise<{ ok: boolean; text: string; usedFallbackModel?: boolean }> {
  return api(`/chat/conversations/${conversationId}/generate-reply`, {
    method: 'POST',
  });
}

export async function toggleConversationAi(
  conversationId: string,
  isAiActive: boolean,
): Promise<{ ok: boolean; isAiActive: boolean }> {
  return api(`/chat/conversations/${conversationId}/toggle-ai`, {
    method: 'PATCH',
    body: JSON.stringify({ isAiActive }),
  });
}

export async function simulateIncomingMessage(params: {
  text: string;
  phone?: string;
  contactName?: string;
}): Promise<{ ok: boolean; simulatedMessageId: string }> {
  return api('/chat/simulator/message', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export interface FidelMcpIntel {
  sessionId?: string;
  tenantId?: string;
  status?: string;
  activeProductKey?: string;
  intentLevel?: 'ALTO' | 'MEDIO' | 'BAJO' | string;
  intentJustification?: string;
  detectedProductKey?: string;
  extractedFields?: Array<{ key?: string; field?: string; value?: string; status?: 'captured' | 'partial' | 'missing' | string }>;
  mcpExecutions?: Array<{ tool?: string; toolName?: string; success?: boolean; message?: string; output?: any; data?: any; timestamp?: any }>;
  nextAction?: string;
  incrementalSummary?: string;
  timestamp?: number;
}

export async function getFidelConversationIntel(
  conversationId: string,
): Promise<{ ok: boolean; conversationId: string; intel: FidelMcpIntel | null }> {
  return api(`/chat/conversations/${conversationId}/fidel-intel`, {
    method: 'GET',
  });
}

export async function getFidelGlobalAiStatus(): Promise<{ ok: boolean; enabled: boolean }> {
  return api('/chat/fidel-global');
}

export async function setFidelGlobalAiStatus(
  enabled: boolean,
  applyToExisting?: boolean,
): Promise<{ ok: boolean; enabled: boolean; updatedCount?: number }> {
  return api('/chat/fidel-global', {
    method: 'POST',
    body: JSON.stringify({ enabled, applyToExisting }),
  });
}

// Broadcast (Mensajes Masivos)
export interface BroadcastContact {
  id: string;
  contactId: string;
  phone: string;
  name?: string;
  canSend: boolean;
  windowSecondsRemaining: number;
  lastMessagePreview: string;
  lastMessageAt: number;
  isSandboxAuthorized: boolean;
}

export interface BroadcastTemplateHeader {
  format: 'TEXT' | 'IMAGE' | 'VIDEO' | 'DOCUMENT';
  variables: string[];
}

export interface BroadcastTemplateButton {
  index: number;
  type: string;
  text: string;
  url?: string;
  phoneNumber?: string;
  dynamic?: boolean;
}

export interface BroadcastTemplate {
  id: string;
  name: string;
  body: string;
  variables: string[];
  header?: BroadcastTemplateHeader;
  buttons?: BroadcastTemplateButton[];
}

export type BroadcastMessageType = 'manual' | 'template' | 'ia';

export interface BroadcastContactsPage {
  contacts: BroadcastContact[];
  nextCursor: string | null;
  total: number;
}

export async function getBroadcastContacts(params?: { cursor?: string; limit?: number; q?: string; campaignIds?: string[]; tagIds?: string[]; interestStatus?: string }): Promise<BroadcastContactsPage> {
  const qs = new URLSearchParams();
  if (params?.interestStatus) qs.set('interestStatus', params.interestStatus);
  if (params?.cursor) qs.set('cursor', params.cursor);
  if (params?.limit) qs.set('limit', String(params.limit));
  if (params?.q?.trim()) qs.set('q', params.q.trim());
  if (params?.campaignIds?.length) qs.set('campaignIds', params.campaignIds.join(','));
  if (params?.tagIds?.length) qs.set('tagIds', params.tagIds.join(','));
  const query = qs.toString();
  return api<BroadcastContactsPage>(`/broadcast/contacts${query ? `?${query}` : ''}`);
}

export async function getBroadcastContactIds(params?: { q?: string; onlyCanSend?: boolean; campaignIds?: string[]; tagIds?: string[]; interestStatus?: string }): Promise<string[]> {
  const qs = new URLSearchParams();
  if (params?.interestStatus) qs.set('interestStatus', params.interestStatus);
  if (params?.q?.trim()) qs.set('q', params.q.trim());
  if (params?.onlyCanSend) qs.set('onlyCanSend', 'true');
  if (params?.campaignIds?.length) qs.set('campaignIds', params.campaignIds.join(','));
  if (params?.tagIds?.length) qs.set('tagIds', params.tagIds.join(','));
  const query = qs.toString();
  const res = await api<{ ids: string[] }>(`/broadcast/contacts/ids${query ? `?${query}` : ''}`);
  return res.ids;
}

export async function getBroadcastCampaignContactMap(
  campaignIds: string[],
): Promise<{ ok: boolean; byCampaign: Record<string, string[]> }> {
  return api('/broadcast/campaign-contacts', {
    method: 'POST',
    body: JSON.stringify({ campaignIds }),
  });
}

export async function getBroadcastTemplates(): Promise<BroadcastTemplate[]> {
  return api<BroadcastTemplate[]>('/broadcast/templates');
}

export async function generateBroadcastMessage(instruction: string): Promise<{ text: string; usedFallbackModel?: boolean }> {
  return api<{ text: string; usedFallbackModel?: boolean }>('/broadcast/generate-message', {
    method: 'POST',
    body: JSON.stringify({ instruction }),
  });
}

export async function sendBroadcast(params: {
  conversationIds: string[];
  type: BroadcastMessageType;
  text?: string;
  title?: string;
  templateId?: string;
  templateVariables?: Record<string, string>;
  templateAutoNameVariables?: string[];
  templateHeaderValue?: string;
  templateButtonVariables?: Record<string, string>;
}): Promise<{ started: true; total: number }> {
  return api('/broadcast/send', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export async function uploadBroadcastTemplateMedia(file: File, templateId?: string): Promise<{ url: string }> {
  const token = getToken();
  const formData = new FormData();
  formData.append('file', file);
  if (templateId) formData.append('templateId', templateId);

  const headers: Record<string, string> = {};
  if (token) headers['Authorization'] = `Bearer ${token}`;

  const res = await fetch(`${BASE}/broadcast/template-media`, {
    method: 'POST',
    headers,
    body: formData,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || res.statusText);
  return data;
}

export interface SavedTemplateHeaderMedia {
  mediaUrl: string;
  mimeType: string;
  fileName: string | null;
}

export async function getBroadcastTemplateMedia(templateId: string): Promise<{ saved: SavedTemplateHeaderMedia | null }> {
  return api(`/broadcast/template-media/${encodeURIComponent(templateId)}`);
}

// Contactos (sandbox: autorización manual en Meta)
export interface ContactItem {
  id: string;
  phone: string;
  name: string | null;
  email?: string | null;
  tagId?: string | null;
  tagName?: string | null;
  interestStatus?: 'INTERESTED' | 'NOT_INTERESTED' | null;
  isSandboxAuthorized: boolean;
  createdAt: number;
}

export interface ContactsPage {
  contacts: ContactItem[];
  nextCursor: string | null;
  total: number;
}

export async function getContactsList(params?: { cursor?: string; limit?: number; q?: string; campaignIds?: string[]; agentIds?: string[]; tagIds?: string[]; dateFrom?: string; dateTo?: string; interestStatus?: string }): Promise<ContactsPage> {
  const qs = new URLSearchParams();
  if (params?.interestStatus) qs.set('interestStatus', params.interestStatus);
  if (params?.cursor) qs.set('cursor', params.cursor);
  if (params?.limit) qs.set('limit', String(params.limit));
  if (params?.q?.trim()) qs.set('q', params.q.trim());
  if (params?.campaignIds?.length) qs.set('campaignIds', params.campaignIds.join(','));
  if (params?.agentIds?.length) qs.set('agentIds', params.agentIds.join(','));
  if (params?.tagIds?.length) qs.set('tagIds', params.tagIds.join(','));
  if (params?.dateFrom) qs.set('dateFrom', params.dateFrom);
  if (params?.dateTo) qs.set('dateTo', params.dateTo);
  const query = qs.toString();
  return api<ContactsPage>(`/contacts${query ? `?${query}` : ''}`);
}

export async function getContactIds(params?: { q?: string; campaignIds?: string[]; agentIds?: string[]; tagIds?: string[]; dateFrom?: string; dateTo?: string; interestStatus?: string }): Promise<string[]> {
  const qs = new URLSearchParams();
  if (params?.interestStatus) qs.set('interestStatus', params.interestStatus);
  if (params?.q?.trim()) qs.set('q', params.q.trim());
  if (params?.campaignIds?.length) qs.set('campaignIds', params.campaignIds.join(','));
  if (params?.agentIds?.length) qs.set('agentIds', params.agentIds.join(','));
  if (params?.tagIds?.length) qs.set('tagIds', params.tagIds.join(','));
  if (params?.dateFrom) qs.set('dateFrom', params.dateFrom);
  if (params?.dateTo) qs.set('dateTo', params.dateTo);
  const query = qs.toString();
  const res = await api<{ ids: string[] }>(`/contacts/ids${query ? `?${query}` : ''}`);
  return res.ids;
}

export async function getContact(id: string): Promise<{ ok: boolean; contact: ContactItem | null }> {
  return api(`/contacts/${id}`);
}

export async function createContact(params: {
  phone: string;
  name?: string;
  email?: string;
  tagId?: string | null;
  isSandboxAuthorized?: boolean;
}): Promise<{ ok: boolean; contact: ContactItem }> {
  return api('/contacts', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export async function updateContact(
  id: string,
  params: { name?: string; email?: string; tagId?: string | null; isSandboxAuthorized?: boolean },
): Promise<{ ok: boolean; contact: ContactItem }> {
  return api(`/contacts/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(params),
  });
}

export interface ImportContactsResult {
  created: number;
  updated: number;
  rejected: number;
  unmatchedTags: number;
}

export async function importContactsExcel(
  rows: Array<{ name?: string; phone: string; email?: string; tag?: string }>,
): Promise<ImportContactsResult> {
  return api('/contacts/import-excel', {
    method: 'POST',
    body: JSON.stringify({ rows }),
  });
}

// Plantillas (para Mensajes masivos > Plantilla aprobada)
export interface TemplateItem {
  id: string;
  name: string;
  body: string;
  variables: string[];
  createdAt?: number;
  updatedAt?: number;
  language?: string;
  header?: BroadcastTemplateHeader;
  buttons?: BroadcastTemplateButton[];
}

/** Plantillas aprobadas de la cuenta WhatsApp Business (Meta). Mismo formato que TemplateItem. */
export async function getTemplatesFromMeta(): Promise<TemplateItem[]> {
  return api<TemplateItem[]>('/templates/from-meta');
}

export async function getTemplatesList(): Promise<TemplateItem[]> {
  return api<TemplateItem[]>('/templates');
}

export async function getTemplate(id: string): Promise<{ ok: boolean; template: TemplateItem | null }> {
  return api(`/templates/${id}`);
}

export async function createTemplate(params: { name: string; body: string }): Promise<{ ok: boolean; template: TemplateItem }> {
  return api('/templates', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export async function updateTemplate(
  id: string,
  params: { name?: string; body?: string },
): Promise<{ ok: boolean; template: TemplateItem }> {
  return api(`/templates/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(params),
  });
}

export async function deleteTemplate(id: string): Promise<{ ok: boolean }> {
  return api(`/templates/${id}`, { method: 'DELETE' });
}

// Configuración (tier WhatsApp + modelo Gemini)
export type WhatsappTier = 'new' | 'level1' | 'level2' | 'level3' | 'excellent';

export interface SettingsData {
  whatsappTier: WhatsappTier;
  dailyLimit: number | null; // null = ilimitado
  dailyUsed: number;
  dailyRemaining: number | null; // null = ilimitado
  nextFreeAt: string | null; // ISO: cuándo baja el contador por primera vez
  geminiModel: string;
  geminiModelInUse: string;
}

export async function getSettings(): Promise<SettingsData> {
  return api<SettingsData>('/settings');
}

export async function updateSettings(body: {
  whatsappTier?: WhatsappTier;
  geminiModel?: string;
}): Promise<SettingsData> {
  return api<SettingsData>('/settings', {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
}

export async function syncWhatsappLimit(): Promise<{ whatsappTier: WhatsappTier; dailyLimit: number | null }> {
  return api<{ whatsappTier: WhatsappTier; dailyLimit: number | null }>('/whatsapp/sync-limit', {
    method: 'POST',
  });
}

// Plataforma (super admin)
export interface PlatformOrganization {
  id: string;
  name: string;
  status: string;
  hasCrm: boolean;
  whatsappPhoneNumberId: string | null;
  createdAt: string;
  _count: { users: number; contacts: number };
}

export async function getPlatformOrganizations(): Promise<PlatformOrganization[]> {
  return api<PlatformOrganization[]>('/platform/organizations');
}

export interface CreatePlatformOrganizationBody {
  name: string;
  adminEmail?: string;
  adminPassword?: string;
  adminDisplayName?: string;
  hasCrm?: boolean;
}

export async function createPlatformOrganization(
  body: CreatePlatformOrganizationBody,
): Promise<{
  id: string;
  name: string;
  status: string;
  createdAt: string;
  firstAdmin?: { id: string; email: string; displayName: string | null; role: string };
}> {
  return api('/platform/organizations', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export async function bootstrapPlatformOrganizationFirstAdmin(
  organizationId: string,
  body: { email: string; password: string; displayName?: string },
): Promise<{ id: string; email: string; displayName: string | null; role: string }> {
  return api(`/platform/organizations/${organizationId}/first-admin`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export async function setPlatformOrganizationStatus(
  id: string,
  status: 'ACTIVE' | 'SUSPENDED',
): Promise<{ id: string; name: string; status: string }> {
  return api(`/platform/organizations/${id}/status`, {
    method: 'PATCH',
    body: JSON.stringify({ status }),
  });
}

export async function setPlatformOrganizationCrm(
  id: string,
  hasCrm: boolean,
): Promise<{ id: string; name: string; hasCrm: boolean }> {
  return api(`/platform/organizations/${id}/crm`, {
    method: 'PATCH',
    body: JSON.stringify({ hasCrm }),
  });
}

export async function renamePlatformOrganization(
  id: string,
  name: string,
): Promise<{ id: string; name: string; status: string }> {
  return api(`/platform/organizations/${id}/rename`, {
    method: 'PATCH',
    body: JSON.stringify({ name }),
  });
}

export async function resetPlatformAdminPassword(
  organizationId: string,
  newPassword: string,
): Promise<{ success: boolean; adminEmail: string }> {
  return api(`/platform/organizations/${organizationId}/reset-admin-password`, {
    method: 'PATCH',
    body: JSON.stringify({ newPassword }),
  });
}

export interface PlatformAuditLogRow {
  id: string;
  action: string;
  targetOrganizationId: string | null;
  metadata: unknown;
  createdAt: string;
  actor: { id: string; email: string; displayName: string | null };
}

export async function getPlatformAuditLogs(params?: {
  organizationId?: string;
  take?: number;
}): Promise<PlatformAuditLogRow[]> {
  const q = new URLSearchParams();
  if (params?.organizationId) q.set('organizationId', params.organizationId);
  if (params?.take != null) q.set('take', String(params.take));
  const suffix = q.toString() ? `?${q}` : '';
  return api<PlatformAuditLogRow[]>(`/platform/audit-logs${suffix}`);
}

export interface OrgOutboundAuditRow {
  id: string;
  conversationId: string;
  contactPhone: string;
  contactName: string | null;
  bodyPreview: string;
  fromAi: boolean;
  whatsappTimestamp: number;
  sentBy: { id: string; email: string; displayName: string | null } | null;
}

export interface LeadAssignmentAgents {
  agentIds: string[];
  awsAgentId?: string | null;
  softwareAgentId?: string | null;
}

export async function getLeadAssignmentEnabled(): Promise<{ enabled: boolean }> {
  return api<{ enabled: boolean }>('/org/integrations/lead-assignment-enabled');
}

export async function updateLeadAssignmentEnabled(
  enabled: boolean,
  securityKey?: string,
): Promise<{ enabled: boolean }> {
  return api<{ enabled: boolean }>('/org/integrations/lead-assignment-enabled', {
    method: 'PATCH',
    body: JSON.stringify({ enabled, securityKey }),
  });
}

export async function getLeadAssignmentAgents(): Promise<LeadAssignmentAgents> {
  return api<LeadAssignmentAgents>('/org/integrations/lead-assignment');
}

export async function updateLeadAssignmentAgents(
  agentIds: string[],
  specialists?: { awsAgentId?: string | null; softwareAgentId?: string | null },
  securityKey?: string,
): Promise<LeadAssignmentAgents> {
  return api<LeadAssignmentAgents>('/org/integrations/lead-assignment', {
    method: 'PATCH',
    body: JSON.stringify({ agentIds, ...(specialists || {}), securityKey }),
  });
}

export async function getOrgAuditOutbound(take?: number): Promise<OrgOutboundAuditRow[]> {
  const q = take != null ? `?take=${take}` : '';
  return api<OrgOutboundAuditRow[]>(`/org/audit/outbound${q}`);
}

// Integraciones (ORG_ADMIN)
export interface IntegrationStatus {
  hasWhatsappToken: boolean;
  hasGeminiKey: boolean;
  whatsappPhoneNumberId: string | null;
  hasWhatsappBusinessAccountId: boolean;
  hasTiktokCredentials: boolean;
  hasTiktokAuth: boolean;
  tiktokBusinessId: string | null;
  tiktokHandle: string | null;
}

export async function getIntegrationStatus(): Promise<IntegrationStatus> {
  return api<IntegrationStatus>('/org/integrations');
}

export async function updateIntegrations(body: {
  whatsappAccessToken?: string;
  whatsappPhoneNumberId?: string;
  whatsappBusinessAccountId?: string;
  geminiApiKey?: string;
  tiktokClientKey?: string;
  tiktokClientSecret?: string;
  tiktokBusinessId?: string;
  tiktokHandle?: string;
  tiktokAccessToken?: string;
}): Promise<IntegrationStatus> {
  return api<IntegrationStatus>('/org/integrations', {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
}

export async function getTiktokOAuthUrl(): Promise<{ url: string }> {
  return api<{ url: string }>('/tiktok/oauth/url');
}

export function getTiktokWebhookUrl(): string {
  const clean = BASE.replace(/\/+$/, '');
  if (clean.includes('localhost') || clean.includes('127.0.0.1')) {
    return 'https://hackaton-nextline.onrender.com/api/tiktok/webhook';
  }
  return clean.endsWith('/api') ? `${clean}/tiktok/webhook` : `${clean}/api/tiktok/webhook`;
}

export async function getOrgUsers(params?: { assignable?: boolean }): Promise<
  Array<{ id: string; email: string; displayName: string | null; role: UserRole; isActive: boolean; createdAt: string }>
> {
  const query = params?.assignable ? '?assignable=true' : '';
  return api('/org/users' + query);
}

export async function createOrgUser(body: {
  email: string;
  password: string;
  displayName?: string;
  role: 'ORG_ADMIN' | 'SALES_LEADER' | 'AGENT';
}): Promise<{ id: string; email: string }> {
  return api('/org/users', { method: 'POST', body: JSON.stringify(body) });
}

export async function updateOrgUser(
  id: string,
  body: { displayName?: string; role?: UserRole },
): Promise<{ id: string; email: string }> {
  return api(`/org/users/${id}`, { method: 'PATCH', body: JSON.stringify(body) });
}

export async function resetOrgUserPassword(
  id: string,
  newPassword: string,
): Promise<{ success: boolean }> {
  return api(`/org/users/${id}/password`, {
    method: 'PATCH',
    body: JSON.stringify({ newPassword }),
  });
}

export async function deactivateOrgUser(id: string): Promise<{ deactivatedUser: string; reassigned: number }> {
  return api(`/org/users/${id}/deactivate`, { method: 'PATCH' });
}

export async function reactivateOrgUser(id: string): Promise<{ reactivatedUser: string }> {
  return api(`/org/users/${id}/reactivate`, { method: 'PATCH' });
}

export interface AssignmentLogEntry {
  id: string;
  conversationId: string;
  fromUserId: string | null;
  toUserId: string | null;
  reassignedByUserId: string;
  reason: string;
  createdAt: string;
}

export async function getAssignmentAuditLogs(): Promise<AssignmentLogEntry[]> {
  return api<AssignmentLogEntry[]>('/broadcast/audit/assignments');
}

export interface BroadcastLogEntry {
  id: string;
  conversationId: string;
  type: string;
  status: string;
  errorMessage: string | null;
  createdAt: string;
  organizationId: string | null;
  userId: string | null;
}

export async function getBroadcastAuditLogs(): Promise<BroadcastLogEntry[]> {
  return api<BroadcastLogEntry[]>('/broadcast/audit/broadcast');
}

// ── Masivos Enviados (envíos agrupados por "run") ──

export interface BroadcastRun {
  runId: string;
  type: string;
  title: string | null;
  startedAt: string;
  sent: number;
  failed: number;
}

export interface BroadcastRunContact {
  name: string | null;
  phone: string;
  status: string;
  deliveryStatus: string | null;
  engagement: string | null;
  failureCategory: string | null;
  failureLabel: string | null;
  errorMessage: string | null;
  createdAt: string;
}

export async function getBroadcastRuns(): Promise<BroadcastRun[]> {
  const { runs } = await api<{ runs: BroadcastRun[] }>('/broadcast/runs');
  return runs;
}

export async function getBroadcastRunContacts(
  runId: string,
  params: { cursor?: string; limit?: number; status?: 'sent' | 'failed'; category?: string; engagement?: string } = {},
): Promise<{ contacts: BroadcastRunContact[]; nextCursor: string | null }> {
  const qs = new URLSearchParams();
  if (params.cursor) qs.set('cursor', params.cursor);
  if (params.limit) qs.set('limit', String(params.limit));
  if (params.status) qs.set('status', params.status);
  if (params.category) qs.set('category', params.category);
  if (params.engagement) qs.set('engagement', params.engagement);
  const query = qs.toString();
  return api(`/broadcast/runs/${encodeURIComponent(runId)}/contacts${query ? `?${query}` : ''}`);
}

export interface AssignRunTagResult {
  updated: number;
  total: number;
  alreadyTagged: number;
  tagName: string;
}

export async function assignTagToBroadcastRun(
  runId: string,
  body: { tagId: string; onlySent?: boolean },
): Promise<AssignRunTagResult> {
  return api(`/broadcast/runs/${encodeURIComponent(runId)}/assign-tag`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export async function sendMediaFile(
  conversationId: string,
  file: File,
  type: 'IMAGE' | 'VIDEO' | 'AUDIO' | 'DOCUMENT',
): Promise<{ ok: boolean; message: Message }> {
  const token = getToken();
  const formData = new FormData();
  formData.append('file', file);

  const headers: Record<string, string> = {};
  if (token) headers['Authorization'] = `Bearer ${token}`;

  const res = await fetch(`${BASE}/chat/conversations/${conversationId}/send-media?type=${type}`, {
    method: 'POST',
    headers,
    body: formData,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || res.statusText);
  return data;
}

// ── CRM Integration (ORG_ADMIN) ──

export interface CrmIntegrationStatus {
  connected: boolean;
  codigoVinculacion: string | null;
  crmUrl: string | null;
  crmName: string | null;
  isActive: boolean;
  createdAt: string | null;
  updatedAt: string | null;
}

export async function getCrmCode(): Promise<{
  codigoVinculacion: string;
  isActive: boolean;
  crmUrl: string | null;
  crmName: string | null;
  createdAt: string;
  newCode?: boolean;
}> {
  return api('/crm-integrations/code');
}

export async function regenerateCrmCode(): Promise<{
  codigoVinculacion: string;
  isActive: boolean;
}> {
  return api('/crm-integrations/code/regenerate', { method: 'POST' });
}

export async function getCrmStatus(): Promise<CrmIntegrationStatus> {
  return api('/crm-integrations/status');
}

export interface SendReportToCrmResult {
  ok: boolean;
  created: number;
  updated: number;
  duplicates: number;
  rejected: number;
  errors: Array<{ phoneNumber?: string; error?: string }>;
}

export async function sendReportToCrm(contactIds: string[]): Promise<SendReportToCrmResult> {
  return api('/crm-integrations/reports/send-to-crm', {
    method: 'POST',
    body: JSON.stringify({ contactIds }),
  });
}

export async function getCrmAuditLogs(): Promise<{
  logs: Array<{
    id: string;
    action: string;
    crmUser: string | null;
    crmName: string | null;
    contactsTotal: number;
    contactsCreated: number;
    contactsUpdated: number;
    contactsRejected: number;
    listName: string | null;
    createdAt: string;
  }>;
}> {
  return api('/crm-integrations/audit');
}

// ── Broadcast Lists ──

export interface BroadcastListItem {
  id: string;
  name: string;
  source: string | null;
  contactCount: number;
  crmExportedAt: string | null;
  createdAt: string;
}

export interface BroadcastListContact {
  id: string;
  phone: string;
  name: string | null;
  externalId: string | null;
  campaign: string | null;
  seller: string | null;
}

export async function getBroadcastLists(): Promise<BroadcastListItem[]> {
  return api<BroadcastListItem[]>('/broadcast-lists');
}

export async function getCrmBroadcastLists(): Promise<BroadcastListItem[]> {
  return api<BroadcastListItem[]>('/broadcast-lists/crm');
}

export interface BroadcastListPreview {
  total: number;
  unique: number;
  duplicates: number;
  invalid: number;
  blocked: number;
  conversationIds: string[];
}

export async function previewBroadcastLists(listIds: string[]): Promise<BroadcastListPreview> {
  return api<BroadcastListPreview>('/broadcast-lists/preview', {
    method: 'POST',
    body: JSON.stringify({ listIds }),
  });
}

export interface ImportExcelContactsResult {
  listId: string;
  created: number;
  updated: number;
  rejected: number;
  unmatchedTags: number;
  errors: Array<{ phone?: string; error: string }>;
  newContactIds: string[];
  conversationIds: string[];
  outOfWindowCount: number;
}

export async function importExcelContacts(
  contacts: Array<{ name?: string; phone: string; tag?: string }>,
  listName?: string,
): Promise<ImportExcelContactsResult> {
  return api<ImportExcelContactsResult>('/broadcast-lists/import-excel', {
    method: 'POST',
    body: JSON.stringify({ contacts, listName }),
  });
}

export async function getBroadcastListDetail(id: string): Promise<{
  list: BroadcastListItem;
  contacts: BroadcastListContact[];
}> {
  return api(`/broadcast-lists/${id}`);
}

export async function getBroadcastListContactIds(id: string): Promise<{
  ok: boolean;
  contactIds: string[];
  conversationIds: string[];
  count: number;
}> {
  return api(`/broadcast-lists/${id}/contacts`);
}

export async function deleteBroadcastList(id: string): Promise<{ ok: boolean }> {
  return api(`/broadcast-lists/${id}`, { method: 'DELETE' });
}

export interface Campaign {
  id: string;
  organizationId: string;
  name: string;
  description: string | null;
  isActive: boolean;
  createdAt: number | string;
  updatedAt: number | string;
}

export async function getCampaigns(): Promise<Campaign[]> {
  return api<Campaign[]>('/campaigns');
}

export async function createCampaign(body: { name: string; description?: string }): Promise<Campaign> {
  return api<Campaign>('/campaigns', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export async function activateCampaign(id: string): Promise<Campaign> {
  return api<Campaign>(`/campaigns/${id}/activate`, {
    method: 'PATCH',
  });
}

export async function deleteCampaign(id: string): Promise<void> {
  await api(`/campaigns/${id}`, {
    method: 'DELETE',
  });
}

// Etiquetas (catálogo CRUD de tags, usado en contactos y como fuente de audiencia en Masivos)
export interface Tag {
  id: string;
  organizationId: string;
  name: string;
  createdAt: number | string;
  contactCount: number;
}

export async function getTags(): Promise<Tag[]> {
  return api<Tag[]>('/tags');
}

export async function createTag(body: { name: string }): Promise<Tag> {
  return api<Tag>('/tags', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export async function updateTag(id: string, body: { name: string }): Promise<Tag> {
  return api<Tag>(`/tags/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
}

export async function deleteTag(id: string): Promise<void> {
  await api(`/tags/${id}`, {
    method: 'DELETE',
  });
}

export async function previewByTags(tagIds: string[]): Promise<BroadcastListPreview> {
  return api<BroadcastListPreview>('/tags/preview', {
    method: 'POST',
    body: JSON.stringify({ tagIds }),
  });
}

export interface ExportContactRow {
  contactId: string;
  crmLeadId: string;
  tagId: string;
  tagName: string;
  agentId: string;
  campaign_name: string;
  form_name: string;
  email: string;
  name: string;
  phone: string;
  agent: string;
  createdAt: number;
}

export interface ExportCampaignInfo {
  id: string;
  name: string;
  description: string | null;
  isActive: boolean;
  createdAt: number;
}

export interface ExportCampaignContactRow extends ExportContactRow {
  contactId: string;
  assignedAt?: number;
}

export interface ExportCampaignGroup {
  campaign: ExportCampaignInfo;
  contacts: ExportCampaignContactRow[];
}

export async function exportContacts(
  contactIds: string[],
  campaignIds?: string[],
): Promise<{ ok: boolean; rows: ExportContactRow[]; byCampaign?: ExportCampaignGroup[] }> {
  return api('/contacts/export', {
    method: 'POST',
    body: JSON.stringify({ contactIds, campaignIds }),
  });
}

export async function getCampaignContactMap(
  campaignIds: string[],
): Promise<{ ok: boolean; byCampaign: Record<string, string[]> }> {
  return api('/contacts/campaign-contacts', {
    method: 'POST',
    body: JSON.stringify({ campaignIds }),
  });
}

export async function getAgentContactMap(
  agentIds: string[],
  dateFrom?: string,
  dateTo?: string,
  interestStatus?: string,
): Promise<{ ok: boolean; byAgent: Record<string, string[]> }> {
  return api('/contacts/agent-contacts', {
    method: 'POST',
    body: JSON.stringify({ agentIds, dateFrom, dateTo, interestStatus }),
  });
}

export interface FidelTrainingRule {
  id: string;
  instruction: string;
  category: string;
  sourceFeedback?: string;
  createdByName?: string;
  isActive: boolean;
  createdAt: string;
}

export async function getConversationTrainingStatus(
  conversationId: string,
): Promise<{ ok: boolean; isTrainingMode: boolean }> {
  return api(`/chat/conversations/${conversationId}/training-status`);
}

export async function toggleConversationTrainingMode(
  conversationId: string,
  isTrainingMode: boolean,
): Promise<{ ok: boolean; isTrainingMode: boolean; isAiActive: boolean }> {
  return api(`/chat/conversations/${conversationId}/toggle-training`, {
    method: 'PATCH',
    body: JSON.stringify({ isTrainingMode }),
  });
}

export async function getFidelTrainingRules(): Promise<{ ok: boolean; rules: FidelTrainingRule[] }> {
  return api('/chat/fidel/rules');
}

export async function createFidelTrainingRule(body: {
  instruction: string;
  category?: string;
  sourceFeedback?: string;
}): Promise<{ ok: boolean; rule: FidelTrainingRule }> {
  return api('/chat/fidel/rules', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export async function toggleFidelTrainingRule(
  ruleId: string,
  isActive: boolean,
): Promise<{ ok: boolean; rules: FidelTrainingRule[] }> {
  return api(`/chat/fidel/rules/${ruleId}`, {
    method: 'PATCH',
    body: JSON.stringify({ isActive }),
  });
}

export async function deleteFidelTrainingRule(
  ruleId: string,
): Promise<{ ok: boolean; rules: FidelTrainingRule[] }> {
  return api(`/chat/fidel/rules/${ruleId}`, {
    method: 'DELETE',
  });
}

export async function runSandboxTrainingTurn(body: {
  message: string;
  history: Array<{ role: 'trainer' | 'fidel'; text: string }>;
}): Promise<{
  ok: boolean;
  text: string;
  mode: 'SETUP' | 'ROLEPLAY' | 'CORRECTION';
  learnedRule: FidelTrainingRule | null;
}> {
  return api('/chat/fidel/training-turn', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}


