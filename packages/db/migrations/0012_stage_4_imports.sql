CREATE TYPE "public"."import_file_type" AS ENUM('csv', 'xlsx');--> statement-breakpoint
CREATE TYPE "public"."import_row_action" AS ENUM('new', 'update', 'skip', 'error');--> statement-breakpoint
CREATE TYPE "public"."import_source" AS ENUM('file', 'google_sheet');--> statement-breakpoint
CREATE TYPE "public"."import_status" AS ENUM('uploaded', 'ready', 'queued', 'running', 'done', 'failed', 'undoing', 'undone');--> statement-breakpoint
CREATE TYPE "public"."import_target" AS ENUM('lead', 'contact');--> statement-breakpoint
CREATE TABLE "import_rows" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"import_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_by" uuid,
	"row_number" integer NOT NULL,
	"cells" jsonb NOT NULL,
	"action" "import_row_action",
	"values" jsonb,
	"errors" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"record_type" "record_type",
	"record_id" uuid,
	"previous_values" jsonb
);
--> statement-breakpoint
CREATE TABLE "imports" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_by" uuid,
	"version" integer DEFAULT 1 NOT NULL,
	"source" "import_source" NOT NULL,
	"file_name" text NOT NULL,
	"file_type" "import_file_type" NOT NULL,
	"size_bytes" integer NOT NULL,
	"storage_path" text NOT NULL,
	"source_url" text,
	"tabs" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"tab" text,
	"headers" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"header_row" integer DEFAULT 0 NOT NULL,
	"total_rows" integer DEFAULT 0 NOT NULL,
	"target" "import_target",
	"mapping" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"status" "import_status" DEFAULT 'uploaded' NOT NULL,
	"processed_rows" integer DEFAULT 0 NOT NULL,
	"counts" jsonb DEFAULT '{"new":0,"update":0,"skip":0,"error":0}'::jsonb NOT NULL,
	"failure" text,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	CONSTRAINT "imports_id_workspace_key" UNIQUE("id","workspace_id"),
	CONSTRAINT "imports_file_name_not_blank" CHECK (btrim("imports"."file_name") <> ''),
	CONSTRAINT "imports_size_positive" CHECK ("imports"."size_bytes" > 0),
	CONSTRAINT "imports_rows_counted" CHECK ("imports"."processed_rows" between 0 and "imports"."total_rows")
);
--> statement-breakpoint
ALTER TABLE "import_rows" ADD CONSTRAINT "import_rows_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "import_rows" ADD CONSTRAINT "import_rows_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "import_rows" ADD CONSTRAINT "import_rows_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "import_rows" ADD CONSTRAINT "import_rows_import_fk" FOREIGN KEY ("import_id","workspace_id") REFERENCES "public"."imports"("id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "imports" ADD CONSTRAINT "imports_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "imports" ADD CONSTRAINT "imports_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "imports" ADD CONSTRAINT "imports_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "import_rows_row_unique" ON "import_rows" USING btree ("import_id","row_number");--> statement-breakpoint
CREATE INDEX "import_rows_action_idx" ON "import_rows" USING btree ("import_id","action");--> statement-breakpoint
CREATE INDEX "imports_recent_idx" ON "imports" USING btree ("workspace_id","created_at" DESC NULLS LAST);