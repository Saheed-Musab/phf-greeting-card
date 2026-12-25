export interface CardPackage {
  id: string;
  name: string;
  description: string;
  features: string[];
  submission_limit: number;
  status: 'active' | 'inactive';
}

export interface AccessCode {
  id: string;
  package_id?: string | null;
  customer_name?: string | null;
  code_prefix_hint: string;
  status: 'generated' | 'issued' | 'redeemed' | 'revoked' | 'expired';
  generated_by: string;
  generated_at: string;
  issued_at?: string | null;
  expires_at?: string | null;
  redeemed_at?: string | null;
  revoked_at?: string | null;
  package_name?: string | null;
  greeting_id?: string | null;
  is_expired?: boolean;
}

export interface GeneratedCodeItem {
  id: string;
  code: string;
  code_prefix_hint: string;
  status: string;
  generated_at: string;
  expires_at?: string | null;
  customer_name?: string | null;
}

export interface Greeting {
  id: string;
  sender_name: string;
  recipient_name: string;
  greeting_message: string;
  sender_group?: string | null;
  recipient_group?: string | null;
  access_code_id: string;
  package_id?: string | null;
  status: 'new' | 'reviewed' | 'approved' | 'processed';
  submitted_at: string;
  package_name?: string | null;
  code_prefix_hint?: string | null;
}

export interface AdminUser {
  id: string;
  email: string;
  full_name: string;
  role: 'super_admin' | 'admin';
  permissions: Record<string, boolean>;
  is_active: number;
  created_at: string;
}

export interface ActivityLog {
  id: string;
  actor_id?: string | null;
  actor_name: string;
  action: string;
  entity_type: string;
  entity_id?: string | null;
  metadata: Record<string, any>;
  created_at: string;
}
