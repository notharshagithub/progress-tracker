export type SiteType = 'chatgpt' | 'leetcode' | 'youtube' | 'other';
export type Status = 'in-progress' | 'completed' | 'archived';
export interface TextAnchor { exact: string; before: string; after: string; heading: string; selector: string; messageId?: string; role?: string; }
export interface Checkpoint {
  id: string; activityId: string; url: string; domain: string; title: string; site: SiteType; favicon: string;
  createdAt: number; updatedAt: number; completedAt?: number; status: Status; notes: string;
  scrollX: number; scrollY: number; scrollPercent: number; containerSelector: string;
  anchor: TextAnchor; selectedText: string; metadata: Record<string, unknown>; schemaVersion: number; pinned?: boolean; customTitle?: boolean;
}
export const CURRENT_SCHEMA = 1;
