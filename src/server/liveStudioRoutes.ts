import type express from 'express';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

export interface LiveRoomDeps {
  verifyCloudAuthToken: express.RequestHandler;
  requireRestrictedTeacher: express.RequestHandler;
  verifyBearerTokenStrict: (token: string) => Promise<any>;
  fetchCloudDocData: (docName: string) => Promise<any | null>;
  syncToCloudRest: (docName: string, data: any) => Promise<boolean>;
  appendServerNotification?: (notification: any) => Promise<void>;
  getSupabaseServerConfig: () => { url: string; anonKey: string; serviceRoleKey: string; key: string };
  readDiskCourses: () => any[];
  fetchCloudCourses?: () => Promise<any[] | null>;
  readDiskUsers: () => any[];
  findUserByPhoneOrEmail: (identifier: string) => Promise<any>;
  matchesPhone: (a: string, b: string) => boolean;
  readDeletedIds?: () => { liveSessions?: string[]; courses?: string[]; lessons?: string[]; videos?: string[]; [key: string]: any };
  addDeletedId?: (type: 'liveSessions' | 'courses' | 'users' | 'videos' | 'exams' | 'lessons' | 'notifications' | 'coupons' | 'bundles', id: string) => void;
}

const DATA_DIR = path.join(process.cwd(), 'data');
const LIVE_SESSIONS_FILE = path.join(DATA_DIR, 'live_sessions.json');
const LIVE_MATERIALS_DIR = path.join(DATA_DIR, 'live_materials');
const LIVE_STROKES_DIR = path.join(DATA_DIR, 'live_strokes');

const ALLOWED_MATERIAL_EXTENSIONS: Record<string, { type: 'pdf' | 'image' | 'video'; mime: string }> = {
  '.pdf': { type: 'pdf', mime: 'application/pdf' },
  '.png': { type: 'image', mime: 'image/png' },
  '.jpg': { type: 'image', mime: 'image/jpeg' },
  '.jpeg': { type: 'image', mime: 'image/jpeg' },
  '.webp': { type: 'image', mime: 'image/webp' },
  '.mp4': { type: 'video', mime: 'video/mp4' },
  '.webm': { type: 'video', mime: 'video/webm' },
};

function ensureDirs() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(LIVE_MATERIALS_DIR)) fs.mkdirSync(LIVE_MATERIALS_DIR, { recursive: true });
  if (!fs.existsSync(LIVE_STROKES_DIR)) fs.mkdirSync(LIVE_STROKES_DIR, { recursive: true });
}

let inMemorySessionsCache: any[] | null = null;
const dirtyLocalSessionIds = new Set<string>();
const locallyDeletedSessionIds = new Set<string>();

