export interface AdminProfile {
  id: string;
  auth_uid?: string;
  name: string;
  email: string;
  phone?: string;
  role: string;
  status?: string;
}

export interface PlatformUserRow {
  id: string;
  name: string;
  email?: string;
  phone?: string;
  role: string;
  status?: string;
  school_year?: string;
  wallet_balance?: number;
}

export interface ParentLinkRow {
  id: string;
  parent_phone: string;
  student_id: string;
  is_active: boolean;
}

export interface SubscriptionRow {
  id: string;
  user_id: string;
  course_id: string;
  status: string;
  created_at?: string;
}

export interface AccessCodeRow {
  id: string;
  code: string;
  course_id?: string;
  is_used?: boolean;
  used_by?: string;
}

export interface SupportTicketRow {
  id: string;
  student_name: string;
  student_phone?: string;
  status: string;
  last_message_text?: string;
}

export interface SupportMessageRow {
  id: string;
  sender_role: string;
  sender_name?: string;
  body: string;
}
