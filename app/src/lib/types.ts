import type { Database } from './database.types';

type Tables = Database['public']['Tables'];

export type Meeting = Tables['meetings']['Row'];
export type MeetingStatus = Database['public']['Enums']['meeting_status'];
export type TranscriptRow = Tables['transcripts']['Row'];
export type SummaryRow = Tables['summaries']['Row'];
export type ActionItem = Tables['action_items']['Row'];

export interface Segment {
  start?: number;
  end?: number;
  speaker?: string;
  text: string;
}

export interface Decision {
  text: string;
  quote: string | null;
}

export interface Topic {
  title: string;
  summary: string;
}

export interface NameCorrection {
  from: string;
  to: string;
  count: number;
}

export interface Transcript extends Omit<TranscriptRow, 'segments' | 'speaker_map' | 'name_corrections'> {
  segments: Segment[];
  speaker_map: Record<string, string>;
  name_corrections: NameCorrection[];
}

export interface Summary extends Omit<SummaryRow, 'key_points' | 'decisions' | 'topics'> {
  key_points: string[];
  decisions: Decision[];
  topics: Topic[];
}

export interface MeetingDetail {
  meeting: Meeting;
  transcript: Transcript | null;
  summary: Summary | null;
  actionItems: ActionItem[];
}

export type ActionItemWithMeeting = ActionItem & { meetings: Pick<Meeting, 'id' | 'title' | 'meeting_date' | 'attendees'> | null };

export const PROCESSING: MeetingStatus[] = ['queued', 'transcribing', 'summarising'];
export const isProcessing = (s: MeetingStatus) => PROCESSING.includes(s);