function readDiskLiveSessions(): any[] {
  try {
    ensureDirs();
    if (fs.existsSync(LIVE_SESSIONS_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(LIVE_SESSIONS_FILE, 'utf8'));
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {}
  return inMemorySessionsCache || [];
}

function writeDiskLiveSessions(list: any[]) {
  inMemorySessionsCache = list;
  try {
    ensureDirs();
    fs.writeFileSync(LIVE_SESSIONS_FILE, JSON.stringify(list, null, 2), 'utf8');
  } catch {}
}

export async function loadAllLiveSessions(
  deps: Pick<LiveRoomDeps, 'fetchCloudDocData'> &
    Partial<Pick<LiveRoomDeps, 'syncToCloudRest' | 'readDeletedIds'>>
): Promise<any[]> {
  const localDeleted = deps.readDeletedIds?.()?.liveSessions || [];
  const deletedSet = new Set<string>([
    ...Array.from(locallyDeletedSessionIds),
    ...(Array.isArray(localDeleted) ? localDeleted.map(String) : []),
  ]);

  const disk = readDiskLiveSessions().filter((s) => s?.id && !deletedSet.has(String(s.id)));
  try {
    const [cloud, cloudDeletedDoc] = await Promise.all([
      deps.fetchCloudDocData('live_sessions'),
      deps.fetchCloudDocData('deleted_ids').catch(() => null),
    ]);
    if (Array.isArray(cloudDeletedDoc?.liveSessions)) {
      for (const id of cloudDeletedDoc.liveSessions) {
        if (id) deletedSet.add(String(id));
      }
    }
    if (Array.isArray(cloud)) {
      const mergedMap = new Map<string, any>();
      for (const s of cloud) {
        if (s?.id && !deletedSet.has(String(s.id))) {
          mergedMap.set(String(s.id), s);
        }
      }
      // Keep disk-only sessions ONLY if created/modified locally when cloud sync had failed (dirtyLocalSessionIds)
      for (const s of disk) {
        const sid = String(s?.id || '');
        if (sid && !deletedSet.has(sid) && !mergedMap.has(sid) && dirtyLocalSessionIds.has(sid)) {
          mergedMap.set(sid, s);
        }
      }
      const merged = Array.from(mergedMap.values()).sort(
        (a, b) => Date.parse(b.createdAt || '') - Date.parse(a.createdAt || '')
      );
      const cloudIds = new Set(cloud.filter((s: any) => s?.id).map((s: any) => String(s.id)));
      const hasPendingDirtyUpload = merged.some((s) => s?.id && !cloudIds.has(String(s.id)) && dirtyLocalSessionIds.has(String(s.id)));
      if (hasPendingDirtyUpload && deps.syncToCloudRest) {
        const migrated = await deps.syncToCloudRest('live_sessions', merged).catch(() => false);
        if (migrated) {
          merged.forEach((s) => s?.id && dirtyLocalSessionIds.delete(String(s.id)));
        }
      }
      writeDiskLiveSessions(merged);
      return merged;
    }
  } catch {}
  return disk;
}

async function saveAllLiveSessions(
  deps: Pick<LiveRoomDeps, 'syncToCloudRest'>,
  list: any[],
  touchedId?: string
): Promise<boolean> {
  writeDiskLiveSessions(list);
  if (touchedId) dirtyLocalSessionIds.add(String(touchedId));
  const synced = await deps.syncToCloudRest('live_sessions', list).catch(() => false);
  if (synced) {
    if (touchedId) dirtyLocalSessionIds.delete(String(touchedId));
    dirtyLocalSessionIds.clear();
  } else {
    console.warn('[LiveSessions] Saved locally to disk; cloud sync skipped.');
  }
  return synced;
}

export function sanitizeSessionForCaller(session: any, userId: string, isStaff: boolean) {
  if (!session) return session;
  if (isStaff) return session;
  const uid = String(userId || '').trim();
  const bookings = Array.isArray(session.bookings) ? session.bookings : [];
  const myBooking = bookings.find((b: any) => String(b.studentId || '') === uid);
  const requests = Array.isArray(session.raiseHandRequests) ? session.raiseHandRequests : [];
  const myRequests = requests.filter((r: any) => String(r.studentId || '') === uid);
  const questions = Array.isArray(session.privateQuestions) ? session.privateQuestions : [];
  const myQuestions = questions.filter((q: any) => String(q.studentId || '') === uid);
  const approvedIds = Array.isArray(session.approvedSpeakerIds) ? session.approvedSpeakerIds : [];

  return {
    id: session.id,
    courseId: session.courseId,
    courseTitle: session.courseTitle,
    lessonVideoId: session.lessonVideoId,
    title: session.title,
    description: session.description,
    teacherId: session.teacherId,
    teacherName: session.teacherName,
    scheduledAt: session.scheduledAt,
    durationMinutes: session.durationMinutes,
    agoraChannel: session.agoraChannel,
    status: session.status,
    materials: Array.isArray(session.materials) ? session.materials : [],
    bookings: myBooking ? [myBooking] : [],
    isBookedByMe: Boolean(myBooking),
    approvedSpeakerIds: approvedIds,
    raiseHandRequests: myRequests,
    privateQuestions: myQuestions,
    syncState: session.syncState || null,
    createdAt: session.createdAt,
    updatedAt: session.updatedAt,
  };
}

// Authoritative server-side WebSocket Room Hub (Node/Express mode)
interface RoomSocketClient {
  ws: any;
  userId: string;
  userName: string;
  userPhone?: string;
  isStaff: boolean;
}

const roomClients = new Map<string, Set<RoomSocketClient>>();
const roomStrokes = new Map<string, any[]>();
const roomSyncState = new Map<string, any>();
const strokeSaveTimers = new Map<string, ReturnType<typeof setTimeout>>();

function getSessionStrokesFile(sessionId: string): string {
  const safe = String(sessionId || 'default').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80);
  return path.join(LIVE_STROKES_DIR, `${safe}.json`);
}

function loadSessionStrokes(sessionId: string): any[] {
  if (roomStrokes.has(sessionId)) return roomStrokes.get(sessionId) || [];
  try {
    ensureDirs();
    const file = getSessionStrokesFile(sessionId);
    if (fs.existsSync(file)) {
      const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (Array.isArray(parsed)) {
        roomStrokes.set(sessionId, parsed);
        return parsed;
      }
    }
  } catch {}
  return [];
}

function scheduleSaveSessionStrokes(sessionId: string) {
  const prevTimer = strokeSaveTimers.get(sessionId);
  if (prevTimer) clearTimeout(prevTimer);
  const t = setTimeout(() => {
    strokeSaveTimers.delete(sessionId);
    try {
      ensureDirs();
      const arr = roomStrokes.get(sessionId) || [];
      fs.writeFileSync(getSessionStrokesFile(sessionId), JSON.stringify(arr), 'utf8');
    } catch {}
  }, 800);
  strokeSaveTimers.set(sessionId, t);
}

function broadcastRoomEvent(
  sessionId: string,
  payload: any,
  opts?: { teacherOnly?: boolean; excludeWs?: any }
) {
  const set = roomClients.get(sessionId);
  if (!set || set.size === 0) return;
  const serialized = JSON.stringify(payload);
  for (const client of set) {
    if (opts?.excludeWs && client.ws === opts.excludeWs) continue;
    if (opts?.teacherOnly && !client.isStaff) continue;
    if (client.ws.readyState === 1) {
      try {
        client.ws.send(serialized);
      } catch {}
    }
  }
}

function broadcastTeacherPresence(sessionId: string) {
  const set = roomClients.get(sessionId);
  if (!set) return;
  const rosterMap = new Map<string, { userId: string; userName: string; userPhone?: string; isStaff: boolean }>();
  for (const c of set) {
    rosterMap.set(c.userId, {
      userId: c.userId,
      userName: c.userName,
      userPhone: c.userPhone,
      isStaff: c.isStaff,
    });
  }
  const participants = Array.from(rosterMap.values()).filter((p) => !p.isStaff);
  broadcastRoomEvent(
    sessionId,
    { type: 'presence:sync', participants },
    { teacherOnly: true }
  );
}

export async function handleLiveRoomWsUpgrade(
  wss: any,
  req: any,
  socket: any,
  head: any,
  deps: LiveRoomDeps
) {
  try {
    const parsed = new URL(String(req.url || ''), 'http://localhost');
    const sessionId = String(parsed.searchParams.get('sessionId') || '').trim();
    const authToken = String(parsed.searchParams.get('authToken') || '').trim();
    const fallbackUid = String(parsed.searchParams.get('userId') || '').trim();
    const userName = String(parsed.searchParams.get('userName') || 'مشارك').trim().slice(0, 80);
    const userPhone = String(parsed.searchParams.get('userPhone') || '').trim().slice(0, 30);

    if (!sessionId) {
      socket.write('HTTP/1.1 400 Bad Request\r\n\r\n');
      socket.destroy();
      return;
    }

    let verifiedUser: any = null;
    if (authToken) {
      verifiedUser = await deps.verifyBearerTokenStrict(authToken);
    }
    const userId = String(verifiedUser?.uid || verifiedUser?.id || fallbackUid || '').trim();
    if (!userId) {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
      socket.destroy();
      return;
    }

    const isStaff = Boolean(
      verifiedUser &&
        (verifiedUser.role === 'teacher' ||
          verifiedUser.role === 'admin' ||
          verifiedUser.role === 'assistant' ||
          verifiedUser.admin === true)
    );

    const sessions = await loadAllLiveSessions(deps);
    const session = sessions.find((s) => s.id === sessionId);

    wss.handleUpgrade(req, socket, head, (ws: any) => {
      if (!roomClients.has(sessionId)) roomClients.set(sessionId, new Set());
      const client: RoomSocketClient = {
        ws,
        userId,
        userName: verifiedUser?.name || userName,
        userPhone: verifiedUser?.phone_number || userPhone,
        isStaff,
      };
      roomClients.get(sessionId)!.add(client);

      const initialSync = roomSyncState.get(sessionId) || session?.syncState || null;
      const initialStrokes = loadSessionStrokes(sessionId);

      try {
        ws.send(
          JSON.stringify({
            type: 'room:init',
            sessionId,
            status: session?.status || 'scheduled',
            syncState: initialSync,
            strokes: initialStrokes,
            approvedSpeakerIds: Array.isArray(session?.approvedSpeakerIds) ? session.approvedSpeakerIds : [],
            ...(isStaff
              ? {
                  raiseHandRequests: Array.isArray(session?.raiseHandRequests) ? session.raiseHandRequests : [],
                  privateQuestions: Array.isArray(session?.privateQuestions) ? session.privateQuestions : [],
                }
              : {}),
          })
        );
      } catch {}

      broadcastTeacherPresence(sessionId);

      const pingTimer = setInterval(() => {
        if (ws.readyState === 1) {
          try { ws.ping(); } catch {}
        }
      }, 25000);

      ws.on('message', async (raw: any) => {
        try {
          const msg = JSON.parse(String(raw || '{}'));
          if (!msg || typeof msg.type !== 'string') return;

          // Teacher-only state synchronization commands
          if (
            [
              'stage:material',
              'pdf:view',
              'video:sync',
              'teacher:cam',
              'teacher:screen',
              'board:theme',
              'whiteboard:stroke-start',
              'whiteboard:stroke-delta',
              'whiteboard:stroke',
              'whiteboard:erase',
              'whiteboard:clear',
              'whiteboard:undo',
              'laser:move',
              'hand:decision',
              'session:status',
              'session:ended',
            ].includes(msg.type)
          ) {
            if (!client.isStaff) return; // Enforce server role authorization

            if (msg.type === 'whiteboard:stroke-start' && msg.element?.id) {
              const arr = loadSessionStrokes(sessionId);
              const idx = arr.findIndex((item) => item.id === msg.element.id);
              if (idx >= 0) {
                arr[idx] = msg.element;
              } else {
                arr.push(msg.element);
                if (arr.length > 2500) arr.shift();
              }
              roomStrokes.set(sessionId, arr);
              scheduleSaveSessionStrokes(sessionId);
            } else if (msg.type === 'whiteboard:stroke-delta' && msg.id && Array.isArray(msg.points)) {
              const arr = loadSessionStrokes(sessionId);
              const target = arr.find((item) => item.id === msg.id);
              if (!target) {
                arr.push({
                  id: msg.id,
                  pageKey: msg.pageKey || 'whiteboard_main_1',
                  kind: msg.kind || 'stroke',
                  color: msg.color || '#0F172A',
                  strokeWidth: msg.strokeWidth || 3,
                  points: [...msg.points],
                });
                if (arr.length > 2500) arr.shift();
              } else if (msg.replacePoints) {
                target.points = [...msg.points];
              } else {
                target.points.push(...msg.points);
              }
              roomStrokes.set(sessionId, arr);
              scheduleSaveSessionStrokes(sessionId);
            } else if (msg.type === 'whiteboard:stroke' && msg.element?.id) {
              const arr = loadSessionStrokes(sessionId);
              const idx = arr.findIndex((item) => item.id === msg.element.id);
              if (idx >= 0) {
                arr[idx] = msg.element;
              } else {
                arr.push(msg.element);
                if (arr.length > 2500) arr.shift();
              }
              roomStrokes.set(sessionId, arr);
              scheduleSaveSessionStrokes(sessionId);
            } else if (msg.type === 'whiteboard:erase' && msg.elementId) {
              const arr = loadSessionStrokes(sessionId);
              roomStrokes.set(
                sessionId,
                arr.filter((item) => item.id !== msg.elementId)
              );
              scheduleSaveSessionStrokes(sessionId);
            } else if (msg.type === 'whiteboard:undo' && msg.elementId) {
              const arr = loadSessionStrokes(sessionId);
              roomStrokes.set(
                sessionId,
                arr.filter((item) => item.id !== msg.elementId)
              );
              scheduleSaveSessionStrokes(sessionId);
            } else if (msg.type === 'whiteboard:clear') {
              const arr = loadSessionStrokes(sessionId);
              const pageKey = msg.pageKey ? String(msg.pageKey) : '';
              roomStrokes.set(
                sessionId,
                pageKey ? arr.filter((item) => item.pageKey !== pageKey) : []
              );
              scheduleSaveSessionStrokes(sessionId);
            } else if (
              ['stage:material', 'pdf:view', 'video:sync', 'teacher:cam', 'teacher:screen', 'board:theme'].includes(msg.type) &&
              msg.syncState
            ) {
              const prevState = roomSyncState.get(sessionId) || {};
              roomSyncState.set(sessionId, { ...prevState, ...msg.syncState });
            }

            broadcastRoomEvent(sessionId, msg, { excludeWs: ws });
            return;
          }

          // Student -> Teacher private events
          if (msg.type === 'hand:raise' || msg.type === 'hand:cancel') {
            broadcastRoomEvent(
              sessionId,
              {
                ...msg,
                studentId: client.userId,
                studentName: client.userName,
                studentPhone: client.userPhone,
              },
              { teacherOnly: true }
            );
            return;
          }

          if (msg.type === 'qa:ask' && typeof msg.text === 'string' && msg.text.trim()) {
            broadcastRoomEvent(
              sessionId,
              {
                type: 'qa:ask',
                question: {
                  id: String(msg.id || `qa_${Date.now()}`),
                  studentId: client.userId,
                  studentName: client.userName,
                  studentPhone: client.userPhone,
                  text: msg.text.trim().slice(0, 600),
                  createdAt: new Date().toISOString(),
                },
              },
              { teacherOnly: true }
            );
          }
        } catch {}
      });

      ws.on('close', () => {
        clearInterval(pingTimer);
        roomClients.get(sessionId)?.delete(client);
        broadcastTeacherPresence(sessionId);
      });
    });
  } catch {
    try {
      socket.destroy();
    } catch {}
  }
}

export function registerLiveStudioRoutes(app: express.Application, deps: LiveRoomDeps) {
  const isUserStaff = (u: any) => {
    if (!u) return false;
    const em = String(u.email || '').trim().toLowerCase();
    const uid = String(u.uid || u.id || '').trim();
    return Boolean(
      u.role === 'teacher' ||
        u.role === 'admin' ||
        u.role === 'assistant' ||
        u.isAssistant === true ||
        u.admin === true ||
        em === 'almtflsft@gmail.com' ||
        em === 'hos098sam@gmail.com' ||
        em === 'ho1029ssam@gmail.com' ||
        uid === '8595150a-1437-4d41-83fc-e0a3a3c1989f' ||
        uid === 'teacher-1791139743075'
    );
  };

  const isPlatformOwnerTeacherOrAdmin = (u: any) => {
    if (!u) return false;
    const em = String(u.email || '').trim().toLowerCase();
    const uid = String(u.uid || u.id || '').trim();
    return Boolean(
      u.admin === true ||
        u.role === 'admin' ||
        u.role === 'teacher' ||
        em === 'almtflsft@gmail.com' ||
        em === 'hos098sam@gmail.com' ||
        em === 'ho1029ssam@gmail.com' ||
        uid === '8595150a-1437-4d41-83fc-e0a3a3c1989f' ||
        uid === 'teacher-1791139743075'
    );
  };

  const resolveAllCourses = async (): Promise<any[]> => {
    const disk = deps.readDiskCourses() || [];
    if (!deps.fetchCloudCourses) return disk;
    try {
      const cloud = await deps.fetchCloudCourses();
      if (!Array.isArray(cloud) || cloud.length === 0) return disk;
      const map = new Map<string, any>();
      for (const c of disk) {
        if (c?.id) map.set(String(c.id), c);
      }
      for (const c of cloud) {
        if (c?.id) map.set(String(c.id), c);
      }
      return Array.from(map.values());
    } catch {
      return disk;
    }
  };

  // 1. List live sessions (students receive isolated view without attendee rosters or others' Q&As)
  app.get('/api/live/sessions', deps.verifyCloudAuthToken, async (req: any, res) => {
    try {
      const courseId = String(req.query.courseId || '').trim();
      const sessionIdParam = String(req.query.id || '').trim();
      const u = req.user;
      const uid = String(u?.uid || u?.id || '').trim();
      const staff = isUserStaff(u);

      const [all, allCourses] = await Promise.all([loadAllLiveSessions(deps), resolveAllCourses()]);
      const courseById = new Map<string, any>();
      const liveEligibleCourseIds = new Set<string>();
      for (const c of allCourses) {
        if (!c?.id) continue;
        const cid = String(c.id);
        courseById.set(cid, c);
        const hasAgora = (c.lessons || []).some((l: any) =>
          (l?.videos || []).some((v: any) => v?.sourceType === 'agora' || String(v?.url || '').startsWith('agora://'))
        );
        if (c.deliveryMode === 'live' || hasAgora) {
          liveEligibleCourseIds.add(cid);
        }
      }

      let filtered = all;
      if (sessionIdParam) {
        filtered = filtered.filter(
          (s) => s && (String(s.id) === sessionIdParam || String(s.agoraChannel || '') === sessionIdParam)
        );
      }
      if (courseId) {
        filtered = filtered.filter((s) => s && String(s.courseId) === courseId);
      }
      if (!staff) {
        filtered = filtered.filter((s) => s && liveEligibleCourseIds.has(String(s.courseId || '')));
        const enrolled = Array.isArray(u?.enrolledCourseIds) ? u.enrolledCourseIds.map(String) : [];
        filtered = filtered.filter((s) => {
          const cid = String(s.courseId || '');
          const courseObj = courseById.get(cid);
          const isFree = Number(courseObj?.price || 0) === 0;
          return enrolled.includes(cid) || isFree;
        });
      }
      const output = filtered.map((s) => sanitizeSessionForCaller(s, uid, staff));

      return res.json({ success: true, sessions: output });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || 'تعذر تحميل الحصص المباشرة.' });
    }
  });

  // 2. Create or update scheduled live session + materials (Teacher / Admin)
  app.post('/api/live/sessions', deps.verifyCloudAuthToken, deps.requireRestrictedTeacher, async (req: any, res) => {
    try {
      const u = req.user;
      const body = req.body || {};
      const title = String(body.title || '').trim();
      const courseId = String(body.courseId || '').trim();
      if (!title || !courseId) {
        return res.status(400).json({ success: false, error: 'عنوان الحصة واختيار الكورس مطلوبان.' });
      }

      const allCourses = await resolveAllCourses();
      const course = allCourses.find((c: any) => String(c.id) === courseId);
      const hasAgoraVideo = (course?.lessons || []).some((l: any) =>
        (l.videos || []).some((v: any) => v.sourceType === 'agora' || String(v.url || '').startsWith('agora://'))
      );
      if (!course || (course.deliveryMode !== 'live' && !hasAgoraVideo)) {
        return res.status(403).json({ success: false, error: 'يمكن جدولة الحصص في كورس مباشر أو يحتوي على حصص بث مباشر.' });
      }
      const isPlatformOwner = isPlatformOwnerTeacherOrAdmin(u);
      const teacherId = String(u?.uid || u?.id || '');
      if (
        !isPlatformOwner &&
        !isUserStaff(u) &&
        course.instructorId &&
        String(course.instructorId) !== teacherId &&
        course.instructor !== u?.name &&
        course.teacherName !== u?.name
      ) {
        return res.status(403).json({ success: false, error: 'يمكنك جدولة حصص الكورسات التابعة لك فقط.' });
      }
      const sessions = await loadAllLiveSessions(deps);
      const requestedChannel = body.agoraChannel
        ? String(body.agoraChannel).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 60)
        : '';
      const requestedLessonVideoId = body.lessonVideoId ? String(body.lessonVideoId).trim() : '';
      const requestedStatus = ['scheduled', 'live', 'ended'].includes(body.status) ? body.status : undefined;
      const existingIdx = body.id
        ? sessions.findIndex((s) => s.id === String(body.id))
        : requestedLessonVideoId
        ? sessions.findIndex((s) => s.courseId === courseId && s.lessonVideoId === requestedLessonVideoId)
        : requestedChannel
        ? sessions.findIndex((s) => s.courseId === courseId && s.agoraChannel === requestedChannel)
        : -1;
      const nowIso = new Date().toISOString();

      if (existingIdx >= 0) {
        const prev = sessions[existingIdx];
        const updated = {
          ...prev,
          title,
          courseId,
          courseTitle: String(body.courseTitle || prev.courseTitle || course.title || '').trim(),
          description: String(body.description || prev.description || '').trim(),
          scheduledAt: String(body.scheduledAt || prev.scheduledAt || nowIso),
          durationMinutes: Math.max(15, Number(body.durationMinutes) || prev.durationMinutes || 60),
          ...(requestedChannel ? { agoraChannel: requestedChannel } : {}),
          ...(requestedLessonVideoId ? { lessonVideoId: requestedLessonVideoId } : {}),
          ...(requestedStatus ? { status: requestedStatus } : {}),
          materials: Array.isArray(body.materials) ? body.materials : prev.materials || [],
          updatedAt: nowIso,
        };
        sessions[existingIdx] = updated;
        await saveAllLiveSessions(deps, sessions);
        return res.json({ success: true, session: updated });
      }

      const id = `live_${Date.now()}_${crypto.randomUUID().slice(0, 6)}`;
      const safeChannel =
        requestedChannel ||
        `room_${courseId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 24)}_${Date.now().toString(36)}`;
      const created = {
        id,
        courseId,
        courseTitle: String(body.courseTitle || course.title || '').trim(),
        ...(requestedLessonVideoId ? { lessonVideoId: requestedLessonVideoId } : {}),
        title,
        description: String(body.description || '').trim(),
        teacherId: String(u?.uid || u?.id || 'teacher'),
        teacherName: String(u?.name || 'المعلمة'),
        scheduledAt: String(body.scheduledAt || nowIso),
        durationMinutes: Math.max(15, Number(body.durationMinutes) || 60),
        agoraChannel: safeChannel,
        status: requestedStatus || 'scheduled',
        materials: Array.isArray(body.materials) ? body.materials : [],
        bookings: [],
        approvedSpeakerIds: [],
        raiseHandRequests: [],
        privateQuestions: [],
        syncState: {
          activeMode: 'whiteboard',
          activeMaterialId: null,
          pdfPage: 1,
          pdfTotalPages: 1,
          zoom: 1,
          scrollX: 0,
          scrollY: 0,
          videoPlaying: false,
          videoCurrentTime: 0,
          videoUpdatedAt: Date.now(),
          teacherCamSize: 'corner',
        },
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      const next = [created, ...sessions];
      await saveAllLiveSessions(deps, next, id);
      return res.json({ success: true, session: created });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || 'تعذر حفظ الحصة المباشرة.' });
    }
  });

  // 3. Delete scheduled live session (Teacher / Admin)
  app.delete('/api/live/sessions/:id', deps.verifyCloudAuthToken, deps.requireRestrictedTeacher, async (req: any, res) => {
    try {
      const id = decodeURIComponent(String(req.params.id || '')).trim();
      if (!id) {
        return res.status(400).json({ success: false, error: 'معرف الحصة مطلوب.' });
      }
      locallyDeletedSessionIds.add(id);
      dirtyLocalSessionIds.delete(id);
      deps.addDeletedId?.('liveSessions', id);
      const sessions = await loadAllLiveSessions(deps);
      const next = sessions.filter((s) => s && String(s.id) !== id);
      const cloudSynced = await saveAllLiveSessions(deps, next);
      return res.json({ success: true, deletedId: id, cloudSynced });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || 'تعذر حذف الحصة.' });
    }
  });

  // 4. Update session live status ('scheduled' | 'live' | 'ended') & syncState
  app.post('/api/live/sessions/:id/status', deps.verifyCloudAuthToken, deps.requireRestrictedTeacher, async (req: any, res) => {
    try {
      const id = String(req.params.id || '').trim();
      const status = req.body?.status;
      if (!['scheduled', 'live', 'ended'].includes(status)) {
        return res.status(400).json({ success: false, error: 'حالة غير صالحة.' });
      }
      const sessions = await loadAllLiveSessions(deps);
      const idx = sessions.findIndex((s) => s.id === id);
      if (idx < 0) return res.status(404).json({ success: false, error: 'الحصة غير موجودة.' });

      const session = sessions[idx];
      if (status === 'live') {
        const allCourses = await resolveAllCourses();
        const course = allCourses.find((c: any) => String(c.id) === String(session.courseId));
        const hasAgoraVideo = (course?.lessons || []).some((l: any) =>
          (l.videos || []).some((v: any) => v.sourceType === 'agora' || String(v.url || '').startsWith('agora://'))
        );
        if (!course || (course.deliveryMode !== 'live' && !hasAgoraVideo)) {
          return res.status(403).json({ success: false, error: 'لا يمكن بدء بث لحصة غير مرتبطة بكورس مباشر.' });
        }
      }
      sessions[idx] = {
        ...session,
        status,
        ...(status === 'ended' ? { approvedSpeakerIds: [] } : {}),
        updatedAt: new Date().toISOString(),
      };
      await saveAllLiveSessions(deps, sessions);
      broadcastRoomEvent(id, {
        type: 'session:status',
        status,
        ...(status === 'ended' ? { forceLeave: true, sessionId: id } : {}),
      });
      if (status === 'ended') {
        const roomSet = roomClients.get(id);
        if (roomSet && roomSet.size > 0) {
          setTimeout(() => {
            const currentSet = roomClients.get(id);
            if (!currentSet) return;
            for (const c of Array.from(currentSet)) {
              if (!c.isStaff && c.ws.readyState === 1) {
                try {
                  c.ws.close(1000, 'session_ended');
                } catch {}
              }
            }
          }, 400);
        }
      }
      if (status === 'live' && session.status !== 'live') {
        try {
          const [diskUsers, cloudUsers, storedNotifications] = await Promise.all([
            Promise.resolve(deps.readDiskUsers()),
            deps.fetchCloudDocData('users').catch(() => null),
            deps.fetchCloudDocData('notifications').catch(() => null),
          ]);
          const users = [...(Array.isArray(diskUsers) ? diskUsers : []), ...(Array.isArray(cloudUsers) ? cloudUsers : [])];
          const recipientUserIds = Array.from(new Set(users
            .filter((user: any) => user && user.role === 'student' && user.status !== 'rejected')
            .filter((user: any) => Array.isArray(user.enrolledCourseIds) && user.enrolledCourseIds.some((cid: any) => String(cid) === String(session.courseId)))
            .flatMap((user: any) => [user.id, user.uid, user.auth_uid].filter(Boolean).map(String))));
          if (recipientUserIds.length) {
            const notification = {
              id: `live-start-${session.id}-${Date.now()}`,
              title: `بدأت الحصة المباشرة: ${session.title}`,
              message: `بدأ بث حصة ${session.title} في كورس ${session.courseTitle || ''}. افتح الكورس للانضمام الآن.`,
              senderName: session.teacherName || 'المعلمة',
              timestamp: new Date().toISOString(),
              priority: 'urgent',
              target: 'course',
              courseId: session.courseId,
              liveSessionId: session.id,
              recipientUserIds,
              readByUserIds: [],
              read: false,
            };
            if (deps.appendServerNotification) {
              await deps.appendServerNotification(notification);
            } else {
              const previous = Array.isArray(storedNotifications) ? storedNotifications : [];
              await deps.syncToCloudRest('notifications', [notification, ...previous].slice(0, 500));
            }
          }
        } catch (notificationError) {
          console.warn('Could not persist course-specific live notification:', notificationError);
        }
      }
      return res.json({ success: true, session: sessions[idx] });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || 'فشل تحديث حالة البث.' });
    }
  });

  // 4b. Persist latest stage syncState for late joiners
  app.post('/api/live/sessions/:id/sync', deps.verifyCloudAuthToken, deps.requireRestrictedTeacher, async (req: any, res) => {
    try {
      const id = String(req.params.id || '').trim();
      const syncState = req.body?.syncState;
      if (!syncState || typeof syncState !== 'object') {
        return res.status(400).json({ success: false, error: 'بيانات المزامنة مطلوبة.' });
      }
      const prevState = roomSyncState.get(id) || {};
      const merged = { ...prevState, ...syncState };
      roomSyncState.set(id, merged);

      const sessions = await loadAllLiveSessions(deps);
      const idx = sessions.findIndex((s) => s.id === id);
      if (idx >= 0) {
        sessions[idx] = {
          ...sessions[idx],
          syncState: { ...(sessions[idx].syncState || {}), ...merged },
          updatedAt: new Date().toISOString(),
        };
        await saveAllLiveSessions(deps, sessions);
      }
      return res.json({ success: true, syncState: merged });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || 'تعذر حفظ حالة المزامنة.' });
    }
  });

  // 5. Book seat in upcoming session (Enrolled or free course student)
  app.post('/api/live/sessions/:id/book', deps.verifyCloudAuthToken, async (req: any, res) => {
    try {
      const id = String(req.params.id || '').trim();
      const u = req.user;
      const uid = String(u?.uid || u?.id || '').trim();
      if (!uid) return res.status(401).json({ success: false, error: 'يرجى تسجيل الدخول أولاً.' });

      const sessions = await loadAllLiveSessions(deps);
      const idx = sessions.findIndex((s) => s.id === id);
      if (idx < 0) return res.status(404).json({ success: false, error: 'الحصة غير موجودة.' });

      const session = sessions[idx];
      const staff = isUserStaff(u);

      if (!session.courseId) return res.status(400).json({ success: false, error: 'الحصة غير مرتبطة بكورس.' });
      const allCourses = await resolveAllCourses();
      const targetCourse = allCourses.find((c: any) => String(c.id) === String(session.courseId));
      if (!targetCourse || targetCourse.deliveryMode !== 'live') {
        return res.status(403).json({ success: false, error: 'الحجز متاح لحصص الكورسات المباشرة فقط.' });
      }
      if (!staff) {
        let enrolled = Array.isArray(u.enrolledCourseIds) && u.enrolledCourseIds.some((cid: any) => String(cid) === String(session.courseId));
        if (!enrolled) {
          const lookupKey = String(u.email || u.phone_number || uid).trim();
          const fullUser = lookupKey ? await deps.findUserByPhoneOrEmail(lookupKey) : null;
          if (fullUser && Array.isArray(fullUser.enrolledCourseIds) && fullUser.enrolledCourseIds.some((cid: any) => String(cid) === String(session.courseId))) {
            enrolled = true;
          }
        }
        if (!enrolled) {
          return res.status(403).json({ success: false, error: 'الحجز متاح للمشتركين في هذا الكورس فقط.' });
        }
      }

      const bookings = Array.isArray(session.bookings) ? [...session.bookings] : [];
      if (!bookings.some((b: any) => String(b.studentId) === uid)) {
        bookings.push({
          studentId: uid,
          studentName: String(u.name || 'طالب'),
          studentPhone: String(u.phone_number || ''),
          bookedAt: new Date().toISOString(),
        });
      }

      sessions[idx] = { ...session, bookings, updatedAt: new Date().toISOString() };
      await saveAllLiveSessions(deps, sessions);
      return res.json({
        success: true,
        session: sanitizeSessionForCaller(sessions[idx], uid, staff),
      });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || 'تعذر تأكيد الحجز.' });
    }
  });

  // 6. Upload Session Kit Material (PDF, PNG/JPG/WEBP, MP4/WEBM) securely
  app.post(
    '/api/live/sessions/:id/upload-material',
    deps.verifyCloudAuthToken,
    deps.requireRestrictedTeacher,
    async (req: any, res) => {
      try {
        ensureDirs();
        const id = String(req.params.id || '').trim();
        const { fileName, mimeType, base64Data, title } = req.body || {};
        if (!fileName || !base64Data || typeof base64Data !== 'string') {
          return res.status(400).json({ success: false, error: 'بيانات الملف مطلوبة.' });
        }

        const safeBaseName = path.basename(String(fileName));
        const ext = path.extname(safeBaseName).toLowerCase();
        const allowed = ALLOWED_MATERIAL_EXTENSIONS[ext];
        if (!allowed) {
          return res.status(400).json({
            success: false,
            error: 'صيغة الملف غير مدعومة. الصيغ المتاحة: PDF, PNG, JPG, WEBP, MP4, WEBM.',
          });
        }

        const cleanBase64 = base64Data.includes(',') ? base64Data.split(',')[1] : base64Data;
        const buffer = Buffer.from(cleanBase64, 'base64');
        if (buffer.length === 0 || buffer.length > 35 * 1024 * 1024) {
          return res.status(400).json({
            success: false,
            error: 'حجم الملف يتجاوز الحد المسموح (35 ميجابايت للرفع المباشر). للفيديوهات الكبيرة يمكنك وضع رابط MP4 مباشر.',
          });
        }

        const storedFileName = `mat_${Date.now()}_${crypto.randomUUID().slice(0, 8)}${ext}`;
        const destPath = path.resolve(LIVE_MATERIALS_DIR, storedFileName);
        if (!destPath.startsWith(LIVE_MATERIALS_DIR + path.sep)) {
          return res.status(400).json({ success: false, error: 'مسار غير صالح.' });
        }

        fs.writeFileSync(destPath, buffer);
        const publicUrl = `/api/live/media/${encodeURIComponent(storedFileName)}`;
        const sizeMb = (buffer.length / (1024 * 1024)).toFixed(2);
        const material = {
          id: `m_${Date.now()}_${crypto.randomUUID().slice(0, 5)}`,
          type: allowed.type,
          title: String(title || safeBaseName).trim(),
          url: publicUrl,
          fileSize: `${sizeMb} MB`,
          mimeType: String(mimeType || allowed.mime),
          uploadedAt: new Date().toISOString(),
        };

        if (id && id !== 'draft') {
          const sessions = await loadAllLiveSessions(deps);
          const idx = sessions.findIndex((s) => s.id === id);
          if (idx >= 0) {
            const mats = Array.isArray(sessions[idx].materials) ? [...sessions[idx].materials] : [];
            mats.push(material);
            sessions[idx] = { ...sessions[idx], materials: mats, updatedAt: new Date().toISOString() };
            await saveAllLiveSessions(deps, sessions);
          }
        }

        return res.json({ success: true, material });
      } catch (err: any) {
        return res.status(500).json({ success: false, error: err?.message || 'فشل رفع الملف للحصة.' });
      }
    }
  );

  // 6b. Remove a material from a live session
  app.delete(
    '/api/live/sessions/:id/materials/:materialId',
    deps.verifyCloudAuthToken,
    deps.requireRestrictedTeacher,
    async (req: any, res) => {
      try {
        const id = String(req.params.id || '').trim();
        const materialId = String(req.params.materialId || '').trim();
        const sessions = await loadAllLiveSessions(deps);
        const idx = sessions.findIndex((s) => s.id === id);
        if (idx < 0) return res.status(404).json({ success: false, error: 'الحصة غير موجودة.' });

        const mats = Array.isArray(sessions[idx].materials) ? sessions[idx].materials : [];
        const nextMats = mats.filter((m: any) => m.id !== materialId);
        sessions[idx] = { ...sessions[idx], materials: nextMats, updatedAt: new Date().toISOString() };
        await saveAllLiveSessions(deps, sessions);
        return res.json({ success: true, materials: nextMats });
      } catch (err: any) {
        return res.status(500).json({ success: false, error: err?.message || 'تعذر حذف الملف.' });
      }
    }
  );

  // 7. Serve uploaded material safely with HTTP Range support for MP4 seeking
  app.get('/api/live/media/:fileName', (req, res) => {
    try {
      ensureDirs();
      const safeName = path.basename(String(req.params.fileName || ''));
      const ext = path.extname(safeName).toLowerCase();
      const allowed = ALLOWED_MATERIAL_EXTENSIONS[ext];
      if (!allowed) {
        return res.status(404).send('Not found');
      }
      const filePath = path.resolve(LIVE_MATERIALS_DIR, safeName);
      if (!filePath.startsWith(LIVE_MATERIALS_DIR + path.sep) || !fs.existsSync(filePath)) {
        return res.status(404).send('Not found');
      }

      const stat = fs.statSync(filePath);
      const total = stat.size;
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('Cache-Control', 'public, max-age=86400');

      const range = req.headers.range;
      if (range) {
        const parts = range.replace(/bytes=/, '').split('-');
        const start = parseInt(parts[0], 10);
        const end = parts[1] ? parseInt(parts[1], 10) : total - 1;
        if (Number.isNaN(start) || start >= total || end >= total || start > end) {
          return res.status(416).setHeader('Content-Range', `bytes */${total}`).end();
        }
        res.status(206);
        res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
        res.setHeader('Content-Length', String(end - start + 1));
        res.setHeader('Content-Type', allowed.mime);
        return fs.createReadStream(filePath, { start, end }).pipe(res);
      }

      res.setHeader('Content-Length', String(total));
      res.setHeader('Content-Type', allowed.mime);
      return fs.createReadStream(filePath).pipe(res);
    } catch {
      return res.status(500).send('Error');
    }
  });

  // 8. Student raises or cancels hand
  app.post('/api/live/sessions/:id/hand', deps.verifyCloudAuthToken, async (req: any, res) => {
    try {
      const id = String(req.params.id || '').trim();
      const u = req.user;
      const uid = String(u?.uid || u?.id || '').trim();
      if (!uid) return res.status(401).json({ success: false, error: 'مطلوب تسجيل الدخول.' });

      const action = req.body?.action === 'cancel' ? 'cancel' : 'raise';
      const requestType = 'audio';

      const sessions = await loadAllLiveSessions(deps);
      const idx = sessions.findIndex((s) => s.id === id);
      if (idx < 0) return res.status(404).json({ success: false, error: 'الحصة غير موجودة.' });

      const prevReqs = Array.isArray(sessions[idx].raiseHandRequests) ? [...sessions[idx].raiseHandRequests] : [];
      const filtered = prevReqs.filter((r: any) => String(r.studentId) !== uid);

      let nextApproved = Array.isArray(sessions[idx].approvedSpeakerIds)
        ? sessions[idx].approvedSpeakerIds.map(String)
        : [];
      if (action === 'cancel') {
        nextApproved = nextApproved.filter((sid: string) => sid !== uid);
      } else {
        filtered.unshift({
          studentId: uid,
          studentName: String(u.name || 'طالب'),
          studentPhone: String(u.phone_number || ''),
          requestType,
          requestedAt: new Date().toISOString(),
          status: 'pending',
        });
      }

      sessions[idx] = {
        ...sessions[idx],
        raiseHandRequests: filtered,
        approvedSpeakerIds: nextApproved,
        updatedAt: new Date().toISOString(),
      };
      await saveAllLiveSessions(deps, sessions);

      broadcastRoomEvent(
        id,
        {
          type: action === 'raise' ? 'hand:raise' : 'hand:cancel',
          studentId: uid,
          studentName: String(u.name || 'طالب'),
          studentPhone: String(u.phone_number || ''),
          requestType,
          approvedSpeakerIds: nextApproved,
        },
        { teacherOnly: true }
      );

      return res.json({ success: true });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || 'تعذر إرسال الطلب.' });
    }
  });

  // 9. Teacher approves, rejects, or revokes a student's Host/Speaker permission
  app.post('/api/live/sessions/:id/speaker', deps.verifyCloudAuthToken, deps.requireRestrictedTeacher, async (req: any, res) => {
    try {
      const id = String(req.params.id || '').trim();
      const studentId = String(req.body?.studentId || '').trim();
      const action = req.body?.action; // 'approve' | 'reject' | 'revoke'
      if (!studentId || !['approve', 'reject', 'revoke'].includes(action)) {
        return res.status(400).json({ success: false, error: 'بيانات غير مكتملة.' });
      }

      const sessions = await loadAllLiveSessions(deps);
      const idx = sessions.findIndex((s) => s.id === id);
      if (idx < 0) return res.status(404).json({ success: false, error: 'الحصة غير موجودة.' });

      const approvedSet = new Set<string>(
        Array.isArray(sessions[idx].approvedSpeakerIds) ? sessions[idx].approvedSpeakerIds.map(String) : []
      );
      if (action === 'approve') approvedSet.add(studentId);
      else approvedSet.delete(studentId);

      const reqs = Array.isArray(sessions[idx].raiseHandRequests) ? sessions[idx].raiseHandRequests : [];
      const matchedReq = reqs.find((r: any) => String(r.studentId) === studentId);
      const resolvedRequestType =
        req.body?.requestType === 'av' || matchedReq?.requestType === 'av' ? 'av' : 'audio';

      const nextReqs = reqs.map((r: any) =>
        String(r.studentId) === studentId
          ? { ...r, status: action === 'approve' ? 'approved' : action === 'reject' ? 'rejected' : 'revoked' }
          : r
      );

      sessions[idx] = {
        ...sessions[idx],
        approvedSpeakerIds: Array.from(approvedSet),
        raiseHandRequests: nextReqs,
        updatedAt: new Date().toISOString(),
      };
      await saveAllLiveSessions(deps, sessions);

      broadcastRoomEvent(id, {
        type: 'hand:decision',
        studentId,
        decision: action === 'approve' ? 'approved' : action === 'reject' ? 'rejected' : 'revoked',
        requestType: resolvedRequestType,
        approvedSpeakerIds: Array.from(approvedSet),
      });

      return res.json({
        success: true,
        approvedSpeakerIds: Array.from(approvedSet),
        raiseHandRequests: nextReqs,
      });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || 'فشل تحديث صلاحية الطالب.' });
    }
  });

  // 10. Student sends a private Q&A question directly to the Teacher only
  app.post('/api/live/sessions/:id/qa', deps.verifyCloudAuthToken, async (req: any, res) => {
    try {
      const id = String(req.params.id || '').trim();
      const text = String(req.body?.text || '').trim();
      const u = req.user;
      const uid = String(u?.uid || u?.id || '').trim();
      if (!uid) return res.status(401).json({ success: false, error: 'مطلوب تسجيل الدخول.' });
      if (!text) return res.status(400).json({ success: false, error: 'يرجى كتابة السؤال أولاً.' });

      const sessions = await loadAllLiveSessions(deps);
      const idx = sessions.findIndex((s) => s.id === id);
      if (idx < 0) return res.status(404).json({ success: false, error: 'الحصة غير موجودة.' });

      const question = {
        id: `qa_${Date.now()}_${crypto.randomUUID().slice(0, 5)}`,
        studentId: uid,
        studentName: String(u.name || 'طالب'),
        studentPhone: String(u.phone_number || ''),
        text: text.slice(0, 600),
        createdAt: new Date().toISOString(),
      };

      const prevQ = Array.isArray(sessions[idx].privateQuestions) ? sessions[idx].privateQuestions : [];
      sessions[idx] = {
        ...sessions[idx],
        privateQuestions: [question, ...prevQ].slice(0, 200),
        updatedAt: new Date().toISOString(),
      };
      await saveAllLiveSessions(deps, sessions);

      broadcastRoomEvent(id, { type: 'qa:ask', question }, { teacherOnly: true });
      return res.json({ success: true, question });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || 'تعذر إرسال السؤال.' });
    }
  });
}
