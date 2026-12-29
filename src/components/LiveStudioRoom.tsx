import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  FileImage,
  FileText,
  FolderOpen,
  Hand,
  Link2,
  Maximize2,
  MessageSquare,
  Mic,
  MicOff,
  Minimize2,
  MonitorOff,
  MonitorUp,
  PanelLeftClose,
  PanelLeftOpen,
  PhoneOff,
  Power,
  Radio,
  RefreshCw,
  Send,
  ShieldAlert,
  Trash2,
  Upload,
  Users,
  Volume2,
  X,
} from 'lucide-react';
import AgoraRTC from 'agora-rtc-sdk-ng';
import type {
  IAgoraRTCClient,
  ILocalAudioTrack,
  ILocalVideoTrack,
  IRemoteAudioTrack,
  IRemoteVideoTrack,
} from 'agora-rtc-sdk-ng';
import type {
  LiveClassSession,
  LivePrivateQuestion,
  LiveRaiseHandRequest,
  LiveSessionMaterial,
  User,
} from '../types';
import { getClientAuthHeaders, getClientAuthToken } from '../utils/authToken';
import { getSupabaseClient, isSupabaseConfigured } from '../lib/supabase';
import {
  LiveWhiteboardStage,
  type BoardTemplate,
  type StudioFileItem,
} from './LiveWhiteboardStage';

// In agora-rtc-sdk-ng v4, AudienceLatencyLevelType.AUDIENCE_LEVEL_ULTRA_LOW_LATENCY = 2
// (whereas 1 is standard low latency). Using literal 2 avoids runtime access to a `declare enum`.
const AUDIENCE_ULTRA_LOW_LATENCY_LEVEL = 2;

export interface LiveStudioRoomProps {
  session: LiveClassSession;
  currentUser: User;
  onBack: () => void;
  onUpdateSession?: (updated: LiveClassSession) => void;
  onSessionUpdated?: (updated: LiveClassSession) => void;
}

interface ParticipantEntry {
  userId: string;
  userName: string;
  userPhone?: string;
  isTeacher?: boolean;
}

