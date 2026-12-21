-- AlterTable
ALTER TABLE "tickets" ADD COLUMN     "first_response_warn_at" TIMESTAMPTZ,
ADD COLUMN     "resolution_warn_at" TIMESTAMPTZ,
ADD COLUMN     "sla_paused_minutes" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "business_hours" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "name" VARCHAR(100) NOT NULL,
    "timezone" VARCHAR(64) NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "business_hours_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "business_hour_slots" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "business_hours_id" UUID NOT NULL,
    "day_of_week" SMALLINT NOT NULL,
    "start_minute" SMALLINT NOT NULL,
    "end_minute" SMALLINT NOT NULL,

    CONSTRAINT "business_hour_slots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sla_policies" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "name" VARCHAR(100) NOT NULL,
    "priority" "ticket_priority" NOT NULL,
    "first_response_minutes" INTEGER NOT NULL,
    "resolution_minutes" INTEGER NOT NULL,
    "business_hours_id" UUID,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sla_policies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assignment_rules" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "name" VARCHAR(100) NOT NULL,
    "position" INTEGER NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "match_mode" VARCHAR(3) NOT NULL DEFAULT 'all',
    "conditions" JSONB NOT NULL DEFAULT '[]',
    "actions" JSONB NOT NULL DEFAULT '[]',
    "stop_processing" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "assignment_rules_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "business_hour_slots_business_hours_id_idx" ON "business_hour_slots"("business_hours_id");

-- CreateIndex
CREATE INDEX "assignment_rules_position_idx" ON "assignment_rules"("position");

-- CreateIndex
CREATE INDEX "tickets_sla_resolution_state_resolution_warn_at_idx" ON "tickets"("sla_resolution_state", "resolution_warn_at");

-- AddForeignKey
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_sla_policy_id_fkey" FOREIGN KEY ("sla_policy_id") REFERENCES "sla_policies"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "business_hour_slots" ADD CONSTRAINT "business_hour_slots_business_hours_id_fkey" FOREIGN KEY ("business_hours_id") REFERENCES "business_hours"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sla_policies" ADD CONSTRAINT "sla_policies_business_hours_id_fkey" FOREIGN KEY ("business_hours_id") REFERENCES "business_hours"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ─── SQL-only pieces (SPEC §4.3) ──────────────────────────────────────────────

-- One active policy per priority (RF-32).
CREATE UNIQUE INDEX "sla_policies_active_priority_key" ON "sla_policies"("priority") WHERE "is_active";

ALTER TABLE "sla_policies"
  ADD CONSTRAINT "sla_policies_minutes_check"
  CHECK ("first_response_minutes" > 0 AND "resolution_minutes" > 0);

ALTER TABLE "business_hour_slots"
  ADD CONSTRAINT "business_hour_slots_range_check"
  CHECK ("day_of_week" BETWEEN 0 AND 6 AND "start_minute" >= 0 AND "end_minute" <= 1440 AND "start_minute" < "end_minute");

ALTER TABLE "assignment_rules"
  ADD CONSTRAINT "assignment_rules_match_mode_check" CHECK ("match_mode" IN ('all', 'any'));

-- The queue of each team: unassigned active tickets (SPEC §5.6).
CREATE INDEX "tickets_unassigned_queue_idx" ON "tickets"("team_id", "created_at")
  WHERE "assignee_id" IS NULL AND "status" IN ('new', 'open', 'pending', 'on_hold');
