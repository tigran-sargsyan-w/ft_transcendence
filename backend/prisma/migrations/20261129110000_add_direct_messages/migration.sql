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
    CONSTRAINT "direct_messages_content_check" CHECK (
        length(btrim("content", U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF')) > 0
    )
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
