import React, { useEffect, useRef, useState, useCallback, useMemo } from 'react';
import {
  Mic,
  MicOff,
  Video as VideoIcon,
  VideoOff,
  MonitorUp,
  PhoneOff,
  Radio,
  Users,
  Hand,
  MessageSquare,
  FileText,
  ChevronRight,
  ChevronLeft,
  Maximize2,
  Minimize2,
  Send,
  X,
  Trash2,
  Upload,
  RotateCcw,
  ShieldAlert,
  ExternalLink,
  FolderOpen,
  Lock,
  RefreshCw,
  ZoomIn,
  ZoomOut,
  Square,
  Circle,
  ArrowUpRight,
  PenTool,
  Highlighter,
  Eraser,
  Crosshair,
  CheckCircle2,
  Link2,
  Power,
  Sun,
  Moon,
} from 'lucide-react';
import AgoraRTC from 'agora-rtc-sdk-ng';
import * as pdfjsLib from 'pdfjs-dist';
import type {
  User,
  LiveClassSession,
  LiveSessionMaterial,
  LivePrivateQuestion,
  LiveRaiseHandRequest,
} from '../types';
import { getClientAuthHeaders, getClientAuthToken } from '../utils/authToken';
import { getSupabaseClient, isSupabaseConfigured } from '../lib/supabase';

try {
  pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
    'pdfjs-dist/build/pdf.worker.min.mjs',
    import.meta.url
  ).toString();
} catch {}

export interface LiveStudioRoomProps {
  session: LiveClassSession;
  currentUser: User;
  onBack: () => void;
  onUpdateSession?: (updated: LiveClassSession) => void;
  onSessionUpdated?: (updated: LiveClassSession) => void;
}

type DrawTool = 'stroke' | 'highlighter' | 'eraser' | 'rect' | 'circle' | 'arrow' | 'laser';

interface StrokeElement {
  id: string;
  pageKey: string;
  kind: 'stroke' | 'highlighter' | 'rect' | 'circle' | 'arrow';
  color: string;
  strokeWidth: number;
  points: number[];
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

  // WebSocket & Supabase Realtime fallback for real-time synchronization
  const wsRef = useRef<WebSocket | null>(null);
  const sbChannelRef = useRef<any>(null);
  const [wsConnected, setWsConnected] = useState<boolean>(false);
  const [sbConnected, setSbConnected] = useState<boolean>(false);

  // Agora client refs & states
  const agoraClientRef = useRef<any>(null);
  const localAudioTrackRef = useRef<any>(null);
  const localVideoTrackRef = useRef<any>(null);
  const localScreenTrackRef = useRef<any>(null);
  const teacherCamStageRef = useRef<HTMLDivElement>(null);
  const screenShareStageRef = useRef<HTMLDivElement>(null);
  const studentSelfCamRef = useRef<HTMLDivElement>(null);
  const remoteSpeakerStageRef = useRef<HTMLDivElement>(null);
  const remoteTeacherVideoTrackRef = useRef<any>(null);
  const remoteSpeakerUidsRef = useRef<Set<string>>(new Set());

  const [agoraStatus, setAgoraStatus] = useState<'idle' | 'connecting' | 'live' | 'error'>('idle');
  const [agoraError, setAgoraError] = useState<string | null>(null);
  const [agoraPermissionWarning, setAgoraPermissionWarning] = useState<'denied' | 'no_device' | null>(null);
  const [activeAgoraAccount, setActiveAgoraAccount] = useState<1 | 2>(1);
  const [micEnabled, setMicEnabled] = useState<boolean>(false);
  const [camEnabled, setCamEnabled] = useState<boolean>(false);
  const [screenSharing, setScreenSharing] = useState<boolean>(false);
  const [remoteScreenSharing, setRemoteScreenSharing] = useState<boolean>(
    Boolean((session.syncState as any)?.screenSharing)
  );
  const [hasRemoteTeacherVideo, setHasRemoteTeacherVideo] = useState<boolean>(false);
  const [remoteSpeakerActive, setRemoteSpeakerActive] = useState<boolean>(false);
  const [videoAutoplayBlocked, setVideoAutoplayBlocked] = useState<boolean>(false);

  // Session live status
  const [sessionStatus, setSessionStatus] = useState<'scheduled' | 'live' | 'ended'>(
    session.status || 'scheduled'
  );
  const [studioNotice, setStudioNotice] = useState<{ text: string; type: 'success' | 'error' | 'info' } | null>(
    null
  );

  const showNotice = useCallback((text: string, type: 'success' | 'error' | 'info' = 'info') => {
    setStudioNotice({ text, type });
    setTimeout(() => setStudioNotice(null), 4000);
  }, []);

  // Interactive Live Stage State
  const [activeMode, setActiveMode] = useState<'whiteboard' | 'pdf' | 'image' | 'video'>(
    session.syncState?.activeMode || 'whiteboard'
  );
  const [activeMaterialId, setActiveMaterialId] = useState<string | null>(
    session.syncState?.activeMaterialId || null
  );
  const [pdfPage, setPdfPage] = useState<number>(session.syncState?.pdfPage || 1);
  const [pdfTotalPages, setPdfTotalPages] = useState<number>(session.syncState?.pdfTotalPages || 1);
  const [zoomLevel, setZoomLevel] = useState<number>(session.syncState?.zoom || 1);
  const [teacherCamSize, setTeacherCamSize] = useState<'corner' | 'fullscreen' | 'hidden'>(
    session.syncState?.teacherCamSize || 'corner'
  );
  const [boardTheme, setBoardTheme] = useState<'light' | 'dark'>(
    session.syncState?.boardTheme === 'dark' ? 'dark' : 'light'
  );

  // Scroll & Video sync refs
  const stageScrollRef = useRef<HTMLDivElement>(null);
  const lastScrollSentAtRef = useRef<number>(0);
  const lastLaserSentAtRef = useRef<number>(0);
  const syncPersistTimerRef = useRef<any>(null);
  const pendingVideoSyncRef = useRef<{ currentTime: number; playing: boolean; updatedAt?: number } | null>(
    session.syncState?.activeMode === 'video'
      ? {
          currentTime: Number(session.syncState.videoCurrentTime || 0),
          playing: Boolean(session.syncState.videoPlaying),
          updatedAt: session.syncState.videoUpdatedAt,
        }
      : null
  );

  // PDF.js renderer state
  const pdfCanvasRef = useRef<HTMLCanvasElement>(null);
  const pdfDocRef = useRef<any>(null);
  const [pdfLoading, setPdfLoading] = useState<boolean>(false);
  const [pdfFallbackIframe, setPdfFallbackIframe] = useState<boolean>(false);

  // Whiteboard & Overlay drawing tools
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageContainerRef = useRef<HTMLDivElement>(null);
  const [tool, setTool] = useState<DrawTool>('stroke');
  const [color, setColor] = useState<string>(
    session.syncState?.boardTheme === 'dark' ? '#FFFFFF' : '#0F172A'
  );
  const [strokeWidth, setStrokeWidth] = useState<number>(3);
  const isDrawingRef = useRef<boolean>(false);
  const activeStrokeIdRef = useRef<string | null>(null);
  const lastStrokeSentAtRef = useRef<number>(0);
  const lastSentPointsLenRef = useRef<number>(0);
  const strokesRef = useRef<StrokeElement[]>([]);
  const [laserPos, setLaserPos] = useState<{ x: number; y: number } | null>(null);
  const laserTimeoutRef = useRef<any>(null);

  // Panels & Sidebars state
  const [leftSidebarOpen, setLeftSidebarOpen] = useState<boolean>(true);
  const [rightSidebarOpen, setRightSidebarOpen] = useState<boolean>(true);
  const [activeRightTab, setActiveRightTab] = useState<'requests' | 'roster' | 'qa'>('requests');
  const [isUploadingMat, setIsUploadingMat] = useState<boolean>(false);
  const [externalUrlInput, setExternalUrlInput] = useState<string>('');
  const [externalTitleInput, setExternalTitleInput] = useState<string>('');
  const [showExternalAdd, setShowExternalAdd] = useState<boolean>(false);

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
  const [studentRequestType, setStudentRequestType] = useState<'audio' | 'av'>('audio');
  const [approvedSpeakerIds, setApprovedSpeakerIds] = useState<string[]>(
    Array.isArray(session.approvedSpeakerIds) ? session.approvedSpeakerIds : []
  );
  const [qaDrawerOpen, setQaDrawerOpen] = useState<boolean>(false);
  const [studentMaterialsOpen, setStudentMaterialsOpen] = useState<boolean>(false);
  const [qaInput, setQaInput] = useState<string>('');
  const [isSendingQa, setIsSendingQa] = useState<boolean>(false);
  const [localQuestions, setLocalQuestions] = useState<LivePrivateQuestion[]>(
    session.privateQuestions || []
  );
  const [localRequests, setLocalRequests] = useState<LiveRaiseHandRequest[]>(
    session.raiseHandRequests || []
  );
  const [participantsRoster, setParticipantsRoster] = useState<any[]>([]);

  // Dynamic moving anti-tamper watermark position
  const [watermarkSlot, setWatermarkSlot] = useState<number>(0);
  useEffect(() => {
    if (isTeacher) return;
    const t = setInterval(() => setWatermarkSlot((prev) => (prev + 1) % 5), 6000);
    return () => clearInterval(t);
  }, [isTeacher]);

  // Video sync player state
  const videoPlayerRef = useRef<HTMLVideoElement>(null);

  const isEmbeddedFrame = typeof window !== 'undefined' && window.self !== window.top;
  const currentPageKey = `${activeMode}_${activeMaterialId || 'main'}_${activeMode === 'pdf' ? pdfPage : 1}`;
  const currentPageKeyRef = useRef(currentPageKey);
  currentPageKeyRef.current = currentPageKey;

  const activeMaterial = useMemo(
    () => (session.materials || []).find((m) => m.id === activeMaterialId) || null,
    [session.materials, activeMaterialId]
  );

  // --- Draw Engine ---
  const drawSingleElement = (
    ctx: CanvasRenderingContext2D,
    el: StrokeElement,
    width: number,
    height: number
  ) => {
    if (!el.points || el.points.length < 4) return;
    ctx.save();
    ctx.strokeStyle = el.color || '#E31B23';
    ctx.lineWidth = el.strokeWidth || 3;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (el.kind === 'highlighter') {
      ctx.globalAlpha = 0.35;
      ctx.lineWidth = (el.strokeWidth || 3) * 3.5;
    }

    if (el.kind === 'rect') {
      const x1 = el.points[0] * width;
      const y1 = el.points[1] * height;
      const x2 = el.points[el.points.length - 2] * width;
      const y2 = el.points[el.points.length - 1] * height;
      ctx.strokeRect(x1, y1, x2 - x1, y2 - y1);
    } else if (el.kind === 'circle') {
      const x1 = el.points[0] * width;
      const y1 = el.points[1] * height;
      const x2 = el.points[el.points.length - 2] * width;
      const y2 = el.points[el.points.length - 1] * height;
      const rx = Math.abs(x2 - x1) / 2;
      const ry = Math.abs(y2 - y1) / 2;
      const cx = (x1 + x2) / 2;
      const cy = (y1 + y2) / 2;
      ctx.beginPath();
      ctx.ellipse(cx, cy, Math.max(1, rx), Math.max(1, ry), 0, 0, Math.PI * 2);
      ctx.stroke();
    } else if (el.kind === 'arrow') {
      const x1 = el.points[0] * width;
      const y1 = el.points[1] * height;
      const x2 = el.points[el.points.length - 2] * width;
      const y2 = el.points[el.points.length - 1] * height;
      const angle = Math.atan2(y2 - y1, x2 - x1);
      const headLen = 14;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.lineTo(x2 - headLen * Math.cos(angle - Math.PI / 6), y2 - headLen * Math.sin(angle - Math.PI / 6));
      ctx.moveTo(x2, y2);
      ctx.lineTo(x2 - headLen * Math.cos(angle + Math.PI / 6), y2 - headLen * Math.sin(angle + Math.PI / 6));
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.moveTo(el.points[0] * width, el.points[1] * height);
      for (let i = 2; i < el.points.length; i += 2) {
        ctx.lineTo(el.points[i] * width, el.points[i + 1] * height);
      }
      ctx.stroke();
    }
    ctx.restore();
  };

