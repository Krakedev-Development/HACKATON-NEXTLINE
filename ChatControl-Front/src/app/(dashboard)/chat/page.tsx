'use client';

import { Fragment, memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import Image from 'next/image';
import { io, Socket } from 'socket.io-client';
import {
  isLoggedIn,
  getMe,
  getConversations,
  searchConversationsByMessage,
  getMessages,
  getConversation,
  markConversationAsRead,
  sendMessage,
  sendMediaFile,
  getGallery,
  updateContact,
  generateReply,
  assignConversation,
  backfillAssignments,
  sendMedia,
  getOrgUsers,
  getTags,
  toggleConversationAi,
  simulateIncomingMessage,
  getConversationTrainingStatus,
  toggleConversationTrainingMode,
  getFidelConversationIntel,
  getFidelGlobalAiStatus,
  setFidelGlobalAiStatus,
  type FidelMcpIntel,
  getFidelTrainingRules,
  createFidelTrainingRule,
  toggleFidelTrainingRule,
  deleteFidelTrainingRule,
  runSandboxTrainingTurn,
  type FidelTrainingRule,
  type Conversation,
  type Message,
  type NewMessagePayload,
  type MessageStatusPayload,
  type Tag,
} from '@/lib/api';
import { formatPhoneDisplay } from '@/lib/format';
import { Spinner } from '@/shared/ui/spinner';
import { TagPicker } from '@/shared/ui/molecules/tag-picker';
import styles from './chat.module.css';

const WS_BASE = (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001').replace(/\/api$/, '');

// --- Icons ---
function PersonIcon({ style }: { style?: React.CSSProperties }) {
  return (
    <svg style={{ width: '1.2rem', height: '1.2rem', ...style }} viewBox="0 0 24 24" fill="currentColor">
      <path d="M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z" />
    </svg>
  );
}

function SearchIcon({ style }: { style?: React.CSSProperties }) {
  return (
    <svg style={{ width: '1rem', height: '1rem', ...style }} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="11" cy="11" r="8" /><path d="m21 21-4.3-4.3" />
    </svg>
  );
}

function SparklesIcon({ style }: { style?: React.CSSProperties }) {
  return (
    <svg style={{ width: '1rem', height: '1rem', ...style }} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="m12 3-1.912 5.813a2 2 0 0 1-1.275 1.275L3 12l5.813 1.912a2 2 0 0 1 1.275 1.275L12 21l1.912-5.813a2 2 0 0 1 1.275-1.275L21 12l-5.813-1.912a2 2 0 0 1-1.275-1.275L12 3Z" />
    </svg>
  );
}

function ReplyIcon({ style }: { style?: React.CSSProperties }) {
  return (
    <svg style={{ width: '1rem', height: '1rem', ...style }} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="9 17 4 12 9 7" /><path d="M20 18v-2a4 4 0 0 0-4-4H4" />
    </svg>
  );
}

function MegaphoneIcon({ style }: { style?: React.CSSProperties }) {
  return (
    <svg style={{ width: '1rem', height: '1rem', ...style }} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="m3 11 18-5v12L3 14v-3z" />
      <path d="M11.6 16.8a3 3 0 1 1-5.8-1.6" />
    </svg>
  );
}

function PlayIcon({ style }: { style?: React.CSSProperties }) {
  return (
    <svg style={{ width: '0.9rem', height: '0.9rem', ...style }} viewBox="0 0 24 24" fill="currentColor">
      <path d="M8 5v14l11-7z" />
    </svg>
  );
}

function PauseIcon({ style }: { style?: React.CSSProperties }) {
  return (
    <svg style={{ width: '0.9rem', height: '0.9rem', ...style }} viewBox="0 0 24 24" fill="currentColor">
      <path d="M6 5h4v14H6zm8 0h4v14h-4z" />
    </svg>
  );
}

function BotIcon({ style }: { style?: React.CSSProperties }) {
  return (
    <svg style={{ width: '0.9rem', height: '0.9rem', ...style }} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 2a2 2 0 0 1 2 2v2a2 2 0 0 1-2 2 2 2 0 0 1-2-2V4a2 2 0 0 1 2-2z"/>
      <rect x="4" y="8" width="16" height="12" rx="2"/>
      <path d="M9 13v2"/><path d="M15 13v2"/>
    </svg>
  );
}

function ZapIcon({ style }: { style?: React.CSSProperties }) {
  return (
    <svg style={{ width: '0.85rem', height: '0.85rem', ...style }} viewBox="0 0 24 24" fill="currentColor">
      <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />
    </svg>
  );
}

function CloseIcon({ style }: { style?: React.CSSProperties }) {
  return (
    <svg style={{ width: '0.9rem', height: '0.9rem', ...style }} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
    </svg>
  );
}

function PackageIcon({ style }: { style?: React.CSSProperties }) {
  return (
    <svg style={{ width: '0.9rem', height: '0.9rem', ...style }} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <path d="m16.5 9.4-9-5.19M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" />
      <polyline points="3.29 7 12 12.63 20.71 7" /><line x1="12" y1="22.08" x2="12" y2="12" />
    </svg>
  );
}

function WrenchIcon({ style }: { style?: React.CSSProperties }) {
  return (
    <svg style={{ width: '0.85rem', height: '0.85rem', ...style }} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" />
    </svg>
  );
}

function formatAudioTime(seconds: number): string {
  if (!isFinite(seconds) || seconds < 0) return '0:00';
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60).toString().padStart(2, '0');
  return `${m}:${s}`;
}

function getAdUrl(referral?: any): string | undefined {
  if (!referral) return undefined;
  const url = referral.source_url;
  if (url && url !== 'https://facebook.com' && url !== 'https://www.facebook.com') {
    return url;
  }
  if (referral.source_id) {
    return `https://www.facebook.com/ads/library/?id=${referral.source_id}`;
  }
  return url || undefined;
}

/** Reproductor de audio con estilos propios: el <audio controls> nativo no se puede
 * re-estilar de forma consistente entre navegadores, así que se reemplaza por un
 * botón de play/pause + barra de progreso propios, acordes al tema de la app. */
function AudioPlayer({ src, isAgent }: { src: string; isAgent: boolean }) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    const onTimeUpdate = () => setCurrentTime(audio.currentTime);
    const onLoadedMetadata = () => setDuration(audio.duration || 0);
    const onEnded = () => { setIsPlaying(false); setCurrentTime(0); };
    audio.addEventListener('timeupdate', onTimeUpdate);
    audio.addEventListener('loadedmetadata', onLoadedMetadata);
    audio.addEventListener('ended', onEnded);
    return () => {
      audio.removeEventListener('timeupdate', onTimeUpdate);
      audio.removeEventListener('loadedmetadata', onLoadedMetadata);
      audio.removeEventListener('ended', onEnded);
    };
  }, []);

  const togglePlay = () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (isPlaying) {
      audio.pause();
    } else {
      audio.play().catch(() => {});
    }
    setIsPlaying(!isPlaying);
  };

  const handleSeek = (e: React.ChangeEvent<HTMLInputElement>) => {
    const audio = audioRef.current;
    if (!audio) return;
    const time = Number(e.target.value);
    audio.currentTime = time;
    setCurrentTime(time);
  };

  const accent = isAgent ? '#FFFFFF' : '#EF4444';

  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', minWidth: '240px' }}>
      <audio ref={audioRef} src={src} preload="metadata" style={{ display: 'none' }} />
      <button
        type="button"
        onClick={togglePlay}
        style={{
          width: '2.1rem', height: '2.1rem', borderRadius: '50%', border: 'none', flexShrink: 0,
          background: isAgent ? 'rgba(255,255,255,0.2)' : 'rgba(239,68,68,0.15)',
          color: isAgent ? 'white' : '#EF4444',
          display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer',
        }}
        aria-label={isPlaying ? 'Pausar' : 'Reproducir'}
      >
        {isPlaying ? <PauseIcon /> : <PlayIcon style={{ marginLeft: '1px' }} />}
      </button>
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
        <input
          type="range"
          min={0}
          max={duration || 0}
          step={0.1}
          value={currentTime}
          onChange={handleSeek}
          style={{ width: '100%', height: '4px', cursor: 'pointer', accentColor: accent }}
        />
        <span style={{ fontSize: '0.65rem', color: isAgent ? 'rgba(255,255,255,0.75)' : '#888', fontWeight: 600 }}>
          {formatAudioTime(currentTime)} / {formatAudioTime(duration)}
        </span>
      </div>
    </div>
  );
}

function SendIcon({ style }: { style?: React.CSSProperties }) {
  return (
    <svg style={{ width: '1.1rem', height: '1.1rem', ...style }} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      <line x1="22" y1="2" x2="11" y2="13" /><polygon points="22 2 15 22 11 13 2 9 22 2" />
    </svg>
  );
}

function PaperclipIcon({ style }: { style?: React.CSSProperties }) {
  return (
    <svg style={{ width: '1.1rem', height: '1.1rem', ...style }} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48" />
    </svg>
  );
}

const TIME_FORMATTER = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' });
const WEEKDAY_FORMATTER = new Intl.DateTimeFormat('es-ES', { weekday: 'long' });
const SHORT_DATE_SAME_YEAR_FORMATTER = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short' });
const SHORT_DATE_WITH_YEAR_FORMATTER = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short', year: 'numeric' });
const LONG_DATE_SAME_YEAR_FORMATTER = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'long' });
const LONG_DATE_WITH_YEAR_FORMATTER = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'long', year: 'numeric' });

function formatMessageTime(timestamp: number | string) {
  return TIME_FORMATTER.format(new Date(timestamp));
}

function isSameLocalDay(firstTimestamp: number, secondTimestamp: number) {
  const first = new Date(firstTimestamp);
  const second = new Date(secondTimestamp);
  return first.getFullYear() === second.getFullYear()
    && first.getMonth() === second.getMonth()
    && first.getDate() === second.getDate();
}

function dayLabel(timestamp: number) {
  const date = new Date(timestamp);
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);

  if (isSameLocalDay(timestamp, today.getTime())) return 'Hoy';
  if (isSameLocalDay(timestamp, yesterday.getTime())) return 'Ayer';

  return date.getFullYear() === today.getFullYear()
    ? LONG_DATE_SAME_YEAR_FORMATTER.format(date)
    : LONG_DATE_WITH_YEAR_FORMATTER.format(date);
}

function formatConversationDate(timestamp: number) {
  const date = new Date(timestamp);
  const today = new Date();
  const calendarDay = (value: Date) => Date.UTC(value.getFullYear(), value.getMonth(), value.getDate());
  const daysAgo = Math.round((calendarDay(today) - calendarDay(date)) / (24 * 60 * 60 * 1000));

  if (daysAgo === 0) {
    return TIME_FORMATTER.format(date);
  }
  if (daysAgo === 1) return 'Ayer';
  if (daysAgo > 1 && daysAgo < 7) {
    return WEEKDAY_FORMATTER.format(date);
  }

  return date.getFullYear() === today.getFullYear()
    ? SHORT_DATE_SAME_YEAR_FORMATTER.format(date)
    : SHORT_DATE_WITH_YEAR_FORMATTER.format(date);
}

function renderMessageStatus(status?: string) {
  if (!status || status === 'SENDING') return null;
  if (status === 'SENT') return <span style={{ fontSize: '0.6rem', color: '#888' }}>✓</span>;
  if (status === 'DELIVERED') return <span style={{ fontSize: '0.6rem', color: '#888' }}>✓✓</span>;
  if (status === 'READ') return <span style={{ fontSize: '0.6rem', color: '#60A5FA' }}>✓✓</span>;
  if (status === 'FAILED') return <span style={{ fontSize: '0.6rem', color: '#EF4444' }}>✗</span>;
  return null;
}

