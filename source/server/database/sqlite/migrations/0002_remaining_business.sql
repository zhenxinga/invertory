PRAGMA foreign_keys = ON;

CREATE TABLE "alert_record" (
  "id" text PRIMARY KEY NOT NULL,
  "product_id" text NOT NULL,
  "product_name" text NOT NULL,
  "alert_type" text NOT NULL,
  "current_stock" integer DEFAULT 0,
  "safety_stock" integer DEFAULT 0,
  "short_amount" integer DEFAULT 0,
  "is_read" integer DEFAULT 0,
  "is_handled" integer DEFAULT 0,
  "handled_at" text,
  "sellable_days" real,
  "sellable_status" text,
  "_created_at" text NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  "_created_by" text,
  "_updated_at" text NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  "_updated_by" text,
  FOREIGN KEY ("product_id") REFERENCES "product" ("id"),
  CONSTRAINT "alert_record_alert_type_check" CHECK ("alert_record"."alert_type" IN ('out_of_stock','low_stock','outbound_error','data_error','emergency','overstock'))
);

CREATE INDEX "idx_alert_is_read" ON "alert_record" ("is_read");

CREATE INDEX "idx_alert_product_id" ON "alert_record" ("product_id");

CREATE INDEX "idx_alert_type" ON "alert_record" ("alert_type");

CREATE TABLE "automation_config" (
  "id" text PRIMARY KEY NOT NULL,
  "config_key" text NOT NULL,
  "config_value" text NOT NULL DEFAULT '{}',
  "_created_at" text NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  "_created_by" text,
  "_updated_at" text NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  "_updated_by" text
);

CREATE INDEX "idx_automation_config_key" ON "automation_config" ("config_key");

CREATE TABLE "daily_inventory_stats" (
  "id" text PRIMARY KEY NOT NULL,
  "stat_date" text NOT NULL,
  "total_stock_value" real DEFAULT 0,
  "total_inbound_quantity" integer DEFAULT 0,
  "total_outbound_quantity" integer DEFAULT 0,
  "alert_count" integer DEFAULT 0,
  "_created_at" text NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  "_created_by" text,
  "_updated_at" text NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  "_updated_by" text
);

CREATE INDEX "idx_daily_stats_date" ON "daily_inventory_stats" ("stat_date");

CREATE TABLE "email_config" (
  "id" text PRIMARY KEY NOT NULL,
  "smtp_host" text NOT NULL,
  "smtp_port" integer NOT NULL DEFAULT 587,
  "smtp_user" text NOT NULL,
  "smtp_pass" text NOT NULL,
  "from_name" text,
  "from_email" text,
  "is_ssl" integer DEFAULT 1,
  "is_enabled" integer DEFAULT 1,
  "to_emails" text DEFAULT '[""]',
  "reminder_interval" integer DEFAULT 60,
  "reminder_types" text DEFAULT '["inventory_alert","issue_alert"]',
  "daily_digest_time" text DEFAULT '09:00',
  "daily_digest_enabled" integer DEFAULT 0,
  "_created_at" text NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  "_created_by" text,
  "_updated_at" text NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  "_updated_by" text
);

CREATE TABLE "issue_field_config" (
  "id" text PRIMARY KEY NOT NULL,
  "name" text NOT NULL,
  "field_key" text NOT NULL,
  "field_type" text NOT NULL DEFAULT 'text',
  "is_required" integer DEFAULT 0,
  "is_enabled" integer DEFAULT 1,
  "sort_order" integer DEFAULT 0,
  "options" text,
  "_created_at" text NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  "_created_by" text,
  "_updated_at" text NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  "_updated_by" text
);

CREATE INDEX "idx_issue_field_config_enabled" ON "issue_field_config" ("is_enabled");

CREATE INDEX "idx_issue_field_config_sort" ON "issue_field_config" ("sort_order");

CREATE TABLE "issue_record" (
  "id" text PRIMARY KEY NOT NULL,
  "issue_type_id" text NOT NULL,
  "tracking_no" text,
  "order_no" text,
  "product_name" text,
  "description" text,
  "status" text DEFAULT 'pending',
  "priority" text DEFAULT 'medium',
  "custom_fields" text NOT NULL DEFAULT '{}',
  "attachments" text,
  "handler" text,
  "resolved_at" text,
  "resolution_note" text,
  "warehouse" text,
  "_created_at" text NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  "_created_by" text,
  "_updated_at" text NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  "_updated_by" text,
  FOREIGN KEY ("issue_type_id") REFERENCES "issue_type_config" ("id")
);

CREATE INDEX "idx_issue_record_order" ON "issue_record" ("order_no");

CREATE INDEX "idx_issue_record_status" ON "issue_record" ("status");