  const redrawCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    const key = currentPageKeyRef.current;
    for (const el of strokesRef.current) {
      if (el.pageKey && el.pageKey !== key) continue;
      drawSingleElement(ctx, el, canvas.width, canvas.height);
    }
  }, []);

  const syncCanvasDimensions = useCallback(() => {
    const canvas = canvasRef.current;
    const container = stageContainerRef.current;
    if (!canvas || !container) return;
    const w = Math.max(300, container.clientWidth);
    const h = Math.max(300, container.clientHeight);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
      redrawCanvas();
    }
  }, [redrawCanvas]);

  useEffect(() => {
    syncCanvasDimensions();
    redrawCanvas();
    const onResize = () => syncCanvasDimensions();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [activeMode, activeMaterialId, pdfPage, zoomLevel, leftSidebarOpen, rightSidebarOpen, syncCanvasDimensions, redrawCanvas]);

  // --- PDF.js Rendering Engine ---
  useEffect(() => {
    if (activeMode !== 'pdf' || !activeMaterial?.url) {
      pdfDocRef.current = null;
      setPdfFallbackIframe(false);
      return;
    }

    let cancelled = false;
    setPdfLoading(true);
    setPdfFallbackIframe(false);

    (async () => {
      try {
        const loadingTask = pdfjsLib.getDocument({ url: activeMaterial.url });
        const doc = await loadingTask.promise;
        if (cancelled) return;
        pdfDocRef.current = doc;
        setPdfTotalPages(doc.numPages || 1);

        const targetPage = Math.max(1, Math.min(doc.numPages || 1, pdfPage));
        const page = await doc.getPage(targetPage);
        if (cancelled) return;

        const pdfCanvas = pdfCanvasRef.current;
        if (!pdfCanvas) return;

        const containerW = Math.max(360, (stageContainerRef.current?.clientWidth || 900) - 48);
        const unscaledViewport = page.getViewport({ scale: 1 });
        const baseScale = Math.min(2.2, containerW / unscaledViewport.width);
        const viewport = page.getViewport({ scale: baseScale * zoomLevel });

        pdfCanvas.width = viewport.width;
        pdfCanvas.height = viewport.height;
        const ctx = pdfCanvas.getContext('2d');
        if (ctx) {
          await page.render({ canvasContext: ctx, viewport, canvas: pdfCanvas }).promise;
        }
        setPdfLoading(false);
      } catch {
        if (!cancelled) {
          setPdfLoading(false);
          setPdfFallbackIframe(true);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [activeMode, activeMaterial?.url, pdfPage, zoomLevel]);

  // --- 1. Dual Real-time Sync Setup (WebSocket + Supabase Broadcast + Polling Fallback) ---
  const persistSyncStateDebounced = useCallback(
    (syncState: any) => {
      if (!isTeacher || !syncState) return;
      if (syncPersistTimerRef.current) clearTimeout(syncPersistTimerRef.current);
      syncPersistTimerRef.current = setTimeout(async () => {
        try {
          const headers = await getClientAuthHeaders({ 'Content-Type': 'application/json' });
          await fetch(`/api/live/sessions/${session.id}/sync`, {
            method: 'POST',
            headers,
            body: JSON.stringify({ syncState }),
          }).catch(() => {});
        } catch {}
      }, 650);
    },
    [isTeacher, session.id]
  );

  const sendWsMessage = useCallback(
    (payload: any) => {
      const wsOpen = Boolean(wsRef.current && wsRef.current.readyState === WebSocket.OPEN);
      if (wsOpen) {
        try {
          wsRef.current!.send(JSON.stringify(payload));
        } catch {}
      }
      if (sbChannelRef.current) {
        try {
          sbChannelRef.current.send({
            type: 'broadcast',
            event: 'live_event',
            payload: {
              ...payload,
              _senderId: currentUser.id,
              ...(payload.type === 'hand:raise' || payload.type === 'hand:cancel'
                ? {
                    studentId: currentUser.id,
                    studentName: currentUser.name,
                    studentPhone: currentUser.phone,
                  }
                : {}),
            },
          });
        } catch {}
      }
      if (
        isTeacher &&
        ['stage:material', 'pdf:view', 'video:sync', 'teacher:cam', 'teacher:screen', 'board:theme'].includes(payload.type) &&
        payload.syncState
      ) {
        persistSyncStateDebounced(payload.syncState);
      }
    },
    [currentUser.id, currentUser.name, currentUser.phone, isTeacher, persistSyncStateDebounced]
  );

  const applyRemoteScroll = useCallback((sx?: number, sy?: number) => {
    const el = stageScrollRef.current;
    if (!el) return;
    requestAnimationFrame(() => {
      if (typeof sx === 'number' && Number.isFinite(sx)) {
        const maxX = Math.max(0, el.scrollWidth - el.clientWidth);
        el.scrollLeft = sx * maxX;
      }
      if (typeof sy === 'number' && Number.isFinite(sy)) {
        const maxY = Math.max(0, el.scrollHeight - el.clientHeight);
        el.scrollTop = sy * maxY;
      }
    });
  }, []);

  // Agora speaker promotion / demotion helpers (defined with refs so WS/Broadcast listener uses latest)
  const enableStudentSpeakerRef = useRef<(withCam?: boolean) => Promise<void>>(async () => {});
  const disableStudentSpeakerRef = useRef<() => Promise<void>>(async () => {});

  const handleIncomingRealtimeEvent = useCallback(
    (msg: any) => {
      try {
        if (!msg || typeof msg.type !== 'string') return;
        if (msg._senderId && String(msg._senderId) === String(currentUser.id)) return;

        if (msg.type === 'room:init') {
          if (msg.syncState) {
            if (msg.syncState.activeMode) setActiveMode(msg.syncState.activeMode);
            if (msg.syncState.activeMaterialId !== undefined) setActiveMaterialId(msg.syncState.activeMaterialId);
            if (msg.syncState.pdfPage) setPdfPage(msg.syncState.pdfPage);
            if (msg.syncState.zoom) setZoomLevel(msg.syncState.zoom);
            if (msg.syncState.teacherCamSize) setTeacherCamSize(msg.syncState.teacherCamSize);
            if (typeof msg.syncState.screenSharing === 'boolean') {
              setRemoteScreenSharing(msg.syncState.screenSharing);
            }
            if (msg.syncState.boardTheme === 'light' || msg.syncState.boardTheme === 'dark') {
              setBoardTheme(msg.syncState.boardTheme);
            }
            if (msg.syncState.scrollX !== undefined || msg.syncState.scrollY !== undefined) {
              setTimeout(() => applyRemoteScroll(msg.syncState.scrollX, msg.syncState.scrollY), 180);
            }
            if (msg.syncState.activeMode === 'video') {
              pendingVideoSyncRef.current = {
                currentTime: Number(msg.syncState.videoCurrentTime || 0),
                playing: Boolean(msg.syncState.videoPlaying),
                updatedAt: msg.syncState.videoUpdatedAt,
              };
            }
          }
          if (Array.isArray(msg.strokes)) {
            strokesRef.current = msg.strokes;
            redrawCanvas();
          }
          if (Array.isArray(msg.approvedSpeakerIds)) {
            setApprovedSpeakerIds(msg.approvedSpeakerIds);
          }
          if (Array.isArray(msg.raiseHandRequests)) setLocalRequests(msg.raiseHandRequests);
          if (Array.isArray(msg.privateQuestions)) setLocalQuestions(msg.privateQuestions);
        } else if (msg.type === 'presence:sync') {
          setParticipantsRoster(msg.participants || []);
        } else if (
          msg.type === 'stage:material' ||
          msg.type === 'pdf:view' ||
          msg.type === 'teacher:cam' ||
          msg.type === 'teacher:screen' ||
          msg.type === 'board:theme'
        ) {
          const s = msg.syncState || msg;
          if (s.activeMode) setActiveMode(s.activeMode);
          if (s.activeMaterialId !== undefined) setActiveMaterialId(s.activeMaterialId);
          if (s.pdfPage !== undefined) setPdfPage(s.pdfPage);
          if (s.zoom !== undefined) setZoomLevel(s.zoom);
          if (s.teacherCamSize !== undefined) setTeacherCamSize(s.teacherCamSize);
          if (typeof s.screenSharing === 'boolean') setRemoteScreenSharing(s.screenSharing);
          if (s.boardTheme === 'light' || s.boardTheme === 'dark') setBoardTheme(s.boardTheme);
          if (s.scrollX !== undefined || s.scrollY !== undefined) {
            applyRemoteScroll(s.scrollX, s.scrollY);
          }
        } else if (msg.type === 'video:sync') {
          const s = msg.syncState || msg;
          setActiveMode('video');
          if (s.activeMaterialId !== undefined || s.materialId !== undefined) {
            setActiveMaterialId(s.activeMaterialId ?? s.materialId ?? null);
          }
          const targetTime = Number(s.videoCurrentTime ?? s.currentTime ?? 0);
          const playing = Boolean(s.videoPlaying ?? s.playing);
          pendingVideoSyncRef.current = { currentTime: targetTime, playing, updatedAt: s.videoUpdatedAt };
          if (videoPlayerRef.current) {
            if (Math.abs(videoPlayerRef.current.currentTime - targetTime) > 1.0) {
              videoPlayerRef.current.currentTime = targetTime;
            }
            if (playing) {
              videoPlayerRef.current
                .play()
                .then(() => setVideoAutoplayBlocked(false))
                .catch(() => setVideoAutoplayBlocked(true));
            } else {
              videoPlayerRef.current.pause();
              setVideoAutoplayBlocked(false);
            }
          }
        } else if (msg.type === 'whiteboard:stroke-start' && msg.element?.id) {
          const idx = strokesRef.current.findIndex((el) => el.id === msg.element.id);
          if (idx >= 0) {
            strokesRef.current[idx] = msg.element;
          } else {
            strokesRef.current.push(msg.element);
          }
          redrawCanvas();
        } else if (msg.type === 'whiteboard:stroke-delta' && msg.id && Array.isArray(msg.points)) {
          const existing = strokesRef.current.find((el) => el.id === msg.id);
          if (!existing) {
            strokesRef.current.push({
              id: msg.id,
              pageKey: msg.pageKey || currentPageKeyRef.current,
              kind: msg.kind || 'stroke',
              color: msg.color || '#0F172A',
              strokeWidth: msg.strokeWidth || 3,
              points: [...msg.points],
            });
          } else if (msg.replacePoints) {
            existing.points = [...msg.points];
          } else {
            existing.points.push(...msg.points);
          }
          redrawCanvas();
        } else if (msg.type === 'whiteboard:stroke' && msg.element?.id) {
          const idx = strokesRef.current.findIndex((el) => el.id === msg.element.id);
          if (idx >= 0) {
            strokesRef.current[idx] = msg.element;
          } else {
            strokesRef.current.push(msg.element);
          }
          redrawCanvas();
        } else if ((msg.type === 'whiteboard:erase' || msg.type === 'whiteboard:undo') && msg.elementId) {
          strokesRef.current = strokesRef.current.filter((el) => el.id !== msg.elementId);
          redrawCanvas();
        } else if (msg.type === 'whiteboard:clear') {
          const pk = msg.pageKey ? String(msg.pageKey) : '';
          strokesRef.current = pk ? strokesRef.current.filter((el) => el.pageKey !== pk) : [];
          redrawCanvas();
        } else if (msg.type === 'laser:move') {
          if (msg.active && typeof msg.x === 'number' && typeof msg.y === 'number') {
            setLaserPos({ x: msg.x, y: msg.y });
            if (laserTimeoutRef.current) clearTimeout(laserTimeoutRef.current);
            laserTimeoutRef.current = setTimeout(() => setLaserPos(null), 1500);
          } else {
            setLaserPos(null);
          }
        } else if (msg.type === 'hand:raise') {
          if (isTeacher) {
            setLocalRequests((prev) => [
              {
                studentId: msg.studentId,
                studentName: msg.studentName,
                studentPhone: msg.studentPhone,
                requestType: msg.requestType === 'av' ? 'av' : 'audio',
                requestedAt: new Date().toISOString(),
                status: 'pending',
              },
              ...prev.filter((r) => r.studentId !== msg.studentId),
            ]);
            showNotice(`✋ طلب مداخلة جديد من: ${msg.studentName}`, 'info');
          }
        } else if (msg.type === 'hand:cancel') {
          if (isTeacher) {
            setLocalRequests((prev) => prev.filter((r) => r.studentId !== msg.studentId));
          }
        } else if (msg.type === 'qa:ask') {
          if (isTeacher && msg.question) {
            setLocalQuestions((prev) => [
              msg.question,
              ...prev.filter((q) => q.id !== msg.question.id),
            ]);
            showNotice(`💬 سؤال خاص جديد من: ${msg.question.studentName}`, 'info');
          }
        } else if (msg.type === 'hand:decision') {
          if (Array.isArray(msg.approvedSpeakerIds)) {
            setApprovedSpeakerIds(msg.approvedSpeakerIds);
          }
          if (String(msg.studentId) === String(currentUser.id) && !isTeacher) {
            if (msg.decision === 'approved') {
              setRaiseHandStatus('approved');
              showNotice('🎉 وافقت المعلمة على مداخلتك! اضغط على زر المايك أو الكاميرا بالأسفل للبدء.', 'success');
              enableStudentSpeakerRef.current(msg.requestType === 'av');
            } else {
              setRaiseHandStatus('idle');
              showNotice('تم إنهاء المداخلة وإعادتك لوضع الاستماع.', 'info');
              disableStudentSpeakerRef.current();
            }
          }
        } else if (msg.type === 'session:status') {
          if (msg.status) {
            setSessionStatus(msg.status);
            if (msg.status === 'ended' && !isTeacher) {
              showNotice('انتهت الحصة المباشرة. شكراً لحضورك!', 'info');
            }
          }
        }
      } catch {}
    },
    [applyRemoteScroll, currentUser.id, isTeacher, redrawCanvas, showNotice]
  );

  useEffect(() => {
    let closedByCleanup = false;
    let reconnectTimer: any = null;

    // A) Supabase Realtime Broadcast + Presence channel (ensures full sync on Cloudflare Pages without Node WS)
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
            handleIncomingRealtimeEvent(payload);
          })
          .on('presence', { event: 'sync' }, () => {
            try {
              const state = channel.presenceState() || {};
              const list: any[] = [];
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
              setSbConnected(true);
              try {
                await channel.track({
                  userId: currentUser.id,
                  userName: currentUser.name || 'مشارك',
                  userPhone: currentUser.phone || '',
                  isTeacher,
                });
              } catch {}
            } else if (status === 'CLOSED' || status === 'CHANNEL_ERROR') {
              setSbConnected(false);
            }
          });
      }
    }

    // B) Express WebSocket (Primary when running on Node server)
    const connectWs = async () => {
      if (closedByCleanup) return;
      const token = (await getClientAuthToken()) || '';
      if (closedByCleanup) return;

      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl =
        `${protocol}//${window.location.host}/ws/live` +
        `?sessionId=${encodeURIComponent(session.id)}` +
        `&userId=${encodeURIComponent(currentUser.id)}` +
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
        if (!closedByCleanup) {
          reconnectTimer = setTimeout(connectWs, 4500);
        }
      };
      ws.onerror = () => setWsConnected(false);
      ws.onmessage = (event) => {
        try {
          handleIncomingRealtimeEvent(JSON.parse(event.data));
        } catch {}
      };
    };

    connectWs();

    return () => {
      closedByCleanup = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (laserTimeoutRef.current) clearTimeout(laserTimeoutRef.current);
      if (syncPersistTimerRef.current) clearTimeout(syncPersistTimerRef.current);
      try {
        wsRef.current?.close();
      } catch {}
      if (sbChannelRef.current) {
        try {
          getSupabaseClient()?.removeChannel(sbChannelRef.current);
        } catch {}
        sbChannelRef.current = null;
      }
    };
  }, [session.id, currentUser.id, currentUser.name, currentUser.phone, isTeacher, handleIncomingRealtimeEvent]);

  // C) Safety Polling Fallback ONLY when WS isn't active (Cloudflare Pages edge deployments)
  useEffect(() => {
    if (wsConnected) return;
    const poll = async () => {
      try {
        const headers = await getClientAuthHeaders();
        const res = await fetch(`/api/live/sessions?courseId=${encodeURIComponent(session.courseId)}`, { headers });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !Array.isArray(data.sessions)) return;
        const fresh = data.sessions.find((s: any) => s.id === session.id);
        if (!fresh) return;

        if (fresh.status && fresh.status !== sessionStatus) {
          setSessionStatus(fresh.status);
        }
        if (isTeacher) {
          if (Array.isArray(fresh.raiseHandRequests)) setLocalRequests(fresh.raiseHandRequests);
          if (Array.isArray(fresh.privateQuestions)) setLocalQuestions(fresh.privateQuestions);
        }
        if (Array.isArray(fresh.approvedSpeakerIds)) {
          setApprovedSpeakerIds(fresh.approvedSpeakerIds);
          if (!isTeacher) {
            const amIApproved = fresh.approvedSpeakerIds.some((id: string) => String(id) === String(currentUser.id));
            if (amIApproved && raiseHandStatus !== 'approved') {
              const myReq = (fresh.raiseHandRequests || []).find((r: any) => String(r.studentId) === String(currentUser.id));
              setRaiseHandStatus('approved');
              showNotice('🎉 وافقت المعلمة على مداخلتك! اضغط على زر المايك أو الكاميرا بالأسفل للبدء.', 'success');
              enableStudentSpeakerRef.current(myReq?.requestType === 'av');
            } else if (!amIApproved && raiseHandStatus === 'approved') {
              setRaiseHandStatus('idle');
              showNotice('تم إنهاء المداخلة وإعادتك لوضع الاستماع.', 'info');
              disableStudentSpeakerRef.current();
            }
          }
        }
        if (!isTeacher && !sbConnected && fresh.syncState) {
          const s = fresh.syncState;
          if (s.activeMode) setActiveMode(s.activeMode);
          if (s.activeMaterialId !== undefined) setActiveMaterialId(s.activeMaterialId);
          if (s.pdfPage !== undefined) setPdfPage(s.pdfPage);
          if (s.zoom !== undefined) setZoomLevel(s.zoom);
          if (s.teacherCamSize !== undefined) setTeacherCamSize(s.teacherCamSize);
          if (s.boardTheme === 'light' || s.boardTheme === 'dark') setBoardTheme(s.boardTheme);
          if (s.scrollX !== undefined || s.scrollY !== undefined) applyRemoteScroll(s.scrollX, s.scrollY);
        }
      } catch {}
    };
    const timer = setInterval(poll, 5000);
    return () => clearInterval(timer);
  }, [wsConnected, sbConnected, session.id, session.courseId, sessionStatus, isTeacher, currentUser.id, raiseHandStatus, applyRemoteScroll, showNotice]);

  // --- 2. Agora Connection Engine (LIVE_BROADCASTING + Dual Account Failover) ---
  const leaveAgoraLiveRoom = useCallback(async () => {
    try {
      if (localAudioTrackRef.current) {
        localAudioTrackRef.current.stop();
        localAudioTrackRef.current.close();
      }
      if (localVideoTrackRef.current) {
        localVideoTrackRef.current.stop();
        localVideoTrackRef.current.close();
      }
      if (localScreenTrackRef.current) {
        localScreenTrackRef.current.stop();
        localScreenTrackRef.current.close();
      }
      localAudioTrackRef.current = null;
      localVideoTrackRef.current = null;
      localScreenTrackRef.current = null;

      if (agoraClientRef.current) {
        await agoraClientRef.current.leave();
        agoraClientRef.current = null;
      }
    } catch {}
    remoteTeacherVideoTrackRef.current = null;
    remoteSpeakerUidsRef.current.clear();
    setMicEnabled(false);
    setCamEnabled(false);
    setScreenSharing(false);
    setRemoteScreenSharing(false);
    setHasRemoteTeacherVideo(false);
    setRemoteSpeakerActive(false);
    setAgoraStatus('idle');
  }, []);

  const joinAgoraLiveRoom = useCallback(
    async (forcedAccount?: 1 | 2, allowRetryFailover: boolean = true) => {
      await leaveAgoraLiveRoom();
      setAgoraStatus('connecting');
      setAgoraError(null);
      setAgoraPermissionWarning(null);

      try {
        const headers = await getClientAuthHeaders();
        const acctQuery = forcedAccount ? `&account=${forcedAccount}` : '';
        const res = await fetch(
          `/api/live/agora/token?channel=${encodeURIComponent(session.agoraChannel)}&courseId=${encodeURIComponent(
            session.courseId
          )}&sessionId=${encodeURIComponent(session.id)}${acctQuery}`,
          { headers }
        );
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.success || !data.appId) {
          throw new Error(data?.error || 'تعذر جلب رمز الاتصال بخدمة البث المباشر.');
        }

        if (data.activeAccount === 1 || data.activeAccount === 2) {
          setActiveAgoraAccount(data.activeAccount);
        }

        AgoraRTC.setLogLevel(4);
        const client = AgoraRTC.createClient({ mode: 'live', codec: 'vp8' });
        agoraClientRef.current = client;

        const effectiveHost = isTeacher || Boolean(data.isHost);
        await client.setClientRole(effectiveHost ? 'host' : 'audience');

        client.on('user-published', async (remoteUser: any, mediaType: 'video' | 'audio') => {
          try {
            await client.subscribe(remoteUser, mediaType);
            if (mediaType === 'audio' && remoteUser.audioTrack) {
              remoteUser.audioTrack.play();
            }
            if (mediaType === 'video' && remoteUser.videoTrack) {
              const rUid = String(remoteUser.uid || '');
              if (!isTeacher) {
                remoteTeacherVideoTrackRef.current = remoteUser.videoTrack;
                const targetEl = remoteScreenSharingRef.current && screenShareStageRef.current
                  ? screenShareStageRef.current
                  : teacherCamStageRef.current;
                if (targetEl) {
                  targetEl.innerHTML = '';
                  remoteUser.videoTrack.play(targetEl);
                }
                setHasRemoteTeacherVideo(true);
              } else if (isTeacher && remoteSpeakerStageRef.current) {
                remoteSpeakerUidsRef.current.add(rUid);
                let tile = remoteSpeakerStageRef.current.querySelector(`[data-speaker-uid="${rUid}"]`) as HTMLElement | null;
                if (!tile) {
                  tile = document.createElement('div');
                  tile.setAttribute('data-speaker-uid', rUid);
                  tile.className = 'w-40 aspect-video rounded-xl overflow-hidden border-2 border-emerald-500 bg-slate-900 shadow-xl shrink-0';
                  remoteSpeakerStageRef.current.appendChild(tile);
                }
                tile.innerHTML = '';
                remoteUser.videoTrack.play(tile);
                setRemoteSpeakerActive(remoteSpeakerUidsRef.current.size > 0);
              }
            }
          } catch {}
        });

        client.on('user-unpublished', (remoteUser: any, mediaType: 'video' | 'audio') => {
          if (mediaType === 'video') {
            const rUid = String(remoteUser?.uid || '');
            if (!isTeacher) {
              remoteTeacherVideoTrackRef.current = null;
              setHasRemoteTeacherVideo(false);
            } else {
              remoteSpeakerUidsRef.current.delete(rUid);
              const tile = remoteSpeakerStageRef.current?.querySelector(`[data-speaker-uid="${rUid}"]`);
              if (tile) tile.remove();
              setRemoteSpeakerActive(remoteSpeakerUidsRef.current.size > 0);
            }
          }
        });

        client.on('user-left', (remoteUser: any) => {
          const rUid = String(remoteUser?.uid || '');
          if (isTeacher && rUid) {
            remoteSpeakerUidsRef.current.delete(rUid);
            const tile = remoteSpeakerStageRef.current?.querySelector(`[data-speaker-uid="${rUid}"]`);
            if (tile) tile.remove();
            setRemoteSpeakerActive(remoteSpeakerUidsRef.current.size > 0);
          }
        });

        await client.join(data.appId, data.channel, data.token || null, data.uid || null);

        // Keep microphone and camera off on initial room entry so browser media permissions
        // are requested strictly upon an explicit user button click (toggleTeacherMic / toggleTeacherCam).
        if (effectiveHost) {
          setMicEnabled(false);
          setCamEnabled(false);
        }

        setAgoraStatus('live');
      } catch (err: any) {
        const msg = String(err?.message || '').toLowerCase();
        if (allowRetryFailover && (msg.includes('token') || msg.includes('gateway') || msg.includes('dynamic'))) {
          const fallbackAccount: 1 | 2 = (forcedAccount || activeAgoraAccount) === 1 ? 2 : 1;
          return joinAgoraLiveRoom(fallbackAccount, false);
        }
        setAgoraStatus('error');
        setAgoraError(err?.message || 'فشل الانضمام لغرفة البث المباشر.');
      }
    },
    [session.agoraChannel, session.courseId, session.id, isTeacher, activeAgoraAccount, leaveAgoraLiveRoom]
  );

  useEffect(() => {
    joinAgoraLiveRoom();
    return () => {
      leaveAgoraLiveRoom();
    };
  }, [session.agoraChannel]);

  // Re-attach local camera preview if teacher hides and restores cam widget
  useEffect(() => {
    if (isTeacher && teacherCamSize !== 'hidden' && localVideoTrackRef.current && teacherCamStageRef.current) {
      try {
        teacherCamStageRef.current.innerHTML = '';
        localVideoTrackRef.current.play(teacherCamStageRef.current);
      } catch {}
    }
  }, [teacherCamSize, isTeacher]);

  // Student speaker promotion (upgrades Agora role cleanly; mic/cam tracks are created only when student clicks the unlocked controls)
  const speakerRolePromotedRef = useRef<boolean>(false);
  const enableStudentSpeaker = useCallback(
    async (_withCam: boolean = false) => {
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
      } catch {
        speakerRolePromotedRef.current = false;
      }
    },
    [session.agoraChannel, session.courseId, session.id, activeAgoraAccount]
  );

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
      if (localVideoTrackRef.current) {
        if (client) await client.unpublish(localVideoTrackRef.current).catch(() => {});
        localVideoTrackRef.current.stop();
        localVideoTrackRef.current.close();
        localVideoTrackRef.current = null;
      }
      if (client && !isTeacher) {
        await client.setClientRole('audience');
      }
      setMicEnabled(false);
      setCamEnabled(false);
    } catch {}
  }, [isTeacher]);

  enableStudentSpeakerRef.current = enableStudentSpeaker;
  disableStudentSpeakerRef.current = disableStudentSpeaker;

  // Teacher A/V Controls
  const toggleTeacherMic = async () => {
    try {
      if (!localAudioTrackRef.current && agoraClientRef.current) {
        const micTrack = await AgoraRTC.createMicrophoneAudioTrack({ encoderConfig: 'speech_standard' });
        localAudioTrackRef.current = micTrack;
        await agoraClientRef.current.publish([micTrack]);
        setMicEnabled(true);
        setAgoraPermissionWarning(null);
        return;
      }
      if (localAudioTrackRef.current) {
        const next = !micEnabled;
        await localAudioTrackRef.current.setEnabled(next);
        setMicEnabled(next);
      }
    } catch {
      setAgoraPermissionWarning('denied');
    }
  };

  const toggleTeacherCam = async () => {
    try {
      if (!localVideoTrackRef.current && agoraClientRef.current) {
        const camTrack = await AgoraRTC.createCameraVideoTrack({ encoderConfig: '720p_2' });
        localVideoTrackRef.current = camTrack;
        await agoraClientRef.current.publish([camTrack]);
        setCamEnabled(true);
        setAgoraPermissionWarning(null);
        if (teacherCamStageRef.current) {
          teacherCamStageRef.current.innerHTML = '';
          camTrack.play(teacherCamStageRef.current);
        }
        return;
      }
      if (localVideoTrackRef.current) {
        const next = !camEnabled;
        await localVideoTrackRef.current.setEnabled(next);
        setCamEnabled(next);
      }
    } catch {
      setAgoraPermissionWarning('denied');
    }
  };

  const remoteScreenSharingRef = useRef<boolean>(remoteScreenSharing);
  remoteScreenSharingRef.current = remoteScreenSharing;

  // Mount or move teacher/remote screen share cleanly between center stage and corner cam
  useEffect(() => {
    if (isTeacher) {
      if (screenSharing && localScreenTrackRef.current && screenShareStageRef.current) {
        try {
          screenShareStageRef.current.innerHTML = '';
          localScreenTrackRef.current.play(screenShareStageRef.current);
        } catch {}
      }
      return;
    }
    const track = remoteTeacherVideoTrackRef.current;
    if (!track || !hasRemoteTeacherVideo) return;
    try {
      if (remoteScreenSharing && screenShareStageRef.current) {
        if (teacherCamStageRef.current) teacherCamStageRef.current.innerHTML = '';
        screenShareStageRef.current.innerHTML = '';
        track.play(screenShareStageRef.current);
      } else if (!remoteScreenSharing && teacherCamStageRef.current) {
        if (screenShareStageRef.current) screenShareStageRef.current.innerHTML = '';
        teacherCamStageRef.current.innerHTML = '';
        track.play(teacherCamStageRef.current);
      }
    } catch {}
  }, [isTeacher, screenSharing, remoteScreenSharing, hasRemoteTeacherVideo, teacherCamSize]);

  const stopScreenShare = useCallback(async () => {
    const client = agoraClientRef.current;
    const screenTrack = localScreenTrackRef.current;
    if (screenTrack) {
      try {
        if (client) await client.unpublish(screenTrack);
      } catch {}
      try {
        screenTrack.stop();
        screenTrack.close();
      } catch {}
      localScreenTrackRef.current = null;
    }
    setScreenSharing(false);
    sendWsMessage({
      type: 'teacher:screen',
      syncState: { activeMode, activeMaterialId, pdfPage, zoom: zoomLevel, teacherCamSize, screenSharing: false },
    });
    if (client && localVideoTrackRef.current && camEnabled) {
      try {
        await client.publish([localVideoTrackRef.current]);
        if (teacherCamStageRef.current) {
          teacherCamStageRef.current.innerHTML = '';
          localVideoTrackRef.current.play(teacherCamStageRef.current);
        }
      } catch {}
    }
  }, [activeMode, activeMaterialId, camEnabled, pdfPage, sendWsMessage, teacherCamSize, zoomLevel]);

  const stopScreenShareRef = useRef(stopScreenShare);
  stopScreenShareRef.current = stopScreenShare;

  const toggleScreenShare = async () => {
    const client = agoraClientRef.current;
    if (!client) return;
    if (screenSharing || localScreenTrackRef.current) {
      await stopScreenShare();
      return;
    }

    try {
      const screenTrack: any = await AgoraRTC.createScreenVideoTrack({ encoderConfig: '1080p_1' }, 'disable');
      const track = Array.isArray(screenTrack) ? screenTrack[0] : screenTrack;
      if (localVideoTrackRef.current) {
        await client.unpublish(localVideoTrackRef.current).catch(() => {});
      }
      localScreenTrackRef.current = track;
      await client.publish([track]);
      track.on('track-ended', () => {
        stopScreenShareRef.current().catch(() => {});
      });
      setScreenSharing(true);
      sendWsMessage({
        type: 'teacher:screen',
        syncState: { activeMode, activeMaterialId, pdfPage, zoom: zoomLevel, teacherCamSize, screenSharing: true },
      });
    } catch {
      showNotice('تم إلغاء مشاركة الشاشة أو غير مدعومة في هذا المتصفح.', 'error');
    }
  };

  const handleUpdateSessionStatus = async (nextStatus: 'live' | 'ended') => {
    try {
      const headers = await getClientAuthHeaders({ 'Content-Type': 'application/json' });
      const res = await fetch(`/api/live/sessions/${session.id}/status`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ status: nextStatus }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        setSessionStatus(nextStatus);
        notifySessionUpdated({ ...session, status: nextStatus, ...(data.session || {}) });
        sendWsMessage({ type: 'session:status', status: nextStatus });
        showNotice(
          nextStatus === 'live' ? '🔴 البث المباشر مفتوح للطلاب الآن!' : 'تم إنهاء الحصة المباشرة للجميع.',
          'success'
        );
        if (nextStatus === 'ended') {
          await leaveAgoraLiveRoom();
          onBack();
        }
      }
    } catch {
      showNotice('تعذر تحديث حالة البث.', 'error');
    }
  };

  // --- 3. Pointer / Whiteboard Drawing Engine ---
  const getNormalizedCoords = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)),
    };
  };

  const eraseStrokeAtPoint = (x: number, y: number) => {
    const pageKey = currentPageKeyRef.current;
    const hitIdx = strokesRef.current.findIndex((el) => {
      if (el.pageKey && el.pageKey !== pageKey) return false;
      for (let i = 0; i < el.points.length; i += 2) {
        const dx = el.points[i] - x;
        const dy = el.points[i + 1] - y;
        if (dx * dx + dy * dy < 0.0009) return true;
      }
      return false;
    });
    if (hitIdx >= 0) {
      const [removed] = strokesRef.current.splice(hitIdx, 1);
      redrawCanvas();
      sendWsMessage({ type: 'whiteboard:erase', elementId: removed.id });
    }
  };

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isTeacher) return;
    if (activeMode === 'video') return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.setPointerCapture(e.pointerId);
    const { x, y } = getNormalizedCoords(e);

    if (tool === 'laser') {
      setLaserPos({ x, y });
      sendWsMessage({ type: 'laser:move', active: true, x, y });
      isDrawingRef.current = true;
      return;
    }

    if (tool === 'eraser') {
      isDrawingRef.current = true;
      eraseStrokeAtPoint(x, y);
      return;
    }

    isDrawingRef.current = true;
    const newElement: StrokeElement = {
      id: `stroke_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      pageKey: currentPageKeyRef.current,
      kind: tool === 'highlighter' ? 'highlighter' : tool === 'rect' ? 'rect' : tool === 'circle' ? 'circle' : tool === 'arrow' ? 'arrow' : 'stroke',
      color,
      strokeWidth,
      points: [x, y, x, y],
    };
    activeStrokeIdRef.current = newElement.id;
    lastStrokeSentAtRef.current = Date.now();
    lastSentPointsLenRef.current = newElement.points.length;
    strokesRef.current.push(newElement);
    redrawCanvas();
    sendWsMessage({ type: 'whiteboard:stroke-start', element: newElement });
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isTeacher) return;
    if (tool === 'laser') {
      const now = Date.now();
      const { x, y } = getNormalizedCoords(e);
      setLaserPos({ x, y });
      if (now - lastLaserSentAtRef.current >= 40) {
        lastLaserSentAtRef.current = now;
        sendWsMessage({ type: 'laser:move', active: true, x, y });
      }
      return;
    }

    if (!isDrawingRef.current) return;
    const { x, y } = getNormalizedCoords(e);

    if (tool === 'eraser') {
      eraseStrokeAtPoint(x, y);
      return;
    }

    const current =
      (activeStrokeIdRef.current
        ? strokesRef.current.find((el) => el.id === activeStrokeIdRef.current)
        : null) || strokesRef.current[strokesRef.current.length - 1];
    if (current) {
      const isShape = current.kind === 'rect' || current.kind === 'circle' || current.kind === 'arrow';
      if (isShape) {
        current.points = [current.points[0], current.points[1], x, y];
      } else {
        current.points.push(x, y);
      }
      redrawCanvas();

      // Stream live stroke deltas to students continuously while drawing
      const now = Date.now();
      if (now - lastStrokeSentAtRef.current >= 32) {
        if (isShape) {
          lastStrokeSentAtRef.current = now;
          sendWsMessage({
            type: 'whiteboard:stroke-delta',
            id: current.id,
            pageKey: current.pageKey,
            kind: current.kind,
            color: current.color,
            strokeWidth: current.strokeWidth,
            points: [...current.points],
            replacePoints: true,
          });
        } else {
          const delta = current.points.slice(lastSentPointsLenRef.current);
          if (delta.length >= 2) {
            lastStrokeSentAtRef.current = now;
            lastSentPointsLenRef.current = current.points.length;
            sendWsMessage({
              type: 'whiteboard:stroke-delta',
              id: current.id,
              pageKey: current.pageKey,
              kind: current.kind,
              color: current.color,
              strokeWidth: current.strokeWidth,
              points: delta,
              replacePoints: false,
            });
          }
        }
      }
    }
  };

  const handleCanvasPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isTeacher || !isDrawingRef.current) return;
    isDrawingRef.current = false;
    try {
      canvasRef.current?.releasePointerCapture(e.pointerId);
    } catch {}

    if (tool === 'laser') {
      setLaserPos(null);
      sendWsMessage({ type: 'laser:move', active: false });
      return;
    }
    if (tool === 'eraser') return;

    const targetId = activeStrokeIdRef.current;
    activeStrokeIdRef.current = null;
    lastSentPointsLenRef.current = 0;

    const last =
      (targetId ? strokesRef.current.find((el) => el.id === targetId) : null) ||
      strokesRef.current[strokesRef.current.length - 1];
    if (last) {
      sendWsMessage({ type: 'whiteboard:stroke', element: last });
    }
  };

  const handleStageScrollSync = () => {
    if (!isTeacher || !stageScrollRef.current) return;
    const now = Date.now();
    if (now - lastScrollSentAtRef.current < 110) return;
    lastScrollSentAtRef.current = now;
    const el = stageScrollRef.current;
    const maxX = Math.max(1, el.scrollWidth - el.clientWidth);
    const maxY = Math.max(1, el.scrollHeight - el.clientHeight);
    const scrollX = el.scrollWidth > el.clientWidth ? Number((el.scrollLeft / maxX).toFixed(3)) : 0;
    const scrollY = el.scrollHeight > el.clientHeight ? Number((el.scrollTop / maxY).toFixed(3)) : 0;
    sendWsMessage({
      type: 'pdf:view',
      syncState: { activeMode, activeMaterialId, pdfPage, zoom: zoomLevel, scrollX, scrollY, teacherCamSize },
    });
  };

  const handleUndoLastStroke = () => {
    const pk = currentPageKeyRef.current;
    for (let i = strokesRef.current.length - 1; i >= 0; i--) {
      if (!strokesRef.current[i].pageKey || strokesRef.current[i].pageKey === pk) {
        const [removed] = strokesRef.current.splice(i, 1);
        redrawCanvas();
        sendWsMessage({ type: 'whiteboard:undo', elementId: removed.id });
        return;
      }
    }
  };

  // Teacher stage selection
  const selectMaterialToStage = (mat: LiveSessionMaterial) => {
    const nextMode = mat.type === 'pdf' ? 'pdf' : mat.type === 'image' ? 'image' : 'video';
    setActiveMaterialId(mat.id);
    setActiveMode(nextMode);
    setZoomLevel(1);
    if (mat.type === 'pdf') setPdfPage(1);
    sendWsMessage({
      type: 'stage:material',
      syncState: {
        activeMode: nextMode,
        activeMaterialId: mat.id,
        pdfPage: 1,
        zoom: 1,
        scrollX: 0,
        scrollY: 0,
        teacherCamSize,
      },
    });
  };

  const handleSpeakerDecision = async (studentId: string, action: 'approve' | 'reject' | 'revoke', reqType?: 'audio' | 'av') => {
    try {
      const headers = await getClientAuthHeaders({ 'Content-Type': 'application/json' });
      const res = await fetch(`/api/live/sessions/${session.id}/speaker`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ studentId, action, requestType: reqType || 'audio' }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        setApprovedSpeakerIds(data.approvedSpeakerIds || []);
        setLocalRequests(data.raiseHandRequests || []);
        notifySessionUpdated({
          ...session,
          approvedSpeakerIds: data.approvedSpeakerIds || [],
          raiseHandRequests: data.raiseHandRequests || [],
        });
        if (!wsConnected) {
          sendWsMessage({
            type: 'hand:decision',
            studentId,
            decision: action === 'approve' ? 'approved' : action === 'reject' ? 'rejected' : 'revoked',
            requestType: reqType || 'audio',
            approvedSpeakerIds: data.approvedSpeakerIds || [],
          });
        }
      }
    } catch {
      showNotice('تعذر تحديث صلاحية المداخلة.', 'error');
    }
  };

  const handleAddExternalMaterial = async (e: React.FormEvent) => {
    e.preventDefault();
    const url = externalUrlInput.trim();
    if (!url) return;
    const lower = url.toLowerCase();
    const type: 'pdf' | 'image' | 'video' = lower.includes('.pdf')
      ? 'pdf'
      : lower.match(/\.(png|jpg|jpeg|webp)/)
      ? 'image'
      : 'video';
    const newMat: LiveSessionMaterial = {
      id: `m_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      type,
      title: externalTitleInput.trim() || (type === 'video' ? 'فيديو تعليمي' : type === 'pdf' ? 'ملف PDF' : 'صورة توضيحية'),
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
        selectMaterialToStage(newMat);
        setExternalUrlInput('');
        setExternalTitleInput('');
        setShowExternalAdd(false);
        showNotice('تمت إضافة الرابط لحقيبة الحصة بنجاح ✅', 'success');
      }
    } catch {}
  };

  const handleDeleteMaterial = async (matId: string) => {
    try {
      const headers = await getClientAuthHeaders();
      const res = await fetch(`/api/live/sessions/${session.id}/materials/${matId}`, {
        method: 'DELETE',
        headers,
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        notifySessionUpdated({ ...session, materials: data.materials });
        if (activeMaterialId === matId) {
          setActiveMode('whiteboard');
          setActiveMaterialId(null);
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
        if (!wsConnected) {
          sendWsMessage({ type: 'qa:ask', question: data.question });
        }
        showNotice('تم إرسال سؤالك الخاص للمعلمة بنجاح ✅', 'success');
      } else {
        showNotice(data?.error || 'تعذر إرسال السؤال.', 'error');
      }
    } catch {
      showNotice('تعذر إرسال السؤال.', 'error');
    } finally {
      setIsSendingQa(false);
    }
  };

  return (
    <div
      dir="rtl"
      className="fixed inset-0 z-[99999] bg-slate-950 flex flex-col justify-between overflow-hidden text-slate-100 font-sans select-none"
    >
      {/* Top Single-Line Studio Bar */}
      <header className="h-14 bg-slate-900 border-b border-slate-800 px-3 sm:px-4 flex items-center justify-between gap-2 z-30 shrink-0">
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          <span
            className={`px-2.5 py-1 rounded-lg font-black text-[11px] flex items-center gap-1.5 shrink-0 ${
              sessionStatus === 'ended'
                ? 'bg-slate-700 text-slate-200'
                : agoraStatus === 'live'
                ? 'bg-rose-600 text-white shadow-lg shadow-rose-600/30'
                : 'bg-amber-500 text-slate-950'
            }`}
          >
            <Radio className={`w-3.5 h-3.5 ${agoraStatus === 'live' && sessionStatus !== 'ended' ? 'animate-pulse' : ''}`} />
            <span>
              {sessionStatus === 'ended'
                ? 'انتهى البث'
                : agoraStatus === 'live'
                ? 'بث مباشر'
                : 'جاري الاتصال'}
            </span>
          </span>

          <h1 className="text-xs sm:text-sm font-black text-white truncate max-w-[140px] sm:max-w-xs">
            {session.title}
          </h1>

          {(wsConnected || sbConnected) && (
            <span className="hidden lg:inline-flex items-center gap-1 text-[11px] font-bold text-emerald-400">
              <span className="w-2 h-2 rounded-full bg-emerald-400" />
              مزامنة لحظية
            </span>
          )}
        </div>

        {/* Teacher Live A/V Controls in Top Bar */}
        {isTeacher && (
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={toggleTeacherMic}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-black flex items-center gap-1.5 cursor-pointer transition-all ${
                micEnabled
                  ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                  : 'bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700'
              }`}
              title={micEnabled ? 'كتم المايك' : 'تشغيل المايك'}
            >
              {micEnabled ? <Mic className="w-3.5 h-3.5" /> : <MicOff className="w-3.5 h-3.5 text-rose-400" />}
              <span className="hidden md:inline">{micEnabled ? 'المايك يعمل' : 'المايك مكتوم'}</span>
            </button>

            <button
              type="button"
              onClick={toggleTeacherCam}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-black flex items-center gap-1.5 cursor-pointer transition-all ${
                camEnabled
                  ? 'bg-indigo-600 hover:bg-indigo-700 text-white'
                  : 'bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700'
              }`}
              title={camEnabled ? 'إيقاف الكاميرا' : 'تشغيل الكاميرا'}
            >
              {camEnabled ? <VideoIcon className="w-3.5 h-3.5" /> : <VideoOff className="w-3.5 h-3.5 text-amber-400" />}
              <span className="hidden md:inline">{camEnabled ? 'الكاميرا تعمل' : 'الكاميرا مغلقة'}</span>
            </button>

            <button
              type="button"
              onClick={toggleScreenShare}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-black hidden sm:flex items-center gap-1.5 cursor-pointer transition-all ${
                screenSharing
                  ? 'bg-amber-500 text-slate-950'
                  : 'bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700'
              }`}
              title="مشاركة الشاشة"
            >
              <MonitorUp className="w-3.5 h-3.5" />
              <span className="hidden lg:inline">{screenSharing ? 'إيقاف الشاشة' : 'مشاركة شاشة'}</span>
            </button>

            {teacherCamSize === 'hidden' && (
              <button
                type="button"
                onClick={() => {
                  setTeacherCamSize('corner');
                  sendWsMessage({
                    type: 'teacher:cam',
                    syncState: { activeMode, activeMaterialId, pdfPage, zoom: zoomLevel, teacherCamSize: 'corner' },
                  });
                }}
                className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-amber-300 text-xs font-black border border-slate-700 cursor-pointer"
              >
                إظهار الكاميرا
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                const nextAcc: 1 | 2 = activeAgoraAccount === 1 ? 2 : 1;
                joinAgoraLiveRoom(nextAcc, false);
                showNotice(`جاري التحويل إلى حساب البث رقم ${nextAcc}...`, 'info');
              }}
              className="hidden xl:flex px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 text-[11px] font-bold items-center gap-1 cursor-pointer"
              title="التبديل التلقائي بين حسابات Agora (1 و 2)"
            >
              <RefreshCw className="w-3 h-3 text-indigo-400" />
              <span>حساب #{activeAgoraAccount}</span>
            </button>
          </div>
        )}

        <div className="flex items-center gap-2 shrink-0">
          <div className="hidden sm:flex items-center gap-1.5 text-xs text-slate-300 bg-slate-800/80 px-2.5 py-1.5 rounded-lg border border-white/10">
            <Users className="w-3.5 h-3.5 text-indigo-400" />
            <span>{isTeacher ? `${participantsRoster.length} طالب` : 'بث محمي'}</span>
          </div>

          {isTeacher && sessionStatus !== 'live' && (
            <button
              type="button"
              onClick={() => handleUpdateSessionStatus('live')}
              className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black flex items-center gap-1 cursor-pointer shadow-md"
            >
              <Radio className="w-3.5 h-3.5" />
              <span>فتح البث للطلاب</span>
            </button>
          )}

          {isTeacher && sessionStatus === 'live' && (
            <button
              type="button"
              onClick={() => handleUpdateSessionStatus('ended')}
              className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-black flex items-center gap-1 cursor-pointer shadow-md"
            >
              <Power className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">إنهاء الحصة</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              leaveAgoraLiveRoom();
              onBack();
            }}
            className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-black flex items-center gap-1.5 cursor-pointer shadow-md transition-all"
          >
            <PhoneOff className="w-3.5 h-3.5" />
            <span>مغادرة</span>
          </button>
        </div>
      </header>

      {/* Non-blocking Toast / Permission Alert */}
      {(studioNotice || agoraPermissionWarning || agoraError) && (
        <div className="bg-slate-900/95 border-b border-slate-800 px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-xs z-30 shrink-0">
          <div className="flex items-center gap-2 font-bold">
            <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0" />
            <span className="text-slate-100">
              {studioNotice?.text ||
                agoraError ||
                (agoraPermissionWarning === 'no_device'
                  ? 'لم يتم العثور على مايكروفون أو كاميرا متصلة. يمكنك الاستمرار باستخدام السبورة والمذكرات.'
                  : isEmbeddedFrame
                  ? 'المتصفح داخل إطار المعاينة قد يمنع إذن المايك/الكاميرا. السبورة والملفات تعمل بشكل طبيعي، ويمكنك الفتح بنافذة مستقلة لتشغيل الكاميرا.'
                  : 'تم رفض إذن المايكروفون أو الكاميرا من المتصفح. فعّل الإذن من شريط العنوان ثم أعد المحاولة.')}
            </span>
          </div>
          <div className="flex items-center gap-2">
            {(agoraPermissionWarning || agoraError) && (
              <>
                <button
                  type="button"
                  onClick={() => joinAgoraLiveRoom(activeAgoraAccount, true)}
                  className="px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-black cursor-pointer"
                >
                  إعادة الاتصال
                </button>
                {isEmbeddedFrame && (
                  <a
                    href={window.location.href}
                    target="_blank"
                    rel="noreferrer"
                    className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-amber-300 font-bold flex items-center gap-1"
                  >
                    <ExternalLink className="w-3 h-3" />
                    <span>نافذة مستقلة</span>
                  </a>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {/* Main Workspace Body */}
      <div className="flex-1 flex overflow-hidden relative">
        {/* 1. Left Sidebar (Physical LEFT via order-3 in dir="rtl"): Lesson Material Library (Teacher Only) */}
        {isTeacher && (
          <aside
            className={`order-3 bg-slate-900 border-r border-slate-800 transition-all duration-300 flex flex-col z-20 shrink-0 ${
              leftSidebarOpen ? 'w-72' : 'w-12'
            }`}
          >
            <div className="p-2.5 border-b border-slate-800 flex items-center justify-between">
              {leftSidebarOpen && <span className="text-xs font-black text-white">حقيبة الحصة والمحتوى</span>}
              <button
                type="button"
                onClick={() => setLeftSidebarOpen(!leftSidebarOpen)}
                className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
                title={leftSidebarOpen ? 'طي القائمة' : 'فتح حقيبة الحصة'}
              >
                {leftSidebarOpen ? <ChevronLeft className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
              </button>
            </div>

            {leftSidebarOpen && (
              <div className="p-3 flex-1 overflow-y-auto space-y-3">
                <button
                  type="button"
                  onClick={() => {
                    setActiveMode('whiteboard');
                    setActiveMaterialId(null);
                    sendWsMessage({
                      type: 'stage:material',
                      syncState: {
                        activeMode: 'whiteboard',
                        activeMaterialId: null,
                        pdfPage,
                        zoom: zoomLevel,
                        teacherCamSize,
                      },
                    });
                  }}
                  className={`w-full p-3 rounded-xl text-right font-black text-xs flex items-center gap-2.5 transition-all cursor-pointer border ${
                    activeMode === 'whiteboard'
                      ? 'bg-rose-600 text-white border-rose-500 shadow-md'
                      : 'bg-slate-800/60 hover:bg-slate-800 text-slate-200 border-slate-700'
                  }`}
                >
                  <FolderOpen className="w-4 h-4 text-amber-300 shrink-0" />
                  <span>السبورة البيضاء التفاعلية</span>
                </button>

                <div className="flex items-center justify-between pt-1">
                  <span className="text-[11px] font-bold text-slate-400">
                    الملفات المجهزة ({(session.materials || []).length}):
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowExternalAdd(!showExternalAdd)}
                    className="text-[11px] font-bold text-indigo-400 hover:text-indigo-300 flex items-center gap-1 cursor-pointer"
                  >
                    <Link2 className="w-3 h-3" />
                    <span>رابط خارجي</span>
                  </button>
                </div>

                {showExternalAdd && (
                  <form onSubmit={handleAddExternalMaterial} className="p-2.5 rounded-xl bg-slate-950 border border-slate-700 space-y-2">
                    <input
                      type="text"
                      value={externalTitleInput}
                      onChange={(e) => setExternalTitleInput(e.target.value)}
                      placeholder="اسم الملف أو الفيديو"
                      className="w-full p-2 rounded-lg bg-slate-900 border border-slate-700 text-xs text-white"
                    />
                    <input
                      type="url"
                      required
                      value={externalUrlInput}
                      onChange={(e) => setExternalUrlInput(e.target.value)}
                      placeholder="https://... (PDF / MP4 / صورة)"
                      className="w-full p-2 rounded-lg bg-slate-900 border border-slate-700 text-xs text-white font-mono"
                    />
                    <button
                      type="submit"
                      className="w-full py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-black cursor-pointer"
                    >
                      إضافة للحقيبة
                    </button>
                  </form>
                )}

                <div className="space-y-2">
                  {(session.materials || []).length === 0 ? (
                    <p className="text-[11px] text-slate-500 text-center py-4 border border-dashed border-slate-800 rounded-xl">
                      لا توجد ملفات مرفوعة بعد. ارفعي PDF أو صورة أو فيديو من الأسفل.
                    </p>
                  ) : (
                    (session.materials || []).map((mat) => {
                      const isSelected = activeMaterialId === mat.id;
                      return (
                        <div
                          key={mat.id}
                          onClick={() => selectMaterialToStage(mat)}
                          className={`p-2.5 rounded-xl border transition-all cursor-pointer flex items-center justify-between gap-2 ${
                            isSelected
                              ? 'bg-indigo-600/20 border-indigo-500 text-white shadow-md'
                              : 'bg-slate-800/40 hover:bg-slate-800 border-slate-700 text-slate-300'
                          }`}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <FileText
                              className={`w-4 h-4 shrink-0 ${
                                mat.type === 'pdf'
                                  ? 'text-rose-400'
                                  : mat.type === 'video'
                                  ? 'text-blue-400'
                                  : 'text-emerald-400'
                              }`}
                            />
                            <span className="text-xs font-bold truncate">{mat.title}</span>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <span className="text-[9px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-400 font-mono">
                              {mat.type.toUpperCase()}
                            </span>
                            <button
                              type="button"
                              onClick={(ev) => {
                                ev.stopPropagation();
                                handleDeleteMaterial(mat.id);
                              }}
                              className="p-1 rounded hover:bg-rose-600/30 text-slate-400 hover:text-rose-400 cursor-pointer"
                              title="حذف الملف"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                {/* File Upload Box */}
                <div className="pt-3 border-t border-slate-800">
                  <label className="w-full py-2.5 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-black flex items-center justify-center gap-2 cursor-pointer border border-dashed border-slate-600 transition-all">
                    <Upload className="w-4 h-4 text-amber-400" />
                    <span>{isUploadingMat ? 'جاري الرفع...' : 'رفع ملف جديد (PDF، صور، فيديو)'}</span>
                    <input
                      type="file"
                      accept=".pdf,.png,.jpg,.jpeg,.webp,.mp4,.webm"
                      className="hidden"
                      disabled={isUploadingMat}
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        setIsUploadingMat(true);
                        const reader = new FileReader();
                        reader.onloadend = async () => {
                          const base64 = reader.result as string;
                          try {
                            const headers = await getClientAuthHeaders({ 'Content-Type': 'application/json' });
                            const res = await fetch(`/api/live/sessions/${session.id}/upload-material`, {
                              method: 'POST',
                              headers,
                              body: JSON.stringify({
                                fileName: file.name,
                                mimeType: file.type,
                                base64Data: base64,
                                title: file.name,
                              }),
                            });
                            const data = await res.json();
                            if (data.success && data.material) {
                              const updatedMats = [...(session.materials || []), data.material];
                              notifySessionUpdated({ ...session, materials: updatedMats });
                              selectMaterialToStage(data.material);
                              showNotice('تم رفع الملف وعرضه للطلاب بنجاح ✅', 'success');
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
                      }}
                    />
                  </label>
                </div>
              </div>
            )}
          </aside>
        )}

        {/* 2. Center Stage (Physical CENTER via order-2): Interactive Whiteboard / PDF / Image / Video + Annotation Layer */}
        <main
          className={`order-2 flex-1 flex flex-col relative overflow-hidden ${
            activeMode === 'whiteboard' && boardTheme === 'light' ? 'bg-slate-100' : 'bg-slate-950'
          }`}
        >
          <div
            ref={stageContainerRef}
            className={`flex-1 relative flex items-center justify-center overflow-hidden ${
              activeMode === 'whiteboard' && boardTheme === 'light' ? 'bg-white' : 'bg-slate-900/40'
            }`}
          >
            {/* Student Waiting Overlay if teacher has not started live broadcast yet */}
            {!isTeacher && sessionStatus !== 'live' && (
              <div className="absolute inset-0 z-50 bg-slate-950/95 backdrop-blur-md flex flex-col items-center justify-center p-6 text-center space-y-4">
                <div className="w-16 h-16 rounded-2xl bg-amber-500/20 border border-amber-400/40 flex items-center justify-center text-amber-300 shadow-xl">
                  <Radio className="w-8 h-8 animate-pulse text-amber-400" />
                </div>
                <div className="space-y-2 max-w-md">
                  <h3 className="text-lg sm:text-xl font-black text-white">
                    {sessionStatus === 'ended' ? 'انتهت الحصة المباشرة' : 'في انتظار بدء المعلمة للبث المباشر ⏳'}
                  </h3>
                  <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                    {sessionStatus === 'ended'
                      ? 'تم إنهاء هذه الحصة من قِبل المعلمة. شكراً لحضورك ومشاركتك!'
                      : 'المعلمة تقوم بتجهيز السبورة والمذكرات التفاعلية حالياً. ستفتح القاعة التفاعلية فوراً بمجرد ضغط المعلمة على زر بدء البث المباشر.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    leaveAgoraLiveRoom();
                    onBack();
                  }}
                  className="px-5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-black border border-white/20 transition-all cursor-pointer"
                >
                  العودة لصفحة الكورس
                </button>
              </div>
            )}

            {/* Whiteboard background when in whiteboard mode (Bright white by default, optional dark chalkboard) */}
            {activeMode === 'whiteboard' && (
              <div
                className={`absolute inset-0 transition-colors duration-200 ${
                  boardTheme === 'light'
                    ? 'bg-white bg-[radial-gradient(#cbd5e1_1px,transparent_1px)] [background-size:24px_24px]'
                    : 'bg-slate-950 bg-[radial-gradient(#1e293b_1px,transparent_1px)] [background-size:24px_24px]'
                }`}
              />
            )}

            {/* PDF Viewer Layer */}
            {activeMode === 'pdf' && activeMaterial && (
              <div className="absolute inset-0 flex flex-col items-center justify-center p-3 sm:p-4 bg-slate-900 overflow-hidden">
                {pdfFallbackIframe ? (
                  <iframe
                    src={`${activeMaterial.url}#page=${pdfPage}`}
                    title={activeMaterial.title}
                    className="w-full max-w-4xl flex-1 rounded-xl border border-slate-700 bg-white shadow-2xl"
                  />
                ) : (
                  <div
                    ref={stageScrollRef}
                    onScroll={handleStageScrollSync}
                    className="relative flex items-start justify-center w-full flex-1 overflow-auto rounded-xl shadow-2xl border border-slate-700 bg-slate-950/60 p-2"
                  >
                    {pdfLoading && (
                      <div className="absolute inset-0 flex items-center justify-center bg-slate-900/60 text-white text-xs font-bold z-10">
                        جاري تحميل صفحة {pdfPage}...
                      </div>
                    )}
                    <canvas ref={pdfCanvasRef} className="block bg-white rounded-lg shadow-xl shrink-0" />
                  </div>
                )}

                {/* Synced PDF Controls */}
                <div className="mt-2 h-11 bg-slate-950/90 border border-slate-800 rounded-xl px-4 flex items-center justify-between gap-4 text-xs text-white z-20 shrink-0">
                  <span className="font-bold">
                    صفحة {pdfPage} من {pdfTotalPages}
                  </span>
                  {isTeacher && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          const next = Math.max(1, pdfPage - 1);
                          setPdfPage(next);
                          sendWsMessage({
                            type: 'pdf:view',
                            syncState: { activeMode: 'pdf', activeMaterialId, pdfPage: next, zoom: zoomLevel, teacherCamSize },
                          });
                        }}
                        className="px-3 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 cursor-pointer font-bold"
                      >
                        السابق
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const next = Math.min(pdfTotalPages, pdfPage + 1);
                          setPdfPage(next);
                          sendWsMessage({
                            type: 'pdf:view',
                            syncState: { activeMode: 'pdf', activeMaterialId, pdfPage: next, zoom: zoomLevel, teacherCamSize },
                          });
                        }}
                        className="px-3 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 cursor-pointer font-bold"
                      >
                        التالي
                      </button>
                      <div className="h-4 w-px bg-slate-700 mx-1" />
                      <button
                        type="button"
                        onClick={() => {
                          const z = Math.max(0.6, Number((zoomLevel - 0.15).toFixed(2)));
                          setZoomLevel(z);
                          sendWsMessage({
                            type: 'pdf:view',
                            syncState: { activeMode: 'pdf', activeMaterialId, pdfPage, zoom: z, teacherCamSize },
                          });
                        }}
                        className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 cursor-pointer"
                        title="تصغير"
                      >
                        <ZoomOut className="w-3.5 h-3.5" />
                      </button>
                      <span className="font-mono text-[11px]">{Math.round(zoomLevel * 100)}%</span>
                      <button
                        type="button"
                        onClick={() => {
                          const z = Math.min(2.2, Number((zoomLevel + 0.15).toFixed(2)));
                          setZoomLevel(z);
                          sendWsMessage({
                            type: 'pdf:view',
                            syncState: { activeMode: 'pdf', activeMaterialId, pdfPage, zoom: z, teacherCamSize },
                          });
                        }}
                        className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 cursor-pointer"
                        title="تكبير"
                      >
                        <ZoomIn className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Image Layer with Synced Zoom & Scroll */}
            {activeMode === 'image' && activeMaterial && (
              <div className="absolute inset-0 flex flex-col items-center justify-center p-3 sm:p-4 bg-slate-950 overflow-hidden">
                <div
                  ref={stageScrollRef}
                  onScroll={handleStageScrollSync}
                  className="w-full flex-1 overflow-auto flex items-center justify-center rounded-xl border border-slate-800 bg-slate-950/70 p-2"
                >
                  <img
                    src={activeMaterial.url}
                    alt={activeMaterial.title}
                    style={{ transform: `scale(${zoomLevel})`, transformOrigin: 'center center' }}
                    className="max-w-full max-h-full object-contain rounded-xl shadow-2xl transition-transform duration-150"
                  />
                </div>
                {isTeacher && (
                  <div className="mt-2 h-10 bg-slate-900/90 border border-slate-800 rounded-xl px-3 flex items-center gap-2 text-xs text-white z-20 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        const z = Math.max(0.6, Number((zoomLevel - 0.15).toFixed(2)));
                        setZoomLevel(z);
                        sendWsMessage({
                          type: 'pdf:view',
                          syncState: { activeMode: 'image', activeMaterialId, pdfPage, zoom: z, teacherCamSize },
                        });
                      }}
                      className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 cursor-pointer"
                      title="تصغير الصورة"
                    >
                      <ZoomOut className="w-3.5 h-3.5" />
                    </button>
                    <span className="font-mono text-[11px]">{Math.round(zoomLevel * 100)}%</span>
                    <button
                      type="button"
                      onClick={() => {
                        const z = Math.min(2.2, Number((zoomLevel + 0.15).toFixed(2)));
                        setZoomLevel(z);
                        sendWsMessage({
                          type: 'pdf:view',
                          syncState: { activeMode: 'image', activeMaterialId, pdfPage, zoom: z, teacherCamSize },
                        });
                      }}
                      className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 cursor-pointer"
                      title="تكبير الصورة"
                    >
                      <ZoomIn className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Synced Video Layer */}
            {activeMode === 'video' && activeMaterial && (
              <div className="absolute inset-0 flex items-center justify-center p-4 bg-black z-10">
                <video
                  ref={videoPlayerRef}
                  src={activeMaterial.url}
                  controls={isTeacher}
                  playsInline
                  className="max-w-full max-h-full rounded-2xl shadow-2xl"
                  onLoadedMetadata={() => {
                    const p = pendingVideoSyncRef.current;
                    if (p && videoPlayerRef.current && !isTeacher) {
                      const elapsed = p.playing && p.updatedAt ? Math.max(0, (Date.now() - p.updatedAt) / 1000) : 0;
                      videoPlayerRef.current.currentTime = p.currentTime + elapsed;
                      if (p.playing) {
                        videoPlayerRef.current
                          .play()
                          .then(() => setVideoAutoplayBlocked(false))
                          .catch(() => setVideoAutoplayBlocked(true));
                      } else {
                        videoPlayerRef.current.pause();
                        setVideoAutoplayBlocked(false);
                      }
                      pendingVideoSyncRef.current = null;
                    }
                  }}
                  onPlay={() => {
                    if (isTeacher) {
                      sendWsMessage({
                        type: 'video:sync',
                        syncState: {
                          activeMode: 'video',
                          activeMaterialId,
                          videoPlaying: true,
                          videoCurrentTime: videoPlayerRef.current?.currentTime || 0,
                          videoUpdatedAt: Date.now(),
                        },
                      });
                    }
                  }}
                  onPause={() => {
                    if (isTeacher) {
                      sendWsMessage({
                        type: 'video:sync',
                        syncState: {
                          activeMode: 'video',
                          activeMaterialId,
                          videoPlaying: false,
                          videoCurrentTime: videoPlayerRef.current?.currentTime || 0,
                          videoUpdatedAt: Date.now(),
                        },
                      });
                    }
                  }}
                  onSeeked={() => {
                    if (isTeacher) {
                      sendWsMessage({
                        type: 'video:sync',
                        syncState: {
                          activeMode: 'video',
                          activeMaterialId,
                          videoPlaying: !videoPlayerRef.current?.paused,
                          videoCurrentTime: videoPlayerRef.current?.currentTime || 0,
                          videoUpdatedAt: Date.now(),
                        },
                      });
                    }
                  }}
                />
              </div>
            )}

            {/* Unified Transparent Annotation & Whiteboard Canvas (Overlays whiteboard, PDF & images!) */}
            {activeMode !== 'video' && (
              <canvas
                ref={canvasRef}
                onPointerDown={handleCanvasPointerDown}
                onPointerMove={handleCanvasPointerMove}
                onPointerUp={handleCanvasPointerUp}
                onPointerCancel={handleCanvasPointerUp}
                onPointerLeave={() => {
                  if (isTeacher && tool === 'laser') {
                    setLaserPos(null);
                    sendWsMessage({ type: 'laser:move', active: false });
                  }
                }}
                className={`absolute inset-0 w-full h-full z-10 touch-none ${
                  isTeacher ? 'cursor-crosshair' : 'pointer-events-none'
                }`}
              />
            )}

            {/* Live Laser Pointer Dot */}
            {laserPos && (
              <div
                style={{
                  left: `${laserPos.x * 100}%`,
                  top: `${laserPos.y * 100}%`,
                }}
                className="absolute -translate-x-1/2 -translate-y-1/2 w-5 h-5 rounded-full bg-rose-500/80 ring-4 ring-rose-400/40 shadow-[0_0_20px_#f43f5e] pointer-events-none z-20"
              />
            )}

                {videoAutoplayBlocked && activeMode === 'video' && !isTeacher && (
                  <button
                    type="button"
                    onClick={() => {
                      if (videoPlayerRef.current) {
                        videoPlayerRef.current
                          .play()
                          .then(() => setVideoAutoplayBlocked(false))
                          .catch(() => {});
                      }
                    }}
                    className="absolute bottom-6 left-1/2 -translate-x-1/2 z-40 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-black shadow-2xl cursor-pointer"
                  >
                    🔊 اضغط لتشغيل وسماع الفيديو
                  </button>
                )}

            {/* Main-Stage Screen Share Layer (Teacher or Student receiving screen share) */}
            {((isTeacher && screenSharing) || (!isTeacher && remoteScreenSharing && hasRemoteTeacherVideo)) && (
              <div className="absolute inset-0 z-25 bg-slate-950 flex flex-col items-center justify-center p-2 sm:p-4">
                <div
                  ref={screenShareStageRef}
                  className="w-full h-full rounded-2xl overflow-hidden border border-indigo-500/40 bg-black shadow-2xl [&_video]:!object-contain"
                />
                {isTeacher && (
                  <button
                    type="button"
                    onClick={() => stopScreenShare()}
                    className="absolute top-4 left-4 z-30 px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-black shadow-lg cursor-pointer"
                  >
                    إيقاف مشاركة الشاشة
                  </button>
                )}
              </div>
            )}

            {/* Floating Circular Teacher Camera (Top Right inside Stage) */}
            {teacherCamSize !== 'hidden' && !(isTeacher && screenSharing) && !(!isTeacher && remoteScreenSharing) && (
              <div
                className={`absolute z-30 transition-all duration-300 ${
                  teacherCamSize === 'fullscreen'
                    ? 'inset-4 sm:inset-8 rounded-3xl border-2 border-rose-500/80 bg-slate-950 shadow-2xl overflow-hidden'
                    : 'top-4 right-4 w-28 h-28 sm:w-36 sm:h-36 rounded-full border-[3px] border-rose-500 ring-4 ring-rose-500/25 bg-slate-900 shadow-2xl overflow-visible'
                }`}
              >
                {/* Keep Agora video mount div completely empty of React children so video track DOM is never clobbered */}
                <div
                  ref={teacherCamStageRef}
                  className={`w-full h-full bg-slate-900 overflow-hidden [&_video]:object-cover ${
                    teacherCamSize === 'fullscreen' ? 'rounded-3xl' : 'rounded-full'
                  }`}
                />

                {(isTeacher ? !camEnabled && !screenSharing : !hasRemoteTeacherVideo) && (
                  <div
                    className={`absolute inset-0 flex flex-col items-center justify-center gap-1 text-slate-300 font-bold text-[10px] sm:text-[11px] text-center px-2 pointer-events-none bg-slate-900/95 ${
                      teacherCamSize === 'fullscreen' ? 'rounded-3xl' : 'rounded-full'
                    }`}
                  >
                    <VideoOff className="w-5 h-5 text-slate-400" />
                    <span>
                      {agoraStatus === 'connecting'
                        ? 'جاري فتح الكاميرا...'
                        : isTeacher
                        ? 'الكاميرا مغلقة'
                        : 'في انتظار كاميرا المعلمة'}
                    </span>
                  </div>
                )}

                {isTeacher && (
                  <div
                    className={`absolute z-40 flex items-center gap-1 bg-slate-950/90 border border-slate-700 backdrop-blur-md rounded-full px-1.5 py-1 shadow-lg ${
                      teacherCamSize === 'fullscreen' ? 'top-3 left-3' : '-bottom-2 left-1/2 -translate-x-1/2'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        const next = teacherCamSize === 'corner' ? 'fullscreen' : 'corner';
                        setTeacherCamSize(next);
                        sendWsMessage({
                          type: 'teacher:cam',
                          syncState: { activeMode, activeMaterialId, pdfPage, zoom: zoomLevel, teacherCamSize: next },
                        });
                      }}
                      className="p-1 rounded-full text-white hover:bg-white/20 cursor-pointer"
                      title={teacherCamSize === 'corner' ? 'تكبير الكاميرا لملء الشاشة' : 'تصغير لدائرة عائمة'}
                    >
                      {teacherCamSize === 'corner' ? (
                        <Maximize2 className="w-3.5 h-3.5" />
                      ) : (
                        <Minimize2 className="w-3.5 h-3.5" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setTeacherCamSize('hidden');
                        sendWsMessage({
                          type: 'teacher:cam',
                          syncState: { activeMode, activeMaterialId, pdfPage, zoom: zoomLevel, teacherCamSize: 'hidden' },
                        });
                      }}
                      className="p-1 rounded-full text-rose-400 hover:bg-white/20 cursor-pointer"
                      title="إغلاق نافذة الكاميرا"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Student Self-Preview Camera when promoted as speaker */}
            {!isTeacher && raiseHandStatus === 'approved' && camEnabled && (
              <div className="absolute bottom-24 left-4 z-30 w-32 aspect-video rounded-xl overflow-hidden border-2 border-indigo-400 bg-slate-900 shadow-xl">
                <div ref={studentSelfCamRef} className="w-full h-full [&_video]:object-cover" />
              </div>
            )}

            {/* Approved Student Speaker Remote Video Tiles (Teacher view) */}
            {isTeacher && (
              <div
                ref={remoteSpeakerStageRef}
                className={`absolute bottom-4 left-4 z-30 flex items-center gap-2 flex-wrap max-w-[60%] ${
                  remoteSpeakerActive ? 'opacity-100' : 'opacity-0 pointer-events-none'
                }`}
              />
            )}

            {/* Session Ended Overlay for Students */}
            {!isTeacher && sessionStatus === 'ended' && (
              <div className="absolute inset-0 z-40 bg-slate-950/90 backdrop-blur-md flex flex-col items-center justify-center p-6 text-center space-y-4">
                <CheckCircle2 className="w-14 h-14 text-emerald-400" />
                <h2 className="text-xl font-black text-white">انتهت الحصة المباشرة</h2>
                <p className="text-xs sm:text-sm text-slate-300 max-w-md">
                  شكراً لحضوركِ وتفاعلكِ في حصة "{session.title}". يمكنك مغادرة الغرفة الآن.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    leaveAgoraLiveRoom();
                    onBack();
                  }}
                  className="px-6 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-black cursor-pointer"
                >
                  العودة إلى المنصة
                </button>
              </div>
            )}
          </div>

          {/* Teacher Whiteboard & Annotation Toolbar */}
          {isTeacher && activeMode !== 'video' && (
            <div className="min-h-14 bg-slate-900 border-t border-slate-800 px-3 py-2 flex items-center justify-center gap-2 z-30 shrink-0 flex-wrap">
              <div className="flex items-center gap-1 bg-slate-950 p-1 rounded-xl border border-slate-800">
                {(
                  [
                    { id: 'stroke', label: 'قلم', icon: PenTool },
                    { id: 'highlighter', label: 'تحديد', icon: Highlighter },
                    { id: 'rect', label: 'مربع', icon: Square },
                    { id: 'circle', label: 'دائرة', icon: Circle },
                    { id: 'arrow', label: 'سهم', icon: ArrowUpRight },
                    { id: 'laser', label: 'مؤشر ليزر', icon: Crosshair },
                    { id: 'eraser', label: 'ممحاة', icon: Eraser },
                  ] as const
                ).map((item) => {
                  const Icon = item.icon;
                  const active = tool === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setTool(item.id)}
                      className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer transition-all ${
                        active ? 'bg-rose-600 text-white shadow-sm' : 'text-slate-300 hover:bg-slate-800'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      <span className="hidden md:inline">{item.label}</span>
                    </button>
                  );
                })}
              </div>

              {/* Color Palette */}
              <div className="flex items-center gap-1.5 bg-slate-950 p-1.5 rounded-xl border border-slate-800">
                {['#0F172A', '#E31B23', '#2563EB', '#059669', '#D97706', '#7C3AED', '#FFFFFF'].map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setColor(c)}
                    style={{ backgroundColor: c }}
                    className={`w-5 h-5 rounded-full border-2 transition-transform cursor-pointer ${
                      color === c ? 'scale-115 border-amber-400 shadow-md' : 'border-slate-600'
                    }`}
                    title={c === '#0F172A' ? 'حبر أسود' : c === '#FFFFFF' ? 'حبر أبيض' : undefined}
                  />
                ))}
              </div>

              {/* Synced Whiteboard Background Toggle */}
              {activeMode === 'whiteboard' && (
                <button
                  type="button"
                  onClick={() => {
                    const nextTheme: 'light' | 'dark' = boardTheme === 'light' ? 'dark' : 'light';
                    setBoardTheme(nextTheme);
                    if (nextTheme === 'dark' && color === '#0F172A') setColor('#FFFFFF');
                    if (nextTheme === 'light' && color === '#FFFFFF') setColor('#0F172A');
                    sendWsMessage({
                      type: 'board:theme',
                      syncState: {
                        activeMode,
                        activeMaterialId,
                        pdfPage,
                        zoom: zoomLevel,
                        teacherCamSize,
                        boardTheme: nextTheme,
                      },
                    });
                  }}
                  className="px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-bold flex items-center gap-1 cursor-pointer border border-slate-700"
                  title={boardTheme === 'light' ? 'تحويل للسبورة الداكنة' : 'تحويل للسبورة البيضاء'}
                >
                  {boardTheme === 'light' ? (
                    <>
                      <Moon className="w-3.5 h-3.5 text-indigo-300" />
                      <span className="hidden sm:inline">داكنة</span>
                    </>
                  ) : (
                    <>
                      <Sun className="w-3.5 h-3.5 text-amber-300" />
                      <span className="hidden sm:inline">بيضاء</span>
                    </>
                  )}
                </button>
              )}

              {/* Stroke width */}
              <select
                value={strokeWidth}
                onChange={(e) => setStrokeWidth(Number(e.target.value))}
                className="bg-slate-950 border border-slate-800 rounded-xl px-2 py-1.5 text-[11px] font-bold text-slate-200"
                title="سُمك الخط"
              >
                <option value={2}>رفيع</option>
                <option value={4}>متوسط</option>
                <option value={7}>سميك</option>
              </select>

              <button
                type="button"
                onClick={handleUndoLastStroke}
                className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                title="تراجع"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>تراجع</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  const pk = currentPageKeyRef.current;
                  strokesRef.current = strokesRef.current.filter((el) => el.pageKey !== pk);
                  redrawCanvas();
                  sendWsMessage({ type: 'whiteboard:clear', pageKey: pk });
                }}
                className="px-3 py-1.5 rounded-xl bg-rose-600/20 hover:bg-rose-600/40 text-rose-300 border border-rose-500/40 text-[11px] font-black cursor-pointer"
              >
                مسح الصفحة
              </button>
            </div>
          )}
        </main>

        {/* 3. Right Sidebar (Physical RIGHT via order-1 in dir="rtl"): Teacher Management & Student Q&A */}
        {isTeacher ? (
          <aside
            className={`order-1 bg-slate-900 border-l border-slate-800 transition-all duration-300 flex flex-col z-20 shrink-0 ${
              rightSidebarOpen ? 'w-80' : 'w-12'
            }`}
          >
            <div className="p-2.5 border-b border-slate-800 flex items-center justify-between">
              {rightSidebarOpen && <span className="text-xs font-black text-white">إدارة الطلاب والمداخلات</span>}
              <button
                type="button"
                onClick={() => setRightSidebarOpen(!rightSidebarOpen)}
                className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
                title={rightSidebarOpen ? 'طي القائمة' : 'فتح إدارة الطلاب'}
              >
                {rightSidebarOpen ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
              </button>
            </div>

            {rightSidebarOpen && (
              <div className="flex-1 flex flex-col overflow-hidden">
                {/* Tabs */}
                <div className="grid grid-cols-3 border-b border-slate-800 bg-slate-950 text-center text-xs font-bold">
                  <button
                    type="button"
                    onClick={() => setActiveRightTab('requests')}
                    className={`py-2.5 cursor-pointer transition-colors ${
                      activeRightTab === 'requests'
                        ? 'bg-slate-900 text-rose-400 border-b-2 border-rose-500'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    الطلبات ({localRequests.filter((r) => r.status === 'pending').length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveRightTab('roster')}
                    className={`py-2.5 cursor-pointer transition-colors ${
                      activeRightTab === 'roster'
                        ? 'bg-slate-900 text-indigo-400 border-b-2 border-indigo-500'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    الحضور ({participantsRoster.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveRightTab('qa')}
                    className={`py-2.5 cursor-pointer transition-colors ${
                      activeRightTab === 'qa'
                        ? 'bg-slate-900 text-amber-400 border-b-2 border-amber-500'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    الأسئلة ({localQuestions.length})
                  </button>
                </div>

                <div className="flex-1 overflow-y-auto p-3 space-y-3">
                  {activeRightTab === 'requests' && (
                    <div className="space-y-2.5">
                      {localRequests.length === 0 ? (
                        <p className="text-xs text-slate-500 text-center py-6">
                          لا توجد طلبات مداخلة صوتية أو مرئية حالياً.
                        </p>
                      ) : (
                        localRequests.map((req) => {
                          const isApproved = approvedSpeakerIds.includes(req.studentId);
                          return (
                            <div
                              key={req.studentId}
                              className="p-3 rounded-2xl bg-slate-800/80 border border-slate-700 space-y-2.5"
                            >
                              <div className="flex items-center justify-between">
                                <span className="font-black text-xs text-white">{req.studentName}</span>
                                <span className="text-[10px] px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 font-bold">
                                  {req.requestType === 'av' ? 'كاميرا + مايك' : 'مداخلة صوتية'}
                                </span>
                              </div>

                              <div className="flex items-center gap-1.5 pt-1">
                                {isApproved ? (
                                  <button
                                    type="button"
                                    onClick={() => handleSpeakerDecision(req.studentId, 'revoke', req.requestType)}
                                    className="flex-1 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-black text-[11px] shadow-sm cursor-pointer"
                                  >
                                    إنهاء المداخلة وإعادته كمستمع
                                  </button>
                                ) : (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => handleSpeakerDecision(req.studentId, 'approve', req.requestType)}
                                      className="flex-1 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-[11px] shadow-sm cursor-pointer"
                                    >
                                      سماح بالحديث (Host)
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleSpeakerDecision(req.studentId, 'reject', req.requestType)}
                                      className="py-1.5 px-3 rounded-xl bg-slate-700 hover:bg-slate-600 text-white font-bold text-[11px] cursor-pointer"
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
                    </div>
                  )}

                  {activeRightTab === 'roster' && (
                    <div className="space-y-2">
                      {participantsRoster.length === 0 ? (
                        <p className="text-xs text-slate-500 text-center py-6">لا يوجد طلاب متصلون حالياً.</p>
                      ) : (
                        participantsRoster.map((p) => {
                          const isSpeaker = approvedSpeakerIds.includes(p.userId);
                          return (
                            <div
                              key={p.userId}
                              className="p-2.5 rounded-xl bg-slate-800/60 border border-slate-700 flex items-center justify-between gap-2 text-xs"
                            >
                              <div className="min-w-0">
                                <p className="font-bold text-white truncate">{p.userName}</p>
                                <span className="text-[10px] text-emerald-400">
                                  {isSpeaker ? 'متحدث الآن (Host)' : 'مستمع (Audience)'}
                                </span>
                              </div>
                              {isSpeaker && (
                                <button
                                  type="button"
                                  onClick={() => handleSpeakerDecision(p.userId, 'revoke')}
                                  className="px-2 py-1 rounded-lg bg-rose-600/80 hover:bg-rose-600 text-white text-[10px] font-black cursor-pointer"
                                >
                                  كتم
                                </button>
                              )}
                            </div>
                          );
                        })
                      )}
                    </div>
                  )}

                  {activeRightTab === 'qa' && (
                    <div className="space-y-2.5">
                      {localQuestions.length === 0 ? (
                        <p className="text-xs text-slate-500 text-center py-6">
                          لا توجد أسئلة خاصة من الطلاب حتى الآن.
                        </p>
                      ) : (
                        localQuestions.map((q) => (
                          <div
                            key={q.id}
                            className="p-3 rounded-2xl bg-slate-800/80 border border-slate-700 space-y-1"
                          >
                            <div className="flex items-center justify-between">
                              <span className="font-black text-xs text-amber-300">{q.studentName}</span>
                              <span className="text-[9px] text-slate-400">
                                {new Date(q.createdAt).toLocaleTimeString('ar-EG', {
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })}
                              </span>
                            </div>
                            <p className="text-xs text-slate-200 leading-relaxed">{q.text}</p>
                          </div>
                        ))
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}
          </aside>
        ) : (
          /* Student Isolated Focus View Bottom Control Bar + Private Q&A Drawer */
          <>
            {qaDrawerOpen && (
              <div className="absolute bottom-20 left-1/2 -translate-x-1/2 z-40 w-[92%] max-w-md bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl p-4 space-y-3">
                <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                  <span className="text-xs font-black text-white flex items-center gap-1.5">
                    <MessageSquare className="w-4 h-4 text-indigo-400" />
                    <span>سؤال خاص للمعلمة (لا يراه باقي الطلاب)</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setQaDrawerOpen(false)}
                    className="p-1 rounded-lg hover:bg-slate-800 text-slate-400 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {localQuestions.length > 0 && (
                  <div className="max-h-36 overflow-y-auto space-y-2 pr-1">
                    {localQuestions.map((q) => (
                      <div key={q.id} className="p-2.5 rounded-xl bg-slate-950 border border-slate-800 text-xs text-slate-200">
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
                    placeholder="اكتبي سؤالك للمعلمة هنا..."
                    className="flex-1 p-2.5 rounded-xl bg-slate-950 border border-slate-700 text-xs text-white focus:border-indigo-500 outline-none"
                  />
                  <button
                    type="submit"
                    disabled={isSendingQa || !qaInput.trim()}
                    className="px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-black flex items-center gap-1 cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>إرسال</span>
                  </button>
                </form>
              </div>
            )}

            {studentMaterialsOpen && (
              <div className="absolute bottom-20 left-1/2 -translate-x-1/2 z-40 w-[92%] max-w-md bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl p-4 space-y-3">
                <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                  <span className="text-xs font-black text-white flex items-center gap-1.5">
                    <FolderOpen className="w-4 h-4 text-amber-400" />
                    <span>محتويات وملفات الحصة ({(session.materials || []).length})</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setStudentMaterialsOpen(false)}
                    className="p-1 rounded-lg hover:bg-slate-800 text-slate-400 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                {(session.materials || []).length === 0 ? (
                  <p className="text-xs text-slate-400 text-center py-4">
                    تعرض المعلمة الشرح الآن مباشرة على السبورة التفاعلية أمامك.
                  </p>
                ) : (
                  <div className="max-h-56 overflow-y-auto space-y-2 pr-1">
                    {(session.materials || []).map((mat) => (
                      <div
                        key={mat.id}
                        className="p-2.5 rounded-xl bg-slate-950 border border-slate-800 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-black text-white truncate">{mat.title}</p>
                          <span className="text-[10px] text-slate-400">
                            {mat.type === 'pdf' ? 'ملف PDF' : mat.type === 'image' ? 'صورة / سبورة' : 'فيديو'}
                            {mat.fileSize ? ` • ${mat.fileSize}` : ''}
                          </span>
                        </div>
                        <a
                          href={mat.url}
                          target="_blank"
                          rel="noreferrer"
                          className="px-2.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-[11px] font-black shrink-0"
                        >
                          فتح
                        </a>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-40 bg-slate-900/95 backdrop-blur-md border border-white/15 px-3 sm:px-5 py-2.5 rounded-2xl shadow-2xl flex items-center gap-2 sm:gap-2.5 flex-wrap justify-center max-w-[96vw]">
              {/* Request Type Selector when idle */}
              {raiseHandStatus === 'idle' && (
                <button
                  type="button"
                  onClick={() => setStudentRequestType((prev) => (prev === 'audio' ? 'av' : 'audio'))}
                  className="px-2.5 py-2 rounded-xl bg-slate-950 border border-slate-700 text-[11px] font-bold text-slate-300 hover:text-white cursor-pointer"
                  title="نوع المداخلة المطلوبة"
                >
                  {studentRequestType === 'av' ? '🎙️📹 مايك + كاميرا' : '🎙️ مايك فقط'}
                </button>
              )}

              {/* Raise Hand Button */}
              <button
                type="button"
                disabled={raiseHandStatus === 'approved'}
                onClick={async () => {
                  const nextState = raiseHandStatus === 'idle' ? 'pending' : 'idle';
                  setRaiseHandStatus(nextState);
                  const headers = await getClientAuthHeaders({ 'Content-Type': 'application/json' });
                  await fetch(`/api/live/sessions/${session.id}/hand`, {
                    method: 'POST',
                    headers,
                    body: JSON.stringify({
                      action: nextState === 'pending' ? 'raise' : 'cancel',
                      requestType: studentRequestType,
                    }),
                  }).catch(() => {});
                  sendWsMessage({
                    type: nextState === 'pending' ? 'hand:raise' : 'hand:cancel',
                    requestType: studentRequestType,
                  });
                }}
                className={`px-3.5 py-2 rounded-xl font-black text-xs flex items-center gap-1.5 transition-all cursor-pointer shadow-md ${
                  raiseHandStatus === 'pending'
                    ? 'bg-amber-500 text-slate-950 animate-pulse'
                    : raiseHandStatus === 'approved'
                    ? 'bg-emerald-600 text-white cursor-default'
                    : 'bg-slate-800 hover:bg-slate-700 text-white border border-white/10'
                }`}
              >
                <Hand className="w-4 h-4" />
                <span>
                  {raiseHandStatus === 'pending'
                    ? 'في انتظار الموافقة...'
                    : raiseHandStatus === 'approved'
                    ? 'متحدث مفعّل'
                    : 'رفع اليد للمداخلة'}
                </span>
              </button>

              {/* Locked Mic indicator / toggle (Locked in gray until Teacher approves) */}
              <button
                type="button"
                disabled={raiseHandStatus !== 'approved'}
                onClick={async () => {
                  if (localAudioTrackRef.current) {
                    const next = !micEnabled;
                    await localAudioTrackRef.current.setEnabled(next);
                    setMicEnabled(next);
                  } else if (agoraClientRef.current) {
                    try {
                      const micTrack = await AgoraRTC.createMicrophoneAudioTrack({ encoderConfig: 'speech_standard' });
                      localAudioTrackRef.current = micTrack;
                      await agoraClientRef.current.publish([micTrack]);
                      setMicEnabled(true);
                    } catch {}
                  }
                }}
                className={`px-3 py-2 rounded-xl border text-xs font-bold flex items-center gap-1.5 transition-all ${
                  raiseHandStatus !== 'approved'
                    ? 'bg-slate-800/70 text-slate-500 border-slate-700/70 cursor-not-allowed opacity-75'
                    : micEnabled
                    ? 'bg-emerald-600 text-white border-emerald-500 cursor-pointer'
                    : 'bg-rose-600 text-white border-rose-500 cursor-pointer'
                }`}
                title={
                  raiseHandStatus !== 'approved'
                    ? 'المايك مقفل افتراضياً لتوفير التركيز — اطلب المداخلة أولاً'
                    : 'كتم / تشغيل المايك'
                }
              >
                {raiseHandStatus !== 'approved' ? (
                  <Lock className="w-4 h-4" />
                ) : micEnabled ? (
                  <Mic className="w-4 h-4" />
                ) : (
                  <MicOff className="w-4 h-4" />
                )}
                <span className="hidden sm:inline">
                  {raiseHandStatus !== 'approved' ? 'المايك مقفل 🔒' : micEnabled ? 'المايك مفتوح' : 'المايك مكتوم'}
                </span>
              </button>

              {/* Locked Camera indicator / toggle (Locked in gray until Teacher approves) */}
              <button
                type="button"
                disabled={raiseHandStatus !== 'approved'}
                onClick={async () => {
                  if (localVideoTrackRef.current) {
                    const next = !camEnabled;
                    await localVideoTrackRef.current.setEnabled(next);
                    setCamEnabled(next);
                  } else if (agoraClientRef.current) {
                    try {
                      const camTrack = await AgoraRTC.createCameraVideoTrack({ encoderConfig: '480p_1' });
                      localVideoTrackRef.current = camTrack;
                      await agoraClientRef.current.publish([camTrack]);
                      setCamEnabled(true);
                      setTimeout(() => {
                        if (studentSelfCamRef.current && localVideoTrackRef.current) {
                          studentSelfCamRef.current.innerHTML = '';
                          localVideoTrackRef.current.play(studentSelfCamRef.current);
                        }
                      }, 50);
                    } catch {
                      showNotice('تعذر تشغيل الكاميرا. تأكد من صلاحيات المتصفح.', 'error');
                    }
                  }
                }}
                className={`px-3 py-2 rounded-xl border text-xs font-bold flex items-center gap-1.5 transition-all ${
                  raiseHandStatus !== 'approved'
                    ? 'bg-slate-800/70 text-slate-500 border-slate-700/70 cursor-not-allowed opacity-75'
                    : camEnabled
                    ? 'bg-indigo-600 text-white border-indigo-500 cursor-pointer'
                    : 'bg-slate-700 text-slate-200 border-slate-600 cursor-pointer'
                }`}
                title={
                  raiseHandStatus !== 'approved'
                    ? 'الكاميرا مقفلة افتراضياً — تتفعل عند موافقة المعلمة'
                    : 'تشغيل / إيقاف الكاميرا'
                }
              >
                {raiseHandStatus !== 'approved' ? (
                  <Lock className="w-4 h-4" />
                ) : camEnabled ? (
                  <VideoIcon className="w-4 h-4" />
                ) : (
                  <VideoOff className="w-4 h-4" />
                )}
                <span className="hidden sm:inline">
                  {raiseHandStatus !== 'approved' ? 'الكاميرا مقفلة 🔒' : camEnabled ? 'الكاميرا تعمل' : 'الكاميرا مغلقة'}
                </span>
              </button>

              {/* Student Materials Bag Button */}
              <button
                type="button"
                onClick={() => {
                  setStudentMaterialsOpen((v) => !v);
                  setQaDrawerOpen(false);
                }}
                className="px-3 py-2 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 text-amber-200 text-xs font-black flex items-center gap-1.5 cursor-pointer"
              >
                <FolderOpen className="w-4 h-4 text-amber-300" />
                <span>المحتوى ({(session.materials || []).length})</span>
              </button>

              {/* Inline Private Q&A Button */}
              <button
                type="button"
                onClick={() => {
                  setQaDrawerOpen((v) => !v);
                  setStudentMaterialsOpen(false);
                }}
                className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-black flex items-center gap-1.5 cursor-pointer shadow-lg shadow-indigo-600/30"
              >
                <MessageSquare className="w-4 h-4" />
                <span>سؤال للمعلمة</span>
              </button>
            </div>
          </>
        )}
      </div>

      {/* Dynamic Moving Anti-Tamper Watermark for Students */}
      {!isTeacher && (
        <div className="absolute inset-0 pointer-events-none select-none z-[99999] overflow-hidden opacity-20">
          <div
            className={`absolute transition-all duration-1000 ease-in-out transform -rotate-12 text-base sm:text-2xl font-black text-white whitespace-nowrap tracking-widest drop-shadow ${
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
