// Written by hand from supabase/migrations/20261203100000_wfs_init.sql, in the shape
// `supabase gen types` produces. Regenerate once the local stack runs:
//   npm run db:start && npm run gen:types

export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  public: {
    Tables: {
      wfs_ingest_tokens: {
        Row: {
          created_at: string
          id: string
          label: string
          last_used_at: string | null
          revoked_at: string | null
          token_hash: string
          token_prefix: string
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          label: string
          last_used_at?: string | null
          revoked_at?: string | null
          token_hash: string
          token_prefix: string
          user_id?: string
        }
        Update: {
          created_at?: string
          id?: string
          label?: string
          last_used_at?: string | null
          revoked_at?: string | null
          token_hash?: string
          token_prefix?: string
          user_id?: string
        }
        Relationships: []
      }
      wfs_snapshots: {
        Row: {
          captured_at: string
          data: Json
          id: number
          name: string
          realm: string
          received_at: string
          user_id: string
        }
        Insert: {
          captured_at: string
          data: Json
          id?: never
          name: string
          realm: string
          received_at?: string
          user_id: string
        }
        Update: {
          captured_at?: string
          data?: Json
          id?: never
          name?: string
          realm?: string
          received_at?: string
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      wfs_characters: {
        Row: {
          captured_at: string | null
          data: Json | null
          name: string | null
          realm: string | null
          received_at: string | null
          user_id: string | null
        }
        Relationships: []
      }
    }
    Functions: { [_ in never]: never }
    Enums: { [_ in never]: never }
    CompositeTypes: { [_ in never]: never }
  }
}
