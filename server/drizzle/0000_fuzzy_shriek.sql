CREATE TABLE "brands" (
	"name" text PRIMARY KEY NOT NULL,
	"config" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "conversations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"awb" text NOT NULL,
	"ndr_id" text,
	"tms_api_key" text NOT NULL,
	"tms_key_hash" text NOT NULL,
	"brand" text NOT NULL,
	"reason_code" text NOT NULL,
	"courier_remark" text,
	"customer_name" text NOT NULL,
	"customer_phone" text NOT NULL,
	"phone_hash" text NOT NULL,
	"city" text NOT NULL,
	"cod_amount" integer DEFAULT 0 NOT NULL,
	"attempt_no" integer DEFAULT 1 NOT NULL,
	"preferred_language" text,
	"language" text,
	"script" text,
	"status" text DEFAULT 'active' NOT NULL,
	"outcome" text,
	"mode" text DEFAULT 'bot' NOT NULL,
	"human_owner" text,
	"lease_until" timestamp with time zone,
	"needs_human" boolean DEFAULT false NOT NULL,
	"needs_human_reason" text,
	"state" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"source" text DEFAULT 'poller' NOT NULL,
	"reminder_due_at" timestamp with time zone,
	"reminder_sent" boolean DEFAULT false NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"first_contact_at" timestamp with time zone,
	"last_message_at" timestamp with time zone,
	"last_customer_at" timestamp with time zone,
	"resolved_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "llm_calls" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"conversation_id" uuid,
	"purpose" text NOT NULL,
	"model" text NOT NULL,
	"prompt_tokens" integer DEFAULT 0 NOT NULL,
	"cached_tokens" integer DEFAULT 0 NOT NULL,
	"completion_tokens" integer DEFAULT 0 NOT NULL,
	"cost_usd" numeric(12, 8) DEFAULT '0' NOT NULL,
	"latency_ms" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "messages" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"conversation_id" uuid NOT NULL,
	"role" text NOT NULL,
	"text" text NOT NULL,
	"meta" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ndr_inbox" (
	"ndr_id" text PRIMARY KEY NOT NULL,
	"tms_key_hash" text NOT NULL,
	"awb" text NOT NULL,
	"payload" jsonb NOT NULL,
	"status" text DEFAULT 'new' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"claimed_until" timestamp with time zone,
	"last_error" text,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"processed_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "poll_cursor" (
	"key" text PRIMARY KEY NOT NULL,
	"page" integer DEFAULT 1 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "suppressions" (
	"phone_hash" text NOT NULL,
	"awb" text NOT NULL,
	"reason" text DEFAULT 'stop' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "suppressions_phone_hash_awb_pk" PRIMARY KEY("phone_hash","awb")
);
--> statement-breakpoint
CREATE TABLE "timeline_events" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"awb" text NOT NULL,
	"conversation_id" uuid,
	"type" text NOT NULL,
	"detail" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tms_writes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"conversation_id" uuid,
	"awb" text NOT NULL,
	"action" text NOT NULL,
	"payload" jsonb NOT NULL,
	"idem_key" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"response" jsonb,
	"error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "conv_awb_idx" ON "conversations" USING btree ("awb");--> statement-breakpoint
CREATE INDEX "conv_status_idx" ON "conversations" USING btree ("status","updated_at");--> statement-breakpoint
CREATE INDEX "conv_reminder_idx" ON "conversations" USING btree ("reminder_due_at");--> statement-breakpoint
CREATE INDEX "llm_calls_conv_idx" ON "llm_calls" USING btree ("conversation_id");--> statement-breakpoint
CREATE INDEX "messages_conv_idx" ON "messages" USING btree ("conversation_id","id");--> statement-breakpoint
CREATE INDEX "ndr_inbox_status_idx" ON "ndr_inbox" USING btree ("status","received_at");--> statement-breakpoint
CREATE INDEX "ndr_inbox_awb_idx" ON "ndr_inbox" USING btree ("awb");--> statement-breakpoint
CREATE INDEX "timeline_awb_idx" ON "timeline_events" USING btree ("awb","id");--> statement-breakpoint
CREATE INDEX "timeline_conv_idx" ON "timeline_events" USING btree ("conversation_id","id");--> statement-breakpoint
CREATE UNIQUE INDEX "tms_writes_idem_idx" ON "tms_writes" USING btree ("idem_key");--> statement-breakpoint
CREATE INDEX "tms_writes_status_idx" ON "tms_writes" USING btree ("status","updated_at");--> statement-breakpoint
CREATE INDEX "tms_writes_awb_idx" ON "tms_writes" USING btree ("awb");