export const LiveStudioRoom: React.FC<LiveStudioRoomProps> = ({
  session,
  currentUser,
  onBack,
  onUpdateSession,
  onSessionUpdated,
}) => {
  const notifySessionUpdated = useCallback(
    (updated: LiveClassSession) => {
      onUpdateSession?.(updated);
      onSessionUpdated?.(updated);
    },
    [onUpdateSession, onSessionUpdated]
  );

  const isTeacher = Boolean(
    currentUser &&
      (currentUser.role === 'admin' ||
        currentUser.role === 'teacher' ||
        currentUser.role === 'assistant' ||
        currentUser.isAssistant)
  );

  // Realtime signaling (WebSocket + Supabase Broadcast) — ONLY for hand-raise, status, Q&A, presence.
  // Drawing strokes and whiteboard content are NEVER sent over Supabase, HTTP, or WebSocket.
  const wsRef = useRef<WebSocket | null>(null);
  const sbChannelRef = useRef<any>(null);
  const [wsConnected, setWsConnected] = useState<boolean>(false);

  // Agora RTC refs & state (Screen share + Microphone ONLY — zero camera tracks)
  const agoraClientRef = useRef<IAgoraRTCClient | null>(null);
  const localAudioTrackRef = useRef<ILocalAudioTrack | null>(null);
  const localScreenTrackRef = useRef<ILocalVideoTrack | null>(null);
  const localBoardTrackRef = useRef<ILocalVideoTrack | null>(null);
  const boardCaptureCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const isPublishingBoardRef = useRef<boolean>(false);
  const externalScreenActiveRef = useRef<boolean>(false);
  const remoteScreenTrackRef = useRef<IRemoteVideoTrack | null>(null);
  const remoteScreenUidRef = useRef<string | null>(null);
  const remoteAudioTracksRef = useRef<Map<string, IRemoteAudioTrack>>(new Map());
  const micExplicitlyMutedRef = useRef<boolean>(false);
  const speakerRolePromotedRef = useRef<boolean>(false);
  const isMountedRef = useRef<boolean>(true);
  const isJoiningRef = useRef<boolean>(false);
  const joinSeqRef = useRef<number>(0);

  const stageCaptureRef = useRef<HTMLDivElement | null>(null);
  const studentViewportRef = useRef<HTMLDivElement | null>(null);
  const screenShareStageRef = useRef<HTMLDivElement | null>(null);
  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const localFileInputRef = useRef<HTMLInputElement | null>(null);
  const localBlobUrlsRef = useRef<Set<string>>(new Set());

  const [agoraStatus, setAgoraStatus] = useState<'idle' | 'connecting' | 'live' | 'error'>('idle');
  const [agoraError, setAgoraError] = useState<string | null>(null);
  const [micWarning, setMicWarning] = useState<'denied' | 'no_device' | null>(null);
  const [activeAgoraAccount, setActiveAgoraAccount] = useState<1 | 2>(1);
  const activeAgoraAccountRef = useRef<1 | 2>(1);
  activeAgoraAccountRef.current = activeAgoraAccount;
  const [micEnabled, setMicEnabled] = useState<boolean>(false);
  const [screenSharing, setScreenSharing] = useState<boolean>(false);
  const [isExternalScreenMode, setIsExternalScreenMode] = useState<boolean>(false);
  const [isStageCropped, setIsStageCropped] = useState<boolean>(false);
  const [hasRemoteScreenVideo, setHasRemoteScreenVideo] = useState<boolean>(false);
  const [audioAutoplayBlocked, setAudioAutoplayBlocked] = useState<boolean>(false);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [boardCanvasReady, setBoardCanvasReady] = useState<boolean>(false);

  // Session live status & notices
  const [sessionStatus, setSessionStatus] = useState<'scheduled' | 'live' | 'ended'>(
    session.status || 'scheduled'
  );
  const sessionStatusRef = useRef<'scheduled' | 'live' | 'ended'>(session.status || 'scheduled');
  sessionStatusRef.current = sessionStatus;
  const [isEndingSession, setIsEndingSession] = useState<boolean>(false);
  const [studioNotice, setStudioNotice] = useState<{ text: string; type: 'success' | 'error' | 'info' } | null>(
    null
  );

  const showNotice = useCallback((text: string, type: 'success' | 'error' | 'info' = 'info') => {
    setStudioNotice({ text, type });
    if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = setTimeout(() => setStudioNotice(null), 4500);
  }, []);

  // Teacher local stage state (whiteboard templates & files box)
  const [template, setTemplate] = useState<BoardTemplate>('light');
  const [localFiles, setLocalFiles] = useState<StudioFileItem[]>([]);
  const [activeFileId, setActiveFileId] = useState<string | null>(null);
  const [pdfPage, setPdfPage] = useState<number>(1);
  const [filesPanelOpen, setFilesPanelOpen] = useState<boolean>(true);
  const [managePanelOpen, setManagePanelOpen] = useState<boolean>(true);
  const [activeManageTab, setActiveManageTab] = useState<'requests' | 'roster' | 'qa'>('requests');
  const [isUploadingMat, setIsUploadingMat] = useState<boolean>(false);
  const [showExternalAdd, setShowExternalAdd] = useState<boolean>(false);
  const [externalTitleInput, setExternalTitleInput] = useState<string>('');
  const [externalUrlInput, setExternalUrlInput] = useState<string>('');

  // Student interaction states
  const initialApproved = useMemo(
    () =>
      Array.isArray(session.approvedSpeakerIds) &&
      session.approvedSpeakerIds.some((id) => String(id) === String(currentUser.id)),
    [session.approvedSpeakerIds, currentUser.id]
  );
  const [raiseHandStatus, setRaiseHandStatus] = useState<'idle' | 'pending' | 'approved'>(
    initialApproved ? 'approved' : 'idle'
  );
  const raiseHandStatusRef = useRef(raiseHandStatus);
  raiseHandStatusRef.current = raiseHandStatus;

  const [needsMicClick, setNeedsMicClick] = useState<boolean>(false);
  const [approvedSpeakerIds, setApprovedSpeakerIds] = useState<string[]>(
    Array.isArray(session.approvedSpeakerIds) ? session.approvedSpeakerIds.map(String) : []
  );
  const [localRequests, setLocalRequests] = useState<LiveRaiseHandRequest[]>(
    Array.isArray(session.raiseHandRequests) ? session.raiseHandRequests : []
  );
  const [localQuestions, setLocalQuestions] = useState<LivePrivateQuestion[]>(
    Array.isArray(session.privateQuestions) ? session.privateQuestions : []
  );
  const [participantsRoster, setParticipantsRoster] = useState<ParticipantEntry[]>([]);
  const [qaDrawerOpen, setQaDrawerOpen] = useState<boolean>(false);
  const [studentMaterialsOpen, setStudentMaterialsOpen] = useState<boolean>(false);
  const [qaInput, setQaInput] = useState<string>('');
  const [isSendingQa, setIsSendingQa] = useState<boolean>(false);

  // Dynamic moving anti-tamper watermark for students
  const [watermarkSlot, setWatermarkSlot] = useState<number>(0);
  useEffect(() => {
    if (isTeacher) return;
    const t = setInterval(() => setWatermarkSlot((prev) => (prev + 1) % 5), 6000);
    return () => clearInterval(t);
  }, [isTeacher]);

  // Revoke local blob URLs on unmount
  useEffect(() => {
    return () => {
      localBlobUrlsRef.current.forEach((url) => {
        try {
          URL.revokeObjectURL(url);
        } catch {}
      });
      localBlobUrlsRef.current.clear();
      if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    };
  }, []);

  // Track browser fullscreen state
  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const isEmbeddedFrame = typeof window !== 'undefined' && window.self !== window.top;

  // Combine session materials (PDF/image) with teacher's instant local files
  const allStudioFiles = useMemo<StudioFileItem[]>(() => {
    const remote: StudioFileItem[] = (session.materials || [])
      .filter((m) => m.type === 'pdf' || m.type === 'image')
      .map((m) => ({
        id: m.id,
        title: m.title,
        type: m.type === 'pdf' ? 'pdf' : 'image',
        url: m.url,
        fileSize: m.fileSize,
        isLocal: false,
      }));
    return [...localFiles, ...remote];
  }, [localFiles, session.materials]);

  const imageFiles = useMemo(
    () => allStudioFiles.filter((f) => f.type === 'image'),
    [allStudioFiles]
  );

  const activeFile = useMemo(
    () => allStudioFiles.find((f) => f.id === activeFileId) || null,
    [allStudioFiles, activeFileId]
  );

  const activeRequests = useMemo(() => {
    return localRequests.filter(
      (r) => r.status === 'pending' || approvedSpeakerIds.includes(String(r.studentId))
    );
  }, [localRequests, approvedSpeakerIds]);

  const pendingRequestCount = useMemo(
    () => localRequests.filter((r) => r.status === 'pending' && !approvedSpeakerIds.includes(String(r.studentId))).length,
    [localRequests, approvedSpeakerIds]
  );

  // --- Lightweight Signaling Helper (NO whiteboard/drawing payloads) ---
  const sendSignal = useCallback(
    async (payload: Record<string, any>, opts?: { skipWs?: boolean }): Promise<void> => {
      if (!opts?.skipWs && wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        try {
          wsRef.current.send(JSON.stringify(payload));
        } catch {}
      }
      if (sbChannelRef.current) {
        try {
          const sendPromise = sbChannelRef.current.send({
            type: 'broadcast',
            event: 'live_event',
            payload: {
              ...payload,
              _senderId: String(currentUser.id),
              ...(payload.type === 'hand:raise' || payload.type === 'hand:cancel'
                ? {
                    studentId: String(currentUser.id),
                    studentName: currentUser.name,
                    studentPhone: currentUser.phone,
                  }
                : {}),
            },
          });
          if (sendPromise && typeof sendPromise.then === 'function') {
            await Promise.race([
              sendPromise.catch(() => {}),
              new Promise((resolve) => setTimeout(resolve, 800)),
            ]);
          }
        } catch {}
      }
    },
    [currentUser.id, currentUser.name, currentUser.phone]
  );

  // Refs for speaker role promotion/demotion & forced disconnect so realtime listeners always invoke latest version
  const enableStudentSpeakerRef = useRef<() => Promise<void>>(async () => {});
  const disableStudentSpeakerRef = useRef<() => Promise<void>>(async () => {});
  const forceDisconnectOnSessionEndRef = useRef<() => void>(() => {});
  const checkSessionStatusNowRef = useRef<() => Promise<void>>(async () => {});

  const handleIncomingSignal = useCallback(
    (msg: any) => {
      try {
        if (!msg || typeof msg.type !== 'string') return;
        if (msg._senderId && String(msg._senderId) === String(currentUser.id)) return;

        if (msg.type === 'room:init') {
          if (msg.status && (msg.status === 'scheduled' || msg.status === 'live' || msg.status === 'ended')) {
            if (msg.status === 'ended') {
              forceDisconnectOnSessionEndRef.current();
              return;
            }
            if (!isTeacher) {
              sessionStatusRef.current = msg.status;
              setSessionStatus(msg.status);
            }
          }
          if (Array.isArray(msg.approvedSpeakerIds)) {
            setApprovedSpeakerIds(msg.approvedSpeakerIds.map(String));
          }
          if (isTeacher && Array.isArray(msg.raiseHandRequests)) {
            setLocalRequests(msg.raiseHandRequests);
          }
          if (isTeacher && Array.isArray(msg.privateQuestions)) {
            setLocalQuestions(msg.privateQuestions);
          }
        } else if (msg.type === 'presence:sync') {
          if (Array.isArray(msg.participants)) {
            setParticipantsRoster(msg.participants);
          }
        } else if (msg.type === 'hand:raise') {
          if (isTeacher && msg.studentId) {
            const sid = String(msg.studentId);
            setLocalRequests((prev) => [
              {
                studentId: sid,
                studentName: String(msg.studentName || 'طالب'),
                studentPhone: msg.studentPhone || '',
                requestType: 'audio',
                requestedAt: new Date().toISOString(),
                status: 'pending',
              },
              ...prev.filter((r) => String(r.studentId) !== sid),
            ]);
            showNotice(`طلب فتح ميكروفون من: ${msg.studentName || 'طالب'}`, 'info');
          }
        } else if (msg.type === 'hand:cancel') {
          if (isTeacher && msg.studentId) {
            const sid = String(msg.studentId);
            setLocalRequests((prev) => prev.filter((r) => String(r.studentId) !== sid));
            setApprovedSpeakerIds((prev) => prev.filter((id) => String(id) !== sid));
          }
        } else if (msg.type === 'hand:decision') {
          if (Array.isArray(msg.approvedSpeakerIds)) {
            setApprovedSpeakerIds(msg.approvedSpeakerIds.map(String));
          }
          if (!isTeacher && String(msg.studentId) === String(currentUser.id)) {
            if (msg.decision === 'approved') {
              setRaiseHandStatus('approved');
              enableStudentSpeakerRef.current();
            } else {
              setRaiseHandStatus('idle');
              showNotice('تم إنهاء التحدث وإعادتك لوضع المشاهدة.', 'info');
              disableStudentSpeakerRef.current();
            }
          }
        } else if (msg.type === 'qa:ask') {
          if (isTeacher && msg.question?.id) {
            setLocalQuestions((prev) => [
              msg.question,
              ...prev.filter((q) => q.id !== msg.question.id),
            ]);
            showNotice(`سؤال خاص جديد من: ${msg.question.studentName}`, 'info');
          }
        } else if (
          msg.type === 'session:ended' ||
          (msg.type === 'session:status' && msg.status === 'ended')
        ) {
          forceDisconnectOnSessionEndRef.current();
        } else if (msg.type === 'session:status' && msg.status) {
          sessionStatusRef.current = msg.status;
          setSessionStatus(msg.status);
        }
      } catch {}
    },
    [currentUser.id, isTeacher, showNotice]
  );

  // Connect Supabase Realtime Broadcast/Presence + Express WebSocket
  useEffect(() => {
    let closedByCleanup = false;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

    if (isSupabaseConfigured()) {
      const sb = getSupabaseClient();
      if (sb) {
        const channel = sb.channel(`live_room_${session.id}`, {
          config: {
            broadcast: { self: false },
            presence: { key: String(currentUser.id) },
          },
        });
        sbChannelRef.current = channel;
        channel
          .on('broadcast', { event: 'live_event' }, ({ payload }: any) => {
            handleIncomingSignal(payload);
          })
          .on('presence', { event: 'sync' }, () => {
            try {
              const state = channel.presenceState() || {};
              const list: ParticipantEntry[] = [];
              Object.values(state).forEach((entries: any) => {
                if (Array.isArray(entries) && entries[0] && !entries[0].isTeacher) {
                  list.push(entries[0]);
                }
              });
              setParticipantsRoster((prev) => (wsRef.current?.readyState === WebSocket.OPEN ? prev : list));
            } catch {}
          })
          .subscribe(async (status: string) => {
            if (status === 'SUBSCRIBED') {
              try {
                await channel.track({
                  userId: String(currentUser.id),
                  userName: currentUser.name || 'مشارك',
                  userPhone: currentUser.phone || '',
                  isTeacher,
                });
              } catch {}
            }
          });
      }
    }

    const connectWs = async () => {
      if (closedByCleanup) return;
      const token = (await getClientAuthToken()) || '';
      if (closedByCleanup) return;

      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl =
        `${protocol}//${window.location.host}/ws/live` +
        `?sessionId=${encodeURIComponent(session.id)}` +
        `&userId=${encodeURIComponent(String(currentUser.id))}` +
        `&userName=${encodeURIComponent(currentUser.name || 'مشارك')}` +
        `&userPhone=${encodeURIComponent(currentUser.phone || '')}` +
        (token ? `&authToken=${encodeURIComponent(token)}` : '');

      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        if (!closedByCleanup) setWsConnected(true);
      };
      ws.onclose = () => {
        setWsConnected(false);
        if (!closedByCleanup && !(sessionStatusRef.current === 'ended' && !isTeacher)) {
          reconnectTimer = setTimeout(connectWs, 4500);
        }
      };
      ws.onerror = () => setWsConnected(false);
      ws.onmessage = (event) => {
        try {
          handleIncomingSignal(JSON.parse(event.data));
        } catch {}
      };
    };

    connectWs();

    return () => {
      closedByCleanup = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      try {
        wsRef.current?.close();
      } catch {}
      wsRef.current = null;
      if (sbChannelRef.current) {
        try {
          getSupabaseClient()?.removeChannel(sbChannelRef.current);
        } catch {}
        sbChannelRef.current = null;
      }
    };
  }, [session.id, currentUser.id, currentUser.name, currentUser.phone, isTeacher, handleIncomingSignal]);

  // Reusable status sync helper (used by fallback polling & instant check when teacher leaves)
  const checkSessionStatusNow = useCallback(async () => {
    try {
      const headers = await getClientAuthHeaders();
      const res = await fetch(`/api/live/sessions?courseId=${encodeURIComponent(session.courseId)}`, { headers });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !Array.isArray(data.sessions)) return;
      const fresh = data.sessions.find((s: any) => s.id === session.id);
      if (!fresh) return;

      if (fresh.status === 'ended' && sessionStatusRef.current !== 'ended') {
        forceDisconnectOnSessionEndRef.current();
        return;
      }
      if (fresh.status && fresh.status !== sessionStatusRef.current) {
        sessionStatusRef.current = fresh.status;
        setSessionStatus(fresh.status);
      }
      if (isTeacher) {
        if (Array.isArray(fresh.raiseHandRequests)) setLocalRequests(fresh.raiseHandRequests);
        if (Array.isArray(fresh.privateQuestions)) setLocalQuestions(fresh.privateQuestions);
      }
      if (Array.isArray(fresh.approvedSpeakerIds)) {
        const ids = fresh.approvedSpeakerIds.map(String);
        setApprovedSpeakerIds(ids);
        if (!isTeacher) {
          const amIApproved = ids.includes(String(currentUser.id));
          if (amIApproved && raiseHandStatusRef.current !== 'approved') {
            setRaiseHandStatus('approved');
            enableStudentSpeakerRef.current();
          } else if (!amIApproved && raiseHandStatusRef.current === 'approved') {
            setRaiseHandStatus('idle');
            showNotice('تم إنهاء التحدث وإعادتك لوضع المشاهدة.', 'info');
            disableStudentSpeakerRef.current();
          }
        }
      }
    } catch {}
  }, [session.id, session.courseId, isTeacher, currentUser.id, showNotice]);

  checkSessionStatusNowRef.current = checkSessionStatusNow;

  // Safety polling fallback ONLY when WebSocket is disconnected (e.g. Cloudflare Pages edge)
  useEffect(() => {
    if (wsConnected || sessionStatus === 'ended') return;
    const timer = setInterval(() => {
      void checkSessionStatusNow();
    }, 3000);
    return () => clearInterval(timer);
  }, [wsConnected, sessionStatus, checkSessionStatusNow]);

  // --- Agora Engine (Screen Share + Audio ONLY, Ultra-Low Latency Audience) ---
  // Synchronously closes local mic/screen tracks & detaches Agora client (safe for beforeunload/pagehide)
  const detachAndCloseAgoraTracksSync = useCallback((): IAgoraRTCClient | null => {
    joinSeqRef.current += 1;
    isJoiningRef.current = false;

    const audioTrack = localAudioTrackRef.current;
    localAudioTrackRef.current = null;
    if (audioTrack) {
      try {
        audioTrack.stop();
      } catch {}
      try {
        audioTrack.close();
      } catch {}
    }

    const screenTrack = localScreenTrackRef.current;
    localScreenTrackRef.current = null;
    externalScreenActiveRef.current = false;
    if (screenTrack) {
      try {
        screenTrack.stop();
      } catch {}
      try {
        screenTrack.close();
      } catch {}
    }

    const boardTrack = localBoardTrackRef.current;
    localBoardTrackRef.current = null;
    isPublishingBoardRef.current = false;
    if (boardTrack) {
      try {
        boardTrack.stop();
      } catch {}
      try {
        boardTrack.close();
      } catch {}
    }

    remoteAudioTracksRef.current.forEach((track) => {
      try {
        track.stop();
      } catch {}
    });
    remoteAudioTracksRef.current.clear();

    const remoteScreen = remoteScreenTrackRef.current;
    remoteScreenTrackRef.current = null;
    remoteScreenUidRef.current = null;
    if (remoteScreen) {
      try {
        remoteScreen.stop();
      } catch {}
    }
    if (screenShareStageRef.current) {
      try {
        screenShareStageRef.current.innerHTML = '';
      } catch {}
    }

    speakerRolePromotedRef.current = false;

    const client = agoraClientRef.current;
    agoraClientRef.current = null;
    if (client) {
      try {
        client.removeAllListeners?.();
      } catch {}
    }
    return client;
  }, []);

  const leaveAgoraLiveRoom = useCallback(
    async (opts?: { skipStateUpdate?: boolean }) => {
      const client = detachAndCloseAgoraTracksSync();
      if (client && client.connectionState !== 'DISCONNECTED') {
        try {
          await client.leave();
        } catch {}
      }
      if (!opts?.skipStateUpdate && isMountedRef.current) {
        setMicEnabled(false);
        setScreenSharing(false);
        setIsStageCropped(false);
        setHasRemoteScreenVideo(false);
        setAudioAutoplayBlocked(false);
        setNeedsMicClick(false);
        setAgoraStatus('idle');
      }
    },
    [detachAndCloseAgoraTracksSync]
  );

  // Immediately kick students (and disconnect any extra teacher tabs) when the session ends
  const forceDisconnectOnSessionEnd = useCallback(() => {
    const alreadyEnded = sessionStatusRef.current === 'ended' && !agoraClientRef.current && !isJoiningRef.current;
    sessionStatusRef.current = 'ended';
    void leaveAgoraLiveRoom();
    if (!isTeacher && wsRef.current) {
      try {
        wsRef.current.close(1000, 'session_ended');
      } catch {}
    }
    if (!isMountedRef.current || alreadyEnded) return;
    setSessionStatus('ended');
    setRaiseHandStatus('idle');
    setQaDrawerOpen(false);
    setStudentMaterialsOpen(false);
    setAgoraError(null);
    notifySessionUpdated({ ...session, status: 'ended', approvedSpeakerIds: [] });
    if (!isTeacher) {
      showNotice('أنهت المعلمة البث المباشر. تم إخراجك من الغرفة تلقائياً.', 'info');
    }
  }, [isTeacher, leaveAgoraLiveRoom, notifySessionUpdated, session, showNotice]);

  forceDisconnectOnSessionEndRef.current = forceDisconnectOnSessionEnd;

  // Sync if parent updates session.status to ended
  useEffect(() => {
    if (session.status === 'ended' && sessionStatusRef.current !== 'ended') {
      forceDisconnectOnSessionEnd();
    }
  }, [session.status, forceDisconnectOnSessionEnd]);

  // Minute-protection rule 1: immediately close mic/screen and leave Agora on tab close / reload / unmount
  useEffect(() => {
    isMountedRef.current = true;
    const handleBeforeUnload = () => {
      const client = detachAndCloseAgoraTracksSync();
      if (client && client.connectionState !== 'DISCONNECTED') {
        try {
          void client.leave().catch(() => {});
        } catch {}
      }
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        try {
          wsRef.current.close(1000, 'page_unload');
        } catch {}
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    window.addEventListener('pagehide', handleBeforeUnload);
    return () => {
      isMountedRef.current = false;
      window.removeEventListener('beforeunload', handleBeforeUnload);
      window.removeEventListener('pagehide', handleBeforeUnload);
      void leaveAgoraLiveRoom({ skipStateUpdate: true });
    };
  }, [detachAndCloseAgoraTracksSync, leaveAgoraLiveRoom]);

  const joinAgoraLiveRoom = useCallback(
    async (forcedAccount?: 1 | 2, allowRetryFailover: boolean = true, forceReconnect: boolean = false) => {
      // Never burn Agora minutes for an ended session or a student waiting in the lobby
      if (sessionStatusRef.current === 'ended' || (!isTeacher && sessionStatusRef.current !== 'live')) {
        return;
      }

      // Minute-protection rule 2: block duplicate simultaneous connections
      if (!forceReconnect) {
        const existingClient = agoraClientRef.current;
        if (isJoiningRef.current || (existingClient && existingClient.connectionState !== 'DISCONNECTED')) {
          return;
        }
      } else {
        await leaveAgoraLiveRoom();
      }

      const mySeq = ++joinSeqRef.current;
      isJoiningRef.current = true;
      const isStaleAttempt = () =>
        !isMountedRef.current ||
        mySeq !== joinSeqRef.current ||
        sessionStatusRef.current === 'ended' ||
        (!isTeacher && sessionStatusRef.current !== 'live');

      let createdClient: IAgoraRTCClient | null = null;
      setAgoraStatus('connecting');
      setAgoraError(null);
      setMicWarning(null);

      try {
        const headers = await getClientAuthHeaders();
        if (isStaleAttempt()) return;

        const acctQuery = forcedAccount ? `&account=${forcedAccount}` : '';
        const res = await fetch(
          `/api/live/agora/token?channel=${encodeURIComponent(session.agoraChannel)}&courseId=${encodeURIComponent(
            session.courseId
          )}&sessionId=${encodeURIComponent(session.id)}${acctQuery}`,
          { headers }
        );
        const data = await res.json().catch(() => ({}));
        if (isStaleAttempt()) return;

        if (!isTeacher && (data?.sessionEnded || (res.status === 403 && String(data?.error || '').includes('انتهت')))) {
          forceDisconnectOnSessionEndRef.current();
          return;
        }
        if (!res.ok || !data.success || !data.appId) {
          throw new Error(data?.error || 'تعذر الاتصال بخدمة البث المباشر.');
        }

        if (data.activeAccount === 1 || data.activeAccount === 2) {
          activeAgoraAccountRef.current = data.activeAccount;
          setActiveAgoraAccount(data.activeAccount);
        }

        if (agoraClientRef.current && agoraClientRef.current.connectionState !== 'DISCONNECTED') {
          return;
        }

        AgoraRTC.setLogLevel(4);
        AgoraRTC.onAutoplayFailed = () => {
          setAudioAutoplayBlocked(true);
        };

        const client = AgoraRTC.createClient({ mode: 'live', codec: 'vp8' });
        createdClient = client;
        agoraClientRef.current = client;

        const effectiveHost = isTeacher || Boolean(data.isHost);
        if (effectiveHost) {
          await client.setClientRole('host');
          if (!isTeacher && !isStaleAttempt()) {
            speakerRolePromotedRef.current = true;
            setRaiseHandStatus('approved');
            setNeedsMicClick(true);
          }
        } else {
          await client.setClientRole('audience', {
            level: AUDIENCE_ULTRA_LOW_LATENCY_LEVEL as any,
          });
        }
        if (isStaleAttempt()) {
          if (agoraClientRef.current === client) agoraClientRef.current = null;
          if (client.connectionState !== 'DISCONNECTED') await client.leave().catch(() => {});
          return;
        }

        client.on('user-published', async (remoteUser, mediaType) => {
          try {
            if (isStaleAttempt()) return;
            await client.subscribe(remoteUser, mediaType);
            if (isStaleAttempt()) return;
            const rUid = String(remoteUser.uid);

            if (mediaType === 'audio' && remoteUser.audioTrack) {
              remoteAudioTracksRef.current.set(rUid, remoteUser.audioTrack);
              try {
                remoteUser.audioTrack.play();
              } catch {
                setAudioAutoplayBlocked(true);
              }
            }

            // Any published video track in this room is the teacher's shared screen (no cameras).
            if (mediaType === 'video' && remoteUser.videoTrack && !isTeacher) {
              remoteScreenTrackRef.current = remoteUser.videoTrack;
              remoteScreenUidRef.current = rUid;
              if (screenShareStageRef.current) {
                screenShareStageRef.current.innerHTML = '';
                remoteUser.videoTrack.play(screenShareStageRef.current, { fit: 'contain' });
              }
              setHasRemoteScreenVideo(true);
            }
          } catch {}
        });

        client.on('user-unpublished', (remoteUser, mediaType) => {
          const rUid = String(remoteUser?.uid ?? '');
          if (mediaType === 'audio') {
            remoteAudioTracksRef.current.delete(rUid);
          }
          if (mediaType === 'video' && !isTeacher && rUid === remoteScreenUidRef.current) {
            remoteScreenTrackRef.current = null;
            remoteScreenUidRef.current = null;
            if (screenShareStageRef.current) screenShareStageRef.current.innerHTML = '';
            setHasRemoteScreenVideo(false);
          }
        });

        client.on('user-left', (remoteUser) => {
          const rUid = String(remoteUser?.uid ?? '');
          remoteAudioTracksRef.current.delete(rUid);
          if (!isTeacher && rUid === remoteScreenUidRef.current) {
            remoteScreenTrackRef.current = null;
            remoteScreenUidRef.current = null;
            if (screenShareStageRef.current) screenShareStageRef.current.innerHTML = '';
            setHasRemoteScreenVideo(false);
          }
          // Immediate safety check in case the teacher ended the broadcast and a realtime packet was missed
          if (!isTeacher && sessionStatusRef.current === 'live') {
            void checkSessionStatusNowRef.current();
          }
        });

        if (client.connectionState !== 'DISCONNECTED') return;
        await client.join(data.appId, data.channel, data.token || null, data.uid ?? null);

        if (isStaleAttempt()) {
          if (agoraClientRef.current === client) agoraClientRef.current = null;
          if (client.connectionState !== 'DISCONNECTED') await client.leave().catch(() => {});
          return;
        }
        setAgoraStatus('live');

        // Check already published remote users on join
        for (const remoteUser of client.remoteUsers) {
          if (remoteUser.hasAudio) {
            try {
              await client.subscribe(remoteUser, 'audio');
              if (remoteUser.audioTrack) {
                remoteAudioTracksRef.current.set(String(remoteUser.uid), remoteUser.audioTrack);
                remoteUser.audioTrack.play();
              }
            } catch {}
          }
          if (remoteUser.hasVideo && !isTeacher) {
            try {
              await client.subscribe(remoteUser, 'video');
              if (remoteUser.videoTrack) {
                remoteScreenTrackRef.current = remoteUser.videoTrack;
                remoteScreenUidRef.current = String(remoteUser.uid);
                if (screenShareStageRef.current) {
                  screenShareStageRef.current.innerHTML = '';
                  remoteUser.videoTrack.play(screenShareStageRef.current, { fit: 'contain' });
                }
                setHasRemoteScreenVideo(true);
              }
            } catch {}
          }
        }
      } catch (err: any) {
        if (createdClient && agoraClientRef.current === createdClient) {
          agoraClientRef.current = null;
          if (createdClient.connectionState !== 'DISCONNECTED') {
            await createdClient.leave().catch(() => {});
          }
        }
        if (isStaleAttempt()) return;
        const msg = String(err?.message || '').toLowerCase();
        if (allowRetryFailover && (msg.includes('token') || msg.includes('gateway') || msg.includes('dynamic'))) {
          const fallbackAccount: 1 | 2 = (forcedAccount || activeAgoraAccountRef.current) === 1 ? 2 : 1;
          isJoiningRef.current = false;
          return joinAgoraLiveRoom(fallbackAccount, false, true);
        }
        setAgoraStatus('error');
        setAgoraError(err?.message || 'فشل الانضمام لغرفة البث المباشر.');
      } finally {
        if (mySeq === joinSeqRef.current) {
          isJoiningRef.current = false;
        }
      }
    },
    [session.agoraChannel, session.courseId, session.id, isTeacher, leaveAgoraLiveRoom]
  );

  // Callback wired to LiveWhiteboardStage composite canvas
  const handleCaptureCanvasReady = useCallback((canvas: HTMLCanvasElement | null) => {
    boardCaptureCanvasRef.current = canvas;
    setBoardCanvasReady(Boolean(canvas));
  }, []);

  // Automatically publish the live whiteboard/PDF/image composite stream to Agora
  // (no browser screen-share permission popup required; works on tablets, mobile, desktop).
  const startBoardAutoBroadcast = useCallback(async () => {
    if (!isTeacher) return;
    const client = agoraClientRef.current;
    const canvas = boardCaptureCanvasRef.current;
    if (
      !client ||
      client.connectionState !== 'CONNECTED' ||
      !canvas ||
      externalScreenActiveRef.current ||
      localBoardTrackRef.current ||
      localScreenTrackRef.current ||
      isPublishingBoardRef.current ||
      sessionStatusRef.current === 'ended'
    ) {
      return;
    }

    isPublishingBoardRef.current = true;
    try {
      const stream = (canvas as any).captureStream?.(15) as MediaStream | undefined;
      const videoTrack = stream?.getVideoTracks?.()[0];
      if (!videoTrack) {
        isPublishingBoardRef.current = false;
        return;
      }
      const customTrack = AgoraRTC.createCustomVideoTrack({
        mediaStreamTrack: videoTrack,
        optimizationMode: 'detail',
      });
      if (
        !isMountedRef.current ||
        (sessionStatusRef.current as 'scheduled' | 'live' | 'ended') === 'ended' ||
        agoraClientRef.current !== client ||
        externalScreenActiveRef.current
      ) {
        try {
          customTrack.stop();
          customTrack.close();
        } catch {}
        return;
      }
      localBoardTrackRef.current = customTrack;
      await client.publish([customTrack]);
      setScreenSharing(true);
      setIsExternalScreenMode(false);
      setIsStageCropped(true);
    } catch {
      // Keep teacher studio functional even if canvas capture is unavailable
      if (localBoardTrackRef.current) {
        try {
          localBoardTrackRef.current.stop();
          localBoardTrackRef.current.close();
        } catch {}
        localBoardTrackRef.current = null;
      }
    } finally {
      isPublishingBoardRef.current = false;
    }
  }, [isTeacher]);

  const stopBoardAutoBroadcast = useCallback(async () => {
    const client = agoraClientRef.current;
    const boardTrack = localBoardTrackRef.current;
    if (boardTrack) {
      localBoardTrackRef.current = null;
      try {
        if (client && client.connectionState === 'CONNECTED') {
          await client.unpublish(boardTrack);
        }
      } catch {}
      try {
        boardTrack.stop();
        boardTrack.close();
      } catch {}
    }
  }, []);

  // Automatically start broadcasting the live board whenever teacher connects to Agora
  useEffect(() => {
    if (isTeacher && agoraStatus === 'live' && sessionStatus !== 'ended' && boardCanvasReady && !isExternalScreenMode) {
      void startBoardAutoBroadcast();
    }
  }, [isTeacher, agoraStatus, sessionStatus, boardCanvasReady, isExternalScreenMode, startBoardAutoBroadcast]);

  // Join automatically: teachers while session isn't ended; students only once session is live
  const shouldJoinAgora = isTeacher ? sessionStatus !== 'ended' : sessionStatus === 'live';
  useEffect(() => {
    if (!shouldJoinAgora) {
      void leaveAgoraLiveRoom();
      return;
    }
    void joinAgoraLiveRoom();
    return () => {
      void leaveAgoraLiveRoom({ skipStateUpdate: !isMountedRef.current });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.agoraChannel, isTeacher, shouldJoinAgora]);

  // Ensure student remote screen track stays mounted when stage updates
  useEffect(() => {
    if (isTeacher || !hasRemoteScreenVideo || !remoteScreenTrackRef.current || !screenShareStageRef.current) {
      return;
    }
    const container = screenShareStageRef.current;
    if (container.childElementCount === 0) {
      try {
        remoteScreenTrackRef.current.play(container, { fit: 'contain' });
      } catch {}
    }
  }, [isTeacher, hasRemoteScreenVideo]);

  const handleResumeAutoplayAudio = () => {
    remoteAudioTracksRef.current.forEach((track) => {
      try {
        track.play();
      } catch {}
    });
    setAudioAutoplayBlocked(false);
  };

  // --- Student Speaker Promotion / Demotion (Microphone ONLY, NO Camera) ---
  const enableStudentSpeaker = useCallback(async () => {
    if (speakerRolePromotedRef.current) return;
    speakerRolePromotedRef.current = true;
    try {
      const client = agoraClientRef.current;
      if (!client) {
        speakerRolePromotedRef.current = false;
        return;
      }

      const headers = await getClientAuthHeaders();
      const res = await fetch(
        `/api/live/agora/token?channel=${encodeURIComponent(session.agoraChannel)}&courseId=${encodeURIComponent(
          session.courseId
        )}&sessionId=${encodeURIComponent(session.id)}&account=${activeAgoraAccount}`,
        { headers }
      );
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.success && data?.token) {
        await client.renewToken(data.token);
      }

      await client.setClientRole('host');

      // Activate microphone only (never camera). If browser blocks without direct gesture, show button.
      try {
        const micTrack = await AgoraRTC.createMicrophoneAudioTrack({
          encoderConfig: 'speech_standard',
          AEC: true,
          ANS: true,
          AGC: true,
        });
        if (!isMountedRef.current || sessionStatusRef.current === 'ended' || agoraClientRef.current !== client) {
          try { micTrack.stop(); micTrack.close(); } catch {}
          return;
        }
        localAudioTrackRef.current = micTrack;
        await client.publish([micTrack]);
        setMicEnabled(true);
        setNeedsMicClick(false);
        setMicWarning(null);
        showNotice('وافقت المعلمة! الميكروفون مفتوح الآن ويمكنك التحدث.', 'success');
      } catch {
        setMicEnabled(false);
        setNeedsMicClick(true);
        showNotice('وافقت المعلمة! اضغط على زر فتح الميكروفون بالأسفل للتحدث.', 'success');
      }
    } catch {
      speakerRolePromotedRef.current = false;
      showNotice('تعذر تفعيل وضع المتحدث. حاول مرة أخرى.', 'error');
    }
  }, [session.agoraChannel, session.courseId, session.id, activeAgoraAccount, showNotice]);

  const disableStudentSpeaker = useCallback(async () => {
    speakerRolePromotedRef.current = false;
    try {
      const client = agoraClientRef.current;
      if (localAudioTrackRef.current) {
        if (client) await client.unpublish(localAudioTrackRef.current).catch(() => {});
        localAudioTrackRef.current.stop();
        localAudioTrackRef.current.close();
        localAudioTrackRef.current = null;
      }
      if (client && !isTeacher) {
        await client.setClientRole('audience', {
          level: AUDIENCE_ULTRA_LOW_LATENCY_LEVEL as any,
        });
      }
    } catch {}
    setMicEnabled(false);
    setNeedsMicClick(false);
  }, [isTeacher]);

  enableStudentSpeakerRef.current = enableStudentSpeaker;
  disableStudentSpeakerRef.current = disableStudentSpeaker;

  const toggleStudentMic = async () => {
    const client = agoraClientRef.current;
    if (!client || raiseHandStatus !== 'approved') return;
    try {
      if (!localAudioTrackRef.current) {
        const micTrack = await AgoraRTC.createMicrophoneAudioTrack({
          encoderConfig: 'speech_standard',
          AEC: true,
          ANS: true,
          AGC: true,
        });
        localAudioTrackRef.current = micTrack;
        await client.publish([micTrack]);
        setMicEnabled(true);
        setNeedsMicClick(false);
        setMicWarning(null);
        return;
      }
      const next = !micEnabled;
      await localAudioTrackRef.current.setEnabled(next);
      setMicEnabled(next);
    } catch {
      setMicWarning('denied');
      showNotice('تعذر الوصول للميكروفون. تأكد من منح الصلاحية في المتصفح.', 'error');
    }
  };

  const finishStudentSpeaking = async () => {
    setRaiseHandStatus('idle');
    await disableStudentSpeaker();
    try {
      const headers = await getClientAuthHeaders({ 'Content-Type': 'application/json' });
      await fetch(`/api/live/sessions/${session.id}/hand`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ action: 'cancel', requestType: 'audio' }),
      }).catch(() => {});
      sendSignal({ type: 'hand:cancel', requestType: 'audio' }, { skipWs: wsConnected });
    } catch {}
    showNotice('تم إنهاء التحدث والعودة لوضع المشاهدة.', 'info');
  };

  const handleToggleRaiseHand = async () => {
    if (raiseHandStatus === 'approved') return;
    const nextState: 'pending' | 'idle' = raiseHandStatus === 'idle' ? 'pending' : 'idle';
    setRaiseHandStatus(nextState);
    try {
      const headers = await getClientAuthHeaders({ 'Content-Type': 'application/json' });
      await fetch(`/api/live/sessions/${session.id}/hand`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          action: nextState === 'pending' ? 'raise' : 'cancel',
          requestType: 'audio',
        }),
      }).catch(() => {});
      sendSignal(
        {
          type: nextState === 'pending' ? 'hand:raise' : 'hand:cancel',
          requestType: 'audio',
        },
        { skipWs: wsConnected }
      );
      if (nextState === 'pending') {
        showNotice('تم إرسال طلب فتح الميكروفون للمعلمة.', 'info');
      }
    } catch {}
  };

  // --- Teacher Audio & Screen Share Controls (Synchronized publish, zero camera) ---
  const toggleTeacherMic = async () => {
    const client = agoraClientRef.current;
    if (!client) {
      showNotice('بانتظار اكتمال الاتصال بخادم البث...', 'info');
      return;
    }
    try {
      if (!localAudioTrackRef.current) {
        const micTrack = await AgoraRTC.createMicrophoneAudioTrack({
          encoderConfig: 'speech_standard',
          AEC: true,
          ANS: true,
          AGC: true,
        });
        if (!isMountedRef.current || sessionStatusRef.current === 'ended' || agoraClientRef.current !== client) {
          try { micTrack.stop(); micTrack.close(); } catch {}
          return;
        }
        localAudioTrackRef.current = micTrack;
        await client.publish([micTrack]);
        micExplicitlyMutedRef.current = false;
        setMicEnabled(true);
        setMicWarning(null);
        return;
      }
      const next = !micEnabled;
      await localAudioTrackRef.current.setEnabled(next);
      micExplicitlyMutedRef.current = !next;
      setMicEnabled(next);
    } catch (err: any) {
      const code = String(err?.code || err?.message || '').toLowerCase();
      setMicWarning(code.includes('not_found') || code.includes('device') ? 'no_device' : 'denied');
    }
  };

  const stopScreenShare = useCallback(async (resumeBoard = true) => {
    const client = agoraClientRef.current;
    const screenTrack = localScreenTrackRef.current;
    externalScreenActiveRef.current = false;
    if (screenTrack) {
      localScreenTrackRef.current = null;
      try {
        if (client && client.connectionState === 'CONNECTED') await client.unpublish(screenTrack);
      } catch {}
      try {
        screenTrack.stop();
        screenTrack.close();
      } catch {}
    }
    setIsExternalScreenMode(false);
    setIsStageCropped(false);
    if (resumeBoard && isTeacher && agoraClientRef.current && agoraClientRef.current.connectionState === 'CONNECTED' && sessionStatusRef.current !== 'ended') {
      await startBoardAutoBroadcast();
    } else {
      setScreenSharing(false);
    }
  }, [isTeacher, startBoardAutoBroadcast]);

  const stopScreenShareRef = useRef(stopScreenShare);
  stopScreenShareRef.current = stopScreenShare;

  const toggleScreenShare = async () => {
    const client = agoraClientRef.current;
    if (!client || client.connectionState !== 'CONNECTED') {
      showNotice('بانتظار اكتمال الاتصال بخادم البث...', 'info');
      return;
    }
    if (isExternalScreenMode || localScreenTrackRef.current) {
      await stopScreenShare(true);
      showNotice('تم إيقاف مشاركة الشاشة الخارجية والعودة لبث السبورة تلقائياً.', 'info');
      return;
    }

    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getDisplayMedia !== 'function') {
      showNotice('بث السبورة شغال تلقائياً للطلاب. هذا المتصفح لا يدعم مشاركة نوافذ خارجية إضافية.', 'info');
      return;
    }

    try {
      // Cross-browser safe screen share options (works on Chrome, Edge, Firefox, Android Chrome where supported)
      let screenResult: any;
      try {
        screenResult = await AgoraRTC.createScreenVideoTrack(
          {
            encoderConfig: '1080p_1',
            optimizationMode: 'detail',
          },
          'disable'
        );
      } catch (firstErr: any) {
        const msg = String(firstErr?.name || firstErr?.message || '').toLowerCase();
        if (msg.includes('notallowed') || msg.includes('abort') || msg.includes('permission') || msg.includes('cancel')) {
          throw firstErr;
        }
        screenResult = await AgoraRTC.createScreenVideoTrack({ optimizationMode: 'detail' }, 'disable');
      }
      const screenTrack = Array.isArray(screenResult) ? screenResult[0] : screenResult;

      // Mark external screen active & stop board canvas stream before publishing screen track
      externalScreenActiveRef.current = true;
      await stopBoardAutoBroadcast();

      // Publish screenTrack and microphone audioTrack together if mic isn't created yet
      let newlyCreatedAudio: ILocalAudioTrack | null = null;
      if (!localAudioTrackRef.current && !micExplicitlyMutedRef.current) {
        try {
          newlyCreatedAudio = await AgoraRTC.createMicrophoneAudioTrack({
            encoderConfig: 'speech_standard',
            AEC: true,
            ANS: true,
            AGC: true,
          });
        } catch (micErr: any) {
          const code = String(micErr?.code || micErr?.message || '').toLowerCase();
          setMicWarning(code.includes('not_found') || code.includes('device') ? 'no_device' : 'denied');
        }
      }

      if (!isMountedRef.current || sessionStatusRef.current === 'ended' || agoraClientRef.current !== client) {
        try { screenTrack.stop(); screenTrack.close(); } catch {}
        if (newlyCreatedAudio) {
          try { newlyCreatedAudio.stop(); newlyCreatedAudio.close(); } catch {}
        }
        externalScreenActiveRef.current = false;
        return;
      }

      localScreenTrackRef.current = screenTrack;
      if (newlyCreatedAudio) {
        localAudioTrackRef.current = newlyCreatedAudio;
        await client.publish([screenTrack, newlyCreatedAudio]);
        setMicEnabled(true);
      } else {
        await client.publish([screenTrack]);
      }

      screenTrack.on('track-ended', () => {
        stopScreenShareRef.current(true).catch(() => {});
      });

      setScreenSharing(true);
      setIsExternalScreenMode(true);
      setIsStageCropped(false);
      showNotice('تم بدء مشاركة شاشة الجهاز للطلاب بدقة عالية.', 'success');
    } catch (err: any) {
      externalScreenActiveRef.current = false;
      const errName = String(err?.name || err?.code || '').toLowerCase();
      if (errName.includes('notallowed') || errName.includes('abort') || errName.includes('cancel')) {
        showNotice('تم إلغاء مشاركة الشاشة الخارجية — بث السبورة مستمر للطلاب تلقائياً.', 'info');
      } else {
        showNotice('تعذر فتح مشاركة الشاشة الخارجية في هذا المتصفح — بث السبورة مستمر للطلاب تلقائياً.', 'info');
      }
      if (!localBoardTrackRef.current) {
        void startBoardAutoBroadcast();
      }
    }
  };

  // --- Teacher Session Status, Speaker Decisions & Files Box ---
  const handleUpdateSessionStatus = async (nextStatus: 'live' | 'ended') => {
    if (nextStatus === 'ended' && isEndingSession) return;
    if (nextStatus === 'ended') setIsEndingSession(true);
    try {
      const headers = await getClientAuthHeaders({ 'Content-Type': 'application/json' });
      const res = await fetch(`/api/live/sessions/${session.id}/status`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ status: nextStatus }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        sessionStatusRef.current = nextStatus;
        setSessionStatus(nextStatus);
        notifySessionUpdated({
          ...session,
          status: nextStatus,
          ...(nextStatus === 'ended' ? { approvedSpeakerIds: [] } : {}),
          ...(data.session || {}),
        });
        // Broadcast course-level realtime event so students on the course page / hub see early starts instantly
        try {
          window.dispatchEvent(new CustomEvent('al_motafalsifa_live_sessions_updated'));
          if (isSupabaseConfigured()) {
            const sb = getSupabaseClient();
            if (sb && session.courseId) {
              const courseCh = sb.channel(`live_course_${session.courseId}`, {
                config: { broadcast: { self: false } },
              });
              await Promise.race([
                new Promise<void>((resolve) => {
                  courseCh.subscribe(async (st: string) => {
                    if (st === 'SUBSCRIBED') {
                      try {
                        await courseCh.send({
                          type: 'broadcast',
                          event: 'live_status',
                          payload: { sessionId: session.id, courseId: session.courseId, status: nextStatus },
                        });
                      } catch {}
                      resolve();
                    } else if (st === 'CHANNEL_ERROR' || st === 'TIMED_OUT' || st === 'CLOSED') {
                      resolve();
                    }
                  });
                }),
                new Promise<void>((resolve) => setTimeout(resolve, 900)),
              ]);
              try { sb.removeChannel(courseCh); } catch {}
            }
          }
        } catch {}
        if (nextStatus === 'ended') {
          // Rule 3: broadcast end-session signal across ALL channels & wait briefly to flush before unmount
          await sendSignal({
            type: 'session:status',
            status: 'ended',
            forceLeave: true,
            sessionId: session.id,
          });
          await new Promise((resolve) => setTimeout(resolve, 200));
          await leaveAgoraLiveRoom();
          showNotice('تم إنهاء البث وإخراج جميع الطلاب من الغرفة تلقائياً.', 'success');
          onBack();
        } else {
          await sendSignal({ type: 'session:status', status: nextStatus }, { skipWs: wsConnected });
          if (!localBoardTrackRef.current && !localScreenTrackRef.current) {
            void startBoardAutoBroadcast();
          }
          showNotice('البث المباشر مفتوح للطلاب الآن — السبورة تُبث تلقائياً.', 'success');
        }
      } else {
        showNotice(data?.error || 'تعذر تحديث حالة البث.', 'error');
      }
    } catch {
      showNotice('تعذر تحديث حالة البث.', 'error');
    } finally {
      if (nextStatus === 'ended' && isMountedRef.current) {
        setIsEndingSession(false);
      }
    }
  };

  const handleSpeakerDecision = async (studentId: string, action: 'approve' | 'reject' | 'revoke') => {
    try {
      const headers = await getClientAuthHeaders({ 'Content-Type': 'application/json' });
      const res = await fetch(`/api/live/sessions/${session.id}/speaker`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ studentId, action, requestType: 'audio' }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        const nextApproved = Array.isArray(data.approvedSpeakerIds) ? data.approvedSpeakerIds.map(String) : [];
        const nextReqs = Array.isArray(data.raiseHandRequests) ? data.raiseHandRequests : [];
        setApprovedSpeakerIds(nextApproved);
        setLocalRequests(nextReqs);
        notifySessionUpdated({
          ...session,
          approvedSpeakerIds: nextApproved,
          raiseHandRequests: nextReqs,
        });
        sendSignal(
          {
            type: 'hand:decision',
            studentId: String(studentId),
            decision: action === 'approve' ? 'approved' : action === 'reject' ? 'rejected' : 'revoked',
            requestType: 'audio',
            approvedSpeakerIds: nextApproved,
          },
          { skipWs: wsConnected }
        );
      } else {
        showNotice(data?.error || 'تعذر تحديث صلاحية التحدث.', 'error');
      }
    } catch {
      showNotice('تعذر تحديث صلاحية التحدث.', 'error');
    }
  };

  const handleOpenFileInStage = useCallback((file: StudioFileItem) => {
    setActiveFileId(file.id);
    setTemplate('file');
    if (file.type === 'pdf') setPdfPage(1);
  }, []);

  const handlePickLocalFiles = (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = Array.from(e.target.files || []);
    e.target.value = '';
    if (picked.length === 0) return;

    const added: StudioFileItem[] = [];
    for (const file of picked) {
      const lower = file.name.toLowerCase();
      const isPdf = file.type === 'application/pdf' || lower.endsWith('.pdf');
      const isImg = file.type.startsWith('image/') || /\.(png|jpg|jpeg|webp)$/i.test(lower);
      if (!isPdf && !isImg) continue;
      const blobUrl = URL.createObjectURL(file);
      localBlobUrlsRef.current.add(blobUrl);
      added.push({
        id: `local_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        title: file.name,
        type: isPdf ? 'pdf' : 'image',
        url: blobUrl,
        fileSize: `${(file.size / (1024 * 1024)).toFixed(2)} MB`,
        isLocal: true,
      });
    }
    if (added.length === 0) {
      showNotice('يرجى اختيار ملفات PDF أو صور (PNG / JPG / WEBP).', 'error');
      return;
    }
    setLocalFiles((prev) => [...added, ...prev]);
    handleOpenFileInStage(added[0]);
    showNotice(`تم فتح ${added.length > 1 ? `${added.length} ملفات` : added[0].title} في صندوق الحصة.`, 'success');
  };

  const handleUploadSharedMaterial = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setIsUploadingMat(true);
    const reader = new FileReader();
    reader.onloadend = async () => {
      try {
        const headers = await getClientAuthHeaders({ 'Content-Type': 'application/json' });
        const res = await fetch(`/api/live/sessions/${session.id}/upload-material`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            fileName: file.name,
            mimeType: file.type,
            base64Data: reader.result as string,
            title: file.name,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.success && data.material) {
          const updatedMats = [...(session.materials || []), data.material];
          notifySessionUpdated({ ...session, materials: updatedMats });
          if (data.material.type === 'pdf' || data.material.type === 'image') {
            handleOpenFileInStage({
              id: data.material.id,
              title: data.material.title,
              type: data.material.type,
              url: data.material.url,
              fileSize: data.material.fileSize,
            });
          }
          showNotice('تم رفع الملف وحفظه في صندوق الحصة للطلاب.', 'success');
        } else {
          showNotice(data?.error || 'فشل رفع الملف.', 'error');
        }
      } catch {
        showNotice('حدث خطأ أثناء رفع الملف.', 'error');
      } finally {
        setIsUploadingMat(false);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleAddExternalMaterial = async (e: React.FormEvent) => {
    e.preventDefault();
    const url = externalUrlInput.trim();
    if (!url) return;
    const lower = url.toLowerCase();
    const type: 'pdf' | 'image' = /\.(png|jpg|jpeg|webp)(\?|$)/i.test(lower) ? 'image' : 'pdf';
    const newMat: LiveSessionMaterial = {
      id: `m_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      type,
      title: externalTitleInput.trim() || (type === 'pdf' ? 'ملف PDF' : 'صورة شرح'),
      url,
      uploadedAt: new Date().toISOString(),
    };
    const updatedMats = [...(session.materials || []), newMat];
    try {
      const headers = await getClientAuthHeaders({ 'Content-Type': 'application/json' });
      const res = await fetch('/api/live/sessions', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          id: session.id,
          courseId: session.courseId,
          title: session.title,
          materials: updatedMats,
        }),
      });
      if (res.ok) {
        notifySessionUpdated({ ...session, materials: updatedMats });
        handleOpenFileInStage({ id: newMat.id, title: newMat.title, type, url });
        setExternalUrlInput('');
        setExternalTitleInput('');
        setShowExternalAdd(false);
        showNotice('تمت إضافة الرابط لصندوق الحصة.', 'success');
      }
    } catch {
      showNotice('تعذر حفظ الرابط.', 'error');
    }
  };

  const handleDeleteFile = async (file: StudioFileItem) => {
    if (file.isLocal) {
      setLocalFiles((prev) => prev.filter((f) => f.id !== file.id));
      try {
        URL.revokeObjectURL(file.url);
        localBlobUrlsRef.current.delete(file.url);
      } catch {}
      if (activeFileId === file.id) {
        setActiveFileId(null);
        setTemplate('light');
      }
      return;
    }
    try {
      const headers = await getClientAuthHeaders();
      const res = await fetch(`/api/live/sessions/${session.id}/materials/${file.id}`, {
        method: 'DELETE',
        headers,
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        notifySessionUpdated({ ...session, materials: data.materials });
        if (activeFileId === file.id) {
          setActiveFileId(null);
          setTemplate('light');
        }
      }
    } catch {}
  };

  const handleSendStudentQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = qaInput.trim();
    if (!text) return;
    setIsSendingQa(true);
    try {
      const headers = await getClientAuthHeaders({ 'Content-Type': 'application/json' });
      const res = await fetch(`/api/live/sessions/${session.id}/qa`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ text }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success && data.question) {
        setLocalQuestions((prev) => [data.question, ...prev]);
        setQaInput('');
        sendSignal({ type: 'qa:ask', question: data.question }, { skipWs: wsConnected });
        showNotice('تم إرسال سؤالك الخاص للمعلمة.', 'success');
      } else {
        showNotice(data?.error || 'تعذر إرسال السؤال.', 'error');
      }
    } catch {
      showNotice('تعذر إرسال السؤال.', 'error');
    } finally {
      setIsSendingQa(false);
    }
  };

  const toggleFullscreen = async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else if (studentViewportRef.current?.requestFullscreen) {
        await studentViewportRef.current.requestFullscreen();
      }
    } catch {}
  };

  const toggleFocusLayout = () => {
    const anyOpen = filesPanelOpen || managePanelOpen;
    setFilesPanelOpen(!anyOpen);
    setManagePanelOpen(!anyOpen);
  };

  return (
    <div
      ref={studentViewportRef}
      dir="rtl"
      className="fixed inset-0 z-[99999] bg-[#0D0D0F] flex flex-col justify-between overflow-hidden text-[#FFFFFF] font-sans select-none"
    >
      {/* Hidden multi-file picker for instant local PDF/image opening */}
      {isTeacher && (
        <input
          ref={localFileInputRef}
          type="file"
          multiple
          accept=".pdf,.png,.jpg,.jpeg,.webp"
          className="hidden"
          onChange={handlePickLocalFiles}
        />
      )}

      {/* Top Studio Header */}
      <header className="h-14 bg-[#151515] border-b border-[#27272A] px-3 sm:px-4 flex items-center justify-between gap-2 z-30 shrink-0">
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          <span
            className={`px-2.5 py-1 rounded-lg font-black text-[11px] flex items-center gap-1.5 shrink-0 ${
              sessionStatus === 'ended'
                ? 'bg-[#27272A] text-[#A1A1AA]'
                : agoraStatus === 'live'
                ? 'bg-[#E31B23] text-[#FFFFFF]'
                : 'bg-[#D97706] text-[#FFFFFF]'
            }`}
          >
            <Radio className={`w-3.5 h-3.5 ${agoraStatus === 'live' && sessionStatus !== 'ended' ? 'animate-pulse' : ''}`} />
            <span>
              {sessionStatus === 'ended'
                ? 'انتهى البث'
                : !isTeacher && sessionStatus !== 'live'
                ? 'بانتظار البدء'
                : agoraStatus === 'live'
                ? 'بث مباشر'
                : 'جاري الاتصال'}
            </span>
          </span>

          <h1 className="text-xs sm:text-sm font-black text-[#FFFFFF] truncate max-w-[130px] sm:max-w-xs">
            {session.title}
          </h1>

          {isTeacher && screenSharing && (
            <span className="hidden xl:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#E31B23]/15 border border-[#E31B23]/40 text-[11px] font-bold text-[#FFFFFF]">
              <span className="w-2 h-2 rounded-full bg-[#E31B23] animate-pulse" />
              <span>{isExternalScreenMode ? 'يبث شاشة الجهاز' : isStageCropped ? 'السبورة تُبث تلقائياً' : 'يبث الشاشة الآن'}</span>
            </span>
          )}
        </div>

        {/* Teacher Primary Broadcast Controls (Auto Whiteboard + Optional External Screen Share + Mic ONLY — NO Camera) */}
        {isTeacher && (
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={toggleScreenShare}
              className={`px-3 py-1.5 rounded-lg text-xs font-black flex items-center gap-1.5 cursor-pointer transition-colors ${
                isExternalScreenMode
                  ? 'bg-[#E31B23] hover:bg-[#B5121B] text-[#FFFFFF]'
                  : 'bg-[#FFFFFF] hover:bg-[#F3F4F6] text-[#151515]'
              }`}
              title={isExternalScreenMode ? 'إيقاف شاشة الجهاز والعودة للسبورة' : 'مشاركة شاشة الجهاز / تطبيق خارجي (السبورة تُبث تلقائياً بالفعل)'}
            >
              {isExternalScreenMode ? <MonitorOff className="w-3.5 h-3.5" /> : <MonitorUp className="w-3.5 h-3.5" />}
              <span className="hidden sm:inline">{isExternalScreenMode ? 'العودة للسبورة' : 'مشاركة شاشة الجهاز'}</span>
            </button>

            <button
              type="button"
              onClick={toggleTeacherMic}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-black flex items-center gap-1.5 cursor-pointer transition-colors ${
                micEnabled
                  ? 'bg-[#16A34A] hover:bg-[#15803D] text-[#FFFFFF]'
                  : 'bg-[#27272A] hover:bg-[#3F3F46] text-[#FFFFFF] border border-[#3F3F46]'
              }`}
              title={micEnabled ? 'كتم الميكروفون' : 'فتح الميكروفون'}
            >
              {micEnabled ? <Mic className="w-3.5 h-3.5" /> : <MicOff className="w-3.5 h-3.5 text-[#E31B23]" />}
              <span className="hidden md:inline">{micEnabled ? 'المايك مفتوح' : 'المايك مكتوم'}</span>
            </button>

            <button
              type="button"
              onClick={toggleFocusLayout}
              className="hidden lg:flex p-1.5 rounded-lg bg-[#27272A] hover:bg-[#3F3F46] text-[#FFFFFF] cursor-pointer"
              title={filesPanelOpen || managePanelOpen ? 'توسيع السبورة وإخفاء القوائم' : 'إظهار القوائم الجانبية'}
            >
              {filesPanelOpen || managePanelOpen ? (
                <PanelLeftClose className="w-4 h-4" />
              ) : (
                <PanelLeftOpen className="w-4 h-4" />
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                const nextAcc: 1 | 2 = activeAgoraAccount === 1 ? 2 : 1;
                void joinAgoraLiveRoom(nextAcc, false, true);
                showNotice(`جاري التحويل إلى حساب البث رقم ${nextAcc}...`, 'info');
              }}
              className="hidden xl:flex px-2.5 py-1.5 rounded-lg bg-[#16161A] hover:bg-[#27272A] text-[#A1A1AA] hover:text-[#FFFFFF] border border-[#27272A] text-[11px] font-bold items-center gap-1 cursor-pointer"
              title="التبديل بين حسابات البث المباشر (1 و 2)"
            >
              <RefreshCw className="w-3 h-3 text-[#E31B23]" />
              <span>حساب #{activeAgoraAccount}</span>
            </button>
          </div>
        )}

        {/* Right/End Header Actions */}
        <div className="flex items-center gap-2 shrink-0">
          {isTeacher && (
            <div className="hidden sm:flex items-center gap-1.5 text-xs text-[#A1A1AA] bg-[#16161A] px-2.5 py-1.5 rounded-lg border border-[#27272A]">
              <Users className="w-3.5 h-3.5 text-[#E31B23]" />
              <span className="font-bold text-[#FFFFFF]">{participantsRoster.length}</span>
            </div>
          )}

          {isTeacher && sessionStatus !== 'live' && (
            <button
              type="button"
              onClick={() => handleUpdateSessionStatus('live')}
              className="px-3 py-1.5 rounded-lg bg-[#16A34A] hover:bg-[#15803D] text-[#FFFFFF] text-xs font-black flex items-center gap-1 cursor-pointer transition-colors"
            >
              <Radio className="w-3.5 h-3.5" />
              <span>فتح البث للطلاب</span>
            </button>
          )}

          {isTeacher && sessionStatus === 'live' && (
            <button
              type="button"
              disabled={isEndingSession}
              onClick={() => handleUpdateSessionStatus('ended')}
              className="px-3 py-1.5 rounded-lg bg-[#27272A] hover:bg-[#3F3F46] disabled:opacity-60 disabled:cursor-not-allowed text-[#FFFFFF] border border-[#D97706]/50 text-xs font-black flex items-center gap-1 cursor-pointer transition-colors"
            >
              <Power className="w-3.5 h-3.5 text-[#D97706]" />
              <span>{isEndingSession ? 'جاري الإنهاء...' : 'إنهاء البث'}</span>
            </button>
          )}

          {!isTeacher && (
            <button
              type="button"
              onClick={toggleFullscreen}
              className="p-1.5 rounded-lg bg-[#27272A] hover:bg-[#3F3F46] text-[#FFFFFF] cursor-pointer"
              title={isFullscreen ? 'تصغير الشاشة' : 'ملء الشاشة'}
            >
              {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              leaveAgoraLiveRoom();
              onBack();
            }}
            className="px-3 py-1.5 rounded-lg bg-[#E31B23] hover:bg-[#B5121B] text-[#FFFFFF] text-xs font-black flex items-center gap-1.5 cursor-pointer transition-colors"
          >
            <PhoneOff className="w-3.5 h-3.5" />
            <span>مغادرة</span>
          </button>
        </div>
      </header>

      {/* Non-blocking Notice / Permission Banner */}
      {(studioNotice || micWarning || agoraError) && (
        <div
          className={`border-b px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-xs z-30 shrink-0 ${
            studioNotice?.type === 'success'
              ? 'bg-[#16A34A]/15 border-[#16A34A]/40 text-[#FFFFFF]'
              : studioNotice?.type === 'error' || agoraError
              ? 'bg-[#E31B23]/15 border-[#E31B23]/40 text-[#FFFFFF]'
              : 'bg-[#16161A] border-[#27272A] text-[#FFFFFF]'
          }`}
        >
          <div className="flex items-center gap-2 font-bold">
            <ShieldAlert
              className={`w-4 h-4 shrink-0 ${
                studioNotice?.type === 'success'
                  ? 'text-[#16A34A]'
                  : agoraError || studioNotice?.type === 'error'
                  ? 'text-[#E31B23]'
                  : 'text-[#D97706]'
              }`}
            />
            <span>
              {studioNotice?.text ||
                agoraError ||
                (micWarning === 'no_device'
                  ? 'لم يتم العثور على ميكروفون متصل. يمكنك الاستمرار في مشاركة الشاشة.'
                  : isEmbeddedFrame
                  ? 'المتصفح داخل إطار المعاينة قد يمنع صلاحية الميكروفون. افتحي الغرفة في نافذة مستقلة لتفعيل الصوت.'
                  : 'تم رفض إذن الميكروفون من المتصفح. فعّلي الإذن من شريط العنوان ثم أعيدي المحاولة.')}
            </span>
          </div>
          <div className="flex items-center gap-2">
            {agoraError && sessionStatus !== 'ended' && (
              <button
                type="button"
                onClick={() => void joinAgoraLiveRoom(activeAgoraAccount, true, true)}
                className="px-2.5 py-1 rounded-lg bg-[#E31B23] hover:bg-[#B5121B] text-[#FFFFFF] font-black cursor-pointer"
              >
                إعادة الاتصال
              </button>
            )}
            {micWarning && isEmbeddedFrame && (
              <a
                href={window.location.href}
                target="_blank"
                rel="noreferrer"
                className="px-2.5 py-1 rounded-lg bg-[#27272A] hover:bg-[#3F3F46] text-[#FFFFFF] font-bold flex items-center gap-1"
              >
                <ExternalLink className="w-3 h-3" />
                <span>نافذة مستقلة</span>
              </a>
            )}
          </div>
        </div>
      )}

      {/* Main Workspace */}
      <div className="flex-1 flex overflow-hidden relative">
        {isTeacher ? (
          <>
            {/* Physical RIGHT Sidebar (order-1 in dir="rtl"): Speaking Requests, Roster & Q&A */}
            <aside
              className={`order-1 bg-[#151515] border-l border-[#27272A] transition-all duration-200 flex flex-col z-20 shrink-0 ${
                managePanelOpen ? 'w-72' : 'w-11'
              }`}
            >
              <div className="h-11 px-2 border-b border-[#27272A] flex items-center justify-between gap-1 shrink-0">
                {managePanelOpen && (
                  <span className="text-xs font-black text-[#FFFFFF] truncate">طلبات التحدث ✋</span>
                )}
                <button
                  type="button"
                  onClick={() => setManagePanelOpen((v) => !v)}
                  className={`relative p-1.5 rounded-lg bg-[#27272A] hover:bg-[#3F3F46] text-[#FFFFFF] cursor-pointer ${
                    managePanelOpen ? 'shrink-0' : 'mx-auto'
                  }`}
                  title={managePanelOpen ? 'طي القائمة' : 'فتح طلبات التحدث'}
                >
                  {managePanelOpen ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
                  {!managePanelOpen && pendingRequestCount > 0 && (
                    <span className="absolute -top-1 -left-1 w-4 h-4 rounded-full bg-[#E31B23] text-[#FFFFFF] text-[9px] font-black flex items-center justify-center">
                      {pendingRequestCount}
                    </span>
                  )}
                </button>
              </div>

              {managePanelOpen && (
                <div className="flex-1 flex flex-col overflow-hidden">
                  <div className="grid grid-cols-3 border-b border-[#27272A] bg-[#0D0D0F] text-center text-[11px] font-bold shrink-0">
                    <button
                      type="button"
                      onClick={() => setActiveManageTab('requests')}
                      className={`py-2.5 cursor-pointer transition-colors ${
                        activeManageTab === 'requests'
                          ? 'bg-[#151515] text-[#FFFFFF] border-b-2 border-[#E31B23]'
                          : 'text-[#A1A1AA] hover:text-[#FFFFFF]'
                      }`}
                    >
                      الطلبات ({pendingRequestCount})
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveManageTab('roster')}
                      className={`py-2.5 cursor-pointer transition-colors ${
                        activeManageTab === 'roster'
                          ? 'bg-[#151515] text-[#FFFFFF] border-b-2 border-[#E31B23]'
                          : 'text-[#A1A1AA] hover:text-[#FFFFFF]'
                      }`}
                    >
                      الحضور ({participantsRoster.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveManageTab('qa')}
                      className={`py-2.5 cursor-pointer transition-colors ${
                        activeManageTab === 'qa'
                          ? 'bg-[#151515] text-[#FFFFFF] border-b-2 border-[#E31B23]'
                          : 'text-[#A1A1AA] hover:text-[#FFFFFF]'
                      }`}
                    >
                      الأسئلة ({localQuestions.length})
                    </button>
                  </div>

                  <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
                    {activeManageTab === 'requests' && (
                      <>
                        {activeRequests.length === 0 ? (
                          <p className="text-xs text-[#A1A1AA] text-center py-8">
                            لا توجد طلبات تحدث حالياً.
                          </p>
                        ) : (
                          activeRequests.map((req) => {
                            const sid = String(req.studentId);
                            const isApproved = approvedSpeakerIds.includes(sid);
                            return (
                              <div
                                key={sid}
                                className="p-3 rounded-xl bg-[#16161A] border border-[#27272A] space-y-2.5"
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="font-black text-xs text-[#FFFFFF] truncate">
                                    {req.studentName}
                                  </span>
                                  <span
                                    className={`text-[10px] px-2 py-0.5 rounded font-bold shrink-0 ${
                                      isApproved
                                        ? 'bg-[#16A34A]/20 text-[#16A34A]'
                                        : 'bg-[#D97706]/20 text-[#D97706]'
                                    }`}
                                  >
                                    {isApproved ? 'يتحدث الآن' : 'طلب مايك'}
                                  </span>
                                </div>
                                <div className="flex items-center gap-1.5">
                                  {isApproved ? (
                                    <button
                                      type="button"
                                      onClick={() => handleSpeakerDecision(sid, 'revoke')}
                                      className="flex-1 py-1.5 rounded-lg bg-[#E31B23] hover:bg-[#B5121B] text-[#FFFFFF] font-black text-[11px] cursor-pointer transition-colors"
                                    >
                                      كتم وإعادة للمشاهدة
                                    </button>
                                  ) : (
                                    <>
                                      <button
                                        type="button"
                                        onClick={() => handleSpeakerDecision(sid, 'approve')}
                                        className="flex-1 py-1.5 rounded-lg bg-[#16A34A] hover:bg-[#15803D] text-[#FFFFFF] font-black text-[11px] cursor-pointer transition-colors"
                                      >
                                        السماح بالتحدث
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => handleSpeakerDecision(sid, 'reject')}
                                        className="py-1.5 px-3 rounded-lg bg-[#27272A] hover:bg-[#3F3F46] text-[#FFFFFF] font-bold text-[11px] cursor-pointer transition-colors"
                                      >
                                        رفض
                                      </button>
                                    </>
                                  )}
                                </div>
                              </div>
                            );
                          })
                        )}
                      </>
                    )}

                    {activeManageTab === 'roster' && (
                      <>
                        {participantsRoster.length === 0 ? (
                          <p className="text-xs text-[#A1A1AA] text-center py-8">
                            لا يوجد طلاب متصلون حالياً.
                          </p>
                        ) : (
                          participantsRoster.map((p) => {
                            const isSpeaker = approvedSpeakerIds.includes(String(p.userId));
                            return (
                              <div
                                key={p.userId}
                                className="p-2.5 rounded-xl bg-[#16161A] border border-[#27272A] flex items-center justify-between gap-2 text-xs"
                              >
                                <div className="min-w-0">
                                  <p className="font-bold text-[#FFFFFF] truncate">{p.userName}</p>
                                  <span
                                    className={`text-[10px] font-bold ${
                                      isSpeaker ? 'text-[#16A34A]' : 'text-[#A1A1AA]'
                                    }`}
                                  >
                                    {isSpeaker ? 'متحدث الآن' : 'مشاهد فقط'}
                                  </span>
                                </div>
                                {isSpeaker && (
                                  <button
                                    type="button"
                                    onClick={() => handleSpeakerDecision(String(p.userId), 'revoke')}
                                    className="px-2.5 py-1 rounded-lg bg-[#E31B23] hover:bg-[#B5121B] text-[#FFFFFF] text-[10px] font-black cursor-pointer"
                                  >
                                    كتم
                                  </button>
                                )}
                              </div>
                            );
                          })
                        )}
                      </>
                    )}

                    {activeManageTab === 'qa' && (
                      <>
                        {localQuestions.length === 0 ? (
                          <p className="text-xs text-[#A1A1AA] text-center py-8">
                            لا توجد أسئلة خاصة من الطلاب بعد.
                          </p>
                        ) : (
                          localQuestions.map((q) => (
                            <div
                              key={q.id}
                              className="p-3 rounded-xl bg-[#16161A] border border-[#27272A] space-y-1"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-black text-xs text-[#E31B23] truncate">
                                  {q.studentName}
                                </span>
                                <span className="text-[10px] text-[#A1A1AA] shrink-0">
                                  {new Date(q.createdAt).toLocaleTimeString('ar-EG', {
                                    hour: '2-digit',
                                    minute: '2-digit',
                                  })}
                                </span>
                              </div>
                              <p className="text-xs text-[#FFFFFF] leading-relaxed">{q.text}</p>
                            </div>
                          ))
                        )}
                      </>
                    )}
                  </div>
                </div>
              )}
            </aside>

            {/* Center Stage (order-2): Teacher Interactive Whiteboard & PDF/Image Viewer */}
            <main className="order-2 flex-1 flex flex-col overflow-hidden min-w-0">
              <LiveWhiteboardStage
                stageCaptureRef={stageCaptureRef}
                activeFile={activeFile}
                imageFiles={imageFiles}
                onSelectFile={handleOpenFileInStage}
                onOpenFilesPanel={() => setFilesPanelOpen(true)}
                onQuickOpenLocalFiles={() => localFileInputRef.current?.click()}
                template={template}
                onTemplateChange={setTemplate}
                pdfPage={pdfPage}
                onPdfPageChange={setPdfPage}
                screenSharing={screenSharing}
                onCaptureCanvasReady={handleCaptureCanvasReady}
              />
            </main>

            {/* Physical LEFT Sidebar (order-3 in dir="rtl"): صندوق الحصة 📂 */}
            <aside
              className={`order-3 bg-[#151515] border-r border-[#27272A] transition-all duration-200 flex flex-col z-20 shrink-0 ${
                filesPanelOpen ? 'w-72' : 'w-11'
              }`}
            >
              <div className="h-11 px-2 border-b border-[#27272A] flex items-center justify-between gap-1 shrink-0">
                {filesPanelOpen && (
                  <span className="text-xs font-black text-[#FFFFFF] truncate">صندوق الحصة 📂</span>
                )}
                <button
                  type="button"
                  onClick={() => setFilesPanelOpen((v) => !v)}
                  className={`p-1.5 rounded-lg bg-[#27272A] hover:bg-[#3F3F46] text-[#FFFFFF] cursor-pointer ${
                    filesPanelOpen ? 'shrink-0' : 'mx-auto'
                  }`}
                  title={filesPanelOpen ? 'طي صندوق الحصة' : 'فتح صندوق الحصة'}
                >
                  {filesPanelOpen ? <ChevronLeft className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                </button>
              </div>

              {filesPanelOpen && (
                <div className="p-3 flex-1 overflow-y-auto flex flex-col gap-3">
                  {/* Instant Local Open CTA */}
                  <button
                    type="button"
                    onClick={() => localFileInputRef.current?.click()}
                    className="w-full py-2.5 px-3 rounded-xl bg-[#E31B23] hover:bg-[#B5121B] text-[#FFFFFF] text-xs font-black flex items-center justify-center gap-2 cursor-pointer transition-colors"
                  >
                    <FolderOpen className="w-4 h-4" />
                    <span>فتح PDF أو صور فوراً</span>
                  </button>

                  <div className="flex items-center justify-between text-[11px] font-bold text-[#A1A1AA]">
                    <span>الملفات والشرائح ({allStudioFiles.length})</span>
                    <button
                      type="button"
                      onClick={() => setShowExternalAdd((v) => !v)}
                      className="text-[#E31B23] hover:text-[#FFFFFF] flex items-center gap-1 cursor-pointer transition-colors"
                    >
                      <Link2 className="w-3 h-3" />
                      <span>رابط</span>
                    </button>
                  </div>

                  {showExternalAdd && (
                    <form
                      onSubmit={handleAddExternalMaterial}
                      className="p-2.5 rounded-xl bg-[#0D0D0F] border border-[#27272A] space-y-2"
                    >
                      <input
                        type="text"
                        value={externalTitleInput}
                        onChange={(e) => setExternalTitleInput(e.target.value)}
                        placeholder="اسم الملف"
                        className="w-full p-2 rounded-lg bg-[#16161A] border border-[#27272A] text-xs text-[#FFFFFF] outline-none focus:border-[#E31B23]"
                      />
                      <input
                        type="url"
                        required
                        value={externalUrlInput}
                        onChange={(e) => setExternalUrlInput(e.target.value)}
                        placeholder="https://... (PDF أو صورة)"
                        className="w-full p-2 rounded-lg bg-[#16161A] border border-[#27272A] text-xs text-[#FFFFFF] font-mono outline-none focus:border-[#E31B23]"
                      />
                      <button
                        type="submit"
                        className="w-full py-1.5 rounded-lg bg-[#E31B23] hover:bg-[#B5121B] text-[#FFFFFF] text-xs font-black cursor-pointer"
                      >
                        إضافة للصندوق
                      </button>
                    </form>
                  )}

                  {/* Files List */}
                  <div className="space-y-2 flex-1">
                    {allStudioFiles.length === 0 ? (
                      <div className="text-[11px] text-[#A1A1AA] text-center py-6 px-3 border border-dashed border-[#27272A] rounded-xl leading-relaxed">
                        لا توجد ملفات بعد. افتحي PDF أو صور شرائح من جهازك للعرض والشرح فوقها مباشرة.
                      </div>
                    ) : (
                      allStudioFiles.map((file) => {
                        const isSelected = template === 'file' && activeFileId === file.id;
                        return (
                          <div
                            key={file.id}
                            onClick={() => handleOpenFileInStage(file)}
                            className={`p-2.5 rounded-xl border transition-colors cursor-pointer flex items-center justify-between gap-2 ${
                              isSelected
                                ? 'bg-[#E31B23]/15 border-[#E31B23] text-[#FFFFFF]'
                                : 'bg-[#16161A] hover:bg-[#27272A] border-[#27272A] text-[#FFFFFF]'
                            }`}
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              {file.type === 'pdf' ? (
                                <FileText className="w-4 h-4 text-[#E31B23] shrink-0" />
                              ) : (
                                <FileImage className="w-4 h-4 text-[#FFFFFF] shrink-0" />
                              )}
                              <div className="min-w-0">
                                <p className="text-xs font-bold truncate">{file.title}</p>
                                <span className="text-[10px] text-[#A1A1AA]">
                                  {file.type === 'pdf' ? 'PDF' : 'صورة'}
                                  {file.isLocal ? ' • فوري' : ' • محفوظ للطلاب'}
                                </span>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={(ev) => {
                                ev.stopPropagation();
                                handleDeleteFile(file);
                              }}
                              className="p-1 rounded-lg hover:bg-[#E31B23]/20 text-[#A1A1AA] hover:text-[#E31B23] cursor-pointer shrink-0"
                              title="حذف الملف"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        );
                      })
                    )}
                  </div>

                  {/* Secondary: Save file to session so students can download later */}
                  <div className="pt-3 border-t border-[#27272A]">
                    <label className="w-full py-2 px-3 rounded-xl bg-[#16161A] hover:bg-[#27272A] text-[#FFFFFF] text-[11px] font-bold flex items-center justify-center gap-2 cursor-pointer border border-dashed border-[#27272A] transition-colors">
                      <Upload className="w-3.5 h-3.5 text-[#E31B23]" />
                      <span>{isUploadingMat ? 'جاري الرفع...' : 'رفع ملف لحقيبة الطلاب'}</span>
                      <input
                        type="file"
                        accept=".pdf,.png,.jpg,.jpeg,.webp"
                        className="hidden"
                        disabled={isUploadingMat}
                        onChange={handleUploadSharedMaterial}
                      />
                    </label>
                  </div>
                </div>
              )}
            </aside>
          </>
        ) : (
          /* Student Full-Screen Viewer (Audience — Ultra-Low Latency, zero camera/mic on entry) */
          <main className="flex-1 relative bg-[#0D0D0F] flex items-center justify-center overflow-hidden">
            {/* Keep Agora video mount div completely empty of React children */}
            <div
              ref={screenShareStageRef}
              className="absolute inset-0 w-full h-full bg-[#0D0D0F] [&_video]:!object-contain [&_video]:!w-full [&_video]:!h-full"
            />

            {/* Waiting / Ended Overlays */}
            {sessionStatus === 'ended' ? (
              <div className="relative z-20 max-w-md mx-auto p-6 text-center space-y-4">
                <CheckCircle2 className="w-14 h-14 text-[#16A34A] mx-auto" />
                <h2 className="text-xl font-black text-[#FFFFFF]">انتهت الحصة المباشرة</h2>
                <p className="text-xs sm:text-sm text-[#A1A1AA] leading-relaxed">
                  أنهت المعلمة حصة &ldquo;{session.title}&rdquo;، وتم إخراجك من قناة البث تلقائياً. شكراً لحضورك.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    leaveAgoraLiveRoom();
                    onBack();
                  }}
                  className="px-6 py-2.5 rounded-xl bg-[#E31B23] hover:bg-[#B5121B] text-[#FFFFFF] text-xs font-black cursor-pointer"
                >
                  العودة إلى المنصة
                </button>
              </div>
            ) : sessionStatus !== 'live' ? (
              <div className="relative z-20 max-w-md mx-auto p-6 text-center space-y-4">
                <div className="w-16 h-16 mx-auto rounded-2xl bg-[#16161A] border border-[#27272A] flex items-center justify-center text-[#E31B23]">
                  <Radio className="w-8 h-8 animate-pulse" />
                </div>
                <h2 className="text-lg sm:text-xl font-black text-[#FFFFFF]">
                  في انتظار بدء المعلمة للبث المباشر
                </h2>
                <p className="text-xs sm:text-sm text-[#A1A1AA] leading-relaxed">
                  ستظهر شاشة الشرح والصوت تلقائياً فور فتح المعلمة للبث، دون الحاجة لإعادة تحميل الصفحة.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    leaveAgoraLiveRoom();
                    onBack();
                  }}
                  className="px-5 py-2.5 rounded-xl bg-[#27272A] hover:bg-[#3F3F46] text-[#FFFFFF] text-xs font-black cursor-pointer"
                >
                  العودة لصفحة الكورس
                </button>
              </div>
            ) : !hasRemoteScreenVideo ? (
              <div className="relative z-20 max-w-md mx-auto p-6 text-center space-y-3">
                <div className="w-14 h-14 mx-auto rounded-2xl bg-[#16161A] border border-[#27272A] flex items-center justify-center text-[#E31B23]">
                  {agoraStatus === 'error' ? <ShieldAlert className="w-7 h-7" /> : <MonitorUp className="w-7 h-7 animate-pulse" />}
                </div>
                <h3 className="text-base sm:text-lg font-black text-[#FFFFFF]">
                  {agoraStatus === 'error'
                    ? 'تعذر الاتصال بخادم البث المباشر'
                    : agoraStatus === 'connecting'
                    ? 'جاري الاتصال بالبث المباشر...'
                    : 'جاري تحميل شاشة الشرح من المعلمة...'}
                </h3>
                <p className="text-xs text-[#A1A1AA] leading-relaxed">
                  {agoraStatus === 'error'
                    ? (agoraError || 'يرجى التأكد من اتصالك بالإنترنت ثم الضغط على إعادة الاتصال.')
                    : agoraStatus === 'live'
                    ? 'أنت متصل الآن بالبث المباشر. ستظهر السبورة والملف تلقائياً فور جاهزية بث المعلمة.'
                    : 'لحظات وسيبدأ العرض مباشرة مع الصوت.'}
                </p>
                {agoraStatus === 'error' && (
                  <button
                    type="button"
                    onClick={() => void joinAgoraLiveRoom(activeAgoraAccount, true, true)}
                    className="px-5 py-2.5 rounded-xl bg-[#E31B23] hover:bg-[#B5121B] text-[#FFFFFF] text-xs font-black cursor-pointer inline-flex items-center gap-1.5"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>إعادة الاتصال</span>
                  </button>
                )}
              </div>
            ) : null}

            {/* Audio autoplay unlock button (if mobile browser paused remote audio) */}
            {audioAutoplayBlocked && sessionStatus === 'live' && (
              <button
                type="button"
                onClick={handleResumeAutoplayAudio}
                className="absolute top-4 left-1/2 -translate-x-1/2 z-40 px-4 py-2 rounded-xl bg-[#E31B23] hover:bg-[#B5121B] text-[#FFFFFF] text-xs font-black flex items-center gap-2 shadow-xl cursor-pointer"
              >
                <Volume2 className="w-4 h-4" />
                <span>اضغط لتفعيل صوت الحصة</span>
              </button>
            )}

            {/* Student Private Q&A Drawer */}
            {qaDrawerOpen && (
              <div className="absolute bottom-20 left-1/2 -translate-x-1/2 z-40 w-[92%] max-w-md bg-[#16161A] border border-[#27272A] rounded-2xl shadow-2xl p-4 space-y-3">
                <div className="flex items-center justify-between border-b border-[#27272A] pb-2">
                  <span className="text-xs font-black text-[#FFFFFF] flex items-center gap-1.5">
                    <MessageSquare className="w-4 h-4 text-[#E31B23]" />
                    <span>سؤال خاص للمعلمة</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setQaDrawerOpen(false)}
                    className="p-1 rounded-lg hover:bg-[#27272A] text-[#A1A1AA] cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {localQuestions.length > 0 && (
                  <div className="max-h-36 overflow-y-auto space-y-2">
                    {localQuestions.map((q) => (
                      <div key={q.id} className="p-2.5 rounded-xl bg-[#0D0D0F] border border-[#27272A] text-xs text-[#FFFFFF]">
                        {q.text}
                      </div>
                    ))}
                  </div>
                )}

                <form onSubmit={handleSendStudentQuestion} className="flex items-center gap-2">
                  <input
                    type="text"
                    value={qaInput}
                    onChange={(e) => setQaInput(e.target.value)}
                    placeholder="اكتب سؤالك للمعلمة هنا..."
                    className="flex-1 p-2.5 rounded-xl bg-[#0D0D0F] border border-[#27272A] text-xs text-[#FFFFFF] focus:border-[#E31B23] outline-none"
                  />
                  <button
                    type="submit"
                    disabled={isSendingQa || !qaInput.trim()}
                    className="px-4 py-2.5 rounded-xl bg-[#E31B23] hover:bg-[#B5121B] disabled:opacity-50 text-[#FFFFFF] text-xs font-black flex items-center gap-1 cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>إرسال</span>
                  </button>
                </form>
              </div>
            )}

            {/* Student Downloadable Session Materials Drawer */}
            {studentMaterialsOpen && (
              <div className="absolute bottom-20 left-1/2 -translate-x-1/2 z-40 w-[92%] max-w-md bg-[#16161A] border border-[#27272A] rounded-2xl shadow-2xl p-4 space-y-3">
                <div className="flex items-center justify-between border-b border-[#27272A] pb-2">
                  <span className="text-xs font-black text-[#FFFFFF] flex items-center gap-1.5">
                    <FolderOpen className="w-4 h-4 text-[#E31B23]" />
                    <span>ملفات الحصة ({(session.materials || []).length})</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setStudentMaterialsOpen(false)}
                    className="p-1 rounded-lg hover:bg-[#27272A] text-[#A1A1AA] cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                {(session.materials || []).length === 0 ? (
                  <p className="text-xs text-[#A1A1AA] text-center py-4">
                    لا توجد ملفات مرفقة حالياً.
                  </p>
                ) : (
                  <div className="max-h-56 overflow-y-auto space-y-2">
                    {(session.materials || []).map((mat) => (
                      <div
                        key={mat.id}
                        className="p-2.5 rounded-xl bg-[#0D0D0F] border border-[#27272A] flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-[#FFFFFF] truncate">{mat.title}</p>
                          <span className="text-[10px] text-[#A1A1AA]">
                            {mat.type === 'pdf' ? 'PDF' : mat.type === 'image' ? 'صورة' : 'ملف'}
                            {mat.fileSize ? ` • ${mat.fileSize}` : ''}
                          </span>
                        </div>
                        <a
                          href={mat.url}
                          target="_blank"
                          rel="noreferrer"
                          className="px-2.5 py-1.5 rounded-lg bg-[#E31B23] hover:bg-[#B5121B] text-[#FFFFFF] text-[11px] font-black shrink-0"
                        >
                          فتح
                        </a>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Student Bottom Control Bar (Audio-only hand raise — NO camera controls) */}
            {sessionStatus !== 'ended' && (
              <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-30 bg-[#16161A]/95 backdrop-blur-md border border-[#27272A] px-3 sm:px-4 py-2 rounded-2xl shadow-2xl flex items-center gap-2 flex-wrap justify-center max-w-[96vw]">
                {raiseHandStatus === 'approved' ? (
                  <>
                    <button
                      type="button"
                      onClick={toggleStudentMic}
                      className={`px-3.5 py-2 rounded-xl text-xs font-black flex items-center gap-1.5 cursor-pointer transition-colors ${
                        micEnabled
                          ? 'bg-[#16A34A] hover:bg-[#15803D] text-[#FFFFFF]'
                          : needsMicClick
                          ? 'bg-[#16A34A] hover:bg-[#15803D] text-[#FFFFFF] animate-pulse'
                          : 'bg-[#27272A] hover:bg-[#3F3F46] text-[#FFFFFF]'
                      }`}
                    >
                      {micEnabled ? <Mic className="w-4 h-4" /> : <MicOff className="w-4 h-4 text-[#E31B23]" />}
                      <span>
                        {micEnabled ? 'المايك مفتوح' : needsMicClick ? 'فتح الميكروفون' : 'المايك مكتوم'}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={finishStudentSpeaking}
                      className="px-3.5 py-2 rounded-xl bg-[#E31B23] hover:bg-[#B5121B] text-[#FFFFFF] text-xs font-black cursor-pointer transition-colors"
                    >
                      إنهاء التحدث
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    disabled={sessionStatus !== 'live'}
                    onClick={handleToggleRaiseHand}
                    className={`px-4 py-2 rounded-xl font-black text-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed transition-colors ${
                      raiseHandStatus === 'pending'
                        ? 'bg-[#D97706] hover:bg-[#B45309] text-[#FFFFFF] animate-pulse'
                        : 'bg-[#E31B23] hover:bg-[#B5121B] text-[#FFFFFF]'
                    }`}
                  >
                    <Hand className="w-4 h-4" />
                    <span>
                      {raiseHandStatus === 'pending'
                        ? 'بانتظار موافقة المعلمة...'
                        : 'طلب فتح الميكروفون ✋'}
                    </span>
                  </button>
                )}

                {(session.materials || []).length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setStudentMaterialsOpen((v) => !v);
                      setQaDrawerOpen(false);
                    }}
                    className="px-3 py-2 rounded-xl bg-[#27272A] hover:bg-[#3F3F46] text-[#FFFFFF] text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors"
                  >
                    <FolderOpen className="w-4 h-4 text-[#E31B23]" />
                    <span>الملفات ({(session.materials || []).length})</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setQaDrawerOpen((v) => !v);
                    setStudentMaterialsOpen(false);
                  }}
                  className="px-3 py-2 rounded-xl bg-[#27272A] hover:bg-[#3F3F46] text-[#FFFFFF] text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors"
                >
                  <MessageSquare className="w-4 h-4 text-[#E31B23]" />
                  <span>سؤال للمعلمة</span>
                </button>
              </div>
            )}
          </main>
        )}
      </div>

      {/* Dynamic Moving Anti-Tamper Watermark for Students */}
      {!isTeacher && (
        <div className="absolute inset-0 pointer-events-none select-none z-[99999] overflow-hidden opacity-15">
          <div
            className={`absolute transition-all duration-1000 ease-in-out transform -rotate-12 text-sm sm:text-xl font-black text-[#FFFFFF] whitespace-nowrap tracking-widest ${
              watermarkSlot === 0
                ? 'top-[18%] right-[10%]'
                : watermarkSlot === 1
                ? 'top-[24%] left-[10%]'
                : watermarkSlot === 2
                ? 'top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2'
                : watermarkSlot === 3
                ? 'bottom-[24%] right-[12%]'
                : 'bottom-[22%] left-[12%]'
            }`}
          >
            {currentUser.name} • {currentUser.phone || currentUser.email || currentUser.id} • منصة المتفلسفة
          </div>
        </div>
      )}
    </div>
  );
};
