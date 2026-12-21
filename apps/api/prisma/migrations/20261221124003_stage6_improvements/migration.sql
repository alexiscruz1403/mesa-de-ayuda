-- Full-text search (RNF-08), in Spanish and indifferent to accents. unaccent is a trusted extension, like citext: the database owner can create it.
CREATE EXTENSION IF NOT EXISTS unaccent;
CREATE TEXT SEARCH CONFIGURATION es_unaccent (COPY = spanish);
ALTER TEXT SEARCH CONFIGURATION es_unaccent
  ALTER MAPPING FOR hword, hword_part, word WITH unaccent, spanish_stem;

-- AlterTable
ALTER TABLE "tickets" ADD COLUMN     "merged_into_id" UUID,
-- Both configurations go in: Spanish stems accented words well ("facturación" → "factur") and
-- es_unaccent matches words typed without accents ("facturacion"). Queries parse with both too.
ADD COLUMN     "search_vector" tsvector GENERATED ALWAYS AS (
  setweight(
    to_tsvector('spanish'::regconfig, coalesce("subject", '')) ||
    to_tsvector('es_unaccent'::regconfig, coalesce("subject", '')), 'A') ||
  setweight(
    to_tsvector('spanish'::regconfig, coalesce("description", '')) ||
    to_tsvector('es_unaccent'::regconfig, coalesce("description", '')), 'B')
) STORED;

-- GIN index for the inbox search.
CREATE INDEX "tickets_search_vector_idx" ON "tickets" USING GIN ("search_vector");

-- CreateTable
CREATE TABLE "holidays" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "business_hours_id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "name" VARCHAR(100) NOT NULL,

    CONSTRAINT "holidays_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "canned_responses" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "title" VARCHAR(100) NOT NULL,
    "body" TEXT NOT NULL,
    "owner_user_id" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "canned_responses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "csat_ratings" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "ticket_id" UUID NOT NULL,
    "rating" SMALLINT NOT NULL,
    "comment" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "csat_ratings_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "csat_ratings_rating_check" CHECK ("rating" BETWEEN 1 AND 5)
);

-- CreateIndex
CREATE UNIQUE INDEX "holidays_business_hours_id_date_key" ON "holidays"("business_hours_id", "date");

-- CreateIndex
CREATE INDEX "canned_responses_owner_user_id_idx" ON "canned_responses"("owner_user_id");

-- CreateIndex
CREATE UNIQUE INDEX "csat_ratings_ticket_id_key" ON "csat_ratings"("ticket_id");

-- CreateIndex
CREATE INDEX "csat_ratings_created_at_idx" ON "csat_ratings"("created_at");

-- AddForeignKey
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_merged_into_id_fkey" FOREIGN KEY ("merged_into_id") REFERENCES "tickets"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "holidays" ADD CONSTRAINT "holidays_business_hours_id_fkey" FOREIGN KEY ("business_hours_id") REFERENCES "business_hours"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "canned_responses" ADD CONSTRAINT "canned_responses_owner_user_id_fkey" FOREIGN KEY ("owner_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "csat_ratings" ADD CONSTRAINT "csat_ratings_ticket_id_fkey" FOREIGN KEY ("ticket_id") REFERENCES "tickets"("id") ON DELETE CASCADE ON UPDATE CASCADE;