CREATE INDEX "idx_issue_record_tracking" ON "issue_record" ("tracking_no");

CREATE INDEX "idx_issue_record_type" ON "issue_record" ("issue_type_id");

CREATE TABLE "issue_type_config" (
  "id" text PRIMARY KEY NOT NULL,
  "name" text NOT NULL,
  "code" text NOT NULL,
  "description" text,
  "is_enabled" integer DEFAULT 1,
  "sort_order" integer DEFAULT 0,
  "_created_at" text NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  "_created_by" text,
  "_updated_at" text NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  "_updated_by" text
);

CREATE INDEX "idx_issue_type_config_enabled" ON "issue_type_config" ("is_enabled");

CREATE INDEX "idx_issue_type_config_sort" ON "issue_type_config" ("sort_order");

CREATE TABLE "notification_settings" (
  "id" text PRIMARY KEY NOT NULL,
  "user_id" text,
  "notification_enabled" integer DEFAULT 0,
  "auto_email_enabled" integer DEFAULT 0,
  "email_provider" text DEFAULT 'smtp',
  "emailjs_config" text,
  "smtp_config" text,
  "feishu_config" text,
  "app_state" text,
  "_created_at" text NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  "_created_by" text,
  "_updated_at" text NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  "_updated_by" text
);

CREATE INDEX "idx_notification_settings_user_id" ON "notification_settings" ("user_id");

CREATE TABLE "order_number" (
  "id" text PRIMARY KEY NOT NULL,
  "order_no" text NOT NULL,
  "order_type" text NOT NULL,
  "reference_id" text,
  "created_at" text DEFAULT CURRENT_TIMESTAMP,
  "_created_by" text,
  "_updated_at" text NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  "_updated_by" text
);

CREATE INDEX "idx_order_number_no" ON "order_number" ("order_no");

CREATE INDEX "idx_order_number_type" ON "order_number" ("order_type");

CREATE TABLE "stock_adjustment" (
  "id" text PRIMARY KEY NOT NULL,
  "stocktake_id" text NOT NULL,
  "product_id" text NOT NULL,
  "warehouse" text,
  "before_quantity" integer NOT NULL,
  "adjustment_quantity" integer NOT NULL,
  "after_quantity" integer NOT NULL,
  "reason" text,
  "_created_by" text,
  "_created_at" text NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  FOREIGN KEY ("stocktake_id") REFERENCES "stocktake_order" ("id"),
  FOREIGN KEY ("product_id") REFERENCES "product" ("id")
);

CREATE TABLE "stocktake_item" (
  "id" text PRIMARY KEY NOT NULL,
  "stocktake_id" text NOT NULL,
  "product_id" text NOT NULL,
  "product_name" text,
  "product_code" text,
  "book_quantity" integer NOT NULL,
  "actual_quantity" integer,
  "difference_quantity" integer,
  "reason" text,
  "_created_at" text NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  "_updated_at" text NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  FOREIGN KEY ("stocktake_id") REFERENCES "stocktake_order" ("id"),
  FOREIGN KEY ("product_id") REFERENCES "product" ("id")
);

CREATE TABLE "stocktake_order" (
  "id" text PRIMARY KEY NOT NULL,
  "order_no" text NOT NULL,
  "warehouse" text,
  "status" text NOT NULL DEFAULT 'draft',
  "remark" text,
  "_created_by" text,
  "operator_id" text,
  "reviewer_id" text,
  "reviewed_by" text,
  "reviewed_at" text,
  "submitted_at" text,
  "approved_at" text,
  "_created_at" text NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  "_updated_at" text NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE "system_config" (
  "id" text PRIMARY KEY NOT NULL,
  "config_key" text NOT NULL,
  "config_value" text NOT NULL,
  "description" text,
  "_created_at" text NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  "_created_by" text,
  "_updated_at" text NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  "_updated_by" text
);

CREATE INDEX "idx_system_config_key" ON "system_config" ("config_key");

CREATE TABLE "tos_config" (
  "id" text PRIMARY KEY NOT NULL,
  "user_id" text,
  "enabled" integer DEFAULT 0,
  "endpoint" text,
  "region" text DEFAULT 'cn-beijing',
  "bucket_name" text,
  "custom_domain" text,
  "access_key_id" text,
  "access_key_secret" text,
  "_created_at" text NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  "_created_by" text,
  "_updated_at" text NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  "_updated_by" text
);

CREATE INDEX "idx_tos_config_user_id" ON "tos_config" ("user_id");

CREATE TABLE "zz_probe" (
  "x" integer,
  "_created_at" text NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  "_created_by" text,
  "_updated_at" text NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  "_updated_by" text
);
