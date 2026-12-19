export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.5"
  }
  public: {
    Tables: {
      actions: {
        Row: {
          action_id: string
          action_name: string
          clinical_examples: string | null
          description: string | null
        }
        Insert: {
          action_id: string
          action_name: string
          clinical_examples?: string | null
          description?: string | null
        }
        Update: {
          action_id?: string
          action_name?: string
          clinical_examples?: string | null
          description?: string | null
        }
        Relationships: []
      }
      analytics_salt: {
        Row: {
          id: number
          salt: string
        }
        Insert: {
          id?: number
          salt?: string
        }
        Update: {
          id?: number
          salt?: string
        }
        Relationships: []
      }
      body_systems: {
        Row: {
          clinical_canonical: boolean
          description: string | null
          system_id: string
          system_name: string
        }
        Insert: {
          clinical_canonical?: boolean
          description?: string | null
          system_id: string
          system_name: string
        }
        Update: {
          clinical_canonical?: boolean
          description?: string | null
          system_id?: string
          system_name?: string
        }
        Relationships: []
      }
      broadcast_rate_limits: {
        Row: {
          actor_key: string
          count: number
          window_started_at: string
        }
        Insert: {
          actor_key: string
          count?: number
          window_started_at?: string
        }
        Update: {
          actor_key?: string
          count?: number
          window_started_at?: string
        }
        Relationships: []
      }
      broadcasts: {
        Row: {
          body_html: string | null
          body_markdown: string
          created_at: string
          created_by: string | null
          failed_count: number
          id: string
          idempotency_key: string | null
          kind: Database["public"]["Enums"]["broadcast_kind"]
          requires_opt_in: boolean
          revised_ship_date: string | null
          sent_at: string | null
          sent_count: number
          subject: string
        }
        Insert: {
          body_html?: string | null
          body_markdown: string
          created_at?: string
          created_by?: string | null
          failed_count?: number
          id?: string
          idempotency_key?: string | null
          kind?: Database["public"]["Enums"]["broadcast_kind"]
          requires_opt_in?: boolean
          revised_ship_date?: string | null
          sent_at?: string | null
          sent_count?: number
          subject: string
        }
        Update: {
          body_html?: string | null
          body_markdown?: string
          created_at?: string
          created_by?: string | null
          failed_count?: number
          id?: string
          idempotency_key?: string | null
          kind?: Database["public"]["Enums"]["broadcast_kind"]
          requires_opt_in?: boolean
          revised_ship_date?: string | null
          sent_at?: string | null
          sent_count?: number
          subject?: string
        }
        Relationships: []
      }
      buyer_email_queue: {
        Row: {
          created_at: string
          error_message: string | null
          first_name: string | null
          id: string
          order_id: string
          recipient_email: string
          retry_count: number
          scheduled_for: string
          sent_at: string | null
          sequence_position: number
          status: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          error_message?: string | null
          first_name?: string | null
          id?: string
          order_id: string
          recipient_email: string
          retry_count?: number
          scheduled_for: string
          sent_at?: string | null
          sequence_position: number
          status?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          error_message?: string | null
          first_name?: string | null
          id?: string
          order_id?: string
          recipient_email?: string
          retry_count?: number
          scheduled_for?: string
          sent_at?: string | null
          sequence_position?: number
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "buyer_email_queue_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "buyer_email_queue_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "preorder_broadcast_list"
            referencedColumns: ["order_id"]
          },
        ]
      }
      checkout_rate_limits: {
        Row: {
          count: number
          ip_hash: string
          window_start: string
        }
        Insert: {
          count?: number
          ip_hash: string
          window_start: string
        }
        Update: {
          count?: number
          ip_hash?: string
          window_start?: string
        }
        Relationships: []
      }
      citations: {
        Row: {
          citation_id: string
          page_section: string | null
          quote: string
          source_id: string
        }
        Insert: {
          citation_id: string
          page_section?: string | null
          quote: string
          source_id: string
        }
        Update: {
          citation_id?: string
          page_section?: string | null
          quote?: string
          source_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "citations_source_id_fkey"
            columns: ["source_id"]
            isOneToOne: false
            referencedRelation: "sources"
            referencedColumns: ["source_id"]
          },
        ]
      }
      citations_herbs: {
        Row: {
          citation_id: string
          field_cited: string | null
          herb_id: string
          link_id: number
        }
        Insert: {
          citation_id: string
          field_cited?: string | null
          herb_id: string
          link_id?: number
        }
        Update: {
          citation_id?: string
          field_cited?: string | null
          herb_id?: string
          link_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "citations_herbs_citation_id_fkey"
            columns: ["citation_id"]
            isOneToOne: false
            referencedRelation: "citations"
            referencedColumns: ["citation_id"]
          },
          {
            foreignKeyName: "citations_herbs_herb_id_fkey"
            columns: ["herb_id"]
            isOneToOne: false
            referencedRelation: "herbs"
            referencedColumns: ["herb_id"]
          },
          {
            foreignKeyName: "citations_herbs_herb_id_fkey"
            columns: ["herb_id"]
            isOneToOne: false
            referencedRelation: "herbs_clinical_v"
            referencedColumns: ["herb_id"]
          },
          {
            foreignKeyName: "citations_herbs_herb_id_fkey"
            columns: ["herb_id"]
            isOneToOne: false
            referencedRelation: "herbs_directory_v"
            referencedColumns: ["herb_id"]
          },
          {
            foreignKeyName: "citations_herbs_herb_id_fkey"
            columns: ["herb_id"]
            isOneToOne: false
            referencedRelation: "herbs_public"
            referencedColumns: ["herb_id"]
          },
        ]
      }
      complaint_synonyms: {
        Row: {
          complaint_id: string
          synonym_id: string
          synonym_phrase: string
        }
        Insert: {
          complaint_id: string
          synonym_id: string
          synonym_phrase: string
        }
        Update: {
          complaint_id?: string
          synonym_id?: string
          synonym_phrase?: string
        }
        Relationships: [
          {
            foreignKeyName: "complaint_synonyms_complaint_id_fkey"
            columns: ["complaint_id"]
            isOneToOne: false
            referencedRelation: "complaints"
            referencedColumns: ["complaint_id"]
          },
        ]
      }
      complaints: {
        Row: {
          acuity: string | null
          body_system_id: string | null
          complaint_id: string
          complaint_name: string
          description: string | null
          refer_threshold: string | null
          status: string | null
          stewardship_note: string | null
        }
        Insert: {
          acuity?: string | null
          body_system_id?: string | null
          complaint_id: string
          complaint_name: string
          description?: string | null
          refer_threshold?: string | null
          status?: string | null
          stewardship_note?: string | null
        }
        Update: {
          acuity?: string | null
          body_system_id?: string | null
          complaint_id?: string
          complaint_name?: string
          description?: string | null
          refer_threshold?: string | null
          status?: string | null
          stewardship_note?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "complaints_body_system_id_fkey"
            columns: ["body_system_id"]
            isOneToOne: false
            referencedRelation: "body_systems"
            referencedColumns: ["system_id"]
          },
        ]
      }
      conditions: {
        Row: {
          body_system_id: string | null
          condition_id: string
          description: string | null
          icd_10: string | null
          name: string
          refer_threshold: string | null
        }
        Insert: {
          body_system_id?: string | null
          condition_id: string
          description?: string | null
          icd_10?: string | null
          name: string
          refer_threshold?: string | null
        }
        Update: {
          body_system_id?: string | null
          condition_id?: string
          description?: string | null
          icd_10?: string | null
          name?: string
          refer_threshold?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "conditions_body_system_id_fkey"
            columns: ["body_system_id"]
            isOneToOne: false
            referencedRelation: "body_systems"
            referencedColumns: ["system_id"]
          },
        ]
      }
      constitutions: {
        Row: {
          constitution_id: string
          deprecated: boolean
          description: string | null
          name: string
          system: string | null
        }
        Insert: {
          constitution_id: string
          deprecated?: boolean
          description?: string | null
          name: string
          system?: string | null
        }
        Update: {
          constitution_id?: string
          deprecated?: boolean
          description?: string | null
          name?: string
          system?: string | null
        }
        Relationships: []
      }
      contraindications: {
        Row: {
          clinical_guidance: string | null
          contraindication_id: string
          herb_id: string
          interacting_entity: string
          mechanism_rationale: string | null
          severity: Database["public"]["Enums"]["severity_level"]
          source_citation: string | null
          type: Database["public"]["Enums"]["contraindication_kind"]
        }
        Insert: {
          clinical_guidance?: string | null
          contraindication_id: string
          herb_id: string
          interacting_entity: string
          mechanism_rationale?: string | null
          severity: Database["public"]["Enums"]["severity_level"]
          source_citation?: string | null
          type: Database["public"]["Enums"]["contraindication_kind"]
        }
        Update: {
          clinical_guidance?: string | null
          contraindication_id?: string
          herb_id?: string
          interacting_entity?: string
          mechanism_rationale?: string | null
          severity?: Database["public"]["Enums"]["severity_level"]
          source_citation?: string | null
          type?: Database["public"]["Enums"]["contraindication_kind"]
        }
        Relationships: [
          {
            foreignKeyName: "contraindications_herb_id_fkey"
            columns: ["herb_id"]
            isOneToOne: false
            referencedRelation: "herbs"
            referencedColumns: ["herb_id"]
          },
          {
            foreignKeyName: "contraindications_herb_id_fkey"
            columns: ["herb_id"]
            isOneToOne: false
            referencedRelation: "herbs_clinical_v"
            referencedColumns: ["herb_id"]
          },
          {
            foreignKeyName: "contraindications_herb_id_fkey"
            columns: ["herb_id"]
            isOneToOne: false
            referencedRelation: "herbs_directory_v"
            referencedColumns: ["herb_id"]
          },
          {
            foreignKeyName: "contraindications_herb_id_fkey"
            columns: ["herb_id"]
            isOneToOne: false
            referencedRelation: "herbs_public"
            referencedColumns: ["herb_id"]
          },
        ]
      }
      course_sales: {
        Row: {
          amount_cents: number | null
          currency: string | null
          email: string | null
          id: number
          inserted_at: string
          lw_event_id: string | null
          occurred_at: string
          product_id: string | null
          product_title: string | null
          raw: Json | null
        }
        Insert: {
          amount_cents?: number | null
          currency?: string | null
          email?: string | null
          id?: never
          inserted_at?: string
          lw_event_id?: string | null
          occurred_at?: string
          product_id?: string | null
          product_title?: string | null
          raw?: Json | null
        }
        Update: {
          amount_cents?: number | null
          currency?: string | null
          email?: string | null
          id?: never
          inserted_at?: string
          lw_event_id?: string | null
          occurred_at?: string
          product_id?: string | null
          product_title?: string | null
          raw?: Json | null
        }
        Relationships: []
      }
      cta_events: {
        Row: {
          cta: string
          id: string
          is_bot: boolean
          lookup_key: string | null
          occurred_at: string
          path: string
          visitor_hash: string | null
        }
        Insert: {
          cta: string
          id?: string
          is_bot?: boolean
          lookup_key?: string | null
          occurred_at?: string
          path: string
          visitor_hash?: string | null
        }
        Update: {
          cta?: string
          id?: string
          is_bot?: boolean
          lookup_key?: string | null
          occurred_at?: string
          path?: string
          visitor_hash?: string | null
        }
        Relationships: []
      }
      diagnostic_completions: {
        Row: {
          axis_confidence: Json | null
          completed_at: string
          created_at: string
          eden_constitution: string | null
          framework_readings: Json | null
          galenic_temperament:
            | Database["public"]["Enums"]["galenic_temperament_type"]
            | null
          id: string
          moisture_score: number | null
          person_profile_id: string
          quiz_version: string
          raw_responses: Json | null
          temperature_score: number | null
          tissue_state_profile: Json | null
          tone_score: number | null
          user_id: string
          vital_force_reading:
            | Database["public"]["Enums"]["vital_force_reading_type"]
            | null
        }
        Insert: {
          axis_confidence?: Json | null
          completed_at?: string
          created_at?: string
          eden_constitution?: string | null
          framework_readings?: Json | null
          galenic_temperament?:
            | Database["public"]["Enums"]["galenic_temperament_type"]
            | null
          id?: string
          moisture_score?: number | null
          person_profile_id: string
          quiz_version?: string
          raw_responses?: Json | null
          temperature_score?: number | null
          tissue_state_profile?: Json | null
          tone_score?: number | null
          user_id: string
          vital_force_reading?:
            | Database["public"]["Enums"]["vital_force_reading_type"]
            | null
        }
        Update: {
          axis_confidence?: Json | null
          completed_at?: string
          created_at?: string
          eden_constitution?: string | null
          framework_readings?: Json | null
          galenic_temperament?:
            | Database["public"]["Enums"]["galenic_temperament_type"]
            | null
          id?: string
          moisture_score?: number | null
          person_profile_id?: string
          quiz_version?: string
          raw_responses?: Json | null
          temperature_score?: number | null
          tissue_state_profile?: Json | null
          tone_score?: number | null
          user_id?: string
          vital_force_reading?:
            | Database["public"]["Enums"]["vital_force_reading_type"]
            | null
        }
        Relationships: [
          {
            foreignKeyName: "diagnostic_completions_eden_constitution_fkey"
            columns: ["eden_constitution"]
            isOneToOne: false
            referencedRelation: "eden_patterns"
            referencedColumns: ["slug"]
          },
          {
            foreignKeyName: "diagnostic_completions_person_profile_id_fkey"
            columns: ["person_profile_id"]
            isOneToOne: false
            referencedRelation: "diagnostic_profile_v"
            referencedColumns: ["person_profile_id"]
          },
          {
            foreignKeyName: "diagnostic_completions_person_profile_id_fkey"
            columns: ["person_profile_id"]
            isOneToOne: false
            referencedRelation: "person_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      digest_runs: {
        Row: {
          captures_count: number | null
          completed_at: string | null
          created_at: string
          digest_date: string
          error_message: string | null
          id: string
          status: string
          triggered_at: string
          window_end: string
          window_start: string
        }
        Insert: {
          captures_count?: number | null
          completed_at?: string | null
          created_at?: string
          digest_date: string
          error_message?: string | null
          id?: string
          status?: string
          triggered_at?: string
          window_end: string
          window_start: string
        }
        Update: {
          captures_count?: number | null
          completed_at?: string | null
          created_at?: string
          digest_date?: string
          error_message?: string | null
          id?: string
          status?: string
          triggered_at?: string
          window_end?: string
          window_start?: string
        }
        Relationships: []
      }
      doshas: {
        Row: {
          description: string | null
          dosha_id: string
          dosha_name: string
          system: string
        }
        Insert: {
          description?: string | null
          dosha_id: string
          dosha_name: string
          system?: string
        }
        Update: {
          description?: string | null
          dosha_id?: string
          dosha_name?: string
          system?: string
        }
        Relationships: []
      }
      eden_patterns: {
        Row: {
          created_at: string
          description: string
          moisture: string
          name: string
          pattern_id: string
          primary_text_citation: Json
          secondary_citation: Json
          slug: string
          tagline: string
          temperature: string
          tone: string
        }
        Insert: {
          created_at?: string
          description: string
          moisture: string
          name: string
          pattern_id: string
          primary_text_citation: Json
          secondary_citation: Json
          slug: string
          tagline: string
          temperature: string
          tone: string
        }
        Update: {
          created_at?: string
          description?: string
          moisture?: string
          name?: string
          pattern_id?: string
          primary_text_citation?: Json
          secondary_citation?: Json
          slug?: string
          tagline?: string
          temperature?: string
          tone?: string
        }
        Relationships: []
      }
      email_events: {
        Row: {
          campaign: string | null
          clicked_url: string | null
          email_key: string | null
          event_type: string
          id: number
          inserted_at: string
          occurred_at: string
          raw: Json | null
          recipient: string | null
          resend_email_id: string | null
        }
        Insert: {
          campaign?: string | null
          clicked_url?: string | null
          email_key?: string | null
          event_type: string
          id?: never
          inserted_at?: string
          occurred_at?: string
          raw?: Json | null
          recipient?: string | null
          resend_email_id?: string | null
        }
        Update: {
          campaign?: string | null
          clicked_url?: string | null
          email_key?: string | null
          event_type?: string
          id?: never
          inserted_at?: string
          occurred_at?: string
          raw?: Json | null
          recipient?: string | null
          resend_email_id?: string | null
        }
        Relationships: []
      }
      email_list_unsubscribes: {
        Row: {
          email: string
          list: string
          source: string | null
          unsubscribed_at: string
        }
        Insert: {
          email: string
          list: string
          source?: string | null
          unsubscribed_at?: string
        }
        Update: {
          email?: string
          list?: string
          source?: string | null
          unsubscribed_at?: string
        }
        Relationships: []
      }
      email_oneoff_log: {
        Row: {
          campaign: string
          email: string
          error: string | null
          sent_at: string
          status: string
        }
        Insert: {
          campaign: string
          email: string
          error?: string | null
          sent_at?: string
          status?: string
        }
        Update: {
          campaign?: string
          email?: string
          error?: string | null
          sent_at?: string
          status?: string
        }
        Relationships: []
      }
      esa_invoice_counters: {
        Row: {
          last_no: number
          state: string
          year: number
        }
        Insert: {
          last_no?: number
          state: string
          year: number
        }
        Update: {
          last_no?: number
          state?: string
          year?: number
        }
        Relationships: []
      }
      esa_invoices: {
        Row: {
          created_at: string
          family_email: string
          family_emailed_at: string | null
          fee_cents: number
          founder_alerted_at: string | null
          fulfilled_at: string | null
          fulfilment_note: string | null
          fulfilment_status: string
          id: string
          invoice_date: string
          invoice_number: string
          is_test: boolean
          items: Json
          notes: string | null
          order_id: string | null
          paid_at: string | null
          paid_via: string | null
          parent_name: string
          payment_email_msg_id: string | null
          payment_id: string | null
          pdf_path: string | null
          phone: string | null
          reminder_sent_at: string | null
          second_date: string | null
          sheet_synced_at: string | null
          ship_address: Json | null
          ship_to: string | null
          starter_delivery_id: string | null
          state: string
          status: string
          student_name: string
          submission_id: string
          subtotal_cents: number
          total_cents: number
          updated_at: string
        }
        Insert: {
          created_at?: string
          family_email: string
          family_emailed_at?: string | null
          fee_cents?: number
          founder_alerted_at?: string | null
          fulfilled_at?: string | null
          fulfilment_note?: string | null
          fulfilment_status?: string
          id?: string
          invoice_date: string
          invoice_number: string
          is_test?: boolean
          items: Json
          notes?: string | null
          order_id?: string | null
          paid_at?: string | null
          paid_via?: string | null
          parent_name: string
          payment_email_msg_id?: string | null
          payment_id?: string | null
          pdf_path?: string | null
          phone?: string | null
          reminder_sent_at?: string | null
          second_date?: string | null
          sheet_synced_at?: string | null
          ship_address?: Json | null
          ship_to?: string | null
          starter_delivery_id?: string | null
          state: string
          status?: string
          student_name: string
          submission_id: string
          subtotal_cents: number
          total_cents: number
          updated_at?: string
        }
        Update: {
          created_at?: string
          family_email?: string
          family_emailed_at?: string | null
          fee_cents?: number
          founder_alerted_at?: string | null
          fulfilled_at?: string | null
          fulfilment_note?: string | null
          fulfilment_status?: string
          id?: string
          invoice_date?: string
          invoice_number?: string
          is_test?: boolean
          items?: Json
          notes?: string | null
          order_id?: string | null
          paid_at?: string | null
          paid_via?: string | null
          parent_name?: string
          payment_email_msg_id?: string | null
          payment_id?: string | null
          pdf_path?: string | null
          phone?: string | null
          reminder_sent_at?: string | null
          second_date?: string | null
          sheet_synced_at?: string | null
          ship_address?: Json | null
          ship_to?: string | null
          starter_delivery_id?: string | null
          state?: string
          status?: string
          student_name?: string
          submission_id?: string
          subtotal_cents?: number
          total_cents?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "esa_invoices_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "esa_invoices_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "preorder_broadcast_list"
            referencedColumns: ["order_id"]
          },
          {
            foreignKeyName: "esa_invoices_payment_id_fkey"
            columns: ["payment_id"]
            isOneToOne: false
            referencedRelation: "esa_payments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "esa_invoices_starter_delivery_id_fkey"
            columns: ["starter_delivery_id"]
            isOneToOne: false
            referencedRelation: "starter_deliveries"
            referencedColumns: ["id"]
          },
        ]
      }
      esa_payment_confirmations: {
        Row: {
          created_at: string
          expires_at: string
          invoice_id: string
          payment_id: string | null
          token: string
          used_at: string | null
        }
        Insert: {
          created_at?: string
          expires_at?: string
          invoice_id: string
          payment_id?: string | null
          token?: string
          used_at?: string | null
        }
        Update: {
          created_at?: string
          expires_at?: string
          invoice_id?: string
          payment_id?: string | null
          token?: string
          used_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "esa_payment_confirmations_invoice_id_fkey"
            columns: ["invoice_id"]
            isOneToOne: false
            referencedRelation: "esa_invoices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "esa_payment_confirmations_payment_id_fkey"
            columns: ["payment_id"]
            isOneToOne: false
            referencedRelation: "esa_payments"
            referencedColumns: ["id"]
          },
        ]
      }
      esa_payments: {
        Row: {
          amounts_cents: number[]
          applied: boolean
          created_at: string
          excerpt: string | null
          founder_notified_at: string | null
          from_addr: string | null
          gmail_msg_id: string
          id: string
          invoice_id: string | null
          match_reason: string | null
          match_status: string
          received_at: string | null
          subject: string | null
        }
        Insert: {
          amounts_cents?: number[]
          applied?: boolean
          created_at?: string
          excerpt?: string | null
          founder_notified_at?: string | null
          from_addr?: string | null
          gmail_msg_id: string
          id?: string
          invoice_id?: string | null
          match_reason?: string | null
          match_status: string
          received_at?: string | null
          subject?: string | null
        }
        Update: {
          amounts_cents?: number[]
          applied?: boolean
          created_at?: string
          excerpt?: string | null
          founder_notified_at?: string | null
          from_addr?: string | null
          gmail_msg_id?: string
          id?: string
          invoice_id?: string | null
          match_reason?: string | null
          match_status?: string
          received_at?: string | null
          subject?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "esa_payments_invoice_id_fkey"
            columns: ["invoice_id"]
            isOneToOne: false
            referencedRelation: "esa_invoices"
            referencedColumns: ["id"]
          },
        ]
      }
      feedback_areas: {
        Row: {
          active: boolean
          area_key: string
          expedited: boolean
          label: string
          sort_order: number
          sub_areas: string[]
        }
        Insert: {
          active?: boolean
          area_key: string
          expedited?: boolean
          label: string
          sort_order?: number
          sub_areas?: string[]
        }
        Update: {
          active?: boolean
          area_key?: string
          expedited?: boolean
          label?: string
          sort_order?: number
          sub_areas?: string[]
        }
        Relationships: []
      }
      feedback_submissions: {
        Row: {
          area: string | null
          attachment_url: string | null
          auth_user_id: string | null
          context: Json
          created_at: string
          description: string | null
          effort: number | null
          email: string | null
          frequency: string | null
          id: string
          impact: string | null
          impact_score: number | null
          merged_into: string | null
          message: string
          page_url: string | null
          punch_list_id: string | null
          reach: number | null
          status: string
          status_updated_at: string | null
          sub_area: string | null
          tier: string | null
          title: string | null
          triaged_at: string | null
          type: string | null
          user_agent: string | null
        }
        Insert: {
          area?: string | null
          attachment_url?: string | null
          auth_user_id?: string | null
          context?: Json
          created_at?: string
          description?: string | null
          effort?: number | null
          email?: string | null
          frequency?: string | null
          id?: string
          impact?: string | null
          impact_score?: number | null
          merged_into?: string | null
          message: string
          page_url?: string | null
          punch_list_id?: string | null
          reach?: number | null
          status?: string
          status_updated_at?: string | null
          sub_area?: string | null
          tier?: string | null
          title?: string | null
          triaged_at?: string | null
          type?: string | null
          user_agent?: string | null
        }
        Update: {
          area?: string | null
          attachment_url?: string | null
          auth_user_id?: string | null
          context?: Json
          created_at?: string
          description?: string | null
          effort?: number | null
          email?: string | null
          frequency?: string | null
          id?: string
          impact?: string | null
          impact_score?: number | null
          merged_into?: string | null
          message?: string
          page_url?: string | null
          punch_list_id?: string | null
          reach?: number | null
          status?: string
          status_updated_at?: string | null
          sub_area?: string | null
          tier?: string | null
          title?: string | null
          triaged_at?: string | null
          type?: string | null
          user_agent?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "feedback_submissions_area_fkey"
            columns: ["area"]
            isOneToOne: false
            referencedRelation: "feedback_areas"
            referencedColumns: ["area_key"]
          },
          {
            foreignKeyName: "feedback_submissions_merged_into_fkey"
            columns: ["merged_into"]
            isOneToOne: false
            referencedRelation: "feedback_submissions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "feedback_submissions_punch_list_id_fkey"
            columns: ["punch_list_id"]
            isOneToOne: false
            referencedRelation: "founder_punch_list"
            referencedColumns: ["id"]
          },
        ]
      }
      founder_punch_list: {
        Row: {
          completed_at: string | null
          created_at: string
          detail: string | null
          id: string
          owner: string | null
          sort_order: number
          status: string
          title: string
        }
        Insert: {
          completed_at?: string | null
          created_at?: string
          detail?: string | null
          id?: string
          owner?: string | null
          sort_order?: number
          status?: string
          title: string
        }
        Update: {
          completed_at?: string | null
          created_at?: string
          detail?: string | null
          id?: string
          owner?: string | null
          sort_order?: number
          status?: string
          title?: string
        }
        Relationships: []
      }
      founders_interest: {
        Row: {
          created_at: string
          email: string
          first_name: string | null
          id: string
          phone: string | null
          sms_consent: boolean
          source: string | null
          updated_at: string
        }
        Insert: {
          created_at?: string
          email: string
          first_name?: string | null
          id?: string
          phone?: string | null
          sms_consent?: boolean
          source?: string | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          email?: string
          first_name?: string | null
          id?: string
          phone?: string | null
          sms_consent?: boolean
          source?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      founders_send_log: {
        Row: {
          campaign: string
          email: string
          sent_at: string
        }
        Insert: {
          campaign: string
          email: string
          sent_at?: string
        }
        Update: {
          campaign?: string
          email?: string
          sent_at?: string
        }
        Relationships: []
      }
      founding_milestones: {
        Row: {
          milestone: number
          notified_at: string
          product_id: string
          sold_at_notify: number
        }
        Insert: {
          milestone: number
          notified_at?: string
          product_id: string
          sold_at_notify: number
        }
        Update: {
          milestone?: number
          notified_at?: string
          product_id?: string
          sold_at_notify?: number
        }
        Relationships: [
          {
            foreignKeyName: "founding_milestones_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
      founding_partners: {
        Row: {
          created_at: string
          email: string | null
          follow_ups: number
          handle: string | null
          id: string
          last_touch_at: string | null
          name: string
          next_followup_due: string | null
          notes: string | null
          status: string
          updated_at: string
          welcome_sent_at: string | null
        }
        Insert: {
          created_at?: string
          email?: string | null
          follow_ups?: number
          handle?: string | null
          id?: string
          last_touch_at?: string | null
          name: string
          next_followup_due?: string | null
          notes?: string | null
          status?: string
          updated_at?: string
          welcome_sent_at?: string | null
        }
        Update: {
          created_at?: string
          email?: string | null
          follow_ups?: number
          handle?: string | null
          id?: string
          last_touch_at?: string | null
          name?: string
          next_followup_due?: string | null
          notes?: string | null
          status?: string
          updated_at?: string
          welcome_sent_at?: string | null
        }
        Relationships: []
      }
      herb_favorites: {
        Row: {
          created_at: string
          herb_id: string
          id: string
          person_profile_id: string
        }
        Insert: {
          created_at?: string
          herb_id: string
          id?: string
          person_profile_id: string
        }
        Update: {
          created_at?: string
          herb_id?: string
          id?: string
          person_profile_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "herb_favorites_herb_id_fkey"
            columns: ["herb_id"]
            isOneToOne: false
            referencedRelation: "herbs"
            referencedColumns: ["herb_id"]
          },
          {
            foreignKeyName: "herb_favorites_herb_id_fkey"
            columns: ["herb_id"]
            isOneToOne: false
            referencedRelation: "herbs_clinical_v"
            referencedColumns: ["herb_id"]
          },
          {
            foreignKeyName: "herb_favorites_herb_id_fkey"
            columns: ["herb_id"]
            isOneToOne: false
            referencedRelation: "herbs_directory_v"
            referencedColumns: ["herb_id"]
          },
          {
            foreignKeyName: "herb_favorites_herb_id_fkey"
            columns: ["herb_id"]
            isOneToOne: false
            referencedRelation: "herbs_public"
            referencedColumns: ["herb_id"]
          },
          {
            foreignKeyName: "herb_favorites_person_profile_id_fkey"
            columns: ["person_profile_id"]
            isOneToOne: false
            referencedRelation: "diagnostic_profile_v"
            referencedColumns: ["person_profile_id"]
          },
          {
            foreignKeyName: "herb_favorites_person_profile_id_fkey"
            columns: ["person_profile_id"]
            isOneToOne: false
            referencedRelation: "person_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      herb_synonyms: {
        Row: {
          herb_id: string
          synonym_id: string
          synonym_phrase: string
          type: string | null
        }
        Insert: {
          herb_id: string
          synonym_id: string
          synonym_phrase: string
          type?: string | null
        }
        Update: {
          herb_id?: string
          synonym_id?: string
          synonym_phrase?: string
          type?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "herb_synonyms_herb_id_fkey"
            columns: ["herb_id"]
            isOneToOne: false
            referencedRelation: "herbs"
            referencedColumns: ["herb_id"]
          },
          {
            foreignKeyName: "herb_synonyms_herb_id_fkey"
            columns: ["herb_id"]
            isOneToOne: false
            referencedRelation: "herbs_clinical_v"
            referencedColumns: ["herb_id"]
          },
          {
            foreignKeyName: "herb_synonyms_herb_id_fkey"
            columns: ["herb_id"]
            isOneToOne: false
            referencedRelation: "herbs_directory_v"
            referencedColumns: ["herb_id"]
          },
          {
            foreignKeyName: "herb_synonyms_herb_id_fkey"
            columns: ["herb_id"]
            isOneToOne: false
            referencedRelation: "herbs_public"
            referencedColumns: ["herb_id"]
          },
        ]
      }
      herbs: {
        Row: {
          adulterant_warnings: string | null
          ayurvedic_dosha_aggravates: string | null
          ayurvedic_dosha_match: string | null
          biblical_traditional_reference: string | null
          breastfeeding_safety: string | null
          cautions: string | null
          chief_complaints: string | null
          children_safety: string | null
          classical_contraindications: string | null
          common_name: string
          contraindications_general: string | null
          created_date: string | null
          dietary_avoidances: string | null
          dosage_notes: string | null
          drug_incompatibilities: string | null
          drug_interactions: string | null
          energetics_citation: Json | null
          energetics_summary: string | null
          herb_id: string
          image_filename: string | null
          last_updated: string
          latin_name: string
          moisture: string | null
          notes: string | null
          part_used: string | null
          plant_family: string | null
          positive_pairings: string | null
          pregnancy_safety: string | null
          preparation_doctrine: string | null
          preparation_methods: string | null
          primary_axis: string | null
          primary_sources: string | null
          primary_text_citation: Json | null
          pronunciation: string | null
          refer_threshold: string | null
          secondary_citation: Json | null
          secondary_sources: string | null
          status: string | null
          stewardship_note: string | null
          system_affinity: string | null
          taste: string | null
          tcm_contraindicated_patterns: string | null
          tcm_pattern_match: string | null
          temperature: string | null
          tier_visibility: Database["public"]["Enums"]["subscription_tier"]
          tissue_states_contraindicated: string | null
          tissue_states_indicated: string | null
          traditional_observations: Json | null
          traditional_use_duration: string | null
          western_constitution_match: string | null
        }
        Insert: {
          adulterant_warnings?: string | null
          ayurvedic_dosha_aggravates?: string | null
          ayurvedic_dosha_match?: string | null
          biblical_traditional_reference?: string | null
          breastfeeding_safety?: string | null
          cautions?: string | null
          chief_complaints?: string | null
          children_safety?: string | null
          classical_contraindications?: string | null
          common_name: string
          contraindications_general?: string | null
          created_date?: string | null
          dietary_avoidances?: string | null
          dosage_notes?: string | null
          drug_incompatibilities?: string | null
          drug_interactions?: string | null
          energetics_citation?: Json | null
          energetics_summary?: string | null
          herb_id: string
          image_filename?: string | null
          last_updated?: string
          latin_name: string
          moisture?: string | null
          notes?: string | null
          part_used?: string | null
          plant_family?: string | null
          positive_pairings?: string | null
          pregnancy_safety?: string | null
          preparation_doctrine?: string | null
          preparation_methods?: string | null
          primary_axis?: string | null
          primary_sources?: string | null
          primary_text_citation?: Json | null
          pronunciation?: string | null
          refer_threshold?: string | null
          secondary_citation?: Json | null
          secondary_sources?: string | null
          status?: string | null
          stewardship_note?: string | null
          system_affinity?: string | null
          taste?: string | null
          tcm_contraindicated_patterns?: string | null
          tcm_pattern_match?: string | null
          temperature?: string | null
          tier_visibility?: Database["public"]["Enums"]["subscription_tier"]
          tissue_states_contraindicated?: string | null
          tissue_states_indicated?: string | null
          traditional_observations?: Json | null
          traditional_use_duration?: string | null
          western_constitution_match?: string | null
        }
        Update: {
          adulterant_warnings?: string | null
          ayurvedic_dosha_aggravates?: string | null
          ayurvedic_dosha_match?: string | null
          biblical_traditional_reference?: string | null
          breastfeeding_safety?: string | null
          cautions?: string | null
          chief_complaints?: string | null
          children_safety?: string | null
          classical_contraindications?: string | null
          common_name?: string
          contraindications_general?: string | null
          created_date?: string | null
          dietary_avoidances?: string | null
          dosage_notes?: string | null
          drug_incompatibilities?: string | null
          drug_interactions?: string | null
          energetics_citation?: Json | null
          energetics_summary?: string | null
          herb_id?: string
          image_filename?: string | null
          last_updated?: string
          latin_name?: string
          moisture?: string | null
          notes?: string | null
          part_used?: string | null
          plant_family?: string | null
          positive_pairings?: string | null
          pregnancy_safety?: string | null
          preparation_doctrine?: string | null
          preparation_methods?: string | null
          primary_axis?: string | null
          primary_sources?: string | null
          primary_text_citation?: Json | null
          pronunciation?: string | null
          refer_threshold?: string | null
          secondary_citation?: Json | null
          secondary_sources?: string | null
          status?: string | null
          stewardship_note?: string | null
          system_affinity?: string | null
          taste?: string | null
          tcm_contraindicated_patterns?: string | null
          tcm_pattern_match?: string | null
          temperature?: string | null
          tier_visibility?: Database["public"]["Enums"]["subscription_tier"]
          tissue_states_contraindicated?: string | null
          tissue_states_indicated?: string | null
          traditional_observations?: Json | null
          traditional_use_duration?: string | null
          western_constitution_match?: string | null
        }
        Relationships: []
      }
      herbs_actions: {
        Row: {
          action_id: string
          herb_id: string
          link_id: number
          notes: string | null
          strength_of_indication: string | null
        }
        Insert: {
          action_id: string
          herb_id: string
          link_id?: number
          notes?: string | null
          strength_of_indication?: string | null
        }
        Update: {
          action_id?: string
          herb_id?: string
          link_id?: number
          notes?: string | null
          strength_of_indication?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "herbs_actions_action_id_fkey"
            columns: ["action_id"]
            isOneToOne: false
            referencedRelation: "actions"
            referencedColumns: ["action_id"]
          },
          {
            foreignKeyName: "herbs_actions_herb_id_fkey"
            columns: ["herb_id"]
            isOneToOne: false
            referencedRelation: "herbs"
            referencedColumns: ["herb_id"]
          },
          {
            foreignKeyName: "herbs_actions_herb_id_fkey"
            columns: ["herb_id"]
            isOneToOne: false
            referencedRelation: "herbs_clinical_v"
            referencedColumns: ["herb_id"]
          },
          {
            foreignKeyName: "herbs_actions_herb_id_fkey"
            columns: ["herb_id"]
            isOneToOne: false
            referencedRelation: "herbs_directory_v"
            referencedColumns: ["herb_id"]
          },
          {
            foreignKeyName: "herbs_actions_herb_id_fkey"
            columns: ["herb_id"]
            isOneToOne: false
            referencedRelation: "herbs_public"
            referencedColumns: ["herb_id"]
          },
        ]
      }
      herbs_complaints: {
        Row: {
          complaint_id: string
          herb_id: string
          link_id: number
          notes: string | null
          strength_of_indication: string | null
        }
        Insert: {
          complaint_id: string
          herb_id: string
          link_id?: number
          notes?: string | null
          strength_of_indication?: string | null
        }
        Update: {
          complaint_id?: string
          herb_id?: string
          link_id?: number
          notes?: string | null
          strength_of_indication?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "herbs_complaints_complaint_id_fkey"
            columns: ["complaint_id"]
            isOneToOne: false
            referencedRelation: "complaints"
            referencedColumns: ["complaint_id"]
          },
          {
            foreignKeyName: "herbs_complaints_herb_id_fkey"
            columns: ["herb_id"]
            isOneToOne: false
            referencedRelation: "herbs"
            referencedColumns: ["herb_id"]
          },
          {
            foreignKeyName: "herbs_complaints_herb_id_fkey"
            columns: ["herb_id"]
            isOneToOne: false
            referencedRelation: "herbs_clinical_v"
            referencedColumns: ["herb_id"]
          },
          {
            foreignKeyName: "herbs_complaints_herb_id_fkey"
            columns: ["herb_id"]
            isOneToOne: false
            referencedRelation: "herbs_directory_v"
            referencedColumns: ["herb_id"]
          },
          {
            foreignKeyName: "herbs_complaints_herb_id_fkey"
            columns: ["herb_id"]
            isOneToOne: false
            referencedRelation: "herbs_public"
            referencedColumns: ["herb_id"]
          },
        ]
      }
      herbs_constitutions: {
        Row: {
          constitution_id: string
          herb_id: string
          link_id: number
          notes: string | null
          primary_citation: Json | null
          provenance: string
          relationship: string | null
          secondary_citation: Json | null
          strength_of_indication: string | null
          surfaced: boolean
        }
        Insert: {
          constitution_id: string
          herb_id: string
          link_id?: number
          notes?: string | null
          primary_citation?: Json | null
          provenance?: string
          relationship?: string | null
          secondary_citation?: Json | null
          strength_of_indication?: string | null
          surfaced?: boolean
        }
        Update: {
          constitution_id?: string
          herb_id?: string
          link_id?: number
          notes?: string | null
          primary_citation?: Json | null
          provenance?: string
          relationship?: string | null
          secondary_citation?: Json | null
          strength_of_indication?: string | null
          surfaced?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "herbs_constitutions_constitution_id_fkey"
            columns: ["constitution_id"]
            isOneToOne: false
            referencedRelation: "constitutions"
            referencedColumns: ["constitution_id"]
          },
          {
            foreignKeyName: "herbs_constitutions_constitution_id_fkey"
            columns: ["constitution_id"]
            isOneToOne: false
            referencedRelation: "western_temperaments_v"
            referencedColumns: ["constitution_id"]
          },
          {
            foreignKeyName: "herbs_constitutions_herb_id_fkey"
            columns: ["herb_id"]
            isOneToOne: false
            referencedRelation: "herbs"
            referencedColumns: ["herb_id"]
          },
          {
            foreignKeyName: "herbs_constitutions_herb_id_fkey"
            columns: ["herb_id"]
            isOneToOne: false
            referencedRelation: "herbs_clinical_v"
            referencedColumns: ["herb_id"]
          },
          {
            foreignKeyName: "herbs_constitutions_herb_id_fkey"
            columns: ["herb_id"]
            isOneToOne: false
            referencedRelation: "herbs_directory_v"
            referencedColumns: ["herb_id"]
          },
          {
            foreignKeyName: "herbs_constitutions_herb_id_fkey"
            columns: ["herb_id"]
            isOneToOne: false
            referencedRelation: "herbs_public"
            referencedColumns: ["herb_id"]
          },
        ]
      }
      herbs_doshas_aggravates: {
        Row: {
          dosha_id: string
          herb_id: string
          link_id: number
          notes: string | null
          primary_citation: Json | null
          provenance: string
          secondary_citation: Json | null
          strength_of_indication: string | null
          surfaced: boolean
        }
        Insert: {
          dosha_id: string
          herb_id: string
          link_id?: number
          notes?: string | null
          primary_citation?: Json | null
          provenance?: string
          secondary_citation?: Json | null
          strength_of_indication?: string | null
          surfaced?: boolean
        }
        Update: {
          dosha_id?: string
          herb_id?: string
          link_id?: number
          notes?: string | null
          primary_citation?: Json | null
          provenance?: string
          secondary_citation?: Json | null
          strength_of_indication?: string | null
          surfaced?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "herbs_doshas_aggravates_dosha_id_fkey"
            columns: ["dosha_id"]
            isOneToOne: false
            referencedRelation: "doshas"
            referencedColumns: ["dosha_id"]
          },
          {
            foreignKeyName: "herbs_doshas_aggravates_herb_id_fkey"
            columns: ["herb_id"]
            isOneToOne: false
            referencedRelation: "herbs"
            referencedColumns: ["herb_id"]
          },
          {
            foreignKeyName: "herbs_doshas_aggravates_herb_id_fkey"
            columns: ["herb_id"]
            isOneToOne: false
            referencedRelation: "herbs_clinical_v"
            referencedColumns: ["herb_id"]
          },
          {
            foreignKeyName: "herbs_doshas_aggravates_herb_id_fkey"
            columns: ["herb_id"]
            isOneToOne: false
            referencedRelation: "herbs_directory_v"
            referencedColumns: ["herb_id"]
          },
          {
            foreignKeyName: "herbs_doshas_aggravates_herb_id_fkey"
            columns: ["herb_id"]
            isOneToOne: false
            referencedRelation: "herbs_public"
            referencedColumns: ["herb_id"]
          },
        ]
      }
      herbs_doshas_match: {
        Row: {
          dosha_id: string
          herb_id: string
          link_id: number
          notes: string | null
          primary_citation: Json | null
          provenance: string
          secondary_citation: Json | null
          strength_of_indication: string | null
          surfaced: boolean
        }
        Insert: {
          dosha_id: string
          herb_id: string
          link_id?: number
          notes?: string | null
          primary_citation?: Json | null
          provenance?: string
          secondary_citation?: Json | null
          strength_of_indication?: string | null
          surfaced?: boolean
        }
        Update: {
          dosha_id?: string
          herb_id?: string
          link_id?: number
          notes?: string | null
          primary_citation?: Json | null
          provenance?: string
          secondary_citation?: Json | null
          strength_of_indication?: string | null
          surfaced?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "herbs_doshas_match_dosha_id_fkey"
            columns: ["dosha_id"]
            isOneToOne: false
            referencedRelation: "doshas"
            referencedColumns: ["dosha_id"]
          },
          {
            foreignKeyName: "herbs_doshas_match_herb_id_fkey"
            columns: ["herb_id"]
            isOneToOne: false
            referencedRelation: "herbs"
            referencedColumns: ["herb_id"]
          },
          {
            foreignKeyName: "herbs_doshas_match_herb_id_fkey"
            columns: ["herb_id"]
            isOneToOne: false
            referencedRelation: "herbs_clinical_v"
            referencedColumns: ["herb_id"]
          },
          {
            foreignKeyName: "herbs_doshas_match_herb_id_fkey"
            columns: ["herb_id"]
            isOneToOne: false
            referencedRelation: "herbs_directory_v"
            referencedColumns: ["herb_id"]
          },
          {
            foreignKeyName: "herbs_doshas_match_herb_id_fkey"
            columns: ["herb_id"]
            isOneToOne: false
            referencedRelation: "herbs_public"
            referencedColumns: ["herb_id"]
          },
        ]
      }
      herbs_eden_patterns: {
        Row: {
          aggravating_axes: number
          benefit_note: string | null
          condition_note: string | null
          created_at: string
          derivation: string
          herb_id: string
          link_id: number
          pattern_id: string
          primary_citation: Json | null
          rationale: string | null
          rebalancing_axes: number
          relationship: string
          secondary_citation: Json | null
          surfaced: boolean
          updated_at: string
        }
        Insert: {
          aggravating_axes?: number
          benefit_note?: string | null
          condition_note?: string | null
          created_at?: string
          derivation?: string
          herb_id: string
          link_id?: never
          pattern_id: string
          primary_citation?: Json | null
          rationale?: string | null
          rebalancing_axes?: number
          relationship: string
          secondary_citation?: Json | null
          surfaced?: boolean
          updated_at?: string
        }
        Update: {
          aggravating_axes?: number
          benefit_note?: string | null
          condition_note?: string | null
          created_at?: string
          derivation?: string
          herb_id?: string
          link_id?: never
          pattern_id?: string
          primary_citation?: Json | null
          rationale?: string | null
          rebalancing_axes?: number
          relationship?: string
          secondary_citation?: Json | null
          surfaced?: boolean
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "herbs_eden_patterns_herb_id_fkey"
            columns: ["herb_id"]
            isOneToOne: false
            referencedRelation: "herbs"
            referencedColumns: ["herb_id"]
          },
          {
            foreignKeyName: "herbs_eden_patterns_herb_id_fkey"
            columns: ["herb_id"]
            isOneToOne: false
            referencedRelation: "herbs_clinical_v"
            referencedColumns: ["herb_id"]
          },
          {
            foreignKeyName: "herbs_eden_patterns_herb_id_fkey"
            columns: ["herb_id"]
            isOneToOne: false
            referencedRelation: "herbs_directory_v"
            referencedColumns: ["herb_id"]
          },
          {
            foreignKeyName: "herbs_eden_patterns_herb_id_fkey"
            columns: ["herb_id"]
            isOneToOne: false
            referencedRelation: "herbs_public"
            referencedColumns: ["herb_id"]
          },
          {
            foreignKeyName: "herbs_eden_patterns_pattern_id_fkey"
            columns: ["pattern_id"]
            isOneToOne: false
            referencedRelation: "eden_patterns"
            referencedColumns: ["pattern_id"]
          },
        ]
      }
      herbs_preparations: {
        Row: {
          herb_id: string
          link_id: number
          notes: string | null
          prep_id: string
          strength_of_indication: string | null
        }
        Insert: {
          herb_id: string
          link_id?: number
          notes?: string | null
          prep_id: string
          strength_of_indication?: string | null
        }
        Update: {
          herb_id?: string
          link_id?: number
          notes?: string | null
          prep_id?: string
          strength_of_indication?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "herbs_preparations_herb_id_fkey"
            columns: ["herb_id"]
            isOneToOne: false
            referencedRelation: "herbs"
            referencedColumns: ["herb_id"]
          },
          {
            foreignKeyName: "herbs_preparations_herb_id_fkey"
            columns: ["herb_id"]
            isOneToOne: false
            referencedRelation: "herbs_clinical_v"
            referencedColumns: ["herb_id"]
          },
          {
            foreignKeyName: "herbs_preparations_herb_id_fkey"
            columns: ["herb_id"]
            isOneToOne: false
            referencedRelation: "herbs_directory_v"
            referencedColumns: ["herb_id"]
          },
          {
            foreignKeyName: "herbs_preparations_herb_id_fkey"
            columns: ["herb_id"]
            isOneToOne: false
            referencedRelation: "herbs_public"
            referencedColumns: ["herb_id"]
          },
          {
            foreignKeyName: "herbs_preparations_prep_id_fkey"
            columns: ["prep_id"]
            isOneToOne: false
            referencedRelation: "preparations"
            referencedColumns: ["prep_id"]
          },
        ]
      }
      herbs_systems: {
        Row: {
          herb_id: string
          link_id: number
          notes: string | null
          strength_of_indication: string | null
          system_id: string
        }
        Insert: {
          herb_id: string
          link_id?: number
          notes?: string | null
          strength_of_indication?: string | null
          system_id: string
        }
        Update: {
          herb_id?: string
          link_id?: number
          notes?: string | null
          strength_of_indication?: string | null
          system_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "herbs_systems_herb_id_fkey"
            columns: ["herb_id"]
            isOneToOne: false
            referencedRelation: "herbs"
            referencedColumns: ["herb_id"]
          },
          {
            foreignKeyName: "herbs_systems_herb_id_fkey"
            columns: ["herb_id"]
            isOneToOne: false
            referencedRelation: "herbs_clinical_v"
            referencedColumns: ["herb_id"]
          },
          {
            foreignKeyName: "herbs_systems_herb_id_fkey"
            columns: ["herb_id"]
            isOneToOne: false
            referencedRelation: "herbs_directory_v"
            referencedColumns: ["herb_id"]
          },
          {
            foreignKeyName: "herbs_systems_herb_id_fkey"
            columns: ["herb_id"]
            isOneToOne: false
            referencedRelation: "herbs_public"
            referencedColumns: ["herb_id"]
          },
          {
            foreignKeyName: "herbs_systems_system_id_fkey"
            columns: ["system_id"]
            isOneToOne: false
            referencedRelation: "body_systems"
            referencedColumns: ["system_id"]
          },
        ]
      }
      herbs_tastes: {
        Row: {
          herb_id: string
          link_id: number
          taste_id: string
        }
        Insert: {
          herb_id: string
          link_id?: number
          taste_id: string
        }
        Update: {
          herb_id?: string
          link_id?: number
          taste_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "herbs_tastes_herb_id_fkey"
            columns: ["herb_id"]
            isOneToOne: false
            referencedRelation: "herbs"
            referencedColumns: ["herb_id"]
          },
          {
            foreignKeyName: "herbs_tastes_herb_id_fkey"
            columns: ["herb_id"]
            isOneToOne: false
            referencedRelation: "herbs_clinical_v"
            referencedColumns: ["herb_id"]
          },
          {
            foreignKeyName: "herbs_tastes_herb_id_fkey"
            columns: ["herb_id"]
            isOneToOne: false
            referencedRelation: "herbs_directory_v"
            referencedColumns: ["herb_id"]
          },
          {
            foreignKeyName: "herbs_tastes_herb_id_fkey"
            columns: ["herb_id"]
            isOneToOne: false
            referencedRelation: "herbs_public"
            referencedColumns: ["herb_id"]
          },
          {
            foreignKeyName: "herbs_tastes_taste_id_fkey"
            columns: ["taste_id"]
            isOneToOne: false
            referencedRelation: "tastes"
            referencedColumns: ["taste_id"]
          },
        ]
      }
      herbs_tcm_contraindicated: {
        Row: {
          herb_id: string
          link_id: number
          notes: string | null
          pattern_id: string
          primary_citation: Json | null
          provenance: string
          secondary_citation: Json | null
          strength_of_indication: string | null
          surfaced: boolean
        }
        Insert: {
          herb_id: string
          link_id?: number
          notes?: string | null
          pattern_id: string
          primary_citation?: Json | null
          provenance?: string
          secondary_citation?: Json | null
          strength_of_indication?: string | null
          surfaced?: boolean
        }
        Update: {
          herb_id?: string
          link_id?: number
          notes?: string | null
          pattern_id?: string
          primary_citation?: Json | null
          provenance?: string
          secondary_citation?: Json | null
          strength_of_indication?: string | null
          surfaced?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "herbs_tcm_contraindicated_herb_id_fkey"
            columns: ["herb_id"]
            isOneToOne: false
            referencedRelation: "herbs"
            referencedColumns: ["herb_id"]
          },
          {
            foreignKeyName: "herbs_tcm_contraindicated_herb_id_fkey"
            columns: ["herb_id"]
            isOneToOne: false
            referencedRelation: "herbs_clinical_v"
            referencedColumns: ["herb_id"]
          },
          {
            foreignKeyName: "herbs_tcm_contraindicated_herb_id_fkey"
            columns: ["herb_id"]
            isOneToOne: false
            referencedRelation: "herbs_directory_v"
            referencedColumns: ["herb_id"]
          },
          {
            foreignKeyName: "herbs_tcm_contraindicated_herb_id_fkey"
            columns: ["herb_id"]
            isOneToOne: false
            referencedRelation: "herbs_public"
            referencedColumns: ["herb_id"]
          },
          {
            foreignKeyName: "herbs_tcm_contraindicated_pattern_id_fkey"
            columns: ["pattern_id"]
            isOneToOne: false
            referencedRelation: "tcm_patterns"
            referencedColumns: ["pattern_id"]
          },
        ]
      }
      herbs_tcm_indicated: {
        Row: {
          herb_id: string
          link_id: number
          notes: string | null
          pattern_id: string
          primary_citation: Json | null
          provenance: string
          secondary_citation: Json | null
          strength_of_indication: string | null
          surfaced: boolean
        }
        Insert: {
          herb_id: string
          link_id?: number
          notes?: string | null
          pattern_id: string
          primary_citation?: Json | null
          provenance?: string
          secondary_citation?: Json | null
          strength_of_indication?: string | null
          surfaced?: boolean
        }
        Update: {
          herb_id?: string
          link_id?: number
          notes?: string | null
          pattern_id?: string
          primary_citation?: Json | null
          provenance?: string
          secondary_citation?: Json | null
          strength_of_indication?: string | null
          surfaced?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "herbs_tcm_indicated_herb_id_fkey"
            columns: ["herb_id"]
            isOneToOne: false
            referencedRelation: "herbs"
            referencedColumns: ["herb_id"]
          },
          {
            foreignKeyName: "herbs_tcm_indicated_herb_id_fkey"
            columns: ["herb_id"]
            isOneToOne: false
            referencedRelation: "herbs_clinical_v"
            referencedColumns: ["herb_id"]
          },
          {
            foreignKeyName: "herbs_tcm_indicated_herb_id_fkey"
            columns: ["herb_id"]
            isOneToOne: false
            referencedRelation: "herbs_directory_v"
            referencedColumns: ["herb_id"]
          },
          {
            foreignKeyName: "herbs_tcm_indicated_herb_id_fkey"
            columns: ["herb_id"]
            isOneToOne: false
            referencedRelation: "herbs_public"
            referencedColumns: ["herb_id"]
          },
          {
            foreignKeyName: "herbs_tcm_indicated_pattern_id_fkey"
            columns: ["pattern_id"]
            isOneToOne: false
            referencedRelation: "tcm_patterns"
            referencedColumns: ["pattern_id"]
          },
        ]
      }
      herbs_tissue_states_contraindicated: {
        Row: {
          herb_id: string
          link_id: number
          notes: string | null
          state_id: string
          strength_of_indication: string | null
        }
        Insert: {
          herb_id: string
          link_id?: number
          notes?: string | null
          state_id: string
          strength_of_indication?: string | null
        }
        Update: {
          herb_id?: string
          link_id?: number
          notes?: string | null
          state_id?: string
          strength_of_indication?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "herbs_tissue_states_contraindicated_herb_id_fkey"
            columns: ["herb_id"]
            isOneToOne: false
            referencedRelation: "herbs"
            referencedColumns: ["herb_id"]
          },
          {
            foreignKeyName: "herbs_tissue_states_contraindicated_herb_id_fkey"
            columns: ["herb_id"]
            isOneToOne: false
            referencedRelation: "herbs_clinical_v"
            referencedColumns: ["herb_id"]
          },
          {
            foreignKeyName: "herbs_tissue_states_contraindicated_herb_id_fkey"
            columns: ["herb_id"]
            isOneToOne: false
            referencedRelation: "herbs_directory_v"
            referencedColumns: ["herb_id"]
          },
          {
            foreignKeyName: "herbs_tissue_states_contraindicated_herb_id_fkey"
            columns: ["herb_id"]
            isOneToOne: false
            referencedRelation: "herbs_public"
            referencedColumns: ["herb_id"]
          },
          {
            foreignKeyName: "herbs_tissue_states_contraindicated_state_id_fkey"
            columns: ["state_id"]
            isOneToOne: false
            referencedRelation: "tissue_states"
            referencedColumns: ["state_id"]
          },
        ]
      }
      herbs_tissue_states_indicated: {
        Row: {
          herb_id: string
          link_id: number
          notes: string | null
          state_id: string
          strength_of_indication: string | null
        }
        Insert: {
          herb_id: string
          link_id?: number
          notes?: string | null
          state_id: string
          strength_of_indication?: string | null
        }
        Update: {
          herb_id?: string
          link_id?: number
          notes?: string | null
          state_id?: string
          strength_of_indication?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "herbs_tissue_states_indicated_herb_id_fkey"
            columns: ["herb_id"]
            isOneToOne: false
            referencedRelation: "herbs"
            referencedColumns: ["herb_id"]
          },
          {
            foreignKeyName: "herbs_tissue_states_indicated_herb_id_fkey"
            columns: ["herb_id"]
            isOneToOne: false
            referencedRelation: "herbs_clinical_v"
            referencedColumns: ["herb_id"]
          },
          {
            foreignKeyName: "herbs_tissue_states_indicated_herb_id_fkey"
            columns: ["herb_id"]
            isOneToOne: false
            referencedRelation: "herbs_directory_v"
            referencedColumns: ["herb_id"]
          },
          {
            foreignKeyName: "herbs_tissue_states_indicated_herb_id_fkey"
            columns: ["herb_id"]
            isOneToOne: false
            referencedRelation: "herbs_public"
            referencedColumns: ["herb_id"]
          },
          {
            foreignKeyName: "herbs_tissue_states_indicated_state_id_fkey"
            columns: ["state_id"]
            isOneToOne: false
            referencedRelation: "tissue_states"
            referencedColumns: ["state_id"]
          },
        ]
      }
      internal_testers: {
        Row: {
          created_at: string
          email: string
          note: string | null
        }
        Insert: {
          created_at?: string
          email: string
          note?: string | null
        }
        Update: {
          created_at?: string
          email?: string
          note?: string | null
        }
        Relationships: []
      }
      launch_email_previews: {
        Row: {
          resend_id: string | null
          scheduled_for: string
          sent_at: string
          sequence_position: number
          subject: string | null
        }
        Insert: {
          resend_id?: string | null
          scheduled_for: string
          sent_at?: string
          sequence_position: number
          subject?: string | null
        }
        Update: {
          resend_id?: string | null
          scheduled_for?: string
          sent_at?: string
          sequence_position?: number
          subject?: string | null
        }
        Relationships: []
      }
      launch_email_queue: {
        Row: {
          created_at: string
          error_message: string | null
          first_name: string | null
          id: string
          recipient_email: string
          retry_count: number
          scheduled_for: string
          sent_at: string | null
          sequence_position: number
          status: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          error_message?: string | null
          first_name?: string | null
          id?: string
          recipient_email: string
          retry_count?: number
          scheduled_for: string
          sent_at?: string | null
          sequence_position: number
          status?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          error_message?: string | null
          first_name?: string | null
          id?: string
          recipient_email?: string
          retry_count?: number
          scheduled_for?: string
          sent_at?: string | null
          sequence_position?: number
          status?: string
          updated_at?: string
        }
        Relationships: []
      }
      lulu_events: {
        Row: {
          error: string | null
          event_key: string
          payload: Json | null
          print_job_id: number | null
          processed_at: string | null
          received_at: string
          status: string
          status_name: string | null
        }
        Insert: {
          error?: string | null
          event_key: string
          payload?: Json | null
          print_job_id?: number | null
          processed_at?: string | null
          received_at?: string
          status?: string
          status_name?: string | null
        }
        Update: {
          error?: string | null
          event_key?: string
          payload?: Json | null
          print_job_id?: number | null
          processed_at?: string | null
          received_at?: string
          status?: string
          status_name?: string | null
        }
        Relationships: []
      }
      lulu_jobs: {
        Row: {
          attempts: number
          created_at: string
          id: string
          last_error: string | null
          order_id: string
          print_job_id: number | null
          status: string
          submitted_at: string | null
          updated_at: string
        }
        Insert: {
          attempts?: number
          created_at?: string
          id?: string
          last_error?: string | null
          order_id: string
          print_job_id?: number | null
          status?: string
          submitted_at?: string | null
          updated_at?: string
        }
        Update: {
          attempts?: number
          created_at?: string
          id?: string
          last_error?: string | null
          order_id?: string
          print_job_id?: number | null
          status?: string
          submitted_at?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "lulu_jobs_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: true
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lulu_jobs_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: true
            referencedRelation: "preorder_broadcast_list"
            referencedColumns: ["order_id"]
          },
        ]
      }
      lulu_printables: {
        Row: {
          book_key: string
          cover_url: string | null
          interior_url: string | null
          page_count: number | null
          pod_package_id: string
          printable_id: string | null
          title: string
          updated_at: string
        }
        Insert: {
          book_key: string
          cover_url?: string | null
          interior_url?: string | null
          page_count?: number | null
          pod_package_id: string
          printable_id?: string | null
          title: string
          updated_at?: string
        }
        Update: {
          book_key?: string
          cover_url?: string | null
          interior_url?: string | null
          page_count?: number | null
          pod_package_id?: string
          printable_id?: string | null
          title?: string
          updated_at?: string
        }
        Relationships: []
      }
      magnet_email_queue: {
        Row: {
          band: string
          created_at: string
          error_message: string | null
          first_name: string | null
          id: string
          recipient_email: string
          retry_count: number
          scheduled_for: string
          sent_at: string | null
          sequence_position: number
          status: string
          updated_at: string
        }
        Insert: {
          band: string
          created_at?: string
          error_message?: string | null
          first_name?: string | null
          id?: string
          recipient_email: string
          retry_count?: number
          scheduled_for: string
          sent_at?: string | null
          sequence_position: number
          status?: string
          updated_at?: string
        }
        Update: {
          band?: string
          created_at?: string
          error_message?: string | null
          first_name?: string | null
          id?: string
          recipient_email?: string
          retry_count?: number
          scheduled_for?: string
          sent_at?: string | null
          sequence_position?: number
          status?: string
          updated_at?: string
        }
        Relationships: []
      }
      message_log: {
        Row: {
          channel: string
          created_at: string
          id: string
          order_id: string
          provider_id: string | null
          status: string
          template_key: string
          triggered_by_status: Database["public"]["Enums"]["order_status"]
        }
        Insert: {
          channel: string
          created_at?: string
          id?: string
          order_id: string
          provider_id?: string | null
          status: string
          template_key: string
          triggered_by_status: Database["public"]["Enums"]["order_status"]
        }
        Update: {
          channel?: string
          created_at?: string
          id?: string
          order_id?: string
          provider_id?: string | null
          status?: string
          template_key?: string
          triggered_by_status?: Database["public"]["Enums"]["order_status"]
        }
        Relationships: [
          {
            foreignKeyName: "message_log_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "message_log_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "preorder_broadcast_list"
            referencedColumns: ["order_id"]
          },
        ]
      }
      nurture_email_queue: {
        Row: {
          constitution_pattern: string | null
          created_at: string
          error_message: string | null
          id: string
          recipient_email: string
          retry_count: number
          scheduled_for: string
          sent_at: string | null
          sequence_position: number
          status: string
          updated_at: string
        }
        Insert: {
          constitution_pattern?: string | null
          created_at?: string
          error_message?: string | null
          id?: string
          recipient_email: string
          retry_count?: number
          scheduled_for: string
          sent_at?: string | null
          sequence_position: number
          status?: string
          updated_at?: string
        }
        Update: {
          constitution_pattern?: string | null
          created_at?: string
          error_message?: string | null
          id?: string
          recipient_email?: string
          retry_count?: number
          scheduled_for?: string
          sent_at?: string | null
          sequence_position?: number
          status?: string
          updated_at?: string
        }
        Relationships: []
      }
      order_delay_notices: {
        Row: {
          auto_cancelled_at: string | null
          broadcast_id: string
          id: string
          notice_number: number
          order_id: string
          requires_opt_in: boolean
          responded_at: string | null
          response: string | null
          revised_ship_date: string | null
          sent_at: string
        }
        Insert: {
          auto_cancelled_at?: string | null
          broadcast_id: string
          id?: string
          notice_number: number
          order_id: string
          requires_opt_in: boolean
          responded_at?: string | null
          response?: string | null
          revised_ship_date?: string | null
          sent_at?: string
        }
        Update: {
          auto_cancelled_at?: string | null
          broadcast_id?: string
          id?: string
          notice_number?: number
          order_id?: string
          requires_opt_in?: boolean
          responded_at?: string | null
          response?: string | null
          revised_ship_date?: string | null
          sent_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "order_delay_notices_broadcast_id_fkey"
            columns: ["broadcast_id"]
            isOneToOne: false
            referencedRelation: "broadcasts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_delay_notices_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_delay_notices_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "preorder_broadcast_list"
            referencedColumns: ["order_id"]
          },
        ]
      }
      order_items: {
        Row: {
          created_at: string
          id: string
          is_founding: boolean
          order_id: string
          product_id: string
          quantity: number
          unit_price_cents: number
        }
        Insert: {
          created_at?: string
          id?: string
          is_founding?: boolean
          order_id: string
          product_id: string
          quantity?: number
          unit_price_cents: number
        }
        Update: {
          created_at?: string
          id?: string
          is_founding?: boolean
          order_id?: string
          product_id?: string
          quantity?: number
          unit_price_cents?: number
        }
        Relationships: [
          {
            foreignKeyName: "order_items_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_items_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "preorder_broadcast_list"
            referencedColumns: ["order_id"]
          },
          {
            foreignKeyName: "order_items_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
      orders: {
        Row: {
          accepted_founding_member: boolean
          accepted_ship_window: boolean
          accepted_ship_window_text: string | null
          amount_total_cents: number | null
          created_at: string
          currency: string | null
          customer_email: string | null
          customer_phone: string | null
          delivered_at: string | null
          disclaimer_accepted_at: string | null
          fulfillment: string | null
          id: string
          is_preorder: boolean
          lookup_key: string
          lulu_cost_cents: number | null
          lulu_print_job_id: number | null
          lulu_status: string | null
          lulu_status_message: string | null
          lulu_submitted_at: string | null
          order_number: string
          payment_status: string | null
          product_label: string | null
          quantity: number
          raw: Json | null
          shipped_at: string | null
          shipping_address: Json | null
          shipping_carrier: string | null
          shipping_name: string | null
          sms_consent: boolean
          status: Database["public"]["Enums"]["order_status"]
          stripe_checkout_session_id: string
          stripe_customer_id: string | null
          stripe_payment_intent_id: string | null
          tax_cents: number | null
          tracking_number: string | null
          tracking_url: string | null
          updated_at: string
        }
        Insert: {
          accepted_founding_member?: boolean
          accepted_ship_window?: boolean
          accepted_ship_window_text?: string | null
          amount_total_cents?: number | null
          created_at?: string
          currency?: string | null
          customer_email?: string | null
          customer_phone?: string | null
          delivered_at?: string | null
          disclaimer_accepted_at?: string | null
          fulfillment?: string | null
          id?: string
          is_preorder?: boolean
          lookup_key: string
          lulu_cost_cents?: number | null
          lulu_print_job_id?: number | null
          lulu_status?: string | null
          lulu_status_message?: string | null
          lulu_submitted_at?: string | null
          order_number?: string
          payment_status?: string | null
          product_label?: string | null
          quantity?: number
          raw?: Json | null
          shipped_at?: string | null
          shipping_address?: Json | null
          shipping_carrier?: string | null
          shipping_name?: string | null
          sms_consent?: boolean
          status?: Database["public"]["Enums"]["order_status"]
          stripe_checkout_session_id: string
          stripe_customer_id?: string | null
          stripe_payment_intent_id?: string | null
          tax_cents?: number | null
          tracking_number?: string | null
          tracking_url?: string | null
          updated_at?: string
        }
        Update: {
          accepted_founding_member?: boolean
          accepted_ship_window?: boolean
          accepted_ship_window_text?: string | null
          amount_total_cents?: number | null
          created_at?: string
          currency?: string | null
          customer_email?: string | null
          customer_phone?: string | null
          delivered_at?: string | null
          disclaimer_accepted_at?: string | null
          fulfillment?: string | null
          id?: string
          is_preorder?: boolean
          lookup_key?: string
          lulu_cost_cents?: number | null
          lulu_print_job_id?: number | null
          lulu_status?: string | null
          lulu_status_message?: string | null
          lulu_submitted_at?: string | null
          order_number?: string
          payment_status?: string | null
          product_label?: string | null
          quantity?: number
          raw?: Json | null
          shipped_at?: string | null
          shipping_address?: Json | null
          shipping_carrier?: string | null
          shipping_name?: string | null
          sms_consent?: boolean
          status?: Database["public"]["Enums"]["order_status"]
          stripe_checkout_session_id?: string
          stripe_customer_id?: string | null
          stripe_payment_intent_id?: string | null
          tax_cents?: number | null
          tracking_number?: string | null
          tracking_url?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      outbound_clicks: {
        Row: {
          id: number
          occurred_at: string
          path: string | null
          referer: string | null
          source: string | null
          target: string
          user_agent: string | null
        }
        Insert: {
          id?: never
          occurred_at?: string
          path?: string | null
          referer?: string | null
          source?: string | null
          target: string
          user_agent?: string | null
        }
        Update: {
          id?: never
          occurred_at?: string
          path?: string | null
          referer?: string | null
          source?: string | null
          target?: string
          user_agent?: string | null
        }
        Relationships: []
      }
      outreach_influencers: {
        Row: {
          converted: boolean
          date_sourced: string | null
          display_name: string | null
          disqualify_reason: string | null
          followers: number | null
          handle: string
          last_contacted: string | null
          next_touch_due: string | null
          next_touch_no: string | null
          outcome: string | null
          outcome_date: string | null
          profile_url: string | null
          status: string | null
          synced_at: string
          touches: number
        }
        Insert: {
          converted?: boolean
          date_sourced?: string | null
          display_name?: string | null
          disqualify_reason?: string | null
          followers?: number | null
          handle: string
          last_contacted?: string | null
          next_touch_due?: string | null
          next_touch_no?: string | null
          outcome?: string | null
          outcome_date?: string | null
          profile_url?: string | null
          status?: string | null
          synced_at?: string
          touches?: number
        }
        Update: {
          converted?: boolean
          date_sourced?: string | null
          display_name?: string | null
          disqualify_reason?: string | null
          followers?: number | null
          handle?: string
          last_contacted?: string | null
          next_touch_due?: string | null
          next_touch_no?: string | null
          outcome?: string | null
          outcome_date?: string | null
          profile_url?: string | null
          status?: string | null
          synced_at?: string
          touches?: number
        }
        Relationships: []
      }
      outreach_podcasts: {
        Row: {
          email: string | null
          episodes: number | null
          first_pitch: string | null
          host: string | null
          last_episode: string | null
          last_touch: string | null
          next_action: string | null
          next_action_due: string | null
          recording_date: string | null
          show: string
          status: string | null
          sub_niche: string | null
          synced_at: string
          takes_guests: string | null
          touches: number
        }
        Insert: {
          email?: string | null
          episodes?: number | null
          first_pitch?: string | null
          host?: string | null
          last_episode?: string | null
          last_touch?: string | null
          next_action?: string | null
          next_action_due?: string | null
          recording_date?: string | null
          show: string
          status?: string | null
          sub_niche?: string | null
          synced_at?: string
          takes_guests?: string | null
          touches?: number
        }
        Update: {
          email?: string | null
          episodes?: number | null
          first_pitch?: string | null
          host?: string | null
          last_episode?: string | null
          last_touch?: string | null
          next_action?: string | null
          next_action_due?: string | null
          recording_date?: string | null
          show?: string
          status?: string | null
          sub_niche?: string | null
          synced_at?: string
          takes_guests?: string | null
          touches?: number
        }
        Relationships: []
      }
      page_views: {
        Row: {
          id: string
          is_bot: boolean
          occurred_at: string
          path: string
          referrer_host: string | null
          utm_campaign: string | null
          utm_medium: string | null
          utm_source: string | null
          visitor_hash: string | null
        }
        Insert: {
          id?: string
          is_bot?: boolean
          occurred_at?: string
          path: string
          referrer_host?: string | null
          utm_campaign?: string | null
          utm_medium?: string | null
          utm_source?: string | null
          visitor_hash?: string | null
        }
        Update: {
          id?: string
          is_bot?: boolean
          occurred_at?: string
          path?: string
          referrer_host?: string | null
          utm_campaign?: string | null
          utm_medium?: string | null
          utm_source?: string | null
          visitor_hash?: string | null
        }
        Relationships: []
      }
      partner_inquiries: {
        Row: {
          audience_size: string | null
          auth_user_id: string | null
          context: Json
          created_at: string
          email: string
          group_size: number | null
          id: string
          inquiry_type: string
          message: string | null
          name: string
          org_name: string | null
          source_page: string | null
          status: string
          website: string | null
        }
        Insert: {
          audience_size?: string | null
          auth_user_id?: string | null
          context?: Json
          created_at?: string
          email: string
          group_size?: number | null
          id?: string
          inquiry_type: string
          message?: string | null
          name: string
          org_name?: string | null
          source_page?: string | null
          status?: string
          website?: string | null
        }
        Update: {
          audience_size?: string | null
          auth_user_id?: string | null
          context?: Json
          created_at?: string
          email?: string
          group_size?: number | null
          id?: string
          inquiry_type?: string
          message?: string | null
          name?: string
          org_name?: string | null
          source_page?: string | null
          status?: string
          website?: string | null
        }
        Relationships: []
      }
      partner_referrals: {
        Row: {
          coupon_id: string | null
          customer_email: string | null
          first_seen_at: string
          id: string
          lookup_key: string | null
          promo_code: string
          promo_code_id: string | null
          status: string | null
          subscription_id: string
          tier: string | null
          updated_at: string
        }
        Insert: {
          coupon_id?: string | null
          customer_email?: string | null
          first_seen_at?: string
          id?: string
          lookup_key?: string | null
          promo_code: string
          promo_code_id?: string | null
          status?: string | null
          subscription_id: string
          tier?: string | null
          updated_at?: string
        }
        Update: {
          coupon_id?: string | null
          customer_email?: string | null
          first_seen_at?: string
          id?: string
          lookup_key?: string | null
          promo_code?: string
          promo_code_id?: string | null
          status?: string | null
          subscription_id?: string
          tier?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      payments: {
        Row: {
          amount_cents: number
          created_at: string
          currency: string
          customer_email: string | null
          description: string | null
          fee_cents: number | null
          id: string
          is_internal: boolean
          kind: string
          lookup_key: string | null
          net_cents: number | null
          occurred_at: string
          period_end: string | null
          period_start: string | null
          raw: Json | null
          status: string
          stripe_charge_id: string | null
          stripe_customer_id: string | null
          stripe_event_id: string | null
          stripe_invoice_id: string | null
          stripe_payment_intent_id: string | null
          stripe_subscription_id: string | null
          user_id: string | null
        }
        Insert: {
          amount_cents: number
          created_at?: string
          currency?: string
          customer_email?: string | null
          description?: string | null
          fee_cents?: number | null
          id?: string
          is_internal?: boolean
          kind: string
          lookup_key?: string | null
          net_cents?: number | null
          occurred_at: string
          period_end?: string | null
          period_start?: string | null
          raw?: Json | null
          status: string
          stripe_charge_id?: string | null
          stripe_customer_id?: string | null
          stripe_event_id?: string | null
          stripe_invoice_id?: string | null
          stripe_payment_intent_id?: string | null
          stripe_subscription_id?: string | null
          user_id?: string | null
        }
        Update: {
          amount_cents?: number
          created_at?: string
          currency?: string
          customer_email?: string | null
          description?: string | null
          fee_cents?: number | null
          id?: string
          is_internal?: boolean
          kind?: string
          lookup_key?: string | null
          net_cents?: number | null
          occurred_at?: string
          period_end?: string | null
          period_start?: string | null
          raw?: Json | null
          status?: string
          stripe_charge_id?: string | null
          stripe_customer_id?: string | null
          stripe_event_id?: string | null
          stripe_invoice_id?: string | null
          stripe_payment_intent_id?: string | null
          stripe_subscription_id?: string | null
          user_id?: string | null
        }
        Relationships: []
      }
      person_profile_constitutions: {
        Row: {
          adjusted_by: string | null
          adjustment_note: string | null
          completion_id: string | null
          confidence: number | null
          framework: string
          id: string
          pattern_id: string
          person_profile_id: string
          reading_kind: string
          recorded_at: string
          role: string
          score: number | null
          updated_at: string
        }
        Insert: {
          adjusted_by?: string | null
          adjustment_note?: string | null
          completion_id?: string | null
          confidence?: number | null
          framework: string
          id?: string
          pattern_id: string
          person_profile_id: string
          reading_kind?: string
          recorded_at?: string
          role: string
          score?: number | null
          updated_at?: string
        }
        Update: {
          adjusted_by?: string | null
          adjustment_note?: string | null
          completion_id?: string | null
          confidence?: number | null
          framework?: string
          id?: string
          pattern_id?: string
          person_profile_id?: string
          reading_kind?: string
          recorded_at?: string
          role?: string
          score?: number | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "person_profile_constitutions_completion_id_fkey"
            columns: ["completion_id"]
            isOneToOne: false
            referencedRelation: "diagnostic_completions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "person_profile_constitutions_person_profile_id_fkey"
            columns: ["person_profile_id"]
            isOneToOne: false
            referencedRelation: "diagnostic_profile_v"
            referencedColumns: ["person_profile_id"]
          },
          {
            foreignKeyName: "person_profile_constitutions_person_profile_id_fkey"
            columns: ["person_profile_id"]
            isOneToOne: false
            referencedRelation: "person_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      person_profile_tissue_states: {
        Row: {
          body_system_id: string
          completion_id: string | null
          person_profile_id: string
          recorded_at: string
          tissue_state_id: string
          updated_at: string
        }
        Insert: {
          body_system_id: string
          completion_id?: string | null
          person_profile_id: string
          recorded_at?: string
          tissue_state_id: string
          updated_at?: string
        }
        Update: {
          body_system_id?: string
          completion_id?: string | null
          person_profile_id?: string
          recorded_at?: string
          tissue_state_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "person_profile_tissue_states_body_system_id_fkey"
            columns: ["body_system_id"]
            isOneToOne: false
            referencedRelation: "body_systems"
            referencedColumns: ["system_id"]
          },
          {
            foreignKeyName: "person_profile_tissue_states_completion_id_fkey"
            columns: ["completion_id"]
            isOneToOne: false
            referencedRelation: "diagnostic_completions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "person_profile_tissue_states_person_profile_id_fkey"
            columns: ["person_profile_id"]
            isOneToOne: false
            referencedRelation: "diagnostic_profile_v"
            referencedColumns: ["person_profile_id"]
          },
          {
            foreignKeyName: "person_profile_tissue_states_person_profile_id_fkey"
            columns: ["person_profile_id"]
            isOneToOne: false
            referencedRelation: "person_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "person_profile_tissue_states_tissue_state_id_fkey"
            columns: ["tissue_state_id"]
            isOneToOne: false
            referencedRelation: "tissue_states"
            referencedColumns: ["state_id"]
          },
        ]
      }
      person_profiles: {
        Row: {
          allergies: string | null
          biological_sex:
            | Database["public"]["Enums"]["biological_sex_enum"]
            | null
          conditions: string | null
          created_at: string
          date_of_birth: string | null
          diagnostic_completed_at: string | null
          eden_constitution: string | null
          galenic_temperament:
            | Database["public"]["Enums"]["galenic_temperament_type"]
            | null
          id: string
          is_self: boolean
          medications: string | null
          name: string
          notes: string | null
          profile_kind: Database["public"]["Enums"]["profile_kind_enum"] | null
          updated_at: string
          user_id: string
          vital_force_reading:
            | Database["public"]["Enums"]["vital_force_reading_type"]
            | null
        }
        Insert: {
          allergies?: string | null
          biological_sex?:
            | Database["public"]["Enums"]["biological_sex_enum"]
            | null
          conditions?: string | null
          created_at?: string
          date_of_birth?: string | null
          diagnostic_completed_at?: string | null
          eden_constitution?: string | null
          galenic_temperament?:
            | Database["public"]["Enums"]["galenic_temperament_type"]
            | null
          id?: string
          is_self?: boolean
          medications?: string | null
          name: string
          notes?: string | null
          profile_kind?: Database["public"]["Enums"]["profile_kind_enum"] | null
          updated_at?: string
          user_id: string
          vital_force_reading?:
            | Database["public"]["Enums"]["vital_force_reading_type"]
            | null
        }
        Update: {
          allergies?: string | null
          biological_sex?:
            | Database["public"]["Enums"]["biological_sex_enum"]
            | null
          conditions?: string | null
          created_at?: string
          date_of_birth?: string | null
          diagnostic_completed_at?: string | null
          eden_constitution?: string | null
          galenic_temperament?:
            | Database["public"]["Enums"]["galenic_temperament_type"]
            | null
          id?: string
          is_self?: boolean
          medications?: string | null
          name?: string
          notes?: string | null
          profile_kind?: Database["public"]["Enums"]["profile_kind_enum"] | null
          updated_at?: string
          user_id?: string
          vital_force_reading?:
            | Database["public"]["Enums"]["vital_force_reading_type"]
            | null
        }
        Relationships: [
          {
            foreignKeyName: "person_profiles_eden_constitution_fkey"
            columns: ["eden_constitution"]
            isOneToOne: false
            referencedRelation: "eden_patterns"
            referencedColumns: ["slug"]
          },
        ]
      }
      preparations: {
        Row: {
          description: string | null
          prep_id: string
          preparation_name: string
        }
        Insert: {
          description?: string | null
          prep_id: string
          preparation_name: string
        }
        Update: {
          description?: string | null
          prep_id?: string
          preparation_name?: string
        }
        Relationships: []
      }
      products: {
        Row: {
          active: boolean
          created_at: string
          founding_closed_at: string | null
          founding_price_cents: number
          founding_qty_limit: number | null
          founding_until: string | null
          fulfillment: string
          id: string
          is_preorder: boolean
          name: string
          product_type: string
          retail_price_cents: number
          shipping_tier_cents: number | null
          ships_on: string | null
          sku: string
          stock_qty: number | null
          stripe_founding_price_id: string | null
          stripe_retail_price_id: string | null
          updated_at: string
        }
        Insert: {
          active?: boolean
          created_at?: string
          founding_closed_at?: string | null
          founding_price_cents: number
          founding_qty_limit?: number | null
          founding_until?: string | null
          fulfillment?: string
          id?: string
          is_preorder?: boolean
          name: string
          product_type: string
          retail_price_cents: number
          shipping_tier_cents?: number | null
          ships_on?: string | null
          sku: string
          stock_qty?: number | null
          stripe_founding_price_id?: string | null
          stripe_retail_price_id?: string | null
          updated_at?: string
        }
        Update: {
          active?: boolean
          created_at?: string
          founding_closed_at?: string | null
          founding_price_cents?: number
          founding_qty_limit?: number | null
          founding_until?: string | null
          fulfillment?: string
          id?: string
          is_preorder?: boolean
          name?: string
          product_type?: string
          retail_price_cents?: number
          shipping_tier_cents?: number | null
          ships_on?: string | null
          sku?: string
          stock_qty?: number | null
          stripe_founding_price_id?: string | null
          stripe_retail_price_id?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      profiles: {
        Row: {
          cancel_at_period_end: boolean | null
          constitution_type: string | null
          created_at: string
          current_period_end: string | null
          current_period_start: string | null
          display_name: string | null
          email: string | null
          founding_rate_price_id: string | null
          is_founding_member: boolean
          stripe_customer_id: string | null
          stripe_subscription_id: string | null
          subscription_status: string | null
          subscription_tier: Database["public"]["Enums"]["subscription_tier"]
          updated_at: string
          user_id: string
        }
        Insert: {
          cancel_at_period_end?: boolean | null
          constitution_type?: string | null
          created_at?: string
          current_period_end?: string | null
          current_period_start?: string | null
          display_name?: string | null
          email?: string | null
          founding_rate_price_id?: string | null
          is_founding_member?: boolean
          stripe_customer_id?: string | null
          stripe_subscription_id?: string | null
          subscription_status?: string | null
          subscription_tier?: Database["public"]["Enums"]["subscription_tier"]
          updated_at?: string
          user_id: string
        }
        Update: {
          cancel_at_period_end?: boolean | null
          constitution_type?: string | null
          created_at?: string
          current_period_end?: string | null
          current_period_start?: string | null
          display_name?: string | null
          email?: string | null
          founding_rate_price_id?: string | null
          is_founding_member?: boolean
          stripe_customer_id?: string | null
          stripe_subscription_id?: string | null
          subscription_status?: string | null
          subscription_tier?: Database["public"]["Enums"]["subscription_tier"]
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      quiz_banks: {
        Row: {
          active: boolean
          bank: Json
          created_at: string
          title: string
          version: string
        }
        Insert: {
          active?: boolean
          bank: Json
          created_at?: string
          title: string
          version: string
        }
        Update: {
          active?: boolean
          bank?: Json
          created_at?: string
          title?: string
          version?: string
        }
        Relationships: []
      }
      quiz_completion_failures: {
        Row: {
          ef_error_message: string | null
          id: string
          last_retry_at: string | null
          last_retry_body: string | null
          last_retry_status: number | null
          notes: string | null
          postgrest_body: string | null
          postgrest_status: number | null
          raw_payload: Json
          received_at: string
          resolved_at: string | null
          resolved_quiz_completion_id: string | null
          retry_count: number
        }
        Insert: {
          ef_error_message?: string | null
          id?: string
          last_retry_at?: string | null
          last_retry_body?: string | null
          last_retry_status?: number | null
          notes?: string | null
          postgrest_body?: string | null
          postgrest_status?: number | null
          raw_payload: Json
          received_at?: string
          resolved_at?: string | null
          resolved_quiz_completion_id?: string | null
          retry_count?: number
        }
        Update: {
          ef_error_message?: string | null
          id?: string
          last_retry_at?: string | null
          last_retry_body?: string | null
          last_retry_status?: number | null
          notes?: string | null
          postgrest_body?: string | null
          postgrest_status?: number | null
          raw_payload?: Json
          received_at?: string
          resolved_at?: string | null
          resolved_quiz_completion_id?: string | null
          retry_count?: number
        }
        Relationships: [
          {
            foreignKeyName: "quiz_completion_failures_resolved_quiz_completion_id_fkey"
            columns: ["resolved_quiz_completion_id"]
            isOneToOne: false
            referencedRelation: "quiz_completions"
            referencedColumns: ["id"]
          },
        ]
      }
      quiz_completions: {
        Row: {
          completed_at: string
          constitution_name: string | null
          constitution_nickname: string | null
          constitution_type: string | null
          email: string
          email_1_sent_at: string | null
          email_2_sent_at: string | null
          email_3_sent_at: string | null
          email_4_sent_at: string | null
          email_5_sent_at: string | null
          first_name: string | null
          id: string
          purchased_course: boolean
          purchased_guide: boolean
        }
        Insert: {
          completed_at?: string
          constitution_name?: string | null
          constitution_nickname?: string | null
          constitution_type?: string | null
          email: string
          email_1_sent_at?: string | null
          email_2_sent_at?: string | null
          email_3_sent_at?: string | null
          email_4_sent_at?: string | null
          email_5_sent_at?: string | null
          first_name?: string | null
          id?: string
          purchased_course?: boolean
          purchased_guide?: boolean
        }
        Update: {
          completed_at?: string
          constitution_name?: string | null
          constitution_nickname?: string | null
          constitution_type?: string | null
          email?: string
          email_1_sent_at?: string | null
          email_2_sent_at?: string | null
          email_3_sent_at?: string | null
          email_4_sent_at?: string | null
          email_5_sent_at?: string | null
          first_name?: string | null
          id?: string
          purchased_course?: boolean
          purchased_guide?: boolean
        }
        Relationships: []
      }
      refer_out_triggers: {
        Row: {
          action: string
          severity: Database["public"]["Enums"]["severity_level"]
          trigger_description: string
          trigger_id: string
        }
        Insert: {
          action: string
          severity: Database["public"]["Enums"]["severity_level"]
          trigger_description: string
          trigger_id: string
        }
        Update: {
          action?: string
          severity?: Database["public"]["Enums"]["severity_level"]
          trigger_description?: string
          trigger_id?: string
        }
        Relationships: []
      }
      resend_contact_state: {
        Row: {
          band: string | null
          created_at: string
          email: string
          engagement_tier: string | null
          founding: string | null
          funnel: string | null
          last_error: string | null
          last_status: number | null
          purchase_status: string | null
          quiz_status: string | null
          segments: string[]
          state_hash: string
          synced_at: string
          updated_at: string
        }
        Insert: {
          band?: string | null
          created_at?: string
          email: string
          engagement_tier?: string | null
          founding?: string | null
          funnel?: string | null
          last_error?: string | null
          last_status?: number | null
          purchase_status?: string | null
          quiz_status?: string | null
          segments?: string[]
          state_hash: string
          synced_at?: string
          updated_at?: string
        }
        Update: {
          band?: string | null
          created_at?: string
          email?: string
          engagement_tier?: string | null
          founding?: string | null
          funnel?: string | null
          last_error?: string | null
          last_status?: number | null
          purchase_status?: string | null
          quiz_status?: string | null
          segments?: string[]
          state_hash?: string
          synced_at?: string
          updated_at?: string
        }
        Relationships: []
      }
      schema_fields: {
        Row: {
          column_name: string | null
          description: string | null
          display_name: string | null
          field_id: string
          sheet: string | null
          tier: string | null
        }
        Insert: {
          column_name?: string | null
          description?: string | null
          display_name?: string | null
          field_id: string
          sheet?: string | null
          tier?: string | null
        }
        Update: {
          column_name?: string | null
          description?: string | null
          display_name?: string | null
          field_id?: string
          sheet?: string | null
          tier?: string | null
        }
        Relationships: []
      }
      schema_version: {
        Row: {
          description: string | null
          migration_notes: string | null
          release_date: string | null
          version: string
        }
        Insert: {
          description?: string | null
          migration_notes?: string | null
          release_date?: string | null
          version: string
        }
        Update: {
          description?: string | null
          migration_notes?: string | null
          release_date?: string | null
          version?: string
        }
        Relationships: []
      }
      sources: {
        Row: {
          full_citation: string
          public_domain:
            | Database["public"]["Enums"]["public_domain_flag"]
            | null
          short_name: string
          source_id: string
          tradition: string | null
          url: string | null
          year: string | null
        }
        Insert: {
          full_citation: string
          public_domain?:
            | Database["public"]["Enums"]["public_domain_flag"]
            | null
          short_name: string
          source_id: string
          tradition?: string | null
          url?: string | null
          year?: string | null
        }
        Update: {
          full_citation?: string
          public_domain?:
            | Database["public"]["Enums"]["public_domain_flag"]
            | null
          short_name?: string
          source_id?: string
          tradition?: string | null
          url?: string | null
          year?: string | null
        }
        Relationships: []
      }
      starter_credit_phases: {
        Row: {
          codes_affected: number
          founding_units_at_trigger: number
          phase: string
          policy: string
          triggered_at: string
        }
        Insert: {
          codes_affected?: number
          founding_units_at_trigger: number
          phase: string
          policy: string
          triggered_at?: string
        }
        Update: {
          codes_affected?: number
          founding_units_at_trigger?: number
          phase?: string
          policy?: string
          triggered_at?: string
        }
        Relationships: []
      }
      starter_credits: {
        Row: {
          amount_cents: number
          code: string
          created_at: string
          deactivated_at: string | null
          deactivated_reason: string | null
          email: string
          id: string
          issued_at: string
          order_id: string | null
          purchaser_name: string | null
          redeemed_at: string | null
          redeemed_order_id: string | null
          redeemed_session_id: string | null
          stripe_checkout_session_id: string
          stripe_customer_id: string
          stripe_promotion_code_id: string
        }
        Insert: {
          amount_cents: number
          code: string
          created_at?: string
          deactivated_at?: string | null
          deactivated_reason?: string | null
          email: string
          id?: string
          issued_at?: string
          order_id?: string | null
          purchaser_name?: string | null
          redeemed_at?: string | null
          redeemed_order_id?: string | null
          redeemed_session_id?: string | null
          stripe_checkout_session_id: string
          stripe_customer_id: string
          stripe_promotion_code_id: string
        }
        Update: {
          amount_cents?: number
          code?: string
          created_at?: string
          deactivated_at?: string | null
          deactivated_reason?: string | null
          email?: string
          id?: string
          issued_at?: string
          order_id?: string | null
          purchaser_name?: string | null
          redeemed_at?: string | null
          redeemed_order_id?: string | null
          redeemed_session_id?: string | null
          stripe_checkout_session_id?: string
          stripe_customer_id?: string
          stripe_promotion_code_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "starter_credits_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "starter_credits_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "preorder_broadcast_list"
            referencedColumns: ["order_id"]
          },
          {
            foreignKeyName: "starter_credits_redeemed_order_id_fkey"
            columns: ["redeemed_order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "starter_credits_redeemed_order_id_fkey"
            columns: ["redeemed_order_id"]
            isOneToOne: false
            referencedRelation: "preorder_broadcast_list"
            referencedColumns: ["order_id"]
          },
        ]
      }
      starter_deliveries: {
        Row: {
          attempts: number
          created_at: string
          download_token: string
          email: string
          id: string
          last_error: string | null
          links_expire_at: string | null
          nb_object_path: string | null
          order_id: string | null
          purchaser_name: string | null
          ra_object_path: string | null
          sent_at: string | null
          status: string
          stripe_checkout_session_id: string
          tg_object_path: string | null
          updated_at: string
        }
        Insert: {
          attempts?: number
          created_at?: string
          download_token: string
          email: string
          id?: string
          last_error?: string | null
          links_expire_at?: string | null
          nb_object_path?: string | null
          order_id?: string | null
          purchaser_name?: string | null
          ra_object_path?: string | null
          sent_at?: string | null
          status?: string
          stripe_checkout_session_id: string
          tg_object_path?: string | null
          updated_at?: string
        }
        Update: {
          attempts?: number
          created_at?: string
          download_token?: string
          email?: string
          id?: string
          last_error?: string | null
          links_expire_at?: string | null
          nb_object_path?: string | null
          order_id?: string | null
          purchaser_name?: string | null
          ra_object_path?: string | null
          sent_at?: string | null
          status?: string
          stripe_checkout_session_id?: string
          tg_object_path?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "starter_deliveries_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "starter_deliveries_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "preorder_broadcast_list"
            referencedColumns: ["order_id"]
          },
        ]
      }
      starter_delivery_attempts: {
        Row: {
          attempt: number
          created_at: string
          delivery_id: string | null
          detail: string | null
          duration_ms: number | null
          id: string
          ok: boolean
          stage: string
          stripe_checkout_session_id: string
        }
        Insert: {
          attempt: number
          created_at?: string
          delivery_id?: string | null
          detail?: string | null
          duration_ms?: number | null
          id?: string
          ok: boolean
          stage: string
          stripe_checkout_session_id: string
        }
        Update: {
          attempt?: number
          created_at?: string
          delivery_id?: string | null
          detail?: string | null
          duration_ms?: number | null
          id?: string
          ok?: boolean
          stage?: string
          stripe_checkout_session_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "starter_delivery_attempts_delivery_id_fkey"
            columns: ["delivery_id"]
            isOneToOne: false
            referencedRelation: "starter_deliveries"
            referencedColumns: ["id"]
          },
        ]
      }
      stripe_events: {
        Row: {
          error: string | null
          event_id: string
          payload: Json | null
          processed_at: string | null
          received_at: string
          status: string
          type: string
        }
        Insert: {
          error?: string | null
          event_id: string
          payload?: Json | null
          processed_at?: string | null
          received_at?: string
          status?: string
          type: string
        }
        Update: {
          error?: string | null
          event_id?: string
          payload?: Json | null
          processed_at?: string | null
          received_at?: string
          status?: string
          type?: string
        }
        Relationships: []
      }
      subscription_events: {
        Row: {
          event_id: string
          payload: Json
          received_at: string
          stripe_event_id: string | null
          stripe_event_type: string
          user_id: string | null
        }
        Insert: {
          event_id?: string
          payload: Json
          received_at?: string
          stripe_event_id?: string | null
          stripe_event_type: string
          user_id?: string | null
        }
        Update: {
          event_id?: string
          payload?: Json
          received_at?: string
          stripe_event_id?: string | null
          stripe_event_type?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "subscription_events_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["user_id"]
          },
        ]
      }
      tastes: {
        Row: {
          taste_id: string
          taste_name: string
        }
        Insert: {
          taste_id: string
          taste_name: string
        }
        Update: {
          taste_id?: string
          taste_name?: string
        }
        Relationships: []
      }
      tcm_patterns: {
        Row: {
          category: string | null
          description: string | null
          pattern_id: string
          pattern_name: string
        }
        Insert: {
          category?: string | null
          description?: string | null
          pattern_id: string
          pattern_name: string
        }
        Update: {
          category?: string | null
          description?: string | null
          pattern_id?: string
          pattern_name?: string
        }
        Relationships: []
      }
      tissue_states: {
        Row: {
          clinical_canonical: boolean
          description: string | null
          opposing_state_id: string | null
          state_id: string
          state_name: string
        }
        Insert: {
          clinical_canonical?: boolean
          description?: string | null
          opposing_state_id?: string | null
          state_id: string
          state_name: string
        }
        Update: {
          clinical_canonical?: boolean
          description?: string | null
          opposing_state_id?: string | null
          state_id?: string
          state_name?: string
        }
        Relationships: [
          {
            foreignKeyName: "tissue_states_opposing_state_id_fkey"
            columns: ["opposing_state_id"]
            isOneToOne: false
            referencedRelation: "tissue_states"
            referencedColumns: ["state_id"]
          },
        ]
      }
      waitlist_signups: {
        Row: {
          consents: Json
          created_at: string
          email: string
          entered_at: string
          entry_funnel: Database["public"]["Enums"]["entry_funnel"]
          first_name: string | null
          id: string
          last_name: string | null
          metadata: Json
          referrer: string | null
          resend_contact_id: string | null
          resend_synced_at: string | null
          source: string | null
          source_url: string | null
          unsubscribed_at: string | null
          updated_at: string
          utm_campaign: string | null
          utm_content: string | null
          utm_medium: string | null
          utm_source: string | null
          utm_term: string | null
        }
        Insert: {
          consents?: Json
          created_at?: string
          email: string
          entered_at?: string
          entry_funnel: Database["public"]["Enums"]["entry_funnel"]
          first_name?: string | null
          id?: string
          last_name?: string | null
          metadata?: Json
          referrer?: string | null
          resend_contact_id?: string | null
          resend_synced_at?: string | null
          source?: string | null
          source_url?: string | null
          unsubscribed_at?: string | null
          updated_at?: string
          utm_campaign?: string | null
          utm_content?: string | null
          utm_medium?: string | null
          utm_source?: string | null
          utm_term?: string | null
        }
        Update: {
          consents?: Json
          created_at?: string
          email?: string
          entered_at?: string
          entry_funnel?: Database["public"]["Enums"]["entry_funnel"]
          first_name?: string | null
          id?: string
          last_name?: string | null
          metadata?: Json
          referrer?: string | null
          resend_contact_id?: string | null
          resend_synced_at?: string | null
          source?: string | null
          source_url?: string | null
          unsubscribed_at?: string | null
          updated_at?: string
          utm_campaign?: string | null
          utm_content?: string | null
          utm_medium?: string | null
          utm_source?: string | null
          utm_term?: string | null
        }
        Relationships: []
      }
      weekly_trends_runs: {
        Row: {
          completed_at: string | null
          created_at: string
          error_message: string | null
          id: string
          leads_this_week: number | null
          run_date: string
          status: string
          triggered_at: string
        }
        Insert: {
          completed_at?: string | null
          created_at?: string
          error_message?: string | null
          id?: string
          leads_this_week?: number | null
          run_date: string
          status?: string
          triggered_at?: string
        }
        Update: {
          completed_at?: string | null
          created_at?: string
          error_message?: string | null
          id?: string
          leads_this_week?: number | null
          run_date?: string
          status?: string
          triggered_at?: string
        }
        Relationships: []
      }
    }
    Views: {
      contraindications_safety_v: {
        Row: {
          clinical_guidance: string | null
          contraindication_id: string | null
          herb_id: string | null
          interacting_entity: string | null
          severity: Database["public"]["Enums"]["severity_level"] | null
          type: Database["public"]["Enums"]["contraindication_kind"] | null
        }
        Insert: {
          clinical_guidance?: string | null
          contraindication_id?: string | null
          herb_id?: string | null
          interacting_entity?: string | null
          severity?: Database["public"]["Enums"]["severity_level"] | null
          type?: Database["public"]["Enums"]["contraindication_kind"] | null
        }
        Update: {
          clinical_guidance?: string | null
          contraindication_id?: string | null
          herb_id?: string | null
          interacting_entity?: string | null
          severity?: Database["public"]["Enums"]["severity_level"] | null
          type?: Database["public"]["Enums"]["contraindication_kind"] | null
        }
        Relationships: [
          {
            foreignKeyName: "contraindications_herb_id_fkey"
            columns: ["herb_id"]
            isOneToOne: false
            referencedRelation: "herbs"
            referencedColumns: ["herb_id"]
          },
          {
            foreignKeyName: "contraindications_herb_id_fkey"
            columns: ["herb_id"]
            isOneToOne: false
            referencedRelation: "herbs_clinical_v"
            referencedColumns: ["herb_id"]
          },
          {
            foreignKeyName: "contraindications_herb_id_fkey"
            columns: ["herb_id"]
            isOneToOne: false
            referencedRelation: "herbs_directory_v"
            referencedColumns: ["herb_id"]
          },
          {
            foreignKeyName: "contraindications_herb_id_fkey"
            columns: ["herb_id"]
            isOneToOne: false
            referencedRelation: "herbs_public"
            referencedColumns: ["herb_id"]
          },
        ]
      }
      crm_people: {
        Row: {
          bought_course: boolean | null
          bought_guide: boolean | null
          email: string | null
          entry_funnel: string | null
          first_name: string | null
          first_seen: string | null
          homeschool_bands: string | null
          is_founding_member: boolean | null
          last_name: string | null
          magnet_sent: number | null
          nurture_pos: number | null
          nurture_sent: number | null
          quiz_at: string | null
          quiz_pattern: string | null
          source: string | null
          stage: string | null
          subscription_status: string | null
          subscription_tier:
            | Database["public"]["Enums"]["subscription_tier"]
            | null
          unsubscribed: boolean | null
          utm_campaign: string | null
          utm_source: string | null
        }
        Relationships: []
      }
      diagnostic_profile_v: {
        Row: {
          diagnostic_completed_at: string | null
          galenic_temperament:
            | Database["public"]["Enums"]["galenic_temperament_type"]
            | null
          has_full_diagnostic_depth: boolean | null
          pattern: string | null
          person_profile_id: string | null
          tissue_state_profile: Json | null
          user_id: string | null
          vital_force_reading:
            | Database["public"]["Enums"]["vital_force_reading_type"]
            | null
        }
        Insert: {
          diagnostic_completed_at?: string | null
          galenic_temperament?:
            | Database["public"]["Enums"]["galenic_temperament_type"]
            | null
          has_full_diagnostic_depth?: never
          pattern?: string | null
          person_profile_id?: string | null
          tissue_state_profile?: never
          user_id?: string | null
          vital_force_reading?:
            | Database["public"]["Enums"]["vital_force_reading_type"]
            | null
        }
        Update: {
          diagnostic_completed_at?: string | null
          galenic_temperament?:
            | Database["public"]["Enums"]["galenic_temperament_type"]
            | null
          has_full_diagnostic_depth?: never
          pattern?: string | null
          person_profile_id?: string | null
          tissue_state_profile?: never
          user_id?: string | null
          vital_force_reading?:
            | Database["public"]["Enums"]["vital_force_reading_type"]
            | null
        }
        Relationships: [
          {
            foreignKeyName: "person_profiles_eden_constitution_fkey"
            columns: ["pattern"]
            isOneToOne: false
            referencedRelation: "eden_patterns"
            referencedColumns: ["slug"]
          },
        ]
      }
      email_queue_health: {
        Row: {
          due_24h: number | null
          failed_24h: number | null
          overdue: number | null
          rail: string | null
          sent_24h: number | null
        }
        Relationships: []
      }
      herb_energetics_evidence_v: {
        Row: {
          agreement_state: string | null
          batch: number | null
          checked_no_reading: Json | null
          counted_readings: Json | null
          disagreement_text: string | null
          herb_id: string | null
          no_counted_source_line: string | null
          no_pre1900_source_found: boolean | null
          rule: string | null
          rule_general: string | null
          source_count: number | null
          sources: Json | null
          sources_agree: boolean | null
        }
        Relationships: []
      }
      herbs_clinical_v: {
        Row: {
          actions: Json | null
          ayurvedic_dosha_aggravates: string | null
          ayurvedic_dosha_match: string | null
          biblical_traditional_reference: string | null
          breastfeeding_safety: string | null
          cautions: string | null
          chief_complaints: string | null
          children_safety: string | null
          common_name: string | null
          complaints_rel: Json | null
          constitutions_rel: Json | null
          contraindications_general: string | null
          dosage_notes: string | null
          doshas_aggravates_rel: Json | null
          doshas_match_rel: Json | null
          drug_interactions: string | null
          energetics_summary: string | null
          herb_id: string | null
          image_filename: string | null
          latin_name: string | null
          moisture: string | null
          notes: string | null
          part_used: string | null
          plant_family: string | null
          pregnancy_safety: string | null
          preparation_methods: string | null
          preparations_rel: Json | null
          primary_sources: string | null
          pronunciation: string | null
          refer_threshold: string | null
          secondary_sources: string | null
          status: string | null
          stewardship_note: string | null
          system_affinity: string | null
          systems_rel: Json | null
          taste: string | null
          tastes_rel: Json | null
          tcm_contraindicated_patterns: string | null
          tcm_contraindicated_rel: Json | null
          tcm_indicated_rel: Json | null
          tcm_pattern_match: string | null
          temperature: string | null
          tier_visibility:
            | Database["public"]["Enums"]["subscription_tier"]
            | null
          tissue_states_contraindicated: string | null
          tissue_states_contraindicated_rel: Json | null
          tissue_states_indicated: string | null
          tissue_states_indicated_rel: Json | null
          western_constitution_match: string | null
        }
        Insert: {
          actions?: never
          ayurvedic_dosha_aggravates?: string | null
          ayurvedic_dosha_match?: string | null
          biblical_traditional_reference?: string | null
          breastfeeding_safety?: string | null
          cautions?: string | null
          chief_complaints?: string | null
          children_safety?: string | null
          common_name?: string | null
          complaints_rel?: never
          constitutions_rel?: never
          contraindications_general?: string | null
          dosage_notes?: string | null
          doshas_aggravates_rel?: never
          doshas_match_rel?: never
          drug_interactions?: string | null
          energetics_summary?: string | null
          herb_id?: string | null
          image_filename?: string | null
          latin_name?: string | null
          moisture?: string | null
          notes?: string | null
          part_used?: string | null
          plant_family?: string | null
          pregnancy_safety?: string | null
          preparation_methods?: string | null
          preparations_rel?: never
          primary_sources?: string | null
          pronunciation?: string | null
          refer_threshold?: string | null
          secondary_sources?: string | null
          status?: string | null
          stewardship_note?: string | null
          system_affinity?: string | null
          systems_rel?: never
          taste?: string | null
          tastes_rel?: never
          tcm_contraindicated_patterns?: string | null
          tcm_contraindicated_rel?: never
          tcm_indicated_rel?: never
          tcm_pattern_match?: string | null
          temperature?: string | null
          tier_visibility?:
            | Database["public"]["Enums"]["subscription_tier"]
            | null
          tissue_states_contraindicated?: string | null
          tissue_states_contraindicated_rel?: never
          tissue_states_indicated?: string | null
          tissue_states_indicated_rel?: never
          western_constitution_match?: string | null
        }
        Update: {
          actions?: never
          ayurvedic_dosha_aggravates?: string | null
          ayurvedic_dosha_match?: string | null
          biblical_traditional_reference?: string | null
          breastfeeding_safety?: string | null
          cautions?: string | null
          chief_complaints?: string | null
          children_safety?: string | null
          common_name?: string | null
          complaints_rel?: never
          constitutions_rel?: never
          contraindications_general?: string | null
          dosage_notes?: string | null
          doshas_aggravates_rel?: never
          doshas_match_rel?: never
          drug_interactions?: string | null
          energetics_summary?: string | null
          herb_id?: string | null
          image_filename?: string | null
          latin_name?: string | null
          moisture?: string | null
          notes?: string | null
          part_used?: string | null
          plant_family?: string | null
          pregnancy_safety?: string | null
          preparation_methods?: string | null
          preparations_rel?: never
          primary_sources?: string | null
          pronunciation?: string | null
          refer_threshold?: string | null
          secondary_sources?: string | null
          status?: string | null
          stewardship_note?: string | null
          system_affinity?: string | null
          systems_rel?: never
          taste?: string | null
          tastes_rel?: never
          tcm_contraindicated_patterns?: string | null
          tcm_contraindicated_rel?: never
          tcm_indicated_rel?: never
          tcm_pattern_match?: string | null
          temperature?: string | null
          tier_visibility?:
            | Database["public"]["Enums"]["subscription_tier"]
            | null
          tissue_states_contraindicated?: string | null
          tissue_states_contraindicated_rel?: never
          tissue_states_indicated?: string | null
          tissue_states_indicated_rel?: never
          western_constitution_match?: string | null
        }
        Relationships: []
      }
      herbs_directory_v: {
        Row: {
          actions_rel: Json | null
          ayurvedic_dosha_aggravates: string | null
          ayurvedic_dosha_match: string | null
          biblical_traditional_reference: string | null
          breastfeeding_safety: string | null
          cautions: string | null
          chief_complaints: string | null
          children_safety: string | null
          common_name: string | null
          complaint_names: string[] | null
          complaints_rel: Json | null
          constitutions_rel: Json | null
          contraindications_general: string | null
          dosage_notes: string | null
          doshas_aggravates_rel: Json | null
          doshas_match_rel: Json | null
          drug_interactions: string | null
          energetics_summary: string | null
          energetics_teaser: string | null
          herb_id: string | null
          image_filename: string | null
          is_locked: boolean | null
          latin_name: string | null
          moisture: string | null
          notes: string | null
          part_used: string | null
          plant_family: string | null
          pregnancy_safety: string | null
          preparation_methods: string | null
          preparations_rel: Json | null
          primary_sources: string | null
          primary_text_citation: Json | null
          pronunciation: string | null
          refer_threshold: string | null
          secondary_citation: Json | null
          secondary_sources: string | null
          status: string | null
          stewardship_note: string | null
          system_affinity: string | null
          systems_rel: Json | null
          taste: string | null
          tastes_rel: Json | null
          tcm_contraindicated_patterns: string | null
          tcm_contraindicated_rel: Json | null
          tcm_indicated_rel: Json | null
          tcm_pattern_match: string | null
          temperature: string | null
          tier_visibility:
            | Database["public"]["Enums"]["subscription_tier"]
            | null
          tissue_states_contraindicated: string | null
          tissue_states_contraindicated_rel: Json | null
          tissue_states_indicated: string | null
          tissue_states_indicated_rel: Json | null
          traditional_observations: Json | null
          western_constitution_match: string | null
        }
        Insert: {
          actions_rel?: never
          ayurvedic_dosha_aggravates?: never
          ayurvedic_dosha_match?: never
          biblical_traditional_reference?: never
          breastfeeding_safety?: never
          cautions?: never
          chief_complaints?: never
          children_safety?: never
          common_name?: string | null
          complaint_names?: never
          complaints_rel?: never
          constitutions_rel?: never
          contraindications_general?: never
          dosage_notes?: never
          doshas_aggravates_rel?: never
          doshas_match_rel?: never
          drug_interactions?: never
          energetics_summary?: never
          energetics_teaser?: never
          herb_id?: string | null
          image_filename?: string | null
          is_locked?: never
          latin_name?: string | null
          moisture?: string | null
          notes?: never
          part_used?: string | null
          plant_family?: string | null
          pregnancy_safety?: never
          preparation_methods?: never
          preparations_rel?: never
          primary_sources?: never
          primary_text_citation?: never
          pronunciation?: string | null
          refer_threshold?: never
          secondary_citation?: never
          secondary_sources?: never
          status?: string | null
          stewardship_note?: never
          system_affinity?: never
          systems_rel?: never
          taste?: never
          tastes_rel?: never
          tcm_contraindicated_patterns?: never
          tcm_contraindicated_rel?: never
          tcm_indicated_rel?: never
          tcm_pattern_match?: never
          temperature?: string | null
          tier_visibility?:
            | Database["public"]["Enums"]["subscription_tier"]
            | null
          tissue_states_contraindicated?: never
          tissue_states_contraindicated_rel?: never
          tissue_states_indicated?: never
          tissue_states_indicated_rel?: never
          traditional_observations?: never
          western_constitution_match?: never
        }
        Update: {
          actions_rel?: never
          ayurvedic_dosha_aggravates?: never
          ayurvedic_dosha_match?: never
          biblical_traditional_reference?: never
          breastfeeding_safety?: never
          cautions?: never
          chief_complaints?: never
          children_safety?: never
          common_name?: string | null
          complaint_names?: never
          complaints_rel?: never
          constitutions_rel?: never
          contraindications_general?: never
          dosage_notes?: never
          doshas_aggravates_rel?: never
          doshas_match_rel?: never
          drug_interactions?: never
          energetics_summary?: never
          energetics_teaser?: never
          herb_id?: string | null
          image_filename?: string | null
          is_locked?: never
          latin_name?: string | null
          moisture?: string | null
          notes?: never
          part_used?: string | null
          plant_family?: string | null
          pregnancy_safety?: never
          preparation_methods?: never
          preparations_rel?: never
          primary_sources?: never
          primary_text_citation?: never
          pronunciation?: string | null
          refer_threshold?: never
          secondary_citation?: never
          secondary_sources?: never
          status?: string | null
          stewardship_note?: never
          system_affinity?: never
          systems_rel?: never
          taste?: never
          tastes_rel?: never
          tcm_contraindicated_patterns?: never
          tcm_contraindicated_rel?: never
          tcm_indicated_rel?: never
          tcm_pattern_match?: never
          temperature?: string | null
          tier_visibility?:
            | Database["public"]["Enums"]["subscription_tier"]
            | null
          tissue_states_contraindicated?: never
          tissue_states_contraindicated_rel?: never
          tissue_states_indicated?: never
          tissue_states_indicated_rel?: never
          traditional_observations?: never
          western_constitution_match?: never
        }
        Relationships: []
      }
      herbs_public: {
        Row: {
          biblical_traditional_reference: string | null
          breastfeeding_safety: string | null
          cautions: string | null
          children_safety: string | null
          common_name: string | null
          contraindications_general: string | null
          energetics_summary: string | null
          herb_id: string | null
          image_filename: string | null
          latin_name: string | null
          moisture: string | null
          part_used: string | null
          plant_family: string | null
          pregnancy_safety: string | null
          pronunciation: string | null
          status: string | null
          stewardship_note: string | null
          taste: string | null
          temperature: string | null
          tier_visibility:
            | Database["public"]["Enums"]["subscription_tier"]
            | null
        }
        Insert: {
          biblical_traditional_reference?: string | null
          breastfeeding_safety?: string | null
          cautions?: string | null
          children_safety?: string | null
          common_name?: string | null
          contraindications_general?: string | null
          energetics_summary?: string | null
          herb_id?: string | null
          image_filename?: string | null
          latin_name?: string | null
          moisture?: string | null
          part_used?: string | null
          plant_family?: string | null
          pregnancy_safety?: string | null
          pronunciation?: string | null
          status?: string | null
          stewardship_note?: string | null
          taste?: string | null
          temperature?: string | null
          tier_visibility?:
            | Database["public"]["Enums"]["subscription_tier"]
            | null
        }
        Update: {
          biblical_traditional_reference?: string | null
          breastfeeding_safety?: string | null
          cautions?: string | null
          children_safety?: string | null
          common_name?: string | null
          contraindications_general?: string | null
          energetics_summary?: string | null
          herb_id?: string | null
          image_filename?: string | null
          latin_name?: string | null
          moisture?: string | null
          part_used?: string | null
          plant_family?: string | null
          pregnancy_safety?: string | null
          pronunciation?: string | null
          status?: string | null
          stewardship_note?: string | null
          taste?: string | null
          temperature?: string | null
          tier_visibility?:
            | Database["public"]["Enums"]["subscription_tier"]
            | null
        }
        Relationships: []
      }
      preorder_broadcast_list: {
        Row: {
          created_at: string | null
          customer_email: string | null
          customer_phone: string | null
          order_id: string | null
          product_label: string | null
          shipping_name: string | null
          sms_consent: boolean | null
          status: Database["public"]["Enums"]["order_status"] | null
        }
        Insert: {
          created_at?: string | null
          customer_email?: string | null
          customer_phone?: string | null
          order_id?: string | null
          product_label?: string | null
          shipping_name?: string | null
          sms_consent?: boolean | null
          status?: Database["public"]["Enums"]["order_status"] | null
        }
        Update: {
          created_at?: string | null
          customer_email?: string | null
          customer_phone?: string | null
          order_id?: string | null
          product_label?: string | null
          shipping_name?: string | null
          sms_consent?: boolean | null
          status?: Database["public"]["Enums"]["order_status"] | null
        }
        Relationships: []
      }
      print_products_public: {
        Row: {
          name: string | null
          retail_price_cents: number | null
          shipping_tier_cents: number | null
          sku: string | null
        }
        Insert: {
          name?: string | null
          retail_price_cents?: number | null
          shipping_tier_cents?: number | null
          sku?: string | null
        }
        Update: {
          name?: string | null
          retail_price_cents?: number | null
          shipping_tier_cents?: number | null
          sku?: string | null
        }
        Relationships: []
      }
      quiz_completion_failure_stats: {
        Row: {
          last_24h_count: number | null
          last_24h_pending: number | null
          max_retries_seen: number | null
          most_recent_failure_at: string | null
          oldest_pending_received_at: string | null
          pending_count: number | null
          resolved_count: number | null
          total_count: number | null
        }
        Relationships: []
      }
      resend_contact_state_computed: {
        Row: {
          band: string | null
          email: string | null
          engagement_tier: string | null
          first_name: string | null
          founding: string | null
          funnel: string | null
          purchase_status: string | null
          quiz_status: string | null
        }
        Relationships: []
      }
      tier_2_waitlist: {
        Row: {
          created_at: string | null
          email: string | null
          first_name: string | null
          id: string | null
        }
        Insert: {
          created_at?: string | null
          email?: string | null
          first_name?: string | null
          id?: string | null
        }
        Update: {
          created_at?: string | null
          email?: string | null
          first_name?: string | null
          id?: string | null
        }
        Relationships: []
      }
      v_disagreement_analytics: {
        Row: {
          axis: string | null
          first_seen: string | null
          framework: string | null
          last_seen: string | null
          occurrences: number | null
          pattern_id: string | null
          quiz_version: string | null
        }
        Relationships: []
      }
      v_herb_conflict_pairs: {
        Row: {
          avoid_framework: string | null
          avoid_pattern: string | null
          herb_id: string | null
          match_framework: string | null
          match_pattern: string | null
        }
        Relationships: []
      }
      v_herb_lens_verdicts: {
        Row: {
          framework: string | null
          herb_id: string | null
          lock44_label: string | null
          note: string | null
          pattern_id: string | null
          primary_citation: Json | null
          provenance: string | null
          secondary_citation: Json | null
          verdict: string | null
        }
        Relationships: []
      }
      v_lead_magnet_stats: {
        Row: {
          capture_day: string | null
          captures: number | null
          funnel: string | null
          source: string | null
        }
        Relationships: []
      }
      western_temperaments_v: {
        Row: {
          constitution_id: string | null
          description: string | null
          name: string | null
        }
        Insert: {
          constitution_id?: string | null
          description?: string | null
          name?: string | null
        }
        Update: {
          constitution_id?: string | null
          description?: string | null
          name?: string | null
        }
        Relationships: []
      }
    }
    Functions: {
      broadcast_rate_bump: {
        Args: { p_key: string; p_window_seconds: number }
        Returns: number
      }
      checkout_rate_bump: {
        Args: { p_ip_hash: string; p_window_seconds?: number }
        Returns: number
      }
      clinical_case_file: {
        Args: { p_person_profile_id: string; p_practitioner: string }
        Returns: Json
      }
      clinical_encounter_ack_refer_out: {
        Args: { p_id: string; p_note: string; p_practitioner: string }
        Returns: Json
      }
      clinical_encounter_upsert: {
        Args: {
          p_breastfeeding: boolean
          p_chief_complaint_id: string
          p_chief_complaint_text: string
          p_id: string
          p_person_profile_id: string
          p_practitioner: string
          p_pregnant: boolean
          p_soap: Json
          p_status: string
          p_trigger_ids: string[]
        }
        Returns: Json
      }
      clinical_encounters_for_profile: {
        Args: { p_person_profile_id: string; p_practitioner: string }
        Returns: Json
      }
      clinical_formularies_list: {
        Args: { p_person_profile_id?: string; p_practitioner: string }
        Returns: Json
      }
      clinical_formulary_save: {
        Args: {
          p_id: string
          p_items: Json
          p_name: string
          p_notes: string
          p_person_profile_id: string
          p_practitioner: string
        }
        Returns: Json
      }
      current_tier: {
        Args: never
        Returns: Database["public"]["Enums"]["subscription_tier"]
      }
      current_user_at_least: { Args: { min_tier: string }; Returns: boolean }
      current_user_tier: { Args: never; Returns: string }
      delay_notices_awaiting_action: {
        Args: never
        Returns: {
          amount_total_cents: number
          customer_email: string
          days_since_notice: number
          notice_sent_at: string
          order_id: string
        }[]
      }
      eden_classify_moisture: { Args: { value: string }; Returns: string }
      eden_classify_temperature: { Args: { value: string }; Returns: string }
      eden_classify_tone: { Args: { value: string }; Returns: string }
      eden_leading_clause: { Args: { value: string }; Returns: string }
      eden_pattern_canonical_slug: { Args: { raw: string }; Returns: string }
      esa_auto_confirm_ready: { Args: never; Returns: boolean }
      esa_mark_invoice_paid: {
        Args: { p_invoice_id: string; p_payment_id: string; p_via: string }
        Returns: boolean
      }
      esa_next_invoice_number: {
        Args: { p_state: string; p_year: number }
        Returns: string
      }
      feedback_merge: {
        Args: { p_canonical: string; p_duplicate: string }
        Returns: undefined
      }
      feedback_promote: { Args: { p_id: string }; Returns: string }
      feedback_triage: {
        Args: {
          p_effort?: number
          p_id: string
          p_impact_score?: number
          p_reach?: number
          p_status: string
        }
        Returns: undefined
      }
      founder_affiliate_commissions: {
        Args: never
        Returns: {
          code: string
          commission_rate: number
          earned_cents: number
          goods_cents: number
          holding_cents: number
          last_order_at: string | null
          last_paid_on: string | null
          orders: number
          owed_cents: number
          paid_cents: number
          partner: string
          payable_cents: number
          promo_code_id: string
          waiting_cents: number
        }[]
      }
      founder_course_funnel: { Args: { p_since: string }; Returns: Json }
      founder_crm_feed: {
        Args: { p_since?: string }
        Returns: {
          email: string
          first_name: string
          first_seen: string
          homeschool_bands: string
          last_name: string
          quiz_pattern: string
          source: string
          stage: string
          subscription_status: string
          unsubscribed: boolean
          utm_source: string
        }[]
      }
      founder_crm_summary: { Args: { p_since?: string }; Returns: Json }
      founder_email_engagement: { Args: { p_since: string }; Returns: Json }
      founder_funnel: { Args: { p_since?: string }; Returns: Json }
      founder_heard_about_counts: { Args: never; Returns: Json }
      founder_lead_feed: {
        Args: { p_since?: string }
        Returns: {
          email: string
          entered_at: string
          first_name: string
          funnel: string
          source: string
          source_url: string
          unsubscribed: boolean
          utm_campaign: string
          utm_source: string
        }[]
      }
      founder_lead_summary: { Args: { p_since?: string }; Returns: Json }
      founder_orders: { Args: { p_since: string }; Returns: Json }
      founder_outreach_influencers: {
        Args: never
        Returns: {
          converted: boolean
          date_sourced: string | null
          display_name: string | null
          disqualify_reason: string | null
          followers: number | null
          handle: string
          last_contacted: string | null
          next_touch_due: string | null
          next_touch_no: string | null
          outcome: string | null
          outcome_date: string | null
          profile_url: string | null
          status: string | null
          synced_at: string
          touches: number
        }[]
        SetofOptions: {
          from: "*"
          to: "outreach_influencers"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      founder_outreach_podcasts: {
        Args: never
        Returns: {
          email: string | null
          episodes: number | null
          first_pitch: string | null
          host: string | null
          last_episode: string | null
          last_touch: string | null
          next_action: string | null
          next_action_due: string | null
          recording_date: string | null
          show: string
          status: string | null
          sub_niche: string | null
          synced_at: string
          takes_guests: string | null
          touches: number
        }[]
        SetofOptions: {
          from: "*"
          to: "outreach_podcasts"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      founder_partner_awaiting_email: {
        Args: never
        Returns: {
          days_waiting: number
          handle: string
          id: string
          name: string
          welcome_sent_at: string
        }[]
      }
      founder_partner_due: {
        Args: never
        Returns: {
          days_overdue: number
          email: string
          follow_ups: number
          handle: string
          last_touch_at: string
          name: string
          next_due: string
          welcome_sent_at: string
        }[]
      }
      founder_partner_engagement: { Args: never; Returns: Json }
      founder_payments: { Args: { p_since: string }; Returns: Json }
      founder_record_affiliate_payout: {
        Args: { p_amount_cents: number; p_note?: string; p_promo_code_id: string }
        Returns: string
      }
      founder_revenue: { Args: { p_since: string }; Returns: Json }
      founder_traffic: { Args: { p_since?: string }; Returns: Json }
      founder_week1_signups_by_source: {
        Args: { p_since: string }
        Returns: Json
      }
      founding_gate: {
        Args: { p_product_id: string }
        Returns: {
          cap: number
          closed: boolean
          sold: number
        }[]
      }
      founding_units_sold: { Args: { p_product_id: string }; Returns: number }
      has_tier: {
        Args: { required: Database["public"]["Enums"]["subscription_tier"] }
        Returns: boolean
      }
      is_founder: { Args: never; Returns: boolean }
      is_internal_email: { Args: { p_email: string }; Returns: boolean }
      is_internal_tester: { Args: { p_email: string }; Returns: boolean }
      lead_capture_digest_window: {
        Args: { p_window_end: string; p_window_start: string }
        Returns: {
          email: string
          entered_at: string
          first_name: string
          funnel: string
          source: string
          source_url: string
          utm_campaign: string
          utm_source: string
        }[]
      }
      person_profile_cap_for_tier: { Args: { tier: string }; Returns: number }
      pocket_materia_medica: {
        Args: {
          p_encounter_id: string
          p_framework?: string
          p_pattern_id?: string
          p_person_profile_id: string
        }
        Returns: Json
      }
      profile_herb_lens_verdicts: {
        Args: { p_profile_id: string }
        Returns: {
          badge: string
          has_conflict: boolean
          herb_id: string
          verdicts: Json
        }[]
      }
      record_cta_click: {
        Args: { p_cta: string; p_lookup_key?: string; p_path?: string }
        Returns: undefined
      }
      record_cta_seen: {
        Args: { p_cta: string; p_path?: string }
        Returns: undefined
      }
      record_page_view: {
        Args: {
          p_path: string
          p_referrer?: string
          p_utm_campaign?: string
          p_utm_medium?: string
          p_utm_source?: string
        }
        Returns: undefined
      }
      show_limit: { Args: never; Returns: number }
      show_trgm: { Args: { "": string }; Returns: string[] }
      starter_conversion_report: {
        Args: never
        Returns: {
          attributed_kit_cents: number
          codes_issued: number
          codes_outstanding: number
          codes_redeemed: number
          gross_starter_cents: number
          median_days_to_redeem: number
          redemption_rate: number
          units_sold: number
        }[]
      }
      stock_gate: {
        Args: { p_product_id: string }
        Returns: {
          cap: number
          remaining: number
          sold: number
          sold_out: boolean
        }[]
      }
      tier_rank: {
        Args: { t: Database["public"]["Enums"]["subscription_tier"] }
        Returns: number
      }
      units_sold: { Args: { p_product_id: string }; Returns: number }
      waitlist_apply_resend_event: {
        Args: {
          p_contact_id: string
          p_email: string
          p_event_type: string
          p_metadata_patch: Json
        }
        Returns: number
      }
      weekly_trends_snapshot: { Args: never; Returns: Json }
    }
    Enums: {
      biological_sex_enum: "male" | "female"
      broadcast_kind: "update" | "delay_notice"
      contraindication_kind:
        | "drug_interaction"
        | "condition"
        | "population"
        | "pregnancy"
        | "breastfeeding"
        | "pediatric"
        | "geriatric"
        | "other"
      entry_funnel:
        | "app_beta"
        | "course_tier2"
        | "edens_table"
        | "homeschool"
        | "community"
        | "quiz_funnel"
        | "practitioner_waitlist"
      galenic_temperament_type:
        | "eukrasia"
        | "simple_dyskrasia_hot"
        | "simple_dyskrasia_cold"
        | "simple_dyskrasia_dry"
        | "simple_dyskrasia_wet"
        | "compound_dyskrasia_hot_dry"
        | "compound_dyskrasia_hot_wet"
        | "compound_dyskrasia_cold_dry"
        | "compound_dyskrasia_cold_wet"
      order_status:
        | "paid"
        | "preorder_hold"
        | "ready_to_fulfill"
        | "label_created"
        | "in_production"
        | "shipped"
        | "delivered"
        | "cancelled"
        | "refunded"
      profile_kind_enum: "adult" | "child"
      public_domain_flag: "yes" | "no" | "partial"
      severity_level: "low" | "moderate" | "high" | "absolute"
      subscription_tier: "free" | "seed" | "root" | "practitioner"
      vital_force_reading_type: "sthenic" | "balanced" | "asthenic"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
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
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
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
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      biological_sex_enum: ["male", "female"],
      broadcast_kind: ["update", "delay_notice"],
      contraindication_kind: [
        "drug_interaction",
        "condition",
        "population",
        "pregnancy",
        "breastfeeding",
        "pediatric",
        "geriatric",
        "other",
      ],
      entry_funnel: [
        "app_beta",
        "course_tier2",
        "edens_table",
        "homeschool",
        "community",
        "quiz_funnel",
        "practitioner_waitlist",
      ],
      galenic_temperament_type: [
        "eukrasia",
        "simple_dyskrasia_hot",
        "simple_dyskrasia_cold",
        "simple_dyskrasia_dry",
        "simple_dyskrasia_wet",
        "compound_dyskrasia_hot_dry",
        "compound_dyskrasia_hot_wet",
        "compound_dyskrasia_cold_dry",
        "compound_dyskrasia_cold_wet",
      ],
      order_status: [
        "paid",
        "preorder_hold",
        "ready_to_fulfill",
        "label_created",
        "in_production",
        "shipped",
        "delivered",
        "cancelled",
        "refunded",
      ],
      profile_kind_enum: ["adult", "child"],
      public_domain_flag: ["yes", "no", "partial"],
      severity_level: ["low", "moderate", "high", "absolute"],
      subscription_tier: ["free", "seed", "root", "practitioner"],
      vital_force_reading_type: ["sthenic", "balanced", "asthenic"],
    },
  },
} as const
