CREATE TYPE "public"."import_status" AS ENUM('uploading', 'ready', 'queued', 'running', 'done', 'failed');--> statement-breakpoint
ALTER TYPE "public"."activity_type" ADD VALUE 'merge';--> statement-breakpoint
CREATE TABLE "duplicate_dismissals" (
	"workspace_id" uuid NOT NULL,
	"field" text NOT NULL,
	"value" text NOT NULL,
	"dismissed_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "duplicate_dismissals_workspace_id_field_value_pk" PRIMARY KEY("workspace_id","field","value"),
	CONSTRAINT "duplicate_dismissals_field" CHECK ("duplicate_dismissals"."field" in ('phone', 'email'))
);
--> statement-breakpoint
ALTER TABLE "duplicate_dismissals" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "imports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"source_id" uuid,
	"kind" "source_kind" NOT NULL,
	"file_name" text NOT NULL,
	"external_id" text NOT NULL,
	"size_bytes" integer,
	"status" "import_status" DEFAULT 'uploading' NOT NULL,
	"tabs" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"tab" text,
	"header_row" integer,
	"headers" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"sample_rows" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"column_mapping" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"default_country" text,
	"total_rows" integer,
	"processed_rows" integer DEFAULT 0 NOT NULL,
	"imported_rows" integer DEFAULT 0 NOT NULL,
	"skipped_rows" integer DEFAULT 0 NOT NULL,
	"flagged_rows" integer DEFAULT 0 NOT NULL,
	"error" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	CONSTRAINT "imports_default_country_iso" CHECK ("imports"."default_country" ~ '^[A-Z]{2}$'),
	CONSTRAINT "imports_counts_not_negative" CHECK ("imports"."processed_rows" >= 0 and "imports"."imported_rows" >= 0 and "imports"."skipped_rows" >= 0 and "imports"."flagged_rows" >= 0)
);
--> statement-breakpoint
ALTER TABLE "imports" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "lead_views" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"name" text NOT NULL,
	"config" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "lead_views_user_name_unique" UNIQUE("workspace_id","user_id","name"),
	CONSTRAINT "lead_views_name_not_blank" CHECK (length(trim("lead_views"."name")) > 0),
	CONSTRAINT "lead_views_config_is_object" CHECK (jsonb_typeof("lead_views"."config") = 'object')
);
--> statement-breakpoint
ALTER TABLE "lead_views" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "lead_source_links" ADD COLUMN "row_number" integer;--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "review" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "sources" ADD COLUMN "header_row" integer;--> statement-breakpoint
ALTER TABLE "workspaces" ADD COLUMN "default_country" text;--> statement-breakpoint
ALTER TABLE "duplicate_dismissals" ADD CONSTRAINT "duplicate_dismissals_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "duplicate_dismissals" ADD CONSTRAINT "duplicate_dismissals_dismissed_by_users_id_fk" FOREIGN KEY ("dismissed_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "imports" ADD CONSTRAINT "imports_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "imports" ADD CONSTRAINT "imports_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "imports" ADD CONSTRAINT "imports_source_fk" FOREIGN KEY ("workspace_id","source_id") REFERENCES "public"."sources"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lead_views" ADD CONSTRAINT "lead_views_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lead_views" ADD CONSTRAINT "lead_views_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "imports_workspace_created_idx" ON "imports" USING btree ("workspace_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "leads_workspace_created_idx" ON "leads" USING btree ("workspace_id","created_at" DESC NULLS LAST,"id");--> statement-breakpoint
CREATE INDEX "leads_workspace_name_idx" ON "leads" USING btree ("workspace_id","name","id");--> statement-breakpoint
CREATE INDEX "leads_needs_review_idx" ON "leads" USING btree ("workspace_id") WHERE "leads"."review" <> '{}'::jsonb;--> statement-breakpoint
ALTER TABLE "leads" ADD CONSTRAINT "leads_review_is_object" CHECK (jsonb_typeof("leads"."review") = 'object');--> statement-breakpoint
ALTER TABLE "workspaces" ADD CONSTRAINT "workspaces_default_country_iso" CHECK ("workspaces"."default_country" ~ '^[A-Z]{2}$');