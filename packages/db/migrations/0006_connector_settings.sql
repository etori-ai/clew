-- D167: what an administrator gave for the settings a connector's manifest declares, by the setting's key (a secret as
-- a sealed envelope), and the revision that names the set. A row held before has no values and no revision.
ALTER TABLE "connector" ADD COLUMN "settings" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "connector" ADD COLUMN "settings_revision" text;--> statement-breakpoint
-- The values decide what the connector answers with, never who may see it, so saving them leaves the installation's
-- policy counter alone (it makes every browser read everything again) and moves only the `connectors` counter.
DROP TRIGGER connector_policy_changed ON public.connector;--> statement-breakpoint
CREATE CONSTRAINT TRIGGER connector_policy_changed AFTER INSERT OR DELETE OR UPDATE ON public.connector DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.clew_connector_policy_changed('health', 'manifest_offered', 'manifest_offered_at', 'manifest_at', 'secret_changed_at', 'created_by', 'updated_by', 'created_at', 'updated_at', 'version', 'settings', 'settings_revision');
