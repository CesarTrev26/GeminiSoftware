-- AlterTable
ALTER TABLE "chat_conversations" ADD COLUMN "analyzedAt" DATETIME;
ALTER TABLE "chat_conversations" ADD COLUMN "interests" TEXT;
ALTER TABLE "chat_conversations" ADD COLUMN "lastMessageAt" DATETIME;
ALTER TABLE "chat_conversations" ADD COLUMN "leadScore" INTEGER;
ALTER TABLE "chat_conversations" ADD COLUMN "leadSummary" TEXT;
ALTER TABLE "chat_conversations" ADD COLUMN "notifiedStatus" TEXT;
ALTER TABLE "chat_conversations" ADD COLUMN "visitorCompany" TEXT;
ALTER TABLE "chat_conversations" ADD COLUMN "visitorPhone" TEXT;

-- AlterTable
ALTER TABLE "chat_messages" ADD COLUMN "latencyMs" INTEGER;
ALTER TABLE "chat_messages" ADD COLUMN "model" TEXT;
ALTER TABLE "chat_messages" ADD COLUMN "tokensIn" INTEGER;
ALTER TABLE "chat_messages" ADD COLUMN "tokensOut" INTEGER;

-- CreateIndex
CREATE INDEX "chat_conversations_status_updatedAt_idx" ON "chat_conversations"("status", "updatedAt");

-- CreateIndex
CREATE INDEX "chat_conversations_updatedAt_idx" ON "chat_conversations"("updatedAt");

-- CreateIndex
CREATE INDEX "chat_messages_conversationId_createdAt_idx" ON "chat_messages"("conversationId", "createdAt");

-- CreateIndex
CREATE INDEX "contacts_status_createdAt_idx" ON "contacts"("status", "createdAt");

-- CreateIndex
CREATE INDEX "contacts_createdAt_idx" ON "contacts"("createdAt");

-- CreateIndex
CREATE INDEX "project_images_projectId_order_idx" ON "project_images"("projectId", "order");

-- CreateIndex
CREATE INDEX "projects_published_featured_order_idx" ON "projects"("published", "featured", "order");

-- CreateIndex
CREATE INDEX "projects_category_idx" ON "projects"("category");

-- CreateIndex
CREATE INDEX "quote_requests_status_createdAt_idx" ON "quote_requests"("status", "createdAt");

-- CreateIndex
CREATE INDEX "quote_requests_createdAt_idx" ON "quote_requests"("createdAt");

-- CreateIndex
CREATE INDEX "services_published_order_idx" ON "services"("published", "order");


-- ---------------------------------------------------------------------------
-- Data clean-up (hand-written)
-- ---------------------------------------------------------------------------

-- Earlier admin panel versions saved other status spellings. Fold them into
-- the values the API now validates (src/constants/statuses.ts).
UPDATE "contacts" SET "status" = 'NEW' WHERE UPPER("status") IN ('PENDING', 'NEW');
UPDATE "contacts" SET "status" = 'CONVERTED' WHERE UPPER("status") IN ('RESOLVED', 'CONVERTED');
UPDATE "contacts" SET "status" = UPPER("status") WHERE UPPER("status") IN ('IN_PROGRESS', 'CONTACTED', 'ARCHIVED');
UPDATE "contacts" SET "status" = 'NEW' WHERE "status" NOT IN ('NEW', 'IN_PROGRESS', 'CONTACTED', 'CONVERTED', 'ARCHIVED');

UPDATE "quote_requests" SET "status" = 'NEW' WHERE UPPER("status") IN ('PENDING', 'NEW');
UPDATE "quote_requests" SET "status" = 'WON' WHERE UPPER("status") IN ('ACCEPTED', 'WON');
UPDATE "quote_requests" SET "status" = 'LOST' WHERE UPPER("status") IN ('REJECTED', 'LOST');
UPDATE "quote_requests" SET "status" = UPPER("status") WHERE UPPER("status") IN ('REVIEWING', 'QUOTED');
UPDATE "quote_requests" SET "status" = 'NEW' WHERE "status" NOT IN ('NEW', 'REVIEWING', 'QUOTED', 'WON', 'LOST');

-- Conversations flagged by the previous keyword detector already sent their
-- email; remember that so the new analysis does not alert about them again.
UPDATE "chat_conversations" SET "notifiedStatus" = "status" WHERE "status" IN ('POTENTIAL_LEAD', 'HOT_LEAD');
UPDATE "chat_conversations" SET "lastMessageAt" = "updatedAt" WHERE "lastMessageAt" IS NULL;
