
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "graphql_public": {
          Tables: {
            [_ in never]: never
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "graphql":
{ Args: { "extensions"?: Json,"operationName"?: string,"query"?: string,"variables"?: Json }; Returns: Json
                           }
          }
          Enums: {
            [_ in never]: never
          }
          CompositeTypes: {
            [_ in never]: never
          }
        },"public": {
          Tables: {
            "action_items": {
                  Row: {
                    "created_at": string,"description": string,"done": boolean,"done_at": string | null,"due": string | null,"id": string,"meeting_id": string,"owner": string | null,"owner_raw": string | null,"position": number,"source_quote": string | null,"summary_id": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"description": string,"done"?: boolean,"done_at"?: string | null,"due"?: string | null,"id"?: string,"meeting_id": string,"owner"?: string | null,"owner_raw"?: string | null,"position"?: number,"source_quote"?: string | null,"summary_id": string,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"description"?: string,"done"?: boolean,"done_at"?: string | null,"due"?: string | null,"id"?: string,"meeting_id"?: string,"owner"?: string | null,"owner_raw"?: string | null,"position"?: number,"source_quote"?: string | null,"summary_id"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "action_items_meeting_id_fkey"
      columns: ["meeting_id"]
isOneToOne: false
      referencedRelation: "meetings"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "action_items_summary_id_fkey"
      columns: ["summary_id"]
isOneToOne: false
      referencedRelation: "summaries"
      referencedColumns: ["id"]
    }
                  ]
                },"known_names": {
                  Row: {
                    "aliases": (string)[],"created_at": string,"id": string,"name": string,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "aliases"?: (string)[],"created_at"?: string,"id"?: string,"name": string,"updated_at"?: string,"user_id"?: string
                  }
                  Update: {
                    "aliases"?: (string)[],"created_at"?: string,"id"?: string,"name"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"meetings": {
                  Row: {
                    "attempts": number,"attendees": (string)[],"audio_filename": string | null,"audio_path": string | null,"autofill": (string)[],"claimed_at": string | null,"created_at": string,"error": string | null,"id": string,"input_text": string | null,"meeting_date": string,"processed_at": string | null,"processing_ms": number | null,"source": Database["public"]['Enums']["meeting_source"],"source_url": string | null,"stage_detail": string | null,"status": Database["public"]['Enums']["meeting_status"],"title": string,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "attempts"?: number,"attendees"?: (string)[],"audio_filename"?: string | null,"audio_path"?: string | null,"autofill"?: (string)[],"claimed_at"?: string | null,"created_at"?: string,"error"?: string | null,"id"?: string,"input_text"?: string | null,"meeting_date"?: string,"processed_at"?: string | null,"processing_ms"?: number | null,"source": Database["public"]['Enums']["meeting_source"],"source_url"?: string | null,"stage_detail"?: string | null,"status"?: Database["public"]['Enums']["meeting_status"],"title": string,"updated_at"?: string,"user_id"?: string
                  }
                  Update: {
                    "attempts"?: number,"attendees"?: (string)[],"audio_filename"?: string | null,"audio_path"?: string | null,"autofill"?: (string)[],"claimed_at"?: string | null,"created_at"?: string,"error"?: string | null,"id"?: string,"input_text"?: string | null,"meeting_date"?: string,"processed_at"?: string | null,"processing_ms"?: number | null,"source"?: Database["public"]['Enums']["meeting_source"],"source_url"?: string | null,"stage_detail"?: string | null,"status"?: Database["public"]['Enums']["meeting_status"],"title"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"summaries": {
                  Row: {
                    "chunk_count": number,"completion_tokens": number | null,"created_at": string,"decisions": NonNullable<Json>,"id": string,"key_points": NonNullable<Json>,"meeting_id": string,"model": string,"overview": string,"prompt_tokens": number | null,"topics": NonNullable<Json>,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "chunk_count"?: number,"completion_tokens"?: number | null,"created_at"?: string,"decisions"?: NonNullable<Json>,"id"?: string,"key_points"?: NonNullable<Json>,"meeting_id": string,"model": string,"overview": string,"prompt_tokens"?: number | null,"topics"?: NonNullable<Json>,"user_id": string
                  }
                  Update: {
                    "chunk_count"?: number,"completion_tokens"?: number | null,"created_at"?: string,"decisions"?: NonNullable<Json>,"id"?: string,"key_points"?: NonNullable<Json>,"meeting_id"?: string,"model"?: string,"overview"?: string,"prompt_tokens"?: number | null,"topics"?: NonNullable<Json>,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "summaries_meeting_id_fkey"
      columns: ["meeting_id"]
isOneToOne: true
      referencedRelation: "meetings"
      referencedColumns: ["id"]
    }
                  ]
                },"transcripts": {
                  Row: {
                    "created_at": string,"duration_seconds": number | null,"engine": string,"id": string,"language": string | null,"meeting_id": string,"name_corrections": NonNullable<Json>,"raw_text": string,"segments": NonNullable<Json>,"speaker_map": NonNullable<Json>,"text": string,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"duration_seconds"?: number | null,"engine": string,"id"?: string,"language"?: string | null,"meeting_id": string,"name_corrections"?: NonNullable<Json>,"raw_text": string,"segments"?: NonNullable<Json>,"speaker_map"?: NonNullable<Json>,"text": string,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"duration_seconds"?: number | null,"engine"?: string,"id"?: string,"language"?: string | null,"meeting_id"?: string,"name_corrections"?: NonNullable<Json>,"raw_text"?: string,"segments"?: NonNullable<Json>,"speaker_map"?: NonNullable<Json>,"text"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "transcripts_meeting_id_fkey"
      columns: ["meeting_id"]
isOneToOne: true
      referencedRelation: "meetings"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "claim_next_meeting":
{ Args: Record<PropertyKey, never>; Returns: {
              "attempts": number,
"attendees": (string)[],
"audio_filename": string | null,
"audio_path": string | null,
"autofill": (string)[],
"claimed_at": string | null,
"created_at": string,
"error": string | null,
"id": string,
"input_text": string | null,
"meeting_date": string,
"processed_at": string | null,
"processing_ms": number | null,
"source": Database["public"]['Enums']["meeting_source"],
"source_url": string | null,
"stage_detail": string | null,
"status": Database["public"]['Enums']["meeting_status"],
"title": string,
"updated_at": string,
"user_id": string
            }[]
                          SetofOptions: {
        from: "*"
        to: "meetings"
        isOneToOne: false
        isSetofReturn: true
      } },
"requeue_meeting":
{ Args: { "p_meeting_id": string,"p_retranscribe"?: boolean }; Returns: undefined
                           },
"search_meetings":
{ Args: { "q": string }; Returns: {
              "attempts": number,
"attendees": (string)[],
"audio_filename": string | null,
"audio_path": string | null,
"autofill": (string)[],
"claimed_at": string | null,
"created_at": string,
"error": string | null,
"id": string,
"input_text": string | null,
"meeting_date": string,
"processed_at": string | null,
"processing_ms": number | null,
"source": Database["public"]['Enums']["meeting_source"],
"source_url": string | null,
"stage_detail": string | null,
"status": Database["public"]['Enums']["meeting_status"],
"title": string,
"updated_at": string,
"user_id": string
            }[]
                          SetofOptions: {
        from: "*"
        to: "meetings"
        isOneToOne: false
        isSetofReturn: true
      } }
          }
          Enums: {
            "meeting_source": "audio"|"transcript"|"link","meeting_status": "queued"|"transcribing"|"summarising"|"ready"|"failed"
          }
          CompositeTypes: {
            [_ in never]: never
          }
        }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
      Row: infer R
    }
    ? R
    : never
  : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Insert: infer I
    }
    ? I
    : never
  : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Update: infer U
    }
    ? U
    : never
  : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
  ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
  : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "graphql_public": {
          Enums: {
            
          }
        },"public": {
          Enums: {
            "meeting_source": ["audio", "transcript", "link"],"meeting_status": ["queued", "transcribing", "summarising", "ready", "failed"]
          }
        }
} as const
