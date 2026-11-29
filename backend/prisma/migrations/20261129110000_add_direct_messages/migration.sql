-- Direct messages survive friendship removal. Only explicit participants own history.
CREATE TABLE "direct_messages" (
    "id" UUID NOT NULL,
    "senderId" UUID NOT NULL,
    "recipientId" UUID NOT NULL,
    "clientMessageId" UUID NOT NULL,
    "content" VARCHAR(2000) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "direct_messages_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "direct_messages_distinct_users_check" CHECK ("senderId" <> "recipientId"),
    CONSTRAINT "direct_messages_content_check" CHECK ("content" ~ '[^[:space:]]')
);

CREATE UNIQUE INDEX "direct_messages_senderId_clientMessageId_key"
    ON "direct_messages"("senderId", "clientMessageId");

CREATE INDEX "direct_messages_senderId_recipientId_createdAt_id_idx"
    ON "direct_messages"("senderId", "recipientId", "createdAt", "id");

CREATE INDEX "direct_messages_recipientId_senderId_createdAt_id_idx"
    ON "direct_messages"("recipientId", "senderId", "createdAt", "id");

ALTER TABLE "direct_messages"
    ADD CONSTRAINT "direct_messages_senderId_fkey"
    FOREIGN KEY ("senderId") REFERENCES "users"("id")
    ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "direct_messages"
    ADD CONSTRAINT "direct_messages_recipientId_fkey"
    FOREIGN KEY ("recipientId") REFERENCES "users"("id")
    ON DELETE RESTRICT ON UPDATE RESTRICT;
