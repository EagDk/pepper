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
      wfs_characters: {
        Row: {
          first_seen_at: string
          guid: string
          id: string
          info: Json | null
          info_captured_at: string | null
          name: string
          region: string | null
          role: string
          ruleset: string | null
          updated_at: string
          user_id: string
          world: string
        }
        Insert: {
          first_seen_at?: string
          guid: string
          id?: string
          info?: Json | null
          info_captured_at?: string | null
          name: string
          region?: string | null
          role?: string
          ruleset?: string | null
          updated_at?: string
          user_id: string
          world: string
        }
        Update: {
          first_seen_at?: string
          guid?: string
          id?: string
          info?: Json | null
          info_captured_at?: string | null
          name?: string
          region?: string | null
          role?: string
          ruleset?: string | null
          updated_at?: string
          user_id?: string
          world?: string
        }
        Relationships: []
      }
      wfs_character_history: {
        Row: {
          captured_at: string
          character_id: string
          level: number | null
          money: number | null
          user_id: string
        }
        Insert: {
          captured_at: string
          character_id: string
          level?: number | null
          money?: number | null
          user_id: string
        }
        Update: {
          captured_at?: string
          character_id?: string
          level?: number | null
          money?: number | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'wfs_character_history_character_id_user_id_fkey'
            columns: ['character_id', 'user_id']
            isOneToOne: false
            referencedRelation: 'wfs_characters'
            referencedColumns: ['id', 'user_id']
          },
        ]
      }
      wfs_inventory_sections: {
        Row: {
          captured_at: string
          character_id: string
          location: string
          money: number | null
          updated_at: string
          user_id: string
        }
        Insert: {
          captured_at: string
          character_id: string
          location: string
          money?: number | null
          updated_at?: string
          user_id: string
        }
        Update: {
          captured_at?: string
          character_id?: string
          location?: string
          money?: number | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'wfs_inventory_sections_character_id_user_id_fkey'
            columns: ['character_id', 'user_id']
            isOneToOne: false
            referencedRelation: 'wfs_characters'
            referencedColumns: ['id', 'user_id']
          },
        ]
      }
      wfs_inventory_items: {
        Row: {
          character_id: string
          count: number
          enchant_id: number | null
          enchant_text: string | null
          id: number
          item_id: number
          location: string
          slot: number | null
          suffix_id: number | null
          user_id: string
        }
        Insert: {
          character_id: string
          count: number
          enchant_id?: number | null
          enchant_text?: string | null
          id?: never
          item_id: number
          location: string
          slot?: number | null
          suffix_id?: number | null
          user_id: string
        }
        Update: {
          character_id?: string
          count?: number
          enchant_id?: number | null
          enchant_text?: string | null
          id?: never
          item_id?: number
          location?: string
          slot?: number | null
          suffix_id?: number | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'wfs_inventory_items_character_id_location_fkey'
            columns: ['character_id', 'location']
            isOneToOne: false
            referencedRelation: 'wfs_inventory_sections'
            referencedColumns: ['character_id', 'location']
          },
          {
            foreignKeyName: 'wfs_inventory_items_character_id_user_id_fkey'
            columns: ['character_id', 'user_id']
            isOneToOne: false
            referencedRelation: 'wfs_characters'
            referencedColumns: ['id', 'user_id']
          },
        ]
      }
      wfs_items: {
        Row: {
          class_id: number | null
          item_id: number
          name: string
          quality: number | null
          subclass_id: number | null
          updated_at: string
          user_id: string
        }
        Insert: {
          class_id?: number | null
          item_id: number
          name: string
          quality?: number | null
          subclass_id?: number | null
          updated_at?: string
          user_id: string
        }
        Update: {
          class_id?: number | null
          item_id?: number
          name?: string
          quality?: number | null
          subclass_id?: number | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      wfs_guild_rosters: {
        Row: {
          captured_at: string
          captured_by: string | null
          guild: string
          id: string
          includes_offline: boolean | null
          member_count: number
          region: string | null
          updated_at: string
          user_id: string
          world: string
        }
        Insert: {
          captured_at: string
          captured_by?: string | null
          guild: string
          id?: string
          includes_offline?: boolean | null
          member_count?: number
          region?: string | null
          updated_at?: string
          user_id: string
          world: string
        }
        Update: {
          captured_at?: string
          captured_by?: string | null
          guild?: string
          id?: string
          includes_offline?: boolean | null
          member_count?: number
          region?: string | null
          updated_at?: string
          user_id?: string
          world?: string
        }
        Relationships: []
      }
      wfs_guild_members: {
        Row: {
          class: string | null
          guid: string | null
          last_online_hours: number | null
          level: number | null
          name: string
          note: string | null
          officer_note: string | null
          online: boolean
          position: number
          rank: string | null
          rank_index: number | null
          roster_id: string
          user_id: string
          zone: string | null
        }
        Insert: {
          class?: string | null
          guid?: string | null
          last_online_hours?: number | null
          level?: number | null
          name: string
          note?: string | null
          officer_note?: string | null
          online?: boolean
          position: number
          rank?: string | null
          rank_index?: number | null
          roster_id: string
          user_id: string
          zone?: string | null
        }
        Update: {
          class?: string | null
          guid?: string | null
          last_online_hours?: number | null
          level?: number | null
          name?: string
          note?: string | null
          officer_note?: string | null
          online?: boolean
          position?: number
          rank?: string | null
          rank_index?: number | null
          roster_id?: string
          user_id?: string
          zone?: string | null
        }
        Relationships: [
          {
            foreignKeyName: 'wfs_guild_members_roster_id_user_id_fkey'
            columns: ['roster_id', 'user_id']
            isOneToOne: false
            referencedRelation: 'wfs_guild_rosters'
            referencedColumns: ['id', 'user_id']
          },
        ]
      }
      wfs_muster_guilds: {
        Row: {
          captured_at: string
          guild: string
          id: string
          member_count: number
          updated_at: string
          user_id: string
        }
        Insert: {
          captured_at: string
          guild: string
          id?: string
          member_count?: number
          updated_at?: string
          user_id: string
        }
        Update: {
          captured_at?: string
          guild?: string
          id?: string
          member_count?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      wfs_muster_members: {
        Row: {
          attuned: string[]
          class: string | null
          flex: string | null
          gear: Json
          gear_at: string | null
          is_main: boolean
          level: number | null
          main_name: string | null
          member_key: string
          muster_id: string
          name: string
          professions: Json
          ready: boolean
          role: string | null
          user_id: string
          verified: string[]
        }
        Insert: {
          attuned?: string[]
          class?: string | null
          flex?: string | null
          gear?: Json
          gear_at?: string | null
          is_main?: boolean
          level?: number | null
          main_name?: string | null
          member_key: string
          muster_id: string
          name: string
          professions?: Json
          ready?: boolean
          role?: string | null
          user_id: string
          verified?: string[]
        }
        Update: {
          attuned?: string[]
          class?: string | null
          flex?: string | null
          gear?: Json
          gear_at?: string | null
          is_main?: boolean
          level?: number | null
          main_name?: string | null
          member_key?: string
          muster_id?: string
          name?: string
          professions?: Json
          ready?: boolean
          role?: string | null
          user_id?: string
          verified?: string[]
        }
        Relationships: [
          {
            foreignKeyName: 'wfs_muster_members_muster_id_user_id_fkey'
            columns: ['muster_id', 'user_id']
            isOneToOne: false
            referencedRelation: 'wfs_muster_guilds'
            referencedColumns: ['id', 'user_id']
          },
        ]
      }
      wfs_restock_targets: {
        Row: {
          created_at: string
          id: string
          item_id: number
          note: string | null
          role: string
          target: number
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          item_id: number
          note?: string | null
          role: string
          target: number
          user_id?: string
        }
        Update: {
          created_at?: string
          id?: string
          item_id?: number
          note?: string | null
          role?: string
          target?: number
          user_id?: string
        }
        Relationships: []
      }
      wfs_raiders: {
        Row: {
          class: string | null
          created_at: string
          experience: string | null
          id: string
          name: string
          note: string | null
          region: string | null
          role: string | null
          user_id: string
        }
        Insert: {
          class?: string | null
          created_at?: string
          experience?: string | null
          id?: string
          name: string
          note?: string | null
          region?: string | null
          role?: string | null
          user_id?: string
        }
        Update: {
          class?: string | null
          created_at?: string
          experience?: string | null
          id?: string
          name?: string
          note?: string | null
          region?: string | null
          role?: string | null
          user_id?: string
        }
        Relationships: []
      }
      wfs_raids: {
        Row: {
          created_at: string
          id: string
          instance: string
          note: string | null
          size: number
          starts_at: string
          title: string | null
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          instance: string
          note?: string | null
          size: number
          starts_at: string
          title?: string | null
          user_id?: string
        }
        Update: {
          created_at?: string
          id?: string
          instance?: string
          note?: string | null
          size?: number
          starts_at?: string
          title?: string | null
          user_id?: string
        }
        Relationships: []
      }
      wfs_raid_slots: {
        Row: {
          group_no: number | null
          note: string | null
          raid_id: string
          raider_id: string
          role: string | null
          status: string
          user_id: string
        }
        Insert: {
          group_no?: number | null
          note?: string | null
          raid_id: string
          raider_id: string
          role?: string | null
          status?: string
          user_id?: string
        }
        Update: {
          group_no?: number | null
          note?: string | null
          raid_id?: string
          raider_id?: string
          role?: string | null
          status?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'wfs_raid_slots_raid_id_user_id_fkey'
            columns: ['raid_id', 'user_id']
            isOneToOne: false
            referencedRelation: 'wfs_raids'
            referencedColumns: ['id', 'user_id']
          },
          {
            foreignKeyName: 'wfs_raid_slots_raider_id_user_id_fkey'
            columns: ['raider_id', 'user_id']
            isOneToOne: false
            referencedRelation: 'wfs_raiders'
            referencedColumns: ['id', 'user_id']
          },
        ]
      }
    }
    Views: {
      wfs_stockpile: {
        Row: {
          in_bags: number | null
          in_bank: number | null
          in_mail: number | null
          item_id: number | null
          on_bank_alt: number | null
          on_main: number | null
          on_others: number | null
          total: number | null
          user_id: string | null
        }
        Relationships: []
      }
    }
    Functions: {
      wfs_ingest: {
        Args: { p_payload: Json; p_user_id: string }
        Returns: Json
      }
      wfs_ingest_muster: {
        Args: { p_musters: Json; p_user_id: string }
        Returns: Json
      }
    }
    Enums: { [_ in never]: never }
    CompositeTypes: { [_ in never]: never }
  }
}

type PublicSchema = Database['public']

/** A table's row, e.g. `Row<'wfs_characters'>`. */
export type Row<T extends keyof PublicSchema['Tables']> = PublicSchema['Tables'][T]['Row']
/** A view's row, e.g. `ViewRow<'wfs_stockpile'>`. */
export type ViewRow<T extends keyof PublicSchema['Views']> = PublicSchema['Views'][T]['Row']
