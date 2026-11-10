-- Activities are an append-only log: refuse every UPDATE at the database level.
-- Deletes stay possible so a lead's data can be removed on request (task 6.2).
CREATE FUNCTION "activities_refuse_update"() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
  RAISE EXCEPTION 'activities are append-only and cannot be updated'
    USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'activities_append_only';
END
$fn$;--> statement-breakpoint
CREATE TRIGGER "activities_append_only" BEFORE UPDATE ON "activities"
  FOR EACH ROW EXECUTE FUNCTION "activities_refuse_update"();
