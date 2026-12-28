import { buildCorsHeaders, jsonResponse, requireRole } from '../_shared/auth.ts';

Deno.serve(async (req: Request) => {
  const corsHeaders = buildCorsHeaders(req, false);
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders });
  }
  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405, corsHeaders);
  }

  const guard = await requireRole(req, ['student'], corsHeaders);
  if (!guard.ok) return guard.response;

  try {
    const body = await req.json().catch(() => ({}));
    const courseId = String(body?.courseId || '').trim();
    const examId = String(body?.examId || '').trim();
    const answers = body?.answers && typeof body.answers === 'object' ? body.answers : {};
    const startedAt = String(body?.startedAt || new Date().toISOString());

    if (!courseId || !examId) {
      return jsonResponse({ error: 'courseId and examId are required' }, 400, corsHeaders);
    }

    // Verify course exists and student has entitlement (free course or active subscription)
    const { data: courseRow, error: courseErr } = await guard.adminClient
      .from('courses')
      .select('id, catalog_data')
      .eq('id', courseId)
      .maybeSingle();

    if (courseErr || !courseRow) {
      return jsonResponse({ error: 'Course not found' }, 404, corsHeaders);
    }

    const catalog = (courseRow.catalog_data || {}) as Record<string, any>;
    const isFree = Number(catalog.price || 0) === 0;
    if (!isFree) {
      const { data: subById } = await guard.adminClient
        .from('course_subscriptions')
        .select('status')
        .eq('course_id', courseId)
        .eq('status', 'active')
        .eq('student_id', guard.platformUser.id)
        .maybeSingle();

      let hasActiveSub = Boolean(subById);
      if (!hasActiveSub) {
        const { data: subByAuth } = await guard.adminClient
          .from('course_subscriptions')
          .select('status')
          .eq('course_id', courseId)
          .eq('status', 'active')
          .eq('auth_uid', guard.authUser.id)
          .maybeSingle();
        hasActiveSub = Boolean(subByAuth);
      }
      if (!hasActiveSub) {
        return jsonResponse({ error: 'Not enrolled in this course' }, 403, corsHeaders);
      }
    }

    // Find authoritative exam definition (strip any client-sent score/passed)
    const allExams: any[] = [];
    if (Array.isArray(catalog.exams)) allExams.push(...catalog.exams);
    for (const lesson of Array.isArray(catalog.lessons) ? catalog.lessons : []) {
      if (Array.isArray(lesson.exams)) allExams.push(...lesson.exams);
      for (const v of Array.isArray(lesson.videos) ? lesson.videos : []) {
        if (v?.quiz) allExams.push(v.quiz);
      }
    }
    const exam = allExams.find((ex) => String(ex?.id || '') === examId);
    if (!exam) {
      return jsonResponse({ error: 'Exam not found' }, 404, corsHeaders);
    }

    // Server-side grading for objective questions (essay questions marked under_review)
    const questions: any[] = Array.isArray(exam.questions) ? exam.questions : [];
    let totalScore = 0;
    let maxScore = 0;
    let hasEssay = false;

    for (const q of questions) {
      const pts = Number(q?.points || 1);
      maxScore += pts;
      const qType = String(q?.type || 'mcq').toLowerCase();
      if (qType === 'essay' || qType === 'text') {
        hasEssay = true;
        continue;
      }
      const chosen = answers[String(q?.id || '')];
      if (
        chosen !== undefined &&
        q?.correctOptionIndex !== undefined &&
        Number(chosen) === Number(q.correctOptionIndex)
      ) {
        totalScore += pts;
      }
    }

    const percentage = maxScore > 0 ? Math.round((totalScore / maxScore) * 100) : 0;
    const passed = !hasEssay && percentage >= Number(exam.passingScore || 60);
    const status = hasEssay ? 'under_review' : 'graded';
    const submissionId = `sub_${crypto.randomUUID()}`;
    const nowIso = new Date().toISOString();

    const { error: insErr } = await guard.adminClient.from('exam_submissions').insert({
      id: submissionId,
      course_id: courseId,
      exam_id: examId,
      student_id: guard.platformUser.id,
      student_name: guard.platformUser.name,
      answers,
      total_score: totalScore,
      max_score: maxScore,
      percentage,
      passed,
      status,
      started_at: startedAt,
      submitted_at: nowIso,
    });

    if (insErr) {
      return jsonResponse({ error: 'Failed to save submission' }, 500, corsHeaders);
    }

    return jsonResponse(
      {
        success: true,
        submission: {
          submissionId,
          courseId,
          examId,
          totalScore,
          maxScore,
          percentage,
          passed,
          status,
          submittedAt: nowIso,
        },
      },
      201,
      corsHeaders
    );
  } catch {
    return jsonResponse({ error: 'Internal server error' }, 500, corsHeaders);
  }
});