const ConversationListItem = memo(function ConversationListItem({
  conversation: c,
  isSelected,
  matchSnippet,
  assignedAgentBadge,
  onSelect,
}: {
  conversation: Conversation;
  isSelected: boolean;
  matchSnippet?: string;
  assignedAgentBadge?: string;
  onSelect: (id: string) => void;
}) {
  const isUnread = (c.unreadCount ?? 0) > 0 && !isSelected;
  return (
    <button
      onClick={() => onSelect(c.id)}
      style={{
        width: '100%',
        display: 'flex',
        alignItems: 'center',
        gap: '1rem',
        padding: '1rem',
        borderRadius: '16px',
        border: 'none',
        background: isSelected ? 'rgba(239, 68, 68, 0.08)' : 'transparent',
        cursor: 'pointer',
        transition: 'all 0.2s ease',
        textAlign: 'left',
        marginBottom: '0.25rem',
        position: 'relative',
      }}
      onMouseEnter={(e) => { if (!isSelected) e.currentTarget.style.background = 'rgba(255,255,255,0.02)'; }}
      onMouseLeave={(e) => { if (!isSelected) e.currentTarget.style.background = 'transparent'; }}
    >
      <div style={{ width: '48px', height: '48px', borderRadius: '14px', background: isSelected ? '#EF4444' : 'rgba(255,255,255,0.05)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: isSelected ? 'white' : '#666', transition: 'all 0.3s' }}>
        <PersonIcon />
      </div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.2rem', gap: '0.35rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', minWidth: 0 }}>
            <span style={{ fontWeight: 700, fontSize: '0.95rem', color: isSelected ? 'white' : '#F2F2F2', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {c.name || formatPhoneDisplay(c.phone)}
            </span>
            {c.channel === 'TIKTOK' && (
              <span style={{ fontSize: '0.6rem', fontWeight: 800, padding: '0.1rem 0.4rem', borderRadius: 6, background: 'rgba(255,255,255,0.12)', color: '#F2F2F2', border: '1px solid rgba(255,255,255,0.2)', flexShrink: 0 }}>
                TikTok
              </span>
            )}
          </div>
          <span style={{ fontSize: '0.7rem', color: '#444', flexShrink: 0 }}>{c.lastMessageAt ? formatConversationDate(c.lastMessageAt) : ''}</span>
        </div>
        <p style={{ fontSize: '0.8rem', color: isUnread ? '#EF4444' : (isSelected ? '#999' : '#666'), margin: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontWeight: isUnread ? 700 : 400 }}>
          {matchSnippet !== undefined ? `Coincidencia: ${matchSnippet}` : c.lastMessagePreview || 'Inicia una conversación'}
        </p>
        {assignedAgentBadge && (
          <div style={{ marginTop: '0.3rem', display: 'flex', alignItems: 'center' }}>
            <span
              style={{
                fontSize: '0.62rem',
                fontWeight: 700,
                padding: '0.12rem 0.45rem',
                borderRadius: '6px',
                background:
                  assignedAgentBadge === 'Sin asignar'
                    ? 'rgba(148, 163, 184, 0.1)'
                    : 'rgba(245, 158, 11, 0.12)',
                color: assignedAgentBadge === 'Sin asignar' ? '#94A3B8' : '#FBBF24',
                border:
                  assignedAgentBadge === 'Sin asignar'
                    ? '1px solid rgba(148, 163, 184, 0.2)'
                    : '1px solid rgba(245, 158, 11, 0.25)',
                maxWidth: '100%',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {assignedAgentBadge === 'Sin asignar' ? 'Sin asignar' : `Asesor: ${assignedAgentBadge}`}
            </span>
          </div>
        )}
      </div>
      {isUnread && (
        <div style={{ width: '8px', height: '8px', borderRadius: '50%', background: '#EF4444', position: 'absolute', right: '1.25rem', top: '50%', transform: 'translateY(-50%)', boxShadow: '0 0 10px #EF4444' }}></div>
      )}
    </button>
  );
});

const MessageBubble = memo(function MessageBubble({
  message: m,
  startsNewDay,
  contactName,
  isReadOnlySupervisor,
  onReply,
  onOpenLightbox,
}: {
  message: Message;
  startsNewDay: boolean;
  contactName?: string;
  isReadOnlySupervisor: boolean;
  onReply: (m: Message) => void;
  onOpenLightbox: (url: string) => void;
}) {
  const isAgent = !m.fromUser;
  const hasMedia = !!m.mediaUrl;
  const isImage = m.type === 'IMAGE';
  const isVideo = m.type === 'VIDEO';
  const isAudio = m.type === 'AUDIO';
  const isDocument = m.type === 'DOCUMENT';
  const isSticker = isImage && m.mimeType?.toLowerCase() === 'image/webp';
  // WhatsApp le da a los mensajes con foto/video y anuncios un ancho de "tarjeta" fijo
  // (el contenido se adapta a ese ancho), a diferencia del texto que se ajusta
  // libremente al contenido. Sin esto, un video o anuncio se estira demasiado horizontalmente.
  const isMediaCard = ((isImage || isVideo) && !isSticker) || !!m.referral;

  return (
    <Fragment>
      {startsNewDay && (
        <div style={{ alignSelf: 'center', background: 'rgba(255,255,255,0.03)', padding: '0.4rem 1rem', borderRadius: '20px', fontSize: '0.7rem', color: '#444', fontWeight: 700, textTransform: 'uppercase' }}>
          {dayLabel(m.timestamp)}
        </div>
      )}
      <div id={`msg-${m.id}`} style={{ display: 'flex', flexDirection: 'column', alignItems: isAgent ? 'flex-end' : 'flex-start', maxWidth: '75%', width: isMediaCard ? 'min(320px, 100%)' : undefined, alignSelf: isAgent ? 'flex-end' : 'flex-start' }}>
        <div style={{
          width: isMediaCard ? '100%' : undefined,
          padding: (isImage || isVideo) && !m.text ? '0' : '1rem 1.25rem',
          borderRadius: isAgent ? '20px 20px 4px 20px' : '20px 20px 20px 4px',
          background: isSticker
            ? 'transparent'
            : (isImage || isVideo) && !m.text
              ? 'transparent'
              : isAgent
                ? (m.fromAi ? 'linear-gradient(135deg, #0284C7 0%, #0369A1 100%)' : 'linear-gradient(135deg, #EF4444 0%, #991B1B 100%)')
                : '#1A1A1A',
          color: 'white',
          fontSize: '0.95rem',
          lineHeight: '1.5',
          boxShadow: isSticker || ((isImage || isVideo) && !m.text) ? 'none' : isAgent ? (m.fromAi ? '0 10px 25px rgba(2, 132, 199, 0.25)' : '0 10px 25px rgba(239, 68, 68, 0.15)') : 'none',
          border: isSticker || ((isImage || isVideo) && !m.text) ? 'none' : isAgent ? 'none' : '1px solid rgba(255,255,255,0.05)',
          overflow: 'hidden',
        }}>
          {m.referral && (
            <div
              style={{
                background: 'rgba(0,0,0,0.35)',
                border: '1px solid rgba(239, 68, 68, 0.4)',
                borderLeft: '4px solid #EF4444',
                borderRadius: '10px',
                padding: '0.65rem 0.85rem',
                marginBottom: '0.75rem',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.35rem',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', color: '#EF4444', fontSize: '0.7rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                  <MegaphoneIcon style={{ width: '0.8rem', height: '0.8rem' }} />
                  <span>
                    {m.referral.source_url?.toLowerCase().includes('instagram') ? 'Anuncio de Instagram' : 'Anuncio de Facebook'}
                  </span>
                </div>
                {getAdUrl(m.referral) && (
                  <a
                    href={getAdUrl(m.referral)}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={(e) => e.stopPropagation()}
                    style={{
                      fontSize: '0.68rem',
                      color: 'rgba(255,255,255,0.75)',
                      textDecoration: 'none',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.25rem',
                      background: 'rgba(255,255,255,0.08)',
                      padding: '0.2rem 0.45rem',
                      borderRadius: '6px',
                      fontWeight: 600,
                    }}
                  >
                    <span>Ver anuncio</span>
                    <svg style={{ width: '0.65rem', height: '0.65rem' }} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                      <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
                      <polyline points="15 3 21 3 21 9" />
                      <line x1="10" y1="14" x2="21" y2="3" />
                    </svg>
                  </a>
                )}
              </div>
              {(m.referral.image_url || m.referral.thumbnail_url || m.referral.video_url) && (
                <div style={{ borderRadius: '8px', overflow: 'hidden', maxHeight: '160px', marginTop: '0.2rem' }}>
                  <img
                    src={m.referral.image_url || m.referral.thumbnail_url || m.referral.video_url}
                    alt={m.referral.headline || 'Anuncio'}
                    style={{ width: '100%', height: 'auto', maxHeight: '160px', objectFit: 'cover', display: 'block' }}
                    onError={(e) => { (e.currentTarget.parentElement as HTMLElement).style.display = 'none'; }}
                  />
                </div>
              )}
              {(() => {
                const welcomeText = typeof m.referral.welcome_message === 'string'
                  ? m.referral.welcome_message
                  : m.referral.welcome_message?.text;
                return welcomeText ? (
                  <div style={{
                    background: 'rgba(255, 255, 255, 0.05)',
                    borderRadius: '8px',
                    padding: '0.45rem 0.65rem',
                    border: '1px dashed rgba(255, 255, 255, 0.12)',
                  }}>
                    <div style={{ fontSize: '0.65rem', color: '#EF4444', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: '0.2rem' }}>
                      Saludo automático
                    </div>
                    <div style={{ fontSize: '0.82rem', color: 'rgba(255, 255, 255, 0.95)', lineHeight: '1.4' }}>
                      {welcomeText}
                    </div>
                  </div>
                ) : null;
              })()}
              {m.referral.headline && (
                <div style={{ fontSize: '0.82rem', fontWeight: 800, color: 'white', lineHeight: '1.3' }}>
                  {m.referral.headline}
                </div>
              )}
              {m.referral.body && (
                <div style={{ fontSize: '0.75rem', color: 'rgba(255, 255, 255, 0.72)', lineHeight: '1.35' }}>
                  {m.referral.body}
                </div>
              )}
            </div>
          )}
          {m.replyTo && (
            <div
              onClick={() => document.getElementById(`msg-${m.replyTo!.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })}
              style={{
                display: 'flex', flexDirection: 'column', gap: '0.15rem',
                background: 'rgba(0,0,0,0.18)', borderLeft: '3px solid rgba(255,255,255,0.6)',
                borderRadius: '8px', padding: '0.4rem 0.6rem', marginBottom: '0.6rem', cursor: 'pointer',
              }}
            >
              <span style={{ fontSize: '0.7rem', fontWeight: 800, color: 'rgba(255,255,255,0.85)' }}>
                {m.replyTo.fromUser ? (contactName || 'Contacto') : 'Tú'}
              </span>
              <span style={{ fontSize: '0.78rem', color: 'rgba(255,255,255,0.65)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {m.replyTo.text || (m.replyTo.type && m.replyTo.type !== 'TEXT' ? `📎 ${m.replyTo.type}` : '')}
              </span>
            </div>
          )}
          {!m.replyTo && m.isReply && (
            <div
              style={{
                display: 'flex', alignItems: 'center', gap: '0.35rem',
                background: 'rgba(0,0,0,0.18)', borderLeft: '3px solid rgba(255,255,255,0.35)',
                borderRadius: '8px', padding: '0.4rem 0.6rem', marginBottom: '0.6rem',
              }}
            >
              <ReplyIcon style={{ width: '0.7rem', height: '0.7rem', color: 'rgba(255,255,255,0.5)' }} />
              <span style={{ fontSize: '0.75rem', color: 'rgba(255,255,255,0.5)', fontStyle: 'italic' }}>
                Respondiendo a un mensaje no disponible
              </span>
            </div>
          )}
          {hasMedia && (
            <div style={{ marginBottom: m.text ? '0.75rem' : '0' }}>
              {isImage && (
                <img
                  src={m.mediaUrl!}
                  alt={m.fileName || 'Imagen'}
                  onClick={() => onOpenLightbox(m.mediaUrl!)}
                  style={isSticker ? {
                    maxWidth: '120px',
                    maxHeight: '120px',
                    borderRadius: '0',
                    display: 'block',
                    objectFit: 'contain',
                    cursor: 'zoom-in',
                  } : {
                    width: '100%',
                    height: 'auto',
                    maxHeight: '420px',
                    borderRadius: '16px',
                    display: 'block',
                    objectFit: 'cover',
                    cursor: 'zoom-in',
                  }}
                />
              )}
              {isVideo && (
                <video
                  src={m.mediaUrl!}
                  controls
                  style={{
                    width: '100%',
                    height: 'auto',
                    maxHeight: '420px',
                    borderRadius: '16px',
                    display: 'block',
                    objectFit: 'cover',
                  }}
                />
              )}
              {isAudio && (
                <AudioPlayer src={m.mediaUrl!} isAgent={isAgent} />
              )}
              {isDocument && (
                <a
                  href={`${m.mediaUrl!}${m.mediaUrl!.includes('?') ? '&' : '?'}download=${encodeURIComponent(m.fileName || 'documento')}`}
                  download={m.fileName || 'documento'}
                  rel="noopener noreferrer"
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.75rem',
                    color: isAgent ? '#FFF' : '#EF4444',
                    textDecoration: 'none',
                    background: 'rgba(255,255,255,0.06)',
                    padding: '0.75rem 1rem',
                    borderRadius: '12px',
                    border: '1px solid rgba(255,255,255,0.1)',
                  }}
                >
                  <svg style={{ width: '1.5rem', height: '1.5rem', flexShrink: 0 }} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><polyline points="14 2 14 8 20 8" />
                  </svg>
                  <span style={{ fontSize: '0.85rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {m.fileName || 'Descargar documento'}
                  </span>
                </a>
              )}
            </div>
          )}
          {isAgent && m.fromAi && (
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', marginBottom: '0.45rem', fontSize: '0.68rem', fontWeight: 800, color: '#BAE6FD', background: 'rgba(0,0,0,0.25)', padding: '0.2rem 0.5rem', borderRadius: '6px' }}>
              <span>Fidel (IA de Ventas)</span>
            </div>
          )}
          {m.text && <div style={{ wordBreak: 'break-word', whiteSpace: 'pre-wrap' }}>{m.text}</div>}
          {(m as any).isEdited && <div style={{ fontSize: '0.6rem', color: '#888', fontStyle: 'italic', marginTop: '0.2rem' }}>✏️ Editado</div>}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', marginTop: '0.3rem' }}>
          {isAgent && m.status === 'SENDING' && (
            <span className={styles.rotateSpinner} style={{ display: 'inline-flex', marginRight: '0.15rem' }}>
              <svg style={{ width: '0.65rem', height: '0.65rem', color: '#888' }} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="4">
                <circle style={{ opacity: 0.25 }} cx="12" cy="12" r="10" stroke="currentColor" />
                <path style={{ opacity: 0.85 }} fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
              </svg>
            </span>
          )}
          {!isReadOnlySupervisor && (
            <button
              type="button"
              onClick={() => onReply(m)}
              title="Responder"
              style={{ background: 'transparent', border: 'none', cursor: 'pointer', padding: 0, display: 'inline-flex', color: '#555' }}
            >
              <ReplyIcon style={{ width: '0.8rem', height: '0.8rem' }} />
            </button>
          )}
          <span style={{ fontSize: '0.65rem', color: '#444', fontWeight: 700 }}>
            {formatMessageTime(m.timestamp)}
          </span>
          {isAgent && renderMessageStatus(m.status)}
        </div>
      </div>
    </Fragment>
  );
});

const MessageComposer = memo(function MessageComposer({
  canSend,
  sending,
  generating,
  onOpenFilePicker,
  onSendText,
  onGenerateDraft,
}: {
  canSend: boolean;
  sending: boolean;
  generating: boolean;
  onOpenFilePicker: () => void;
  onSendText: (text: string) => Promise<boolean>;
  onGenerateDraft: () => Promise<string | null>;
}) {
  const [draft, setDraft] = useState('');
  const trimmedDraft = draft.trim();

  async function submitDraft() {
    if (!trimmedDraft || sending || !canSend) return;
    const textToSend = trimmedDraft;
    setDraft('');
    const ok = await onSendText(textToSend);
    if (!ok) {
      setDraft(prev => prev || textToSend);
    }
  }

  async function handleAiClick() {
    const generated = await onGenerateDraft();
    if (generated !== null) {
      setDraft(generated);
    }
  }

  return (
    <div style={{ background: '#0D0D0D', border: '1px solid rgba(255,255,255,0.08)', borderRadius: '20px', padding: '0.5rem', display: 'flex', alignItems: 'flex-end', gap: '0.5rem', boxShadow: '0 -10px 40px rgba(0,0,0,0.5)' }}>
      <button
        onClick={onOpenFilePicker}
        style={{ padding: '0.75rem', color: '#666', background: 'none', border: 'none', cursor: 'pointer' }}
        title="Adjuntar"
        disabled={!canSend}
      >
        <PaperclipIcon />
      </button>
      <textarea
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void submitDraft(); } }}
        placeholder={canSend ? 'Escribe un mensaje...' : 'Ventana de 24h cerrada...'}
        disabled={!canSend}
        style={{ flex: 1, background: 'none', border: 'none', padding: '0.75rem 0', color: 'white', outline: 'none', fontSize: '0.95rem', resize: 'none', maxHeight: '150px' }}
      />
      <div style={{ display: 'flex', gap: '0.4rem', padding: '0.25rem' }}>
        <button
          onClick={() => void handleAiClick()}
          disabled={generating || !canSend}
          style={{ padding: '0.75rem', borderRadius: '14px', background: 'rgba(239, 68, 68, 0.1)', color: '#EF4444', border: 'none', cursor: 'pointer', transition: 'all 0.2s', gap: '0.5rem' }}
          title="Asistente IA"
        >
          {generating ? <Spinner /> : <SparklesIcon />}
        </button>
        <button
          onClick={() => void submitDraft()}
          disabled={sending || !canSend || !trimmedDraft}
          style={{
            width: '46px',
            height: '46px',
            borderRadius: '14px',
            background: canSend && trimmedDraft ? '#EF4444' : '#1A1A1A',
            color: 'white',
            border: 'none',
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            transition: 'all 0.2s',
            boxShadow: canSend && trimmedDraft ? '0 8px 20px rgba(239, 68, 68, 0.3)' : 'none',
            gap: '0.5rem',
          }}
        >
          {sending ? <Spinner /> : <SendIcon />}
        </button>
      </div>
    </div>
  );
});

export default function ChatPage() {
  const router = useRouter();
  const [mounted, setMounted] = useState(false);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [messageSearchResult, setMessageSearchResult] = useState<{ term: string; matches: Record<string, string> }>({ term: '', matches: {} });
  const [searchingMessages, setSearchingMessages] = useState(false);
  const [messageSearchError, setMessageSearchError] = useState(false);
  const [loading, setLoading] = useState(true);
  const [replyTarget, setReplyTarget] = useState<Message | null>(null);
  const [sending, setSending] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [typingHint, setTypingHint] = useState('');
  const [canSend, setCanSend] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);

  // New details, lightbox and attachment states
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [editName, setEditName] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editTagId, setEditTagId] = useState<string | null>(null);
  const [tags, setTags] = useState<Tag[]>([]);
  const [editSandbox, setEditSandbox] = useState(false);
  const [isSandbox, setIsSandbox] = useState(true);
  const [updatingContact, setUpdatingContact] = useState(false);
  const [gallery, setGallery] = useState<Message[]>([]);
  const [loadingGallery, setLoadingGallery] = useState(false);
  const [galleryNextCursor, setGalleryNextCursor] = useState<string | null>(null);
  const [loadingMoreGallery, setLoadingMoreGallery] = useState(false);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);

  const [orgUsers, setOrgUsers] = useState<Array<{ id: string; email: string; displayName: string | null; role: string }>>([]);
  const [assignModalOpen, setAssignModalOpen] = useState(false);
  const [assignSearch, setAssignSearch] = useState('');
  const [pendingAssignUserId, setPendingAssignUserId] = useState<string | null | undefined>(undefined);
  const [reassignReason, setReassignReason] = useState('');
  const [reassignError, setReassignError] = useState('');
  const [assigning, setAssigning] = useState(false);
  const [leaderInboxTab, setLeaderInboxTab] = useState<'mine' | 'team'>('mine');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [filePreview, setFilePreview] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [backfilling, setBackfilling] = useState(false);
  const [toastMessage, setToastMessage] = useState('');

  // Fidel AI, Simulator & Training states
  const [togglingAi, setTogglingAi] = useState(false);
  const [simulatorOpen, setSimulatorOpen] = useState(false);
  const [simulatorTab, setSimulatorTab] = useState<'simulador' | 'mcp_intel'>('simulador');
  const [simText, setSimText] = useState('');
  const [simSending, setSimSending] = useState(false);
  const [simNotice, setSimNotice] = useState('');
  const [mcpIntel, setMcpIntel] = useState<FidelMcpIntel | null>(null);
  const [loadingMcpIntel, setLoadingMcpIntel] = useState(false);

  // Fidel Global Master Switch
  const [fidelGlobalActive, setFidelGlobalActive] = useState<boolean>(false);
  const [globalAiModalOpen, setGlobalAiModalOpen] = useState(false);
  const [togglingGlobalAi, setTogglingGlobalAi] = useState(false);
  const [applyToExistingCheck, setApplyToExistingCheck] = useState(false);
  const [targetGlobalState, setTargetGlobalState] = useState(false);

  const [isTrainingMode, setIsTrainingMode] = useState(false);
  const [togglingTraining, setTogglingTraining] = useState(false);
  const [fidelRules, setFidelRules] = useState<FidelTrainingRule[]>([]);
  const [sandboxHistory, setSandboxHistory] = useState<Array<{ role: 'trainer' | 'fidel'; text: string; mode?: string }>>([]);
  const [sandboxInput, setSandboxInput] = useState('');
  const [sandboxSending, setSandboxSending] = useState(false);
  const [newRuleInput, setNewRuleInput] = useState('');
  const [newRuleCategory, setNewRuleCategory] = useState<string>('ESTILO');
  const [addingRule, setAddingRule] = useState(false);
  const [trainingPanelOpen, setTrainingPanelOpen] = useState(false);
  const [trainingTab, setTrainingTab] = useState<'rules' | 'sandbox'>('rules');

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  
  const socketRef = useRef<Socket | null>(null);
  const selectedIdRef = useRef<string | null>(null);
  const conversationsRef = useRef<Conversation[]>([]);
  const myUserIdRef = useRef<string | null>(null);
  const myUserRoleRef = useRef<string | null>(null);
  const myUserEmailRef = useRef<string | null>(null);
  const [myUserId, setMyUserId] = useState<string | null>(null);
  const [myUserRole, setMyUserRole] = useState<string | null>(null);
  const [myUserEmail, setMyUserEmail] = useState<string | null>(null);
  const messagesContainerRef = useRef<HTMLDivElement | null>(null);
  const typingStopTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reloadTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isLoadingOlderRef = useRef(false);
  const prevScrollHeightRef = useRef(0);
  const sendingRef = useRef(false);
  // Set de IDs de mensajes que ya fueron procesados vía respuesta de API (para que el WebSocket no los duplique)
  const recentlySentIdsRef = useRef<Set<string>>(new Set());

  selectedIdRef.current = selectedId;
  conversationsRef.current = conversations;

  useEffect(() => { setMounted(true); }, []);

  useEffect(() => {
    if (!mounted) return;
    if (!isLoggedIn()) { router.replace('/login'); return; }
    getMe().then(m => {
      myUserIdRef.current = m.id;
      myUserRoleRef.current = m.role;
      myUserEmailRef.current = m.email;
      setMyUserId(m.id);
      setMyUserRole(m.role);
      setMyUserEmail(m.email);
      if (m.isSandbox !== undefined) {
        setIsSandbox(m.isSandbox);
      }
      if (m.role === 'ORG_ADMIN' || m.role === 'SALES_LEADER') {
        getOrgUsers({ assignable: true }).then(u => setOrgUsers(u)).catch(() => {});
      }
    }).catch(() => {});
    getTags().then(setTags).catch(() => {});
    getFidelTrainingRules().then(res => setFidelRules(res.rules || [])).catch(() => {});
    getFidelGlobalAiStatus().then(res => setFidelGlobalActive(res.enabled === true)).catch(() => {});
    loadConversations();
  }, [mounted, router]);

  useEffect(() => {
    if (!mounted || !isLoggedIn()) return;
    const token = localStorage.getItem('chatcontrol_token');
    const socket = io(WS_BASE, { auth: { token: token || '' } });
    socketRef.current = socket;

    socket.on('connect', () => {
      if (selectedIdRef.current) {
        socket.emit('join_conversation', { conversationId: selectedIdRef.current });
      }
    });

    socket.on('new_message', (payload: NewMessagePayload) => {
      if (payload.conversationId === selectedIdRef.current) {
        setMessages(prev => {
          // Si ya existe por ID real, no duplicar
          if (prev.some(m => m.id === payload.message.id)) return prev;

          // Si es respuesta generada por la IA (Fidel), agregar siempre directamente con status SENT
          if (payload.message.fromAi) {
            return [...prev, { ...payload.message, status: payload.message.status || 'SENT' }];
          }

          // Para mensajes salientes manuales (del agente humano): intentar reemplazar el temp pendiente
          if (!payload.message.fromUser) {
            const tempIdx = prev.findIndex(m => m.id.startsWith('temp_'));
            if (tempIdx !== -1) {
              const updated = [...prev];
              updated[tempIdx] = { ...payload.message, status: payload.message.status || 'SENT' };
              return updated;
            }
            return [...prev, { ...payload.message, status: payload.message.status || 'SENT' }];
          }

          // Mensaje entrante del contacto: agregar normalmente
          return [...prev, { ...payload.message, status: payload.message.status || 'RECEIVED' }];
        });
        const activeConv = conversationsRef.current.find(c => c.id === payload.conversationId);
        const canMarkRead =
          myUserRoleRef.current !== 'SALES_LEADER' ||
          activeConv?.assignedToUserId === myUserIdRef.current;
        if (canMarkRead) {
          markConversationAsRead(payload.conversationId).catch(() => {});
        }
        setConversations(prev =>
          prev.map(c =>
            c.id === payload.conversationId
              ? {
                  ...c,
                  unreadCount: canMarkRead ? 0 : (c.unreadCount ?? 0) + (payload.message.fromUser ? 1 : 0),
                  lastMessagePreview: payload.message.text,
                  lastMessageAt: payload.message.timestamp,
                }
              : c
          )
        );
      } else {
        const existsInList = conversationsRef.current.some(c => c.id === payload.conversationId);
        if (existsInList) {
          setConversations(prev =>
            prev
              .map(c =>
                c.id === payload.conversationId
                  ? {
                      ...c,
                      unreadCount: payload.message.fromUser ? (c.unreadCount ?? 0) + 1 : (c.unreadCount ?? 0),
                      lastMessagePreview: payload.message.text || c.lastMessagePreview,
                      lastMessageAt: payload.message.timestamp,
                    }
                  : c
              )
              .sort((a, b) => b.lastMessageAt - a.lastMessageAt)
          );
        } else {
          scheduleLoadConversations();
        }
      }
    });

    socket.on('message_edited', (p: { conversationId: string; messageId: string; newText: string }) => {
      if (p.conversationId === selectedIdRef.current) {
        setMessages(prev => prev.map(m =>
          m.id === p.messageId ? { ...m, text: p.newText, isEdited: true } : m
        ));
      }
      scheduleLoadConversations();
    });

    socket.on('message_status', (p: MessageStatusPayload) => {
      if (p.conversationId === selectedIdRef.current) {
        setMessages(prev => prev.map(m =>
          m.id === p.messageId ? { ...m, status: p.status } : m
        ));
      }
    });

    socket.on('conversation_assigned', (p: { conversationId: string; assignedToUserId: string }) => {
      scheduleLoadConversations();
    });

    socket.on('conversation_assigned_to_me', (p: { conversationId: string }) => {
      scheduleLoadConversations();
      if (selectedIdRef.current !== p.conversationId) {
        setToastMessage('Nuevo chat asignado');
        setTimeout(() => setToastMessage(''), 5000);
      }
      if (selectedIdRef.current === p.conversationId) {
        markConversationAsRead(p.conversationId).catch(() => {});
      }
    });

    socket.on('broadcast_completed', () => {
      scheduleLoadConversations(300);
    });

    socket.on('conversation_read', (p: { conversationId: string }) => {
      setConversations(prev =>
        prev.map(c => (c.id === p.conversationId ? { ...c, unreadCount: 0 } : c))
      );
    });

    socket.on('conversation_ai_status_updated', (p: { conversationId: string; isAiActive: boolean }) => {
      setConversations(prev =>
        prev.map(c => (c.id === p.conversationId ? { ...c, isAiActive: p.isAiActive } : c))
      );
    });

    socket.on('conversation_training_status_updated', (p: { conversationId: string; isTrainingMode: boolean; isAiActive: boolean }) => {
      if (p.conversationId === selectedIdRef.current) {
        setIsTrainingMode(p.isTrainingMode);
      }
      setConversations(prev =>
        prev.map(c => (c.id === p.conversationId ? { ...c, isAiActive: p.isAiActive } : c))
      );
    });

    socket.on('fidel_rule_learned', (p: { rule: FidelTrainingRule }) => {
      if (p?.rule) {
        setFidelRules(prev => [p.rule, ...prev.filter(r => r.id !== p.rule.id)]);
        setToastMessage(`Fidel aprendió una nueva regla: ${p.rule.instruction}`);
        setTimeout(() => setToastMessage(''), 5500);
      }
    });

    socket.on('fidel_global_ai_status_updated', (p: { enabled: boolean; applyToExisting?: boolean; updatedCount?: number }) => {
      setFidelGlobalActive(p.enabled === true);
      if (p.applyToExisting) {
        setConversations(prev => prev.map(c => ({ ...c, isAiActive: p.enabled })));
      }
      setToastMessage(
        p.enabled
          ? `Fidel Global activado${p.applyToExisting ? ` (${p.updatedCount || 0} chats actualizados)` : ' para nuevos clientes'}`
          : `Fidel Global pausado${p.applyToExisting ? ` (${p.updatedCount || 0} chats actualizados)` : ''}`
      );
      setTimeout(() => setToastMessage(''), 4500);
    });

    socket.on('fidel_mcp_intel', (p: any) => {
      if (p?.conversationId === selectedIdRef.current) {
        setMcpIntel(prev => ({
          sessionId: p.sessionId || prev?.sessionId || '',
          tenantId: p.tenantId || prev?.tenantId || 'clearminds',
          status: p.status || prev?.status || 'AI_ACTIVE',
          detectedProductKey: p.detectedProductKey !== undefined ? p.detectedProductKey : prev?.detectedProductKey,
          intentLevel: p.intentLevel || prev?.intentLevel,
          intentJustification: p.intentJustification || prev?.intentJustification,
          extractedFields: p.extractedFields ?? prev?.extractedFields ?? [],
          mcpExecutions: p.mcpExecutions ?? prev?.mcpExecutions ?? [],
        }));
      }
    });

    socket.on('typing', (p: any) => {
      if (p.userId === myUserIdRef.current || p.conversationId !== selectedIdRef.current) return;
      if (typingStopTimerRef.current) clearTimeout(typingStopTimerRef.current);
      if (!p.typing) { setTypingHint(''); return; }
      setTypingHint(`${p.displayName || 'Cliente'} está escribiendo...`);
      typingStopTimerRef.current = setTimeout(() => setTypingHint(''), 3000);
    });

    return () => {
      if (reloadTimerRef.current) clearTimeout(reloadTimerRef.current);
      socket.disconnect();
    };
  }, [mounted]);

  const [loadingMessages, setLoadingMessages] = useState(false);

  useEffect(() => {
    if (!selectedId) return;
    const clickedConv = conversationsRef.current.find(c => c.id === selectedId);
    const canMarkInitially =
      myUserRoleRef.current !== 'SALES_LEADER' ||
      clickedConv?.assignedToUserId === myUserIdRef.current;
    if (canMarkInitially) {
      setConversations(prev =>
        prev.map(c => (c.id === selectedId ? { ...c, unreadCount: 0 } : c))
      );
    }
    socketRef.current?.emit('join_conversation', { conversationId: selectedId });
    isLoadingOlderRef.current = false;
    (async () => {
      setLoadingMessages(true);
      setLoadingMcpIntel(true);
      try {
        const [convRes, msgRes, trainingRes, intelRes] = await Promise.all([
          getConversation(selectedId),
          getMessages(selectedId),
          getConversationTrainingStatus(selectedId).catch(() => ({ ok: true, isTrainingMode: false })),
          getFidelConversationIntel(selectedId).catch(() => ({ ok: false, intel: null })),
        ]);
        setMessages(msgRes.messages);
        setNextCursor(msgRes.nextCursor);
        setCanSend(convRes.canSend ?? false);
        setIsTrainingMode(trainingRes?.isTrainingMode === true);
        setMcpIntel(intelRes?.intel || null);
        if (convRes.conversation) {
          setConversations(prev =>
            prev.map(c => (c.id === selectedId ? { ...c, isAiActive: convRes.conversation!.isAiActive === true } : c))
          );
        }
        const canReadConv =
          myUserRoleRef.current !== 'SALES_LEADER' ||
          convRes.conversation?.assignedToUserId === myUserIdRef.current;
        if (canReadConv) {
          await markConversationAsRead(selectedId);
        }
      } catch (err) {} finally {
        setLoadingMessages(false);
        setLoadingMcpIntel(false);
      }
    })();
  }, [selectedId]);

  useEffect(() => {
    const el = messagesContainerRef.current;
    if (!el) return;
    if (isLoadingOlderRef.current) {
      // Mantiene la posición de scroll al insertar mensajes antiguos arriba
      el.scrollTop = el.scrollHeight - prevScrollHeightRef.current;
      isLoadingOlderRef.current = false;
      return;
    }
    el.scrollTop = el.scrollHeight;
  }, [messages, selectedId]);

  async function loadMoreMessages() {
    if (!selectedId || !nextCursor || loadingMore) return;
    const el = messagesContainerRef.current;
    prevScrollHeightRef.current = el?.scrollHeight ?? 0;
    isLoadingOlderRef.current = true;
    setLoadingMore(true);
    try {
      const res = await getMessages(selectedId, nextCursor);
      setMessages(prev => [...res.messages, ...prev]);
      setNextCursor(res.nextCursor);
    } catch (err) {
      isLoadingOlderRef.current = false;
    } finally {
      setLoadingMore(false);
    }
  }

  function handleMessagesScroll(e: React.UIEvent<HTMLDivElement>) {
    if (e.currentTarget.scrollTop < 80 && nextCursor && !loadingMore && !loadingMessages) {
      loadMoreMessages();
    }
  }

  function scheduleLoadConversations(delayMs = 500) {
    if (reloadTimerRef.current) return;
    reloadTimerRef.current = setTimeout(() => {
      reloadTimerRef.current = null;
      loadConversations(false);
    }, delayMs);
  }

  async function loadConversations(showLoading = true) {
    if (showLoading) setLoading(true);
    try {
      const list = await getConversations();
      setConversations(
        list.map(c => (c.id === selectedIdRef.current ? { ...c, unreadCount: 0 } : c))
      );
    } catch (err) {} finally {
      setLoading(false);
    }
  }

  const handleSelectConversation = useCallback((convId: string) => {
    setSelectedId(convId);
    const target = conversationsRef.current.find(c => c.id === convId);
    const canRead =
      myUserRoleRef.current !== 'SALES_LEADER' ||
      target?.assignedToUserId === myUserIdRef.current;
    if (canRead) {
      setConversations(prev =>
        prev.map(c => (c.id === convId ? { ...c, unreadCount: 0 } : c))
      );
      markConversationAsRead(convId).catch(() => {});
    }
  }, []);

  const handleOpenFilePicker = useCallback(() => {
    fileInputRef.current?.click();
  }, []);

  const handleSelectReplyTarget = useCallback((m: Message) => {
    setReplyTarget(m);
  }, []);

  const handleOpenLightbox = useCallback((url: string) => {
    setLightboxUrl(url);
  }, []);

  const handleSendText = useCallback(async (rawText: string): Promise<boolean> => {
    const convId = selectedIdRef.current;
    const text = rawText.trim();
    if (!convId || !text || !canSend || sendingRef.current) return false;
    const quoted = replyTarget;
    setReplyTarget(null);
    setSending(true);
    sendingRef.current = true;
    const tempId = `temp_${Date.now()}`;
    const optimistic: Message = {
      id: tempId,
      conversationId: convId,
      fromUser: false,
      text,
      timestamp: Date.now(),
      status: 'SENDING',
      replyTo: quoted ? { id: quoted.id, text: quoted.text, fromUser: quoted.fromUser, type: quoted.type, mediaUrl: quoted.mediaUrl } : undefined,
    };
    setMessages(prev => [...prev, optimistic]);
    setConversations(prev =>
      prev.map(c =>
        c.id === convId
          ? { ...c, lastMessagePreview: `Tú: ${text}`, lastMessageAt: Date.now(), unreadCount: 0, isAiActive: false }
          : c
      )
    );
    try {
      const res = await sendMessage(convId, text, quoted?.id);
      setMessages(prev => {
        // Si el WS ya agregó el mensaje real, solo eliminar el temp
        if (res?.message && prev.some(m => m.id === res.message.id)) {
          return prev.filter(m => m.id !== tempId);
        }
        // Si el WS no llegó aún, reemplazar el temp por el real
        if (res?.message) {
          return prev.map(m => m.id === tempId ? { ...res.message } : m);
        }
        // Sin respuesta válida, eliminar temp (el WS lo agregará)
        return prev.filter(m => m.id !== tempId);
      });
      return true;
    } catch (err) {
      setMessages(prev => prev.filter(m => m.id !== tempId));
      setReplyTarget(quoted);
      return false;
    } finally {
      setSending(false);
      sendingRef.current = false;
    }
  }, [canSend, replyTarget]);

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const maxSize = 16 * 1024 * 1024;
    if (file.size > maxSize) {
      alert('Archivo muy grande. Máximo 16MB.');
      e.target.value = '';
      return;
    }
    setSelectedFile(file);
    if (file.type.startsWith('image/')) {
      const reader = new FileReader();
      reader.onload = (ev) => setFilePreview(ev.target?.result as string);
      reader.readAsDataURL(file);
    } else {
      setFilePreview(null);
    }
  }

  async function handleSendFile() {
    if (!selectedId || !selectedFile || uploading || !canSend) return;
    setUploading(true);
    
    let type: 'IMAGE' | 'VIDEO' | 'AUDIO' | 'DOCUMENT' = 'DOCUMENT';
    if (selectedFile.type.startsWith('image/')) {
      type = 'IMAGE';
    } else if (selectedFile.type.startsWith('video/')) {
      type = 'VIDEO';
    } else if (selectedFile.type.startsWith('audio/')) {
      type = 'AUDIO';
    }

    try {
      await sendMediaFile(selectedId, selectedFile, type);
      const msgRes = await getMessages(selectedId);
      setMessages(msgRes.messages);
      setSelectedFile(null);
      setFilePreview(null);
      setConversations(prev =>
        prev.map(c =>
          c.id === selectedId
            ? { ...c, lastMessagePreview: 'Tú: Archivo multimedia', lastMessageAt: Date.now(), unreadCount: 0 }
            : c
        )
      );
    } catch (err: any) {
      alert(err.message || 'Error al enviar archivo');
    } finally {
      setUploading(false);
    }
  }

  function clearFileSelection() {
    setSelectedFile(null);
    setFilePreview(null);
  }

  function closeAssignModal() {
    setAssignModalOpen(false);
    setAssignSearch('');
    setPendingAssignUserId(undefined);
    setReassignReason('');
    setReassignError('');
  }

  async function handleAssign(userId: string | null, reason?: string) {
    if (!selectedId) return;
    const targetUser = userId ? orgUsers.find(u => u.id === userId) : null;
    const isSelfAssign =
      userRole === 'SALES_LEADER' &&
      userId != null &&
      ((currentUserId != null && userId === currentUserId) ||
        (currentUserEmail != null &&
          targetUser?.email.toLowerCase() === currentUserEmail.toLowerCase()));
    const needsReason =
      userRole === 'SALES_LEADER' &&
      selectedConv?.assignedToUserId !== userId &&
      (Boolean(selectedConv?.assignedToUserId) || isSelfAssign);

    if (needsReason && reason === undefined) {
      setPendingAssignUserId(userId);
      setReassignReason('');
      setReassignError('');
      return;
    }

    const trimmedReason = reason?.trim() || '';
    if (needsReason && trimmedReason.length < 3) {
      setReassignError('Debes indicar un motivo de al menos 3 caracteres.');
      return;
    }

    setAssigning(true);
    setReassignError('');
    try {
      await assignConversation(selectedId, userId, trimmedReason || undefined);
      closeAssignModal();
      loadConversations(false);
      if (needsReason) {
        setToastMessage('Lead reasignado correctamente.');
        setTimeout(() => setToastMessage(''), 4000);
      }
    } catch (err: any) {
      const msg = err?.message || 'Error al reasignar el lead.';
      if (needsReason) {
        setReassignError(msg);
      } else {
        setToastMessage(msg);
        setTimeout(() => setToastMessage(''), 4000);
      }
    } finally {
      setAssigning(false);
    }
  }

  async function handleBackfill() {
    setBackfilling(true);
    try {
      const result = await backfillAssignments();
      if (result.total === 0) {
        setToastMessage('No hay chats históricos sin asignar.');
      } else {
        setToastMessage(`Se asignaron ${result.assigned} de ${result.total} chats históricos.`);
      }
      setTimeout(() => setToastMessage(''), 5000);
      loadConversations(false);
    } catch (err) {
      setToastMessage('Error al asignar chats históricos.');
      setTimeout(() => setToastMessage(''), 5000);
    } finally {
      setBackfilling(false);
    }
  }

  const userRole = myUserRole ?? myUserRoleRef.current;
  const currentUserId = myUserId ?? myUserIdRef.current;
  const currentUserEmail = myUserEmail ?? myUserEmailRef.current;

  const filteredUsers = orgUsers
    .filter(u => {
      const q = assignSearch.toLowerCase();
      return (u.displayName?.toLowerCase().includes(q) || u.email.toLowerCase().includes(q));
    })
    .sort((a, b) => (a.displayName || a.email).localeCompare(b.displayName || b.email));

  const handleGenerateReply = useCallback(async (): Promise<string | null> => {
    const convId = selectedIdRef.current;
    if (!convId || generating) return null;
    setGenerating(true);
    try {
      const res = await generateReply(convId);
      return res.text || '';
    } catch (err) {
      return null;
    } finally {
      setGenerating(false);
    }
  }, [generating]);

  async function handleToggleAi() {
    if (!selectedId || togglingAi) return;
    const currentConv = conversations.find(c => c.id === selectedId);
    if (userRole === 'SALES_LEADER' && currentConv?.assignedToUserId !== currentUserId) return;
    const nextState = currentConv?.isAiActive === true ? false : true;
    setTogglingAi(true);
    try {
      await toggleConversationAi(selectedId, nextState);
      setConversations(prev => prev.map(c => c.id === selectedId ? { ...c, isAiActive: nextState } : c));
    } catch (err: any) {
      console.error('Error alternando Fidel:', err);
    } finally {
      setTogglingAi(false);
    }
  }

  async function handleSaveGlobalAi() {
    setTogglingGlobalAi(true);
    try {
      const res = await setFidelGlobalAiStatus(targetGlobalState, applyToExistingCheck);
      setFidelGlobalActive(res.enabled);
      if (applyToExistingCheck) {
        setConversations(prev => prev.map(c => ({ ...c, isAiActive: res.enabled })));
      }
      setGlobalAiModalOpen(false);
      setToastMessage(
        res.enabled
          ? `Fidel Global activado${applyToExistingCheck ? ` (${res.updatedCount || 0} chats actualizados)` : ' para nuevos clientes'}`
          : `Fidel Global pausado${applyToExistingCheck ? ` (${res.updatedCount || 0} chats actualizados)` : ''}`
      );
      setTimeout(() => setToastMessage(''), 4500);
    } catch (err: any) {
      console.error('Error configurando Fidel Global:', err);
      setToastMessage('Error al actualizar Fidel Global');
      setTimeout(() => setToastMessage(''), 4000);
    } finally {
      setTogglingGlobalAi(false);
    }
  }

  async function handleSimulateClientMessage(presetText?: string) {
    const text = (presetText || simText).trim();
    if (!text || simSending) return;
    setSimSending(true);
    setSimNotice('');
    try {
      const currentConv = conversations.find(c => c.id === selectedId);
      await simulateIncomingMessage({
        text,
        phone: currentConv?.phone || '593991112233',
        contactName: currentConv?.name || 'Cliente Simulado',
      });
      setSimText('');
      setSimNotice('Mensaje enviado. Fidel responderá en breve...');
      setTimeout(() => setSimNotice(''), 4500);
    } catch (err: any) {
      console.error('Error simulando mensaje:', err);
      setSimNotice('Error al simular mensaje.');
    } finally {
      setSimSending(false);
    }
  }

  async function handleToggleTrainingMode() {
    if (!selectedId || togglingTraining) return;
    const nextState = !isTrainingMode;
    setTogglingTraining(true);
    try {
      const res = await toggleConversationTrainingMode(selectedId, nextState);
      setIsTrainingMode(res.isTrainingMode);
      setConversations(prev =>
        prev.map(c => (c.id === selectedId ? { ...c, isAiActive: res.isAiActive } : c))
      );
    } catch (err: any) {
      console.error('Error alternando Modo Entrenamiento:', err);
    } finally {
      setTogglingTraining(false);
    }
  }

  async function handleSendSandboxTraining(presetText?: string) {
    const text = (presetText || sandboxInput).trim();
    if (!text || sandboxSending) return;
    const currentHist = sandboxHistory.map(h => ({ role: h.role, text: h.text }));
    setSandboxInput('');
    setSandboxSending(true);
    setSandboxHistory(prev => [...prev, { role: 'trainer', text }]);
    try {
      const res = await runSandboxTrainingTurn({
        message: text,
        history: currentHist,
      });
      setSandboxHistory(prev => [
        ...prev,
        { role: 'fidel', text: res.text, mode: res.mode },
      ]);
      if (res.learnedRule) {
        setFidelRules(prev => [res.learnedRule!, ...prev.filter(r => r.id !== res.learnedRule!.id)]);
      }
    } catch (err: any) {
      setSandboxHistory(prev => [
        ...prev,
        { role: 'fidel', text: 'Error al procesar el turno de entrenamiento.' },
      ]);
    } finally {
      setSandboxSending(false);
    }
  }

  async function handleAddManualRule() {
    if (!newRuleInput.trim() || addingRule) return;
    setAddingRule(true);
    try {
      const res = await createFidelTrainingRule({
        instruction: newRuleInput.trim(),
        category: newRuleCategory,
      });
      if (res.rule) {
        setFidelRules(prev => [res.rule, ...prev.filter(r => r.id !== res.rule.id)]);
      }
      setNewRuleInput('');
    } catch (err: any) {
      console.error('Error agregando regla:', err);
    } finally {
      setAddingRule(false);
    }
  }

  async function handleToggleRule(ruleId: string, isActive: boolean) {
    try {
      const res = await toggleFidelTrainingRule(ruleId, isActive);
      setFidelRules(res.rules || []);
    } catch (err) {
      console.error('Error alternando regla:', err);
    }
  }

  async function handleDeleteRule(ruleId: string) {
    try {
      const res = await deleteFidelTrainingRule(ruleId);
      setFidelRules(res.rules || []);
    } catch (err) {
      console.error('Error eliminando regla:', err);
    }
  }

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(searchQuery.trim()), 350);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  useEffect(() => {
    if (debouncedSearch.length < 2) {
      setSearchingMessages(false);
      setMessageSearchError(false);
      return;
    }
    let active = true;
    setSearchingMessages(true);
    setMessageSearchError(false);
    searchConversationsByMessage(debouncedSearch)
      .then((matches) => {
        if (active) setMessageSearchResult({
          term: debouncedSearch,
          matches: Object.fromEntries(matches.map((match) => [match.conversationId, match.message])),
        });
      })
      .catch(() => { if (active) setMessageSearchError(true); })
      .finally(() => { if (active) setSearchingMessages(false); });
    return () => { active = false; };
  }, [debouncedSearch]);

  const normalizedSearch = useMemo(() => searchQuery.trim().toLowerCase(), [searchQuery]);
  const pendingMessageSearch = normalizedSearch.length >= 2 &&
    (debouncedSearch.toLowerCase() !== normalizedSearch || searchingMessages);
  const messageMatches = useMemo(
    () => (messageSearchResult.term.toLowerCase() === normalizedSearch
      ? messageSearchResult.matches
      : {}),
    [messageSearchResult, normalizedSearch],
  );
  const orgUsersById = useMemo(
    () => new Map(orgUsers.map((u) => [u.id, u])),
    [orgUsers],
  );
  const isMineForLeader = useCallback(
    (c: Conversation) => {
      if (!c.assignedToUserId) return false;
      if (currentUserId != null && c.assignedToUserId === currentUserId) return true;
      if (currentUserEmail != null) {
        const owner = orgUsersById.get(c.assignedToUserId);
        if (owner?.email && owner.email.toLowerCase() === currentUserEmail.toLowerCase()) {
          return true;
        }
      }
      return false;
    },
    [currentUserId, currentUserEmail, orgUsersById],
  );
  const searchFilteredConversations = useMemo(
    () => conversations.filter((conversation) =>
      !normalizedSearch ||
      conversation.phone.includes(normalizedSearch) ||
      conversation.name?.toLowerCase().includes(normalizedSearch) ||
      conversation.lastMessagePreview.toLowerCase().includes(normalizedSearch) ||
      messageMatches[conversation.id] !== undefined
    ),
    [conversations, normalizedSearch, messageMatches],
  );
  const leaderTabCounts = useMemo(() => {
    if (userRole !== 'SALES_LEADER') {
      return { mineTotal: 0, teamTotal: 0, mineUnread: 0 };
    }
    let mineTotal = 0;
    let teamTotal = 0;
    let mineUnread = 0;
    for (const c of searchFilteredConversations) {
      if (isMineForLeader(c)) {
        mineTotal += 1;
        if ((c.unreadCount ?? 0) > 0 && c.id !== selectedId) {
          mineUnread += 1;
        }
      } else {
        teamTotal += 1;
      }
    }
    return { mineTotal, teamTotal, mineUnread };
  }, [userRole, searchFilteredConversations, isMineForLeader, selectedId]);
  const filteredConversations = useMemo(
    () => (
      userRole === 'SALES_LEADER'
        ? searchFilteredConversations.filter((c) =>
            leaderInboxTab === 'mine' ? isMineForLeader(c) : !isMineForLeader(c),
          )
        : searchFilteredConversations
    ),
    [userRole, searchFilteredConversations, leaderInboxTab, isMineForLeader],
  );

  const selectedConv = useMemo(
    () => conversations.find(c => c.id === selectedId),
    [conversations, selectedId],
  );
  const assignedAgentObj = selectedConv?.assignedToUserId
    ? orgUsers.find(u => u.id === selectedConv.assignedToUserId)
    : null;
  const isAssignedToCurrentUser = Boolean(
    selectedConv &&
      ((currentUserId && selectedConv.assignedToUserId === currentUserId) ||
        (currentUserEmail &&
          assignedAgentObj?.email &&
          assignedAgentObj.email.toLowerCase() === currentUserEmail.toLowerCase())),
  );
  const isReadOnlySupervisor =
    userRole === 'SALES_LEADER' &&
    Boolean(currentUserId || currentUserEmail) &&
    !isAssignedToCurrentUser;
  const assignedAgentLabel = assignedAgentObj
    ? (assignedAgentObj.displayName ? `${assignedAgentObj.displayName} (${assignedAgentObj.email})` : assignedAgentObj.email)
    : null;

  useEffect(() => {
    if (selectedConv) {
      setEditName(selectedConv.name || '');
      setEditEmail(selectedConv.email || '');
      setEditTagId(selectedConv.tagId ?? null);
      setEditSandbox(selectedConv.isSandboxAuthorized || false);
    }
  }, [selectedConv]);

  useEffect(() => {
    if (selectedId && detailsOpen) {
      setLoadingGallery(true);
      getGallery(selectedId)
        .then(res => { setGallery(res.items); setGalleryNextCursor(res.nextCursor); })
        .catch(() => {})
        .finally(() => setLoadingGallery(false));
    }
  }, [selectedId, detailsOpen]);

  async function loadMoreGallery() {
    if (!selectedId || !galleryNextCursor || loadingMoreGallery) return;
    setLoadingMoreGallery(true);
    try {
      const res = await getGallery(selectedId, galleryNextCursor);
      setGallery(prev => [...prev, ...res.items]);
      setGalleryNextCursor(res.nextCursor);
    } catch (err) {} finally { setLoadingMoreGallery(false); }
  }

  function handleDetailsScroll(e: React.UIEvent<HTMLDivElement>) {
    const el = e.currentTarget;
    if (el.scrollHeight - el.scrollTop - el.clientHeight < 150) {
      loadMoreGallery();
    }
  }

  async function handleUpdateContact(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedConv?.contactId || updatingContact) return;
    setUpdatingContact(true);
    try {
      await updateContact(selectedConv.contactId, {
        name: editName.trim() || undefined,
        email: editEmail.trim() || undefined,
        tagId: editTagId,
        isSandboxAuthorized: editSandbox,
      });
      await loadConversations(false);
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Error al guardar contacto');
    } finally {
      setUpdatingContact(false);
    }
  }



  if (!mounted) return null;

  return (
    <div style={{ display: 'flex', width: '100%', height: '100vh', background: '#040404', color: '#F2F2F2', overflow: 'hidden' }}>
      
      {/* Mobile sidebar backdrop */}
      {sidebarOpen && <div className="sidebar-backdrop" onClick={() => setSidebarOpen(false)} />}

      {/* Toast de notificación */}
      {toastMessage && (
        <div style={{ position: 'fixed', top: '1.5rem', right: '1.5rem', zIndex: 9999, background: '#EF4444', color: '#FFF', padding: '0.75rem 1.5rem', borderRadius: '14px', fontSize: '0.85rem', fontWeight: 700, boxShadow: '0 10px 30px rgba(239, 68, 68, 0.4)', animation: 'fadeIn 0.3s ease' }}>
          {toastMessage}
        </div>
      )}

      {/* ── Sidebar: Lista de Chats ── */}
      <aside className={`${styles.sidebar}${sidebarOpen ? ` ${styles.sidebarVisible}` : ''}`}>
        <div style={{ padding: '1.5rem', borderBottom: '1px solid rgba(255,255,255,0.05)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem' }}>
            <h2 style={{ fontSize: '1.5rem', fontWeight: 900, textTransform: 'uppercase', letterSpacing: '-0.02em' }}>Mensajes</h2>
            {userRole === 'ORG_ADMIN' && (
              <button
                onClick={handleBackfill}
                disabled={backfilling}
                style={{ padding: '0.4rem 0.8rem', background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.2)', borderRadius: '8px', color: backfilling ? '#666' : '#EF4444', fontSize: '0.6rem', fontWeight: 800, cursor: backfilling ? 'not-allowed' : 'pointer', textTransform: 'uppercase', letterSpacing: '0.03em' }}
              >
                {backfilling ? 'Asignando...' : 'Asignar todas'}
              </button>
            )}
          </div>

          {/* Master Switch: Fidel Global */}
          <div style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            background: fidelGlobalActive ? 'rgba(16, 185, 129, 0.12)' : 'rgba(255, 255, 255, 0.03)',
            border: fidelGlobalActive ? '1px solid rgba(16, 185, 129, 0.35)' : '1px solid rgba(255, 255, 255, 0.06)',
            borderRadius: '12px',
            padding: '0.6rem 0.85rem',
            marginBottom: '1rem',
            transition: 'all 0.2s ease',
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <span style={{
                width: '9px',
                height: '9px',
                borderRadius: '50%',
                background: fidelGlobalActive ? '#10B981' : '#64748B',
                boxShadow: fidelGlobalActive ? '0 0 10px #10B981' : 'none',
                display: 'inline-block',
                flexShrink: 0,
              }} />
              <div>
                <div style={{ fontSize: '0.74rem', fontWeight: 800, color: fidelGlobalActive ? '#34D399' : '#CBD5E1', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                  <span>Fidel Global:</span>
                  <span style={{ color: fidelGlobalActive ? '#10B981' : '#94A3B8' }}>{fidelGlobalActive ? 'ACTIVO' : 'PAUSADO'}</span>
                </div>
                <div style={{ fontSize: '0.62rem', color: '#94A3B8', marginTop: '0.1rem' }}>
                  {fidelGlobalActive ? 'Responde a nuevos leads en automático' : 'Nuevos chats para asesor humano'}
                </div>
              </div>
            </div>

            {userRole === 'ORG_ADMIN' && (
              <button
                type="button"
                onClick={() => {
                  setTargetGlobalState(!fidelGlobalActive);
                  setApplyToExistingCheck(false);
                  setGlobalAiModalOpen(true);
                }}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.35rem',
                  background: fidelGlobalActive ? 'rgba(16, 185, 129, 0.2)' : 'rgba(255, 255, 255, 0.08)',
                  border: fidelGlobalActive ? '1px solid rgba(16, 185, 129, 0.45)' : '1px solid rgba(255, 255, 255, 0.15)',
                  borderRadius: '8px',
                  padding: '0.35rem 0.65rem',
                  color: fidelGlobalActive ? '#6EE7B7' : '#F1F5F9',
                  fontSize: '0.66rem',
                  fontWeight: 800,
                  cursor: 'pointer',
                  transition: 'all 0.15s ease',
                }}
                title="Configurar interruptor global de Fidel"
              >
                {fidelGlobalActive ? (
                  <PauseIcon style={{ width: '0.65rem', height: '0.65rem', color: '#6EE7B7' }} />
                ) : (
                  <ZapIcon style={{ width: '0.65rem', height: '0.65rem', color: '#F1F5F9' }} />
                )}
                <span>{fidelGlobalActive ? 'Pausar' : 'Activar'}</span>
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => {
              if (userRole !== 'ORG_ADMIN') setTrainingTab('rules');
              setTrainingPanelOpen(true);
            }}
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              width: '100%',
              background: 'rgba(245, 158, 11, 0.08)',
              border: '1px solid rgba(245, 158, 11, 0.28)',
              borderRadius: '10px',
              padding: '0.55rem 0.75rem',
              marginBottom: '0.75rem',
              color: '#FBBF24',
              fontSize: '0.7rem',
              fontWeight: 800,
              cursor: 'pointer',
              transition: 'all 0.15s ease',
            }}
            title={userRole === 'ORG_ADMIN' ? 'Abrir Auditoría de Reglas Aprendidas y Simulador de Entrenamiento' : 'Ver y activar/desactivar reglas de Fidel'}
          >
            <span style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
              <SparklesIcon style={{ width: '0.85rem', height: '0.85rem', color: '#F59E0B' }} />
              <span>{userRole === 'ORG_ADMIN' ? 'Entrenamiento & Reglas de Fidel' : 'Reglas de Fidel'}</span>
            </span>
            <span style={{
              background: 'rgba(245, 158, 11, 0.2)',
              padding: '0.15rem 0.45rem',
              borderRadius: '6px',
              fontSize: '0.62rem',
            }}>
              {fidelRules.filter(r => r.isActive).length} activas
            </span>
          </button>

          <div style={{ position: 'relative' }}>
            <SearchIcon style={{ position: 'absolute', left: '1rem', top: '50%', transform: 'translateY(-50%)', color: '#444' }} />
            <input 
              type="text" 
              placeholder="Buscar contacto o mensaje..."
              maxLength={120}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              style={{ width: '100%', background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.05)', borderRadius: '12px', padding: '0.75rem 1rem 0.75rem 2.8rem', color: 'white', outline: 'none', fontSize: '0.9rem' }}
            />
          </div>
          {pendingMessageSearch && <p style={{ color: '#888', fontSize: '0.7rem', marginTop: 8 }}>Buscando en mensajes...</p>}
          {searchQuery.trim().length >= 2 && messageSearchError && <p style={{ color: '#EF4444', fontSize: '0.7rem', marginTop: 8 }}>No se pudo buscar en los mensajes. Inténtalo de nuevo.</p>}
          {userRole === 'SALES_LEADER' && (
            <div
              style={{
                marginTop: '0.75rem',
                display: 'grid',
                gridTemplateColumns: '1fr 1fr',
                gap: '0.35rem',
                padding: '0.25rem',
                background: 'rgba(255,255,255,0.03)',
                border: '1px solid rgba(255,255,255,0.06)',
                borderRadius: '12px',
              }}
            >
              <button
                type="button"
                onClick={() => setLeaderInboxTab('mine')}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '0.35rem',
                  padding: '0.5rem 0.45rem',
                  borderRadius: '9px',
                  border: leaderInboxTab === 'mine' ? '1px solid rgba(239, 68, 68, 0.35)' : '1px solid transparent',
                  background: leaderInboxTab === 'mine' ? 'rgba(239, 68, 68, 0.16)' : 'transparent',
                  color: leaderInboxTab === 'mine' ? '#FCA5A5' : '#8C8C8C',
                  fontSize: '0.7rem',
                  fontWeight: 800,
                  cursor: 'pointer',
                  transition: 'all 0.15s ease',
                  position: 'relative',
                }}
              >
                <span>Mis Leads</span>
                <span
                  style={{
                    fontSize: '0.62rem',
                    padding: '0.05rem 0.38rem',
                    borderRadius: '999px',
                    background: leaderInboxTab === 'mine' ? 'rgba(239, 68, 68, 0.28)' : 'rgba(255,255,255,0.08)',
                    color: leaderInboxTab === 'mine' ? '#FFFFFF' : '#94A3B8',
                  }}
                >
                  {leaderTabCounts.mineTotal}
                </span>
                {leaderTabCounts.mineUnread > 0 && (
                  <span
                    style={{
                      width: '6px',
                      height: '6px',
                      borderRadius: '50%',
                      background: '#EF4444',
                      boxShadow: '0 0 6px #EF4444',
                    }}
                  />
                )}
              </button>
              <button
                type="button"
                onClick={() => setLeaderInboxTab('team')}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '0.35rem',
                  padding: '0.5rem 0.45rem',
                  borderRadius: '9px',
                  border: leaderInboxTab === 'team' ? '1px solid rgba(245, 158, 11, 0.35)' : '1px solid transparent',
                  background: leaderInboxTab === 'team' ? 'rgba(245, 158, 11, 0.15)' : 'transparent',
                  color: leaderInboxTab === 'team' ? '#FBBF24' : '#8C8C8C',
                  fontSize: '0.7rem',
                  fontWeight: 800,
                  cursor: 'pointer',
                  transition: 'all 0.15s ease',
                }}
              >
                <span>Auditoría Equipo</span>
                <span
                  style={{
                    fontSize: '0.62rem',
                    padding: '0.05rem 0.38rem',
                    borderRadius: '999px',
                    background: leaderInboxTab === 'team' ? 'rgba(245, 158, 11, 0.25)' : 'rgba(255,255,255,0.08)',
                    color: leaderInboxTab === 'team' ? '#FEF3C7' : '#94A3B8',
                  }}
                >
                  {leaderTabCounts.teamTotal}
                </span>
              </button>
            </div>
          )}
        </div>

        <div style={{ flex: 1, overflowY: 'auto', padding: '0.75rem' }} className="custom-scrollbar">
          {loading ? (
            <div style={{ padding: '4rem 2rem', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '1rem' }}>
              <div className="pulse-heartbeat">
                <svg width="40" height="40" viewBox="0 0 24 24" fill="#EF4444">
                  <path d="M13 10V3L4 14h7v7l9-11h-7z" />
                </svg>
              </div>
              <span style={{ fontSize: '0.65rem', fontWeight: 900, color: '#222', textTransform: 'uppercase', letterSpacing: '0.2em' }}>Sincronizando</span>
            </div>
          ) : filteredConversations.length === 0 && searchQuery.trim() && !pendingMessageSearch && !messageSearchError ? (
            <p style={{ padding: '2rem 1rem', color: '#777', fontSize: '0.8rem', textAlign: 'center' }}>
              {searchQuery.trim().length < 2 ? 'Escribe al menos 2 caracteres para buscar mensajes.' : 'No hay contactos ni mensajes que coincidan.'}
            </p>
          ) : userRole === 'SALES_LEADER' && filteredConversations.length === 0 && !searchQuery.trim() ? (
            <p style={{ padding: '2.5rem 1rem', color: '#666', fontSize: '0.8rem', textAlign: 'center' }}>
              {leaderInboxTab === 'mine'
                ? 'No tienes leads asignados directamente a ti.'
                : 'No hay leads asignados al resto del equipo.'}
            </p>
          ) : filteredConversations.map(c => (
            <ConversationListItem
              key={c.id}
              conversation={c}
              isSelected={selectedId === c.id}
              matchSnippet={messageMatches[c.id]}
              assignedAgentBadge={
                userRole === 'SALES_LEADER' && leaderInboxTab === 'team'
                  ? c.assignedToUserId
                    ? orgUsersById.get(c.assignedToUserId)?.displayName ||
                      orgUsersById.get(c.assignedToUserId)?.email ||
                      'Asesor'
                    : 'Sin asignar'
                  : undefined
              }
              onSelect={handleSelectConversation}
            />
          ))}
        </div>
      </aside>

      {/* ── Main: Área de Conversación ── */}
      <main style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', background: '#040404', position: 'relative' }}>
        {selectedId ? (
          <>
            {/* Header del Chat */}
            <header style={{ height: '80px', borderBottom: '1px solid rgba(255,255,255,0.05)', display: 'flex', alignItems: 'center', padding: '0 2rem', justifyContent: 'space-between', background: 'rgba(4,4,4,0.8)', backdropFilter: 'blur(10px)', zIndex: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
                <button 
                  onClick={() => setSidebarOpen(true)} 
                  className="mobile-sidebar-toggle"
                  aria-label="Abrir lista de conversaciones"
                >
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                    <line x1="3" y1="6" x2="21" y2="6" /><line x1="3" y1="12" x2="21" y2="12" /><line x1="3" y1="18" x2="21" y2="18" />
                  </svg>
                </button>
                <div style={{ width: '42px', height: '42px', borderRadius: '12px', background: 'rgba(239, 68, 68, 0.1)', color: '#EF4444', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <PersonIcon />
                </div>
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                    <h3 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 800 }}>{selectedConv?.name || formatPhoneDisplay(selectedConv?.phone || '')}</h3>
                    {selectedConv?.channel === 'TIKTOK' && (
                      <span style={{ fontSize: '0.65rem', fontWeight: 800, padding: '0.15rem 0.5rem', borderRadius: 8, background: 'rgba(255,255,255,0.1)', color: '#F2F2F2', border: '1px solid rgba(255,255,255,0.2)' }}>
                        TikTok
                      </span>
                    )}
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                    <div style={{ width: '6px', height: '6px', borderRadius: '50%', background: canSend ? '#4ADE80' : '#EF4444' }}></div>
                    <span style={{ fontSize: '0.7rem', color: '#666', textTransform: 'uppercase', fontWeight: 700, letterSpacing: '0.05em' }}>
                      {canSend ? 'Ventana de 24h activa' : 'Fuera de ventana'}
                    </span>
                  </div>
                </div>
              </div>
              <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', position: 'relative' }}>
                <button
                  type="button"
                  onClick={handleToggleAi}
                  disabled={togglingAi || isReadOnlySupervisor}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.45rem',
                    background: selectedConv?.isAiActive === true ? 'rgba(56, 189, 248, 0.12)' : 'rgba(255, 255, 255, 0.04)',
                    border: selectedConv?.isAiActive === true ? '1px solid rgba(56, 189, 248, 0.4)' : '1px solid rgba(255, 255, 255, 0.08)',
                    color: selectedConv?.isAiActive === true ? '#38BDF8' : '#94A3B8',
                    padding: '0.6rem 1rem',
                    borderRadius: '10px',
                    fontSize: '0.72rem',
                    fontWeight: 800,
                    cursor: (togglingAi || isReadOnlySupervisor) ? 'not-allowed' : 'pointer',
                    opacity: isReadOnlySupervisor ? 0.65 : 1,
                    transition: 'all 0.2s',
                  }}
                  title={
                    isReadOnlySupervisor
                      ? 'Modo supervisión: no puedes alterar el estado de Fidel en chats de otros asesores'
                      : selectedConv?.isAiActive === true
                      ? 'Fidel responderá automáticamente. Click para pausarlo.'
                      : 'Fidel está pausado. Click para reactivarlo.'
                  }
                >
                  {selectedConv?.isAiActive === true ? (
                    <BotIcon style={{ width: '0.85rem', height: '0.85rem', color: '#38BDF8' }} />
                  ) : (
                    <PauseIcon style={{ width: '0.75rem', height: '0.75rem', color: '#94A3B8' }} />
                  )}
                  <span>{selectedConv?.isAiActive === true ? 'Fidel Activo' : 'Control Asesor'}</span>
                </button>

                {userRole === 'ORG_ADMIN' && (
                  <button
                    type="button"
                    onClick={handleToggleTrainingMode}
                    disabled={togglingTraining}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.45rem',
                      background: isTrainingMode ? 'rgba(245, 158, 11, 0.2)' : 'rgba(255, 255, 255, 0.03)',
                      border: isTrainingMode ? '1px solid rgba(245, 158, 11, 0.55)' : '1px solid rgba(255, 255, 255, 0.08)',
                      color: isTrainingMode ? '#FBBF24' : '#8C8C8C',
                      padding: '0.6rem 0.95rem',
                      borderRadius: '10px',
                      fontSize: '0.72rem',
                      fontWeight: 800,
                      cursor: togglingTraining ? 'wait' : 'pointer',
                      transition: 'all 0.2s',
                    }}
                    title={isTrainingMode ? 'Modo Entrenamiento ACTIVO en este chat (Roleplay y Aprendizaje). Click para volver a modo normal.' : 'Activar Modo Entrenamiento (Roleplay) para este contacto'}
                  >
                    <ZapIcon style={{ width: '0.85rem', height: '0.85rem', color: isTrainingMode ? '#F59E0B' : '#8C8C8C' }} />
                    <span>{isTrainingMode ? 'Entrenando' : 'Entrenar Chat'}</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setSimulatorOpen(prev => !prev)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.45rem',
                    background:
                      simulatorOpen
                        ? 'rgba(16, 185, 129, 0.18)'
                        : 'rgba(255, 255, 255, 0.03)',
                    border:
                      simulatorOpen
                        ? '1px solid rgba(16, 185, 129, 0.5)'
                        : '1px solid rgba(255, 255, 255, 0.05)',
                    color:
                      simulatorOpen
                        ? '#34D399'
                        : '#8C8C8C',
                    padding: '0.6rem 1rem',
                    borderRadius: '10px',
                    fontSize: '0.72rem',
                    fontWeight: 800,
                    cursor: 'pointer',
                    transition: 'all 0.2s',
                  }}
                  title="Ficha Comercial MCP de Fidel (Intención, Línea y Tools)"
                >
                  <SparklesIcon style={{ width: '0.9rem', height: '0.9rem' }} />
                  <span>Ficha MCP</span>
                  {mcpIntel?.intentLevel && (
                    <span style={{
                      padding: '0.15rem 0.45rem',
                      borderRadius: '6px',
                      fontSize: '0.62rem',
                      fontWeight: 800,
                      background: mcpIntel.intentLevel === 'ALTO' ? 'rgba(16, 185, 129, 0.25)' : mcpIntel.intentLevel === 'MEDIO' ? 'rgba(245, 158, 11, 0.25)' : 'rgba(100, 116, 139, 0.25)',
                      color: mcpIntel.intentLevel === 'ALTO' ? '#34D399' : mcpIntel.intentLevel === 'MEDIO' ? '#FBBF24' : '#94A3B8',
                    }}>
                      {mcpIntel.intentLevel}
                    </span>
                  )}
                </button>

                {(userRole === 'ORG_ADMIN' || userRole === 'SALES_LEADER') && (
                  <button
                    onClick={() => {
                      setPendingAssignUserId(undefined);
                      setReassignReason('');
                      setReassignError('');
                      setAssignModalOpen(true);
                    }}
                    style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.05)', color: '#8C8C8C', padding: '0.6rem 1.2rem', borderRadius: '10px', fontSize: '0.65rem', fontWeight: 700, cursor: 'pointer', textTransform: 'uppercase' }}
                  >
                    {selectedConv?.assignedToUserId ? 'Reasignar' : 'Asignar'}
                  </button>
                )}
                <button 
                  onClick={() => setDetailsOpen(!detailsOpen)}
                  style={{ 
                    background: detailsOpen ? 'rgba(239, 68, 68, 0.1)' : 'rgba(255,255,255,0.03)', 
                    border: detailsOpen ? '1px solid #EF4444' : '1px solid rgba(255,255,255,0.05)', 
                    color: detailsOpen ? '#EF4444' : '#8C8C8C', 
                    padding: '0.6rem 1.2rem', 
                    borderRadius: '10px', 
                    fontSize: '0.75rem', 
                    fontWeight: 700, 
                    cursor: 'pointer', 
                    transition: 'all 0.2s' 
                  }}
                >
                  VER DETALLES
                </button>
              </div>
            </header>

            {/* Mensajes */}
            <div
              ref={messagesContainerRef}
              onScroll={handleMessagesScroll}
              style={{ flex: 1, overflowY: 'auto', padding: '2rem', display: 'flex', flexDirection: 'column', gap: '1.5rem', position: 'relative' }}
              className="custom-scrollbar"
            >
              {loadingMessages ? (
                <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', background: '#040404', zIndex: 5 }}>
                   <div className="pulse-heartbeat">
                    <svg width="60" height="60" viewBox="0 0 24 24" fill="#EF4444">
                      <path d="M13 10V3L4 14h7v7l9-11h-7z" />
                    </svg>
                  </div>
                  <p style={{ marginTop: '1.5rem', fontSize: '0.7rem', fontWeight: 900, color: '#222', textTransform: 'uppercase', letterSpacing: '0.4em' }}>Sincronizando Conversación</p>
                </div>
              ) : (
                <>
                  {loadingMore && (
                    <div style={{ display: 'flex', justifyContent: 'center', padding: '0.5rem 0' }}>
                      <Spinner size={18} />
                    </div>
                  )}
                  {messages.map((m, index) => {
                    const previousMessage = messages[index - 1];
                    const startsNewDay = !previousMessage || !isSameLocalDay(m.timestamp, previousMessage.timestamp);
                    return (
                      <MessageBubble
                        key={m.id}
                        message={m}
                        startsNewDay={startsNewDay}
                        contactName={selectedConv?.name}
                        isReadOnlySupervisor={isReadOnlySupervisor}
                        onReply={handleSelectReplyTarget}
                        onOpenLightbox={handleOpenLightbox}
                      />
                    );
                  })}
                </>
              )}
              {typingHint && (
                <div style={{ alignSelf: 'flex-start', color: '#EF4444', fontSize: '0.75rem', fontStyle: 'italic', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <div className="typing-dot"></div>
                  {typingHint}
                </div>
              )}
            </div>

            {/* Footer de Entrada */}
            <footer style={{ padding: '1.5rem 2rem', background: '#040404' }}>
              {isReadOnlySupervisor ? (
                <div style={{
                  background: 'rgba(245, 158, 11, 0.06)',
                  border: '1px solid rgba(245, 158, 11, 0.25)',
                  borderRadius: '16px',
                  padding: '1rem 1.25rem',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '1rem',
                }}>
                  <div style={{ fontSize: '0.82rem', color: '#FBBF24', fontWeight: 700 }}>
                    Modo supervisión (solo lectura) — {assignedAgentLabel ? `Chat asignado a ${assignedAgentLabel}` : 'Chat no asignado a tu usuario'}.
                    <span style={{ display: 'block', fontSize: '0.72rem', color: '#94A3B8', fontWeight: 500, marginTop: '0.2rem' }}>
                      Solo puedes enviar mensajes e interactuar en los leads asignados directamente a ti.
                    </span>
                  </div>
                </div>
              ) : (
                <>
                  {selectedFile && (
                    <div style={{ marginBottom: '0.75rem', padding: '0.75rem', background: '#0D0D0D', border: '1px solid rgba(255,255,255,0.08)', borderRadius: '16px', display: 'flex', alignItems: 'center', gap: '1rem' }}>
                      {filePreview ? (
                        <img src={filePreview} alt="Preview" style={{ width: '60px', height: '60px', borderRadius: '10px', objectFit: 'cover' }} />
                      ) : (
                        <div style={{ width: '60px', height: '60px', borderRadius: '10px', background: 'rgba(255,255,255,0.05)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#EF4444' }}>
                          <svg style={{ width: '1.8rem', height: '1.8rem' }} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/>
                          </svg>
                        </div>
                      )}
                      <span style={{ flex: 1, fontSize: '0.8rem', color: '#8C8C8C', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{selectedFile.name}</span>
                      <button onClick={clearFileSelection} style={{ background: 'rgba(255,255,255,0.05)', border: 'none', borderRadius: '8px', color: '#8C8C8C', padding: '0.4rem 0.8rem', cursor: 'pointer', fontSize: '0.7rem' }}>Cancelar</button>
                      <button onClick={handleSendFile} disabled={uploading} style={{ background: '#EF4444', border: 'none', borderRadius: '10px', color: 'white', padding: '0.5rem 1.2rem', cursor: 'pointer', fontSize: '0.7rem', fontWeight: 800, display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                        {uploading ? <Spinner size={12} /> : null}
                        {uploading ? 'Subiendo...' : 'Enviar'}
                      </button>
                    </div>
                  )}
                  {replyTarget && (
                    <div style={{ marginBottom: '0.75rem', padding: '0.6rem 1rem', background: '#0D0D0D', border: '1px solid rgba(255,255,255,0.08)', borderLeft: '3px solid #EF4444', borderRadius: '12px', display: 'flex', alignItems: 'center', gap: '1rem' }}>
                      <div style={{ flex: 1, overflow: 'hidden' }}>
                        <div style={{ fontSize: '0.7rem', fontWeight: 800, color: '#EF4444' }}>
                          Respondiendo a {replyTarget.fromUser ? (selectedConv?.name || 'Contacto') : 'ti'}
                        </div>
                        <div style={{ fontSize: '0.8rem', color: '#8C8C8C', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {replyTarget.text || (replyTarget.type && replyTarget.type !== 'TEXT' ? `📎 ${replyTarget.type}` : '')}
                        </div>
                      </div>
                      <button onClick={() => setReplyTarget(null)} style={{ background: 'rgba(255,255,255,0.05)', border: 'none', borderRadius: '8px', color: '#8C8C8C', padding: '0.4rem 0.6rem', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }} title="Cancelar respuesta">
                        <CloseIcon style={{ width: '0.75rem', height: '0.75rem' }} />
                      </button>
                    </div>
                  )}
                  <input
                    type="file"
                    ref={fileInputRef}
                    onChange={handleFileSelect}
                    style={{ display: 'none' }}
                  />
                  <MessageComposer
                    canSend={canSend}
                    sending={sending}
                    generating={generating}
                    onOpenFilePicker={handleOpenFilePicker}
                    onSendText={handleSendText}
                    onGenerateDraft={handleGenerateReply}
                  />
                </>
              )}
            </footer>
          </>
        ) : (
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', opacity: 0.3 }}>
            <Image src="/assets/images/NOIRLINE2.png" alt="Nextline" width={120} height={120} style={{ filter: 'grayscale(1)', marginBottom: '2rem' }} />
            <p style={{ fontSize: '0.9rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.2em' }}>Selecciona una conversación</p>
          </div>
        )}
      </main>

      {/* ── Sidebar: Ficha Comercial MCP de Fidel ── */}
      {simulatorOpen && selectedConv && (
        <aside className="custom-scrollbar" style={{
          width: '390px',
          minWidth: '340px',
          flexShrink: 0,
          background: '#0B0F19',
          borderLeft: '1px solid rgba(16, 185, 129, 0.25)',
          display: 'flex',
          flexDirection: 'column',
          overflowY: 'auto',
          zIndex: 15,
          padding: '1.25rem',
          animation: 'slideInRight 0.3s ease-out',
        }}>
          {/* Header */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.2rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <div style={{
                width: '32px',
                height: '32px',
                borderRadius: '8px',
                background: 'rgba(16, 185, 129, 0.15)',
                color: '#34D399',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}>
                <SparklesIcon style={{ width: '1rem', height: '1rem' }} />
              </div>
              <div>
                <h3 style={{ fontSize: '0.92rem', fontWeight: 900, textTransform: 'uppercase', letterSpacing: '0.05em', margin: 0, color: '#F8FAFC' }}>
                  Ficha Comercial MCP
                </h3>
                <span style={{ fontSize: '0.65rem', color: '#34D399', fontWeight: 700 }}>
                  Inteligencia en Tiempo Real & Tools
                </span>
              </div>
            </div>
            <button 
              onClick={() => setSimulatorOpen(false)}
              style={{
                background: 'rgba(255,255,255,0.04)',
                border: 'none',
                borderRadius: '50%',
                width: '28px',
                height: '28px',
                color: '#8C8C8C',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                padding: 0,
                transition: 'all 0.15s ease',
              }}
              title="Cerrar Ficha MCP"
            >
              <CloseIcon style={{ width: '0.8rem', height: '0.8rem' }} />
            </button>
          </div>

          <div className="custom-scrollbar" style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0, gap: '0.9rem', overflowY: 'auto', paddingRight: '0.2rem' }}>
              {/* Banner Estado Servidor MCP */}
              <div style={{
                background: 'linear-gradient(135deg, rgba(16, 185, 129, 0.12) 0%, rgba(6, 78, 59, 0.2) 100%)',
                border: '1px solid rgba(16, 185, 129, 0.3)',
                borderRadius: '12px',
                padding: '0.75rem 0.9rem',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
              }}>
                <div>
                  <div style={{ fontSize: '0.76rem', fontWeight: 800, color: '#34D399', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                    <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: '#10B981', display: 'inline-block', boxShadow: '0 0 8px #10B981' }}></span>
                    Fidel MCP Server (Render)
                  </div>
                  <div style={{ fontSize: '0.66rem', color: '#94A3B8', marginTop: '0.15rem' }}>
                    Tenant: <strong style={{ color: '#E2E8F0' }}>Clear Minds</strong> &bull; Modo: <span style={{ color: (mcpIntel?.status || 'AI_ACTIVE') === 'AI_ACTIVE' ? '#34D399' : '#F59E0B', fontWeight: 700 }}>{mcpIntel?.status || 'AI_ACTIVE'}</span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    if (!selectedId) return;
                    setLoadingMcpIntel(true);
                    try {
                      const res = await getFidelConversationIntel(selectedId);
                      if (res?.intel) {
                        setMcpIntel(prev => ({ ...(prev || {}), ...res.intel }));
                      }
                    } finally {
                      setLoadingMcpIntel(false);
                    }
                  }}
                  style={{
                    background: 'rgba(255,255,255,0.06)',
                    border: '1px solid rgba(255,255,255,0.1)',
                    borderRadius: '8px',
                    padding: '0.35rem 0.6rem',
                    color: '#CBD5E1',
                    fontSize: '0.66rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                  title="Actualizar Ficha MCP"
                >
                  {loadingMcpIntel ? 'Cargando...' : 'Refrescar'}
                </button>
              </div>

              {/* Tarjeta 1: Intención de Compra */}
              <div style={{
                background: 'rgba(255, 255, 255, 0.02)',
                border: '1px solid rgba(255, 255, 255, 0.08)',
                borderRadius: '12px',
                padding: '0.85rem',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.5rem',
              }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontSize: '0.68rem', fontWeight: 800, color: '#94A3B8', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                    Intención de Compra
                  </span>
                  {mcpIntel?.intentLevel ? (
                    <span style={{
                      padding: '0.2rem 0.6rem',
                      borderRadius: '8px',
                      fontSize: '0.7rem',
                      fontWeight: 800,
                      background:
                        mcpIntel.intentLevel === 'ALTO'
                          ? 'rgba(16, 185, 129, 0.25)'
                          : mcpIntel.intentLevel === 'MEDIO'
                          ? 'rgba(245, 158, 11, 0.25)'
                          : 'rgba(100, 116, 139, 0.25)',
                      color:
                        mcpIntel.intentLevel === 'ALTO'
                          ? '#34D399'
                          : mcpIntel.intentLevel === 'MEDIO'
                          ? '#FBBF24'
                          : '#94A3B8',
                      border:
                        mcpIntel.intentLevel === 'ALTO'
                          ? '1px solid rgba(16, 185, 129, 0.4)'
                          : mcpIntel.intentLevel === 'MEDIO'
                          ? '1px solid rgba(245, 158, 11, 0.4)'
                          : '1px solid rgba(100, 116, 139, 0.4)',
                    }}>
                      {mcpIntel.intentLevel === 'ALTO' ? 'ALTO (Lead Caliente)' : mcpIntel.intentLevel === 'MEDIO' ? 'MEDIO (Evaluando)' : 'BAJO (Informativo)'}
                    </span>
                  ) : (
                    <span style={{ fontSize: '0.68rem', color: '#64748B' }}>Pendiente de análisis</span>
                  )}
                </div>

                <div style={{ fontSize: '0.74rem', color: '#E2E8F0', lineHeight: '1.4', background: 'rgba(0,0,0,0.3)', padding: '0.6rem', borderRadius: '8px', border: '1px solid rgba(255,255,255,0.04)' }}>
                  {mcpIntel?.intentJustification || 'Fidel aún no ha calificado la intención. Envía un mensaje desde el simulador o recibe un mensaje de WhatsApp para que evalúe.'}
                </div>
              </div>

              {/* Tarjeta 2: Línea de Negocio / Producto */}
              <div style={{
                background: 'rgba(255, 255, 255, 0.02)',
                border: '1px solid rgba(255, 255, 255, 0.08)',
                borderRadius: '12px',
                padding: '0.85rem',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.5rem',
              }}>
                <span style={{ fontSize: '0.68rem', fontWeight: 800, color: '#94A3B8', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                  Línea de Producto Detectada
                </span>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  {(() => {
                    const prod = mcpIntel?.detectedProductKey || mcpIntel?.activeProductKey;
                    if (!prod) {
                      return (
                        <span style={{ fontSize: '0.72rem', color: '#64748B', fontStyle: 'italic' }}>
                          No se ha identificado producto específico aún en el diálogo.
                        </span>
                      );
                    }
                    return (
                      <div style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '0.4rem',
                        padding: '0.4rem 0.75rem',
                        borderRadius: '8px',
                        background: 'rgba(168, 85, 247, 0.15)',
                        border: '1px solid rgba(168, 85, 247, 0.4)',
                        color: '#E9D5FF',
                        fontSize: '0.76rem',
                        fontWeight: 700,
                      }}>
                        <PackageIcon style={{ width: '0.85rem', height: '0.85rem', color: '#C084FC' }} />
                        <span>
                          {prod === 'custom_software'
                            ? 'Software a la Medida (B2B)'
                            : prod === 'krakedev_academy'
                            ? 'Academia de Programación (Krakedev)'
                            : prod === 'aws_certifications'
                            ? 'Cursos y Certificaciones AWS'
                            : prod === 'ai_assistants_b2b'
                            ? 'Asistentes de IA para Negocios'
                            : prod === 'diplomado_ia_docencia' || prod === 'ia_docencia'
                            ? 'Diplomado en IA Aplicada a la Docencia'
                            : prod === 'aws_pack'
                            ? 'Pack Certificaciones AWS'
                            : prod === 'krake_mentor'
                            ? 'Krake Mentor'
                            : prod}
                        </span>
                      </div>
                    );
                  })()}
                </div>
              </div>

              {/* Tarjeta 3: Atributos y Datos Cualificados del Cliente */}
              <div style={{
                background: 'rgba(255, 255, 255, 0.02)',
                border: '1px solid rgba(255, 255, 255, 0.08)',
                borderRadius: '12px',
                padding: '0.85rem',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.5rem',
              }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontSize: '0.68rem', fontWeight: 800, color: '#94A3B8', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                    Atributos Extraídos del Prospecto
                  </span>
                  <span style={{ fontSize: '0.65rem', color: '#64748B' }}>
                    {mcpIntel?.extractedFields?.length || 0} datos capturados
                  </span>
                </div>

                {mcpIntel?.extractedFields && mcpIntel.extractedFields.length > 0 ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
                    {mcpIntel.extractedFields.map((f: any, idx: number) => {
                      const fieldName = typeof f === 'object' && f !== null ? (f.field || f.name || f.key || JSON.stringify(f)) : String(f);
                      const fieldValue = typeof f === 'object' && f !== null ? (f.value !== undefined ? String(f.value) : '') : '';
                      return (
                        <div
                          key={idx}
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            background: 'rgba(0,0,0,0.3)',
                            padding: '0.45rem 0.65rem',
                            borderRadius: '8px',
                            border: '1px solid rgba(255,255,255,0.04)',
                            fontSize: '0.72rem',
                          }}
                        >
                          <span style={{ color: '#94A3B8', fontWeight: 700 }}>{fieldName}</span>
                          <span style={{ color: '#F1F5F9', fontWeight: 600 }}>{fieldValue || '✓ Registrado'}</span>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <p style={{ margin: 0, fontSize: '0.72rem', color: '#64748B', lineHeight: '1.4' }}>
                    Fidel extrae automáticamente nombres, institución, número de personas y forma de pago deseada.
                  </p>
                )}
              </div>

              {/* Tarjeta 4: Herramientas MCP Ejecutadas */}
              <div style={{
                background: 'rgba(255, 255, 255, 0.02)',
                border: '1px solid rgba(255, 255, 255, 0.08)',
                borderRadius: '12px',
                padding: '0.85rem',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.5rem',
              }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontSize: '0.68rem', fontWeight: 800, color: '#94A3B8', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                    Herramientas MCP Ejecutadas
                  </span>
                  <span style={{ fontSize: '0.65rem', color: '#64748B' }}>
                    {mcpIntel?.mcpExecutions?.length || 0} ejecuciones
                  </span>
                </div>

                {mcpIntel?.mcpExecutions && mcpIntel.mcpExecutions.length > 0 ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                    {mcpIntel.mcpExecutions.map((exec: any, idx: number) => (
                      <div
                        key={idx}
                        style={{
                          background: 'rgba(56, 189, 248, 0.06)',
                          border: '1px solid rgba(56, 189, 248, 0.25)',
                          borderRadius: '10px',
                          padding: '0.65rem',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '0.35rem',
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <span style={{ fontSize: '0.72rem', fontWeight: 800, color: '#38BDF8', fontFamily: 'monospace', display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                            <WrenchIcon style={{ width: '0.75rem', height: '0.75rem', color: '#38BDF8' }} />
                            <span>{exec.tool || exec.toolName || 'Tool MCP'}</span>
                          </span>
                          <span style={{ fontSize: '0.62rem', color: '#94A3B8' }}>
                            {exec.timestamp ? formatMessageTime(exec.timestamp) : 'Reciente'}
                          </span>
                        </div>
                        {exec.output && (
                          <div style={{ fontSize: '0.7rem', color: '#E2E8F0', background: 'rgba(0,0,0,0.3)', padding: '0.45rem', borderRadius: '6px', whiteSpace: 'pre-wrap', lineHeight: '1.35' }}>
                            {typeof exec.output === 'object' ? (exec.output.message || JSON.stringify(exec.output, null, 2)) : String(exec.output)}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                ) : (
                  <div style={{ fontSize: '0.72rem', color: '#64748B', lineHeight: '1.4' }}>
                    No hay tools disparadas aún. Fidel invoca herramientas MCP (cotizaciones grupales, cuotas y agendamiento) cuando detecta la necesidad comercial en el chat.
                  </div>
                )}
              </div>
            </div>
        </aside>
      )}

      {/* ── Sidebar: Detalles de Contacto ── */}
      {detailsOpen && selectedConv && (
        <>
          <div className={styles.detailsBackdrop} onClick={() => setDetailsOpen(false)} />
          <aside className={`${styles.detailsSidebar} custom-scrollbar`} style={{
            width: '340px',
            minWidth: '300px',
            flexShrink: 0,
            background: '#0d0d0d',
            borderLeft: '1px solid rgba(255,255,255,0.05)',
            display: 'flex',
            flexDirection: 'column',
            overflowY: 'auto',
            zIndex: 15,
            padding: '1.5rem',
            animation: 'slideInRight 0.3s ease-out',
          }} onScroll={handleDetailsScroll}>
          {/* Cabecera */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '2rem' }}>
            <h3 style={{ fontSize: '1.1rem', fontWeight: 900, textTransform: 'uppercase', letterSpacing: '0.05em', margin: 0, color: '#EF4444' }}>
              Detalles
            </h3>
            <button 
              onClick={() => setDetailsOpen(false)}
              style={{ background: 'none', border: 'none', color: '#8C8C8C', cursor: 'pointer', padding: '0.2rem', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
              title="Cerrar detalles"
            >
              <CloseIcon style={{ width: '0.9rem', height: '0.9rem' }} />
            </button>
          </div>

          {/* Información del Perfil */}
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', marginBottom: '2rem', gap: '0.75rem' }}>
            <div style={{ width: '80px', height: '80px', borderRadius: '24px', background: 'rgba(239, 68, 68, 0.1)', color: '#EF4444', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '2.5rem' }}>
              <PersonIcon style={{ width: '2.5rem', height: '2.5rem' }} />
            </div>
            <div>
              <h4 style={{ margin: '0 0 0.25rem 0', fontSize: '1.1rem', fontWeight: 800 }}>
                {selectedConv.name || 'Sin Nombre'}
              </h4>
              <span style={{ fontSize: '0.85rem', color: '#666', fontWeight: 600, display: 'block', marginBottom: '0.1rem' }}>
                {formatPhoneDisplay(selectedConv.phone)}
              </span>
              {selectedConv.email && (
                <span style={{ fontSize: '0.75rem', color: '#8C8C8C', fontWeight: 500, display: 'block' }}>
                  {selectedConv.email}
                </span>
              )}
              {selectedConv.tag && (
                <span style={{ fontSize: '0.75rem', color: '#8C8C8C', fontWeight: 500, display: 'block' }}>
                  {selectedConv.tag}
                </span>
              )}
            </div>
          </div>

          {/* Anuncio de origen (CTWA) si el lead provino de pauta publicitaria */}
          {(() => {
            const ad = (selectedConv as any).adReferral || messages.find(m => m.referral)?.referral;
            if (!ad) return null;
            return (
              <div style={{
                background: 'rgba(239, 68, 68, 0.05)',
                border: '1px solid rgba(239, 68, 68, 0.25)',
                borderLeft: '4px solid #EF4444',
                borderRadius: '12px',
                padding: '0.85rem',
                marginBottom: '1.5rem',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.4rem',
              }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', color: '#EF4444', fontSize: '0.7rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                    <MegaphoneIcon style={{ width: '0.85rem', height: '0.85rem' }} />
                    <span>Origen: {ad.source_url?.toLowerCase().includes('instagram') ? 'Anuncio Instagram' : 'Anuncio Facebook'}</span>
                  </div>
                  {getAdUrl(ad) && (
                    <a
                      href={getAdUrl(ad)}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{ fontSize: '0.7rem', color: '#EF4444', textDecoration: 'none', display: 'flex', alignItems: 'center', gap: '0.2rem', fontWeight: 700 }}
                    >
                      Ver anuncio ↗
                    </a>
                  )}
                </div>
                {(ad.image_url || ad.thumbnail_url || ad.video_url) && (
                  <div style={{ borderRadius: '8px', overflow: 'hidden', maxHeight: '120px', marginTop: '0.2rem' }}>
                    <img
                      src={ad.image_url || ad.thumbnail_url || ad.video_url}
                      alt={ad.headline || "Anuncio"}
                      style={{ width: '100%', height: 'auto', maxHeight: '120px', objectFit: 'cover', display: 'block' }}
                      onError={(e) => { (e.currentTarget.parentElement as HTMLElement).style.display = 'none'; }}
                    />
                  </div>
                )}
                {(() => {
                  const welcomeText = typeof ad.welcome_message === 'string'
                    ? ad.welcome_message
                    : ad.welcome_message?.text;
                  return welcomeText ? (
                    <div style={{
                      background: 'rgba(255, 255, 255, 0.04)',
                      borderRadius: '8px',
                      padding: '0.4rem 0.6rem',
                      border: '1px dashed rgba(255, 255, 255, 0.1)',
                      fontSize: '0.78rem',
                      color: 'rgba(255, 255, 255, 0.9)',
                      lineHeight: '1.35',
                    }}>
                      <div style={{ fontSize: '0.62rem', color: '#EF4444', fontWeight: 800, textTransform: 'uppercase', marginBottom: '0.2rem' }}>
                        Saludo automático
                      </div>
                      {welcomeText}
                    </div>
                  ) : null;
                })()}
                {ad.headline && (
                  <div style={{ fontSize: '0.82rem', fontWeight: 800, color: 'white', lineHeight: '1.3' }}>
                    {ad.headline}
                  </div>
                )}
                {ad.body && (
                  <div style={{ fontSize: '0.75rem', color: 'rgba(255, 255, 255, 0.7)', lineHeight: '1.35', maxHeight: '90px', overflowY: 'auto' }}>
                    {ad.body}
                  </div>
                )}
                {ad.source_id && (
                  <div style={{ fontSize: '0.65rem', color: '#666', fontFamily: 'monospace', marginTop: '0.2rem' }}>
                    ID: {ad.source_id}
                  </div>
                )}
              </div>
            );
          })()}

          {/* Formulario de Edición */}
          <form onSubmit={handleUpdateContact} style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem', borderBottom: '1px solid rgba(255,255,255,0.05)', paddingBottom: '2rem', marginBottom: '2rem' }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
              <label style={{ fontSize: '0.7rem', fontWeight: 800, color: '#444', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                Nombre
              </label>
              <input
                type="text"
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                placeholder="Nombre del contacto"
                style={{ width: '100%', background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.08)', borderRadius: '10px', padding: '0.75rem', color: 'white', outline: 'none', fontSize: '0.9rem' }}
              />
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
              <label style={{ fontSize: '0.7rem', fontWeight: 800, color: '#444', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                Email
              </label>
              <input
                type="email"
                value={editEmail}
                onChange={(e) => setEditEmail(e.target.value)}
                placeholder="Email del contacto"
                style={{ width: '100%', background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.08)', borderRadius: '10px', padding: '0.75rem', color: 'white', outline: 'none', fontSize: '0.9rem' }}
              />
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
              <label style={{ fontSize: '0.7rem', fontWeight: 800, color: '#444', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                Etiqueta
              </label>
              <TagPicker tags={tags} value={editTagId} onChange={setEditTagId} />
            </div>

            {isSandbox && (
              <div style={{ background: 'rgba(239, 68, 68, 0.02)', border: '1px solid rgba(239, 68, 68, 0.1)', borderRadius: '14px', padding: '1rem', display: 'flex', alignItems: 'center', gap: '1rem' }}>
                <div style={{ flex: 1 }}>
                  <span style={{ fontSize: '0.8rem', fontWeight: 800, color: '#EF4444', display: 'block', marginBottom: '0.2rem' }}>
                    Sandbox
                  </span>
                  <p style={{ margin: 0, fontSize: '0.65rem', color: '#666', lineHeight: '1.3' }}>
                    Permitir mensajería en pruebas.
                  </p>
                </div>
                <div 
                  onClick={() => setEditSandbox(!editSandbox)}
                  style={{ 
                    width: '42px', height: '22px', borderRadius: '11px', background: editSandbox ? '#EF4444' : '#1A1A1A', position: 'relative', cursor: 'pointer', transition: 'all 0.3s ease'
                  }}
                >
                  <div style={{ width: '14px', height: '14px', borderRadius: '50%', background: 'white', position: 'absolute', top: '4px', left: editSandbox ? '24px' : '4px', transition: 'all 0.3s' }}></div>
                </div>
              </div>
            )}

            <button 
              type="submit" 
              disabled={updatingContact}
              style={{ width: '100%', padding: '0.75rem', background: 'linear-gradient(135deg, #EF4444 0%, #B91C1C 100%)', border: 'none', borderRadius: '10px', color: 'white', fontWeight: 900, fontSize: '0.8rem', textTransform: 'uppercase', letterSpacing: '0.05em', cursor: 'pointer', transition: 'all 0.2s', boxShadow: '0 5px 15px rgba(239, 68, 68, 0.2)', opacity: updatingContact ? 0.6 : 1 }}
            >
              {updatingContact ? 'Guardando...' : 'Guardar Cambios'}
            </button>
          </form>

          {/* Galería de archivos multimedia compartidos */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', flex: 1 }}>
            <label style={{ fontSize: '0.7rem', fontWeight: 800, color: '#444', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
              Archivos y Multimedia
            </label>
            {loadingGallery ? (
              <div style={{ display: 'flex', justifyContent: 'center', padding: '2rem 0' }}>
                <Spinner />
              </div>
            ) : gallery.length === 0 ? (
              <p style={{ fontSize: '0.8rem', color: '#666', fontStyle: 'italic', margin: 0 }}>
                No hay archivos compartidos.
              </p>
            ) : (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '0.5rem' }}>
                {gallery.map(g => {
                  if (g.type === 'IMAGE' && g.mediaUrl) {
                    return (
                      <div 
                        key={g.id} 
                        onClick={() => setLightboxUrl(g.mediaUrl!)}
                        style={{ aspectRatio: '1', borderRadius: '8px', overflow: 'hidden', background: '#1A1A1A', border: '1px solid rgba(255,255,255,0.05)', cursor: 'zoom-in' }}
                      >
                        <img src={g.mediaUrl} alt="galería" loading="lazy" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                      </div>
                    );
                  } else if (g.type === 'VIDEO' && g.mediaUrl) {
                    return (
                      <div key={g.id} style={{ aspectRatio: '1', borderRadius: '8px', overflow: 'hidden', background: '#1A1A1A', border: '1px solid rgba(255,255,255,0.05)', display: 'flex', alignItems: 'center', justifyContent: 'center', position: 'relative' }}>
                        <video src={g.mediaUrl} preload="metadata" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                        <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(0,0,0,0.4)' }}>
                          <svg width="20" height="20" viewBox="0 0 24 24" fill="white"><path d="M8 5v14l11-7z"/></svg>
                        </div>
                      </div>
                    );
                  } else if (g.mediaUrl) {
                    return (
                      <a 
                        key={g.id} 
                        href={g.mediaUrl} 
                        target="_blank" 
                        rel="noopener noreferrer"
                        title={g.fileName || 'Archivo'}
                        style={{ aspectRatio: '1', borderRadius: '8px', overflow: 'hidden', background: '#1A1A1A', border: '1px solid rgba(255,255,255,0.05)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '0.25rem', color: '#EF4444', textDecoration: 'none', padding: '0.25rem' }}
                      >
                        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>
                        <span style={{ fontSize: '0.65rem', width: '100%', textAlign: 'center', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: '#8C8C8C' }}>
                          {g.fileName || 'Doc'}
                        </span>
                      </a>
                    );
                  }
                  return null;
                })}
              </div>
            )}
            {loadingMoreGallery && (
              <div style={{ display: 'flex', justifyContent: 'center', padding: '0.75rem 0' }}>
                <Spinner size={18} />
              </div>
            )}
          </div>
        </aside>
        </>
      )}

      {/* Lightbox / Fullscreen Image Preview */}
      {lightboxUrl && (
        <div 
          onClick={() => setLightboxUrl(null)}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(4, 4, 4, 0.95)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 9999,
            cursor: 'zoom-out',
            backdropFilter: 'blur(10px)',
          }}
        >
          <img 
            src={lightboxUrl} 
            alt="Vista Previa" 
            style={{ 
              maxWidth: '90%', 
              maxHeight: '90%', 
              objectFit: 'contain',
              borderRadius: '8px',
              boxShadow: '0 10px 40px rgba(0,0,0,0.8)',
              animation: 'fadeIn 0.2s ease-out'
            }} 
          />
        </div>
      )}

      <style jsx global>{`
        .custom-scrollbar::-webkit-scrollbar { width: 4px; }
        .custom-scrollbar::-webkit-scrollbar-track { background: transparent; }
        .custom-scrollbar::-webkit-scrollbar-thumb { background: rgba(255,255,255,0.1); border-radius: 10px; }
        .custom-scrollbar::-webkit-scrollbar-thumb:hover { background: #EF4444; }
        
        .pulse-heartbeat {
          animation: heartbeat 1.5s ease-in-out infinite;
          filter: drop-shadow(0 0 8px rgba(239, 68, 68, 0.4));
        }

        @keyframes heartbeat {
          0% { transform: scale(0.9); opacity: 0.4; }
          50% { transform: scale(1.1); opacity: 1; }
          100% { transform: scale(0.9); opacity: 0.4; }
        }

        @keyframes typing {
          0% { opacity: .2; }
          20% { opacity: 1; }
          100% { opacity: .2; }
        }
        .typing-dot {
          width: 4px; height: 4px; border-radius: 50%; background: #EF4444;
          animation: typing 1.4s infinite both;
        }

        .mobile-sidebar-toggle {
          display: none;
          width: 40px;
          height: 40px;
          border-radius: 10px;
          background: rgba(255,255,255,0.03);
          border: 1px solid rgba(255,255,255,0.05);
          color: #8C8C8C;
          cursor: pointer;
          align-items: center;
          justify-content: center;
          flex-shrink: 0;
        }
        .mobile-sidebar-toggle:hover {
          background: rgba(255,255,255,0.08);
          color: #F2F2F2;
        }
        @media (max-width: 768px) {
          .mobile-sidebar-toggle { display: flex; }
        }

        @keyframes slideInRight {
          from { transform: translateX(100%); opacity: 0; }
          to { transform: translateX(0); opacity: 1; }
        }

        @keyframes fadeIn {
          from { opacity: 0; }
          to { opacity: 1; }
        }
      `}</style>

      {/* Modal de Fidel Global Master Switch */}
      {globalAiModalOpen && (
        <div
          style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.85)', backdropFilter: 'blur(10px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: '2rem' }}
          onClick={() => setGlobalAiModalOpen(false)}
        >
          <div
            onClick={e => e.stopPropagation()}
            style={{ background: '#0A0E17', border: '1px solid rgba(255,255,255,0.12)', borderRadius: '24px', width: '100%', maxWidth: '480px', display: 'flex', flexDirection: 'column', overflow: 'hidden', boxShadow: '0 25px 50px -12px rgba(0,0,0,0.7)' }}
          >
            <div style={{ padding: '1.5rem 1.5rem 0.5rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                <span style={{
                  width: '12px',
                  height: '12px',
                  borderRadius: '50%',
                  background: targetGlobalState ? '#10B981' : '#64748B',
                  boxShadow: targetGlobalState ? '0 0 12px #10B981' : 'none',
                }} />
                <h3 style={{ fontSize: '1.05rem', fontWeight: 900, color: '#F1F5F9', margin: 0, textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                  Interruptor Maestro de Fidel
                </h3>
              </div>
              <button
                onClick={() => setGlobalAiModalOpen(false)}
                style={{ background: 'rgba(255,255,255,0.05)', border: 'none', borderRadius: '50%', width: '32px', height: '32px', color: '#8C8C8C', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                title="Cerrar"
              >
                <CloseIcon style={{ width: '0.85rem', height: '0.85rem' }} />
              </button>
            </div>

            <div style={{ padding: '1.2rem 1.5rem', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              <p style={{ margin: 0, fontSize: '0.78rem', color: '#94A3B8', lineHeight: '1.45' }}>
                Controla si Fidel responderá de forma automática a los clientes. Al activarlo globalmente, cada nueva conversación entrante de WhatsApp iniciará con Fidel activo.
              </p>

              {/* Selector de Estado */}
              <div style={{ display: 'flex', gap: '0.5rem', background: 'rgba(255,255,255,0.03)', padding: '0.35rem', borderRadius: '12px', border: '1px solid rgba(255,255,255,0.06)' }}>
                <button
                  type="button"
                  onClick={() => setTargetGlobalState(true)}
                  style={{
                    flex: 1,
                    padding: '0.6rem',
                    borderRadius: '9px',
                    border: 'none',
                    fontSize: '0.76rem',
                    fontWeight: 800,
                    cursor: 'pointer',
                    background: targetGlobalState ? 'rgba(16, 185, 129, 0.25)' : 'transparent',
                    color: targetGlobalState ? '#34D399' : '#94A3B8',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '0.4rem',
                    transition: 'all 0.15s ease',
                  }}
                >
                  <ZapIcon style={{ width: '0.8rem', height: '0.8rem', color: targetGlobalState ? '#34D399' : '#94A3B8' }} />
                  <span>Fidel Activo (Automático)</span>
                </button>
                <button
                  type="button"
                  onClick={() => setTargetGlobalState(false)}
                  style={{
                    flex: 1,
                    padding: '0.6rem',
                    borderRadius: '9px',
                    border: 'none',
                    fontSize: '0.76rem',
                    fontWeight: 800,
                    cursor: 'pointer',
                    background: !targetGlobalState ? 'rgba(239, 68, 68, 0.2)' : 'transparent',
                    color: !targetGlobalState ? '#F87171' : '#94A3B8',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '0.4rem',
                    transition: 'all 0.15s ease',
                  }}
                >
                  <PauseIcon style={{ width: '0.8rem', height: '0.8rem', color: !targetGlobalState ? '#F87171' : '#94A3B8' }} />
                  <span>Fidel Pausado (Manual)</span>
                </button>
              </div>

              {/* Casilla para aplicar masivamente a conversaciones existentes */}
              <label style={{ display: 'flex', alignItems: 'flex-start', gap: '0.6rem', background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(255,255,255,0.05)', borderRadius: '12px', padding: '0.75rem 0.9rem', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={applyToExistingCheck}
                  onChange={e => setApplyToExistingCheck(e.target.checked)}
                  style={{ marginTop: '0.15rem', accentColor: '#10B981', cursor: 'pointer', width: '15px', height: '15px' }}
                />
                <div style={{ fontSize: '0.74rem', color: '#E2E8F0', lineHeight: '1.4' }}>
                  <strong>Aplicar también a todas las conversaciones existentes</strong>
                  <div style={{ fontSize: '0.66rem', color: '#94A3B8', marginTop: '0.15rem' }}>
                    {targetGlobalState
                      ? `Encenderá a Fidel en todas las conversaciones actuales (${conversations.length} chats).`
                      : `Pausará a Fidel en todas las conversaciones actuales para que los asesores humanos las tomen.`}
                  </div>
                </div>
              </label>

              {/* Botones de acción */}
              <div style={{ display: 'flex', gap: '0.6rem', marginTop: '0.5rem' }}>
                <button
                  type="button"
                  onClick={() => setGlobalAiModalOpen(false)}
                  style={{
                    flex: 1,
                    padding: '0.7rem',
                    background: 'rgba(255,255,255,0.05)',
                    border: '1px solid rgba(255,255,255,0.08)',
                    borderRadius: '10px',
                    color: '#CBD5E1',
                    fontSize: '0.76rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={togglingGlobalAi}
                  onClick={handleSaveGlobalAi}
                  style={{
                    flex: 1.5,
                    padding: '0.7rem',
                    background: targetGlobalState
                      ? 'linear-gradient(135deg, #10B981 0%, #059669 100%)'
                      : 'linear-gradient(135deg, #EF4444 0%, #DC2626 100%)',
                    border: 'none',
                    borderRadius: '10px',
                    color: 'white',
                    fontSize: '0.76rem',
                    fontWeight: 800,
                    cursor: togglingGlobalAi ? 'not-allowed' : 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '0.4rem',
                    boxShadow: targetGlobalState ? '0 4px 15px rgba(16, 185, 129, 0.3)' : '0 4px 15px rgba(239, 68, 68, 0.3)',
                  }}
                >
                  {togglingGlobalAi ? 'Guardando...' : targetGlobalState ? 'Activar Fidel Global' : 'Pausar Fidel Global'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal de asignación */}
      {assignModalOpen && (
        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.85)', backdropFilter: 'blur(10px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: '2rem' }}
          onClick={closeAssignModal}>
          <div onClick={e => e.stopPropagation()} style={{ background: '#080808', border: '1px solid rgba(255,255,255,0.1)', borderRadius: '28px', width: '100%', maxWidth: '500px', maxHeight: '90vh', display: 'flex', flexDirection: 'column', overflow: 'hidden', boxShadow: '0 25px 50px -12px rgba(0,0,0,0.5)' }}>
            <div style={{ padding: '1.5rem 1.5rem 0', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexShrink: 0 }}>
              <h2 style={{ fontSize: '1.1rem', fontWeight: 900, color: '#F2F2F2', margin: 0, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                {pendingAssignUserId !== undefined ? 'Motivo de reasignación' : 'Seleccionar agente'}
              </h2>
              <button onClick={closeAssignModal} style={{ background: 'rgba(255,255,255,0.05)', border: 'none', borderRadius: '50%', width: '32px', height: '32px', color: '#8C8C8C', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }} title="Cerrar"><CloseIcon style={{ width: '0.85rem', height: '0.85rem' }} /></button>
            </div>

            {pendingAssignUserId !== undefined ? (
              <div style={{ padding: '1.25rem 1.5rem 1.5rem', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                <div style={{ padding: '0.85rem 1rem', borderRadius: '14px', background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.08)', fontSize: '0.85rem', color: '#A3A3A3' }}>
                  Reasignar a:{' '}
                  <strong style={{ color: '#F2F2F2' }}>
                    {pendingAssignUserId === null
                      ? 'Sin asignar'
                      : (() => {
                          const target = orgUsers.find(u => u.id === pendingAssignUserId);
                          return target ? (target.displayName || target.email) : pendingAssignUserId;
                        })()}
                  </strong>
                </div>

                <div>
                  <span style={{ display: 'block', fontSize: '0.7rem', color: '#8C8C8C', fontWeight: 700, textTransform: 'uppercase', marginBottom: '0.5rem' }}>
                    Motivos rápidos
                  </span>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}>
                    {[
                      'Sobrecarga del asesor',
                      'Especialidad de producto',
                      'Ausencia / cambio de turno',
                      'Solicitud del cliente',
                    ].map(preset => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => {
                          setReassignReason(preset);
                          setReassignError('');
                        }}
                        style={{
                          padding: '0.35rem 0.7rem',
                          borderRadius: '999px',
                          border: reassignReason === preset ? '1px solid #EF4444' : '1px solid rgba(255,255,255,0.1)',
                          background: reassignReason === preset ? 'rgba(239,68,68,0.15)' : 'rgba(255,255,255,0.04)',
                          color: reassignReason === preset ? '#FCA5A5' : '#D4D4D4',
                          fontSize: '0.72rem',
                          fontWeight: 600,
                          cursor: 'pointer',
                        }}
                      >
                        {preset}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '0.75rem', color: '#8C8C8C', fontWeight: 700, textTransform: 'uppercase', marginBottom: '0.5rem' }}>
                    Motivo de reasignación (obligatorio)
                  </label>
                  <textarea
                    rows={3}
                    maxLength={500}
                    autoFocus
                    placeholder="Explica brevemente por qué estás reasignando este lead..."
                    value={reassignReason}
                    onChange={e => {
                      setReassignReason(e.target.value);
                      if (reassignError) setReassignError('');
                    }}
                    style={{ width: '100%', background: '#000', border: '1px solid rgba(255,255,255,0.12)', borderRadius: '14px', padding: '0.85rem 1rem', color: '#F2F2F2', fontSize: '0.88rem', outline: 'none', resize: 'vertical' }}
                  />
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '0.35rem', fontSize: '0.7rem', color: '#666' }}>
                    <span>Quedará registrado en la auditoría de asignaciones.</span>
                    <span>{reassignReason.length}/500</span>
                  </div>
                </div>

                {reassignError && (
                  <div style={{ padding: '0.7rem 0.9rem', borderRadius: '10px', background: 'rgba(239,68,68,0.12)', border: '1px solid rgba(239,68,68,0.3)', color: '#FCA5A5', fontSize: '0.78rem' }}>
                    {reassignError}
                  </div>
                )}

                <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.75rem', marginTop: '0.25rem' }}>
                  <button
                    type="button"
                    disabled={assigning}
                    onClick={() => {
                      setPendingAssignUserId(undefined);
                      setReassignError('');
                    }}
                    style={{ padding: '0.75rem 1.2rem', borderRadius: '12px', background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)', color: '#D4D4D4', fontSize: '0.8rem', fontWeight: 700, cursor: 'pointer' }}
                  >
                    Volver
                  </button>
                  <button
                    type="button"
                    disabled={assigning || reassignReason.trim().length < 3}
                    onClick={() => handleAssign(pendingAssignUserId, reassignReason)}
                    style={{
                      flex: 1,
                      padding: '0.75rem 1.2rem',
                      borderRadius: '12px',
                      background: assigning || reassignReason.trim().length < 3 ? '#1A1A1A' : 'linear-gradient(135deg, #EF4444 0%, #B91C1C 100%)',
                      border: 'none',
                      color: assigning || reassignReason.trim().length < 3 ? '#666' : 'white',
                      fontSize: '0.8rem',
                      fontWeight: 800,
                      textTransform: 'uppercase',
                      cursor: assigning || reassignReason.trim().length < 3 ? 'not-allowed' : 'pointer',
                    }}
                  >
                    {assigning ? 'Reasignando...' : 'Confirmar Reasignación'}
                  </button>
                </div>
              </div>
            ) : (
              <>
                <div style={{ padding: '1rem 1.5rem', flexShrink: 0 }}>
                  <div style={{ position: 'relative' }}>
                    <svg style={{ position: 'absolute', left: '1rem', top: '50%', transform: 'translateY(-50%)', color: '#444', width: '1rem', height: '1rem' }} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                      <circle cx="11" cy="11" r="8" /><path d="m21 21-4.3-4.3" />
                    </svg>
                    <input
                      type="text"
                      placeholder="Buscar por nombre o correo..."
                      value={assignSearch}
                      onChange={e => setAssignSearch(e.target.value)}
                      autoFocus
                      style={{ width: '100%', background: '#000', border: '1px solid rgba(255,255,255,0.1)', borderRadius: '14px', padding: '0.85rem 1rem 0.85rem 3rem', color: '#F2F2F2', fontSize: '0.9rem', outline: 'none' }}
                    />
                  </div>
                </div>
                <div style={{ flex: 1, overflowY: 'auto', padding: '0.5rem 1.5rem 1.5rem' }}>
                  <button
                    onClick={() => handleAssign(null)}
                    style={{ width: '100%', display: 'flex', alignItems: 'center', gap: '1rem', padding: '0.75rem 1rem', background: 'rgba(255,255,255,0.02)', border: '1px solid transparent', borderRadius: '16px', color: '#666', fontSize: '0.9rem', cursor: 'pointer', textAlign: 'left', marginBottom: '0.25rem' }}
                  >
                    <div style={{ width: '38px', height: '38px', borderRadius: '10px', background: 'rgba(255,255,255,0.03)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#444' }}>
                      <svg style={{ width: '1.1rem', height: '1.1rem' }} viewBox="0 0 24 24" fill="currentColor"><path d="M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z"/></svg>
                    </div>
                    <span>Sin asignar</span>
                  </button>
                  {filteredUsers.map(u => {
                    const isCurrent = selectedConv?.assignedToUserId === u.id;
                    return (
                      <button
                        key={u.id}
                        onClick={() => handleAssign(u.id)}
                        style={{ width: '100%', display: 'flex', alignItems: 'center', gap: '1rem', padding: '0.75rem 1rem', background: isCurrent ? 'rgba(239,68,68,0.08)' : 'rgba(255,255,255,0.02)', border: isCurrent ? '1px solid rgba(239,68,68,0.2)' : '1px solid transparent', borderRadius: '16px', cursor: 'pointer', textAlign: 'left', marginBottom: '0.25rem', transition: 'all 0.2s' }}
                        onMouseEnter={e => { if (!isCurrent) e.currentTarget.style.background = 'rgba(255,255,255,0.05)'; }}
                        onMouseLeave={e => { if (!isCurrent) e.currentTarget.style.background = 'rgba(255,255,255,0.02)'; }}
                      >
                        <div style={{ width: '38px', height: '38px', borderRadius: '10px', background: isCurrent ? 'rgba(239,68,68,0.15)' : 'rgba(255,255,255,0.03)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: isCurrent ? '#EF4444' : '#444' }}>
                          <svg style={{ width: '1.1rem', height: '1.1rem' }} viewBox="0 0 24 24" fill="currentColor"><path d="M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z"/></svg>
                        </div>
                        <div style={{ flex: 1 }}>
                          <span style={{ display: 'block', fontSize: '0.9rem', color: '#F2F2F2', fontWeight: 600 }}>{u.displayName || 'Sin Nombre'}</span>
                          <span style={{ fontSize: '0.75rem', color: '#666' }}>{u.email}</span>
                        </div>
                        {isCurrent && <span style={{ fontSize: '0.9rem', color: '#EF4444', fontWeight: 800 }}>✓</span>}
                      </button>
                    );
                  })}
                  {filteredUsers.length === 0 && (
                    <div style={{ padding: '3rem', textAlign: 'center', color: '#444', fontSize: '0.85rem' }}>No se encontraron agentes.</div>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {trainingPanelOpen && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 90,
            background: 'rgba(0,0,0,0.75)',
            backdropFilter: 'blur(6px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '1.5rem',
          }}
        >
          <div
            style={{
              width: '100%',
              maxWidth: '760px',
              maxHeight: '85vh',
              background: '#0F1117',
              border: '1px solid rgba(245, 158, 11, 0.35)',
              borderRadius: '20px',
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
              boxShadow: '0 25px 60px rgba(0,0,0,0.6)',
            }}
          >
            <div style={{ padding: '1.25rem 1.5rem', borderBottom: '1px solid rgba(255,255,255,0.08)', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 800, color: '#FBBF24' }}>
                  {userRole === 'ORG_ADMIN' ? 'Entrenamiento & Auditoría de Reglas (Fidel MCP)' : 'Reglas de Fidel (Fidel MCP)'}
                </h3>
                <p style={{ margin: '0.2rem 0 0', fontSize: '0.75rem', color: '#94A3B8' }}>
                  {userRole === 'ORG_ADMIN'
                    ? 'Audita las reglas aprendidas en roleplay o practica con Fidel en vivo para corregir sus respuestas.'
                    : 'Consulta las reglas aprendidas por Fidel y actívalas o desactívalas.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setTrainingPanelOpen(false)}
                style={{ background: 'rgba(255,255,255,0.05)', border: 'none', color: '#94A3B8', borderRadius: '8px', padding: '0.45rem 0.75rem', cursor: 'pointer', fontWeight: 700 }}
              >
                Cerrar ✕
              </button>
            </div>

            <div style={{ display: 'flex', gap: '0.5rem', padding: '0.75rem 1.5rem', borderBottom: '1px solid rgba(255,255,255,0.06)', background: 'rgba(255,255,255,0.02)' }}>
              <button
                type="button"
                onClick={() => setTrainingTab('rules')}
                style={{
                  padding: '0.45rem 1rem',
                  borderRadius: '8px',
                  fontSize: '0.75rem',
                  fontWeight: 700,
                  cursor: 'pointer',
                  border: (trainingTab === 'rules' || userRole !== 'ORG_ADMIN') ? '1px solid rgba(245,158,11,0.5)' : '1px solid transparent',
                  background: (trainingTab === 'rules' || userRole !== 'ORG_ADMIN') ? 'rgba(245,158,11,0.18)' : 'transparent',
                  color: (trainingTab === 'rules' || userRole !== 'ORG_ADMIN') ? '#FBBF24' : '#94A3B8',
                }}
              >
                Reglas Aprendidas ({fidelRules.length})
              </button>
              {userRole === 'ORG_ADMIN' && (
                <button
                  type="button"
                  onClick={() => setTrainingTab('sandbox')}
                  style={{
                    padding: '0.45rem 1rem',
                    borderRadius: '8px',
                    fontSize: '0.75rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                    border: trainingTab === 'sandbox' ? '1px solid rgba(245,158,11,0.5)' : '1px solid transparent',
                    background: trainingTab === 'sandbox' ? 'rgba(245,158,11,0.18)' : 'transparent',
                    color: trainingTab === 'sandbox' ? '#FBBF24' : '#94A3B8',
                  }}
                >
                  Simulador Roleplay (Sandbox)
                </button>
              )}
            </div>

            {(trainingTab === 'rules' || userRole !== 'ORG_ADMIN') ? (
              <div style={{ flex: 1, overflowY: 'auto', padding: '1.25rem 1.5rem', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                {userRole === 'ORG_ADMIN' && (
                  <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                    <select
                      value={newRuleCategory}
                      onChange={e => setNewRuleCategory(e.target.value)}
                      style={{ background: '#1A1D27', color: '#E2E8F0', border: '1px solid rgba(255,255,255,0.12)', borderRadius: '8px', padding: '0.55rem 0.75rem', fontSize: '0.78rem' }}
                    >
                      <option value="ESTILO">ESTILO</option>
                      <option value="COMERCIAL">COMERCIAL</option>
                      <option value="OBJECIONES">OBJECIONES</option>
                      <option value="GENERAL">GENERAL</option>
                    </select>
                    <input
                      type="text"
                      value={newRuleInput}
                      onChange={e => setNewRuleInput(e.target.value)}
                      placeholder="Agregar nueva regla directa (ej. Usa máximo 1 emoji en el saludo)..."
                      style={{ flex: 1, minWidth: '220px', background: '#1A1D27', color: '#F1F5F9', border: '1px solid rgba(255,255,255,0.12)', borderRadius: '8px', padding: '0.55rem 0.85rem', fontSize: '0.8rem' }}
                      onKeyDown={e => { if (e.key === 'Enter') handleAddManualRule(); }}
                    />
                    <button
                      type="button"
                      onClick={handleAddManualRule}
                      disabled={addingRule || !newRuleInput.trim()}
                      style={{ background: '#F59E0B', color: '#000', fontWeight: 800, border: 'none', borderRadius: '8px', padding: '0.55rem 1rem', fontSize: '0.78rem', cursor: 'pointer' }}
                    >
                      {addingRule ? 'Guardando...' : '+ Agregar Regla'}
                    </button>
                  </div>
                )}

                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
                  {fidelRules.length === 0 ? (
                    <div style={{ padding: '2rem', textAlign: 'center', color: '#64748B', fontSize: '0.82rem', border: '1px dashed rgba(255,255,255,0.1)', borderRadius: '12px' }}>
                      Aún no hay reglas aprendidas. Activa &quot;Entrenar Chat&quot; en una conversación o usa el Simulador Roleplay para corregir a Fidel.
                    </div>
                  ) : (
                    fidelRules.map(rule => (
                      <div
                        key={rule.id}
                        style={{
                          padding: '0.85rem 1rem',
                          borderRadius: '12px',
                          background: rule.isActive ? 'rgba(255,255,255,0.04)' : 'rgba(255,255,255,0.015)',
                          border: rule.isActive ? '1px solid rgba(245,158,11,0.3)' : '1px solid rgba(255,255,255,0.06)',
                          opacity: rule.isActive ? 1 : 0.6,
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'flex-start',
                          gap: '1rem',
                        }}
                      >
                        <div style={{ flex: 1 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.35rem' }}>
                            <span style={{ fontSize: '0.65rem', fontWeight: 800, padding: '0.15rem 0.45rem', borderRadius: '5px', background: 'rgba(245,158,11,0.2)', color: '#FBBF24' }}>
                              {rule.category}
                            </span>
                            <span style={{ fontSize: '0.68rem', color: '#64748B' }}>
                              {rule.createdByName || 'Entrenador'}
                            </span>
                          </div>
                          <div style={{ fontSize: '0.82rem', color: '#F1F5F9', fontWeight: 500 }}>
                            {rule.instruction}
                          </div>
                          {rule.sourceFeedback && (
                            <div style={{ fontSize: '0.7rem', color: '#64748B', marginTop: '0.3rem', fontStyle: 'italic' }}>
                              Origen: &quot;{rule.sourceFeedback}&quot;
                            </div>
                          )}
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                          {(userRole === 'ORG_ADMIN' || userRole === 'SALES_LEADER') ? (
                            <button
                              type="button"
                              onClick={() => handleToggleRule(rule.id, !rule.isActive)}
                              style={{
                                padding: '0.3rem 0.65rem',
                                borderRadius: '6px',
                                fontSize: '0.7rem',
                                fontWeight: 700,
                                cursor: 'pointer',
                                border: 'none',
                                background: rule.isActive ? 'rgba(16,185,129,0.2)' : 'rgba(100,116,139,0.2)',
                                color: rule.isActive ? '#34D399' : '#94A3B8',
                              }}
                            >
                              {rule.isActive ? 'Activa' : 'Pausada'}
                            </button>
                          ) : (
                            <span
                              style={{
                                padding: '0.3rem 0.65rem',
                                borderRadius: '6px',
                                fontSize: '0.7rem',
                                fontWeight: 700,
                                background: rule.isActive ? 'rgba(16,185,129,0.2)' : 'rgba(100,116,139,0.2)',
                                color: rule.isActive ? '#34D399' : '#94A3B8',
                              }}
                            >
                              {rule.isActive ? 'Activa' : 'Pausada'}
                            </span>
                          )}
                          {userRole === 'ORG_ADMIN' && (
                            <button
                              type="button"
                              onClick={() => handleDeleteRule(rule.id)}
                              style={{
                                padding: '0.3rem 0.55rem',
                                borderRadius: '6px',
                                fontSize: '0.7rem',
                                fontWeight: 700,
                                cursor: 'pointer',
                                border: 'none',
                                background: 'rgba(239,68,68,0.15)',
                                color: '#F87171',
                              }}
                            >
                              Eliminar
                            </button>
                          )}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            ) : (
              <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
                <div style={{ flex: 1, overflowY: 'auto', padding: '1.25rem 1.5rem', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                  {sandboxHistory.length === 0 && (
                    <div style={{ padding: '1.5rem', borderRadius: '12px', background: 'rgba(255,255,255,0.03)', color: '#94A3B8', fontSize: '0.8rem' }}>
                      Escribe como un cliente para probar a Fidel, o escríbele una corrección (ej. <em>&quot;Entrenador: cuando pregunten por AWS menciona primero el voucher&quot;</em>) para que la guarde automáticamente en su memoria.
                    </div>
                  )}
                  {sandboxHistory.map((item, idx) => (
                    <div
                      key={idx}
                      style={{
                        alignSelf: item.role === 'trainer' ? 'flex-end' : 'flex-start',
                        maxWidth: '80%',
                        padding: '0.75rem 1rem',
                        borderRadius: '12px',
                        background: item.role === 'trainer' ? '#1E293B' : 'rgba(245, 158, 11, 0.14)',
                        border: item.role === 'fidel' ? '1px solid rgba(245, 158, 11, 0.3)' : 'none',
                        color: '#F1F5F9',
                        fontSize: '0.82rem',
                        whiteSpace: 'pre-wrap',
                      }}
                    >
                      {item.mode && (
                        <div style={{ fontSize: '0.62rem', fontWeight: 800, color: '#FBBF24', marginBottom: '0.25rem' }}>
                          MODO: {item.mode}
                        </div>
                      )}
                      {item.text}
                    </div>
                  ))}
                </div>
                <div style={{ padding: '1rem 1.5rem', borderTop: '1px solid rgba(255,255,255,0.08)', display: 'flex', gap: '0.6rem' }}>
                  <input
                    type="text"
                    value={sandboxInput}
                    onChange={e => setSandboxInput(e.target.value)}
                    placeholder="Escribe como cliente o da una corrección (ej. Entrenador: ...)"
                    style={{ flex: 1, background: '#1A1D27', color: '#F1F5F9', border: '1px solid rgba(255,255,255,0.12)', borderRadius: '10px', padding: '0.65rem 1rem', fontSize: '0.82rem' }}
                    onKeyDown={e => { if (e.key === 'Enter') handleSendSandboxTraining(); }}
                  />
                  <button
                    type="button"
                    onClick={() => handleSendSandboxTraining()}
                    disabled={sandboxSending || !sandboxInput.trim()}
                    style={{ background: '#F59E0B', color: '#000', fontWeight: 800, border: 'none', borderRadius: '10px', padding: '0.65rem 1.25rem', fontSize: '0.82rem', cursor: 'pointer' }}
                  >
                    {sandboxSending ? 'Enviando...' : 'Enviar'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
