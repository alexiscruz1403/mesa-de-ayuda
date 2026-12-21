-- CreateTable
CREATE TABLE "inbound_emails" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "provider_id" VARCHAR(100) NOT NULL,
    "message_id" TEXT,
    "from_email" CITEXT NOT NULL,
    "subject" TEXT NOT NULL DEFAULT '',
    "status" VARCHAR(20) NOT NULL DEFAULT 'pending',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "next_attempt_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "error" TEXT,
    "ticket_id" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processed_at" TIMESTAMPTZ,

    CONSTRAINT "inbound_emails_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "inbound_emails_provider_id_key" ON "inbound_emails"("provider_id");

-- CreateIndex
CREATE INDEX "inbound_emails_status_next_attempt_at_idx" ON "inbound_emails"("status", "next_attempt_at");

-- CreateIndex
CREATE INDEX "inbound_emails_from_email_created_at_idx" ON "inbound_emails"("from_email", "created_at");

-- CreateIndex
CREATE INDEX "inbound_emails_message_id_idx" ON "inbound_emails"("message_id");

-- AddForeignKey
ALTER TABLE "inbound_emails" ADD CONSTRAINT "inbound_emails_ticket_id_fkey" FOREIGN KEY ("ticket_id") REFERENCES "tickets"("id") ON DELETE SET NULL ON UPDATE CASCADE;
