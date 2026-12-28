-- ==============================================
-- Table: system_config
CREATE  TABLE workspace_aadlfdftbt6gs.system_config (
CREATE INDEX IF NOT EXISTS idx_system_config_key ON workspace_aadlfdftbt6gs.system_config USING btree (config_key) TABLESPACE pg_default;
COMMENT ON TABLE workspace_aadlfdftbt6gs.system_config IS '系统配置表';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.system_config.description IS '配置说明';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.system_config.config_value IS '配置值';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.system_config.config_key IS '配置键';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.system_config._updated_by IS '更新人';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.system_config._updated_at IS '更新时间';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.system_config._created_by IS '创建人';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.system_config._created_at IS '创建时间';


-- ==============================================
-- Table: automation_config
CREATE  TABLE workspace_aadlfdftbt6gs.automation_config (
CREATE INDEX IF NOT EXISTS idx_automation_config_key ON workspace_aadlfdftbt6gs.automation_config USING btree (config_key) TABLESPACE pg_default;
COMMENT ON TABLE workspace_aadlfdftbt6gs.automation_config IS '自动化任务配置表';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.automation_config.config_value IS '配置值JSON';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.automation_config.config_key IS '配置键';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.automation_config._updated_by IS '更新人';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.automation_config._updated_at IS '更新时间';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.automation_config._created_by IS '创建人';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.automation_config._created_at IS '创建时间';


-- ==============================================
-- Table: tos_config
CREATE  TABLE workspace_aadlfdftbt6gs.tos_config (
CREATE INDEX IF NOT EXISTS idx_tos_config_user_id ON workspace_aadlfdftbt6gs.tos_config USING btree (user_id) TABLESPACE pg_default;
COMMENT ON TABLE workspace_aadlfdftbt6gs.tos_config IS '火山云TOS配置表';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.tos_config.region IS 'TOS区域';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.tos_config.endpoint IS 'TOS Endpoint地址';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.tos_config.enabled IS '是否启用火山云TOS';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.tos_config.custom_domain IS '自定义域名(CDN)';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.tos_config.bucket_name IS 'Bucket名称';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.tos_config.access_key_secret IS 'AccessKey Secret';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.tos_config.access_key_id IS 'AccessKey ID';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.tos_config._updated_by IS '更新人';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.tos_config._updated_at IS '更新时间';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.tos_config._created_by IS '创建人';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.tos_config._created_at IS '创建时间';


-- ==============================================
-- Table: notification_settings
CREATE  TABLE workspace_aadlfdftbt6gs.notification_settings (
CREATE INDEX IF NOT EXISTS idx_notification_settings_user_id ON workspace_aadlfdftbt6gs.notification_settings USING btree (user_id) TABLESPACE pg_default;
COMMENT ON TABLE workspace_aadlfdftbt6gs.notification_settings IS '预警通知偏好设置表';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.notification_settings.user_id IS '用户ID';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.notification_settings.smtp_config IS 'SMTP配置JSON';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.notification_settings.notification_enabled IS '浏览器通知开关';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.notification_settings.feishu_config IS '飞书配置JSON';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.notification_settings.emailjs_config IS 'EmailJS配置JSON';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.notification_settings.email_provider IS '邮件提供商: emailjs/smtp/feishu';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.notification_settings.auto_email_enabled IS '自动邮件提醒开关';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.notification_settings.app_state IS '应用级状态JSON';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.notification_settings._updated_by IS '更新人';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.notification_settings._updated_at IS '更新时间';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.notification_settings._created_by IS '创建人';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.notification_settings._created_at IS '创建时间';


-- ==============================================
-- Table: issue_record
CREATE  TABLE workspace_aadlfdftbt6gs.issue_record (
CREATE INDEX IF NOT EXISTS idx_issue_record_status ON workspace_aadlfdftbt6gs.issue_record USING btree (status) TABLESPACE pg_default;
CREATE INDEX IF NOT EXISTS idx_issue_record_type ON workspace_aadlfdftbt6gs.issue_record USING btree (issue_type_id) TABLESPACE pg_default;
CREATE INDEX IF NOT EXISTS idx_issue_record_tracking ON workspace_aadlfdftbt6gs.issue_record USING btree (tracking_no) TABLESPACE pg_default;
CREATE INDEX IF NOT EXISTS idx_issue_record_order ON workspace_aadlfdftbt6gs.issue_record USING btree (order_no) TABLESPACE pg_default;
COMMENT ON TABLE workspace_aadlfdftbt6gs.issue_record IS '问题件记录表';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.issue_record.warehouse IS '所属仓库名称';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.issue_record.tracking_no IS '快递单号';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.issue_record.status IS '状态: pending/processing/resolved/closed';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.issue_record.resolved_at IS '解决时间';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.issue_record.resolution_note IS '解决方案备注';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.issue_record.product_name IS '产品名称';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.issue_record.priority IS '优先级: low/medium/high/urgent';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.issue_record.order_no IS '订单号/入库单号/出库单号';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.issue_record.issue_type_id IS '异常类型ID';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.issue_record.handler IS '处理人';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.issue_record.description IS '问题描述';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.issue_record.custom_fields IS '@type { Record<string, any> } 自定义字段值';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.issue_record.attachments IS '附件列表';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.issue_record._updated_by IS '更新人';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.issue_record._updated_at IS '更新时间';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.issue_record._created_by IS '创建人';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.issue_record._created_at IS '创建时间';


-- ==============================================
-- Table: issue_field_config
CREATE  TABLE workspace_aadlfdftbt6gs.issue_field_config (
CREATE INDEX IF NOT EXISTS idx_issue_field_config_enabled ON workspace_aadlfdftbt6gs.issue_field_config USING btree (is_enabled) TABLESPACE pg_default;
CREATE INDEX IF NOT EXISTS idx_issue_field_config_sort ON workspace_aadlfdftbt6gs.issue_field_config USING btree (sort_order) TABLESPACE pg_default;
COMMENT ON TABLE workspace_aadlfdftbt6gs.issue_field_config IS '问题件字段配置表';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.issue_field_config.sort_order IS '排序顺序';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.issue_field_config.options IS '@type { Array<{ label: string; value: string }> } 选项配置';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.issue_field_config.name IS '字段显示名称';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.issue_field_config.is_required IS '是否必填';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.issue_field_config.is_enabled IS '是否启用';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.issue_field_config.field_type IS '字段类型: text/number/select/date/textarea';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.issue_field_config.field_key IS '字段唯一标识';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.issue_field_config._updated_by IS '更新人';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.issue_field_config._updated_at IS '更新时间';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.issue_field_config._created_by IS '创建人';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.issue_field_config._created_at IS '创建时间';


-- ==============================================
-- Table: issue_type_config
CREATE  TABLE workspace_aadlfdftbt6gs.issue_type_config (
CREATE INDEX IF NOT EXISTS idx_issue_type_config_enabled ON workspace_aadlfdftbt6gs.issue_type_config USING btree (is_enabled) TABLESPACE pg_default;
CREATE INDEX IF NOT EXISTS idx_issue_type_config_sort ON workspace_aadlfdftbt6gs.issue_type_config USING btree (sort_order) TABLESPACE pg_default;
COMMENT ON TABLE workspace_aadlfdftbt6gs.issue_type_config IS '异常类型配置表';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.issue_type_config.sort_order IS '排序顺序';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.issue_type_config.name IS '异常类型名称';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.issue_type_config.is_enabled IS '是否启用';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.issue_type_config.description IS '异常类型描述';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.issue_type_config.code IS '异常类型编码';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.issue_type_config._updated_by IS '更新人';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.issue_type_config._updated_at IS '更新时间';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.issue_type_config._created_by IS '创建人';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.issue_type_config._created_at IS '创建时间';


-- ==============================================
-- Table: warehouse
CREATE  TABLE workspace_aadlfdftbt6gs.warehouse (
CREATE INDEX IF NOT EXISTS idx_warehouse_code ON workspace_aadlfdftbt6gs.warehouse USING btree (code) TABLESPACE pg_default;
CREATE INDEX IF NOT EXISTS idx_warehouse_name ON workspace_aadlfdftbt6gs.warehouse USING btree (name) TABLESPACE pg_default;
CREATE UNIQUE INDEX IF NOT EXISTS idx_warehouse_code_unique ON workspace_aadlfdftbt6gs.warehouse USING btree (code) TABLESPACE pg_default;
COMMENT ON TABLE workspace_aadlfdftbt6gs.warehouse IS '仓库表';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.warehouse.remark IS '备注';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.warehouse.phone IS '联系电话';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.warehouse.name IS '仓库名称';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.warehouse.manager IS '负责人';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.warehouse.is_default IS '是否默认仓库';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.warehouse.code IS '仓库编码';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.warehouse.address IS '仓库地址';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.warehouse._updated_by IS '更新人';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.warehouse._updated_at IS '更新时间';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.warehouse._created_by IS '创建人';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.warehouse._created_at IS '创建时间';


-- ==============================================
-- Table: daily_inventory_stats
CREATE  TABLE workspace_aadlfdftbt6gs.daily_inventory_stats (
CREATE INDEX IF NOT EXISTS idx_daily_stats_date ON workspace_aadlfdftbt6gs.daily_inventory_stats USING btree (stat_date) TABLESPACE pg_default;
COMMENT ON COLUMN workspace_aadlfdftbt6gs.daily_inventory_stats._updated_by IS '更新人';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.daily_inventory_stats._updated_at IS '更新时间';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.daily_inventory_stats._created_by IS '创建人';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.daily_inventory_stats._created_at IS '创建时间';


-- ==============================================
-- Table: alert_record
CREATE  TABLE workspace_aadlfdftbt6gs.alert_record (
CREATE INDEX IF NOT EXISTS idx_alert_product_id ON workspace_aadlfdftbt6gs.alert_record USING btree (product_id) TABLESPACE pg_default;
CREATE INDEX IF NOT EXISTS idx_alert_type ON workspace_aadlfdftbt6gs.alert_record USING btree (alert_type) TABLESPACE pg_default;
CREATE INDEX IF NOT EXISTS idx_alert_is_read ON workspace_aadlfdftbt6gs.alert_record USING btree (is_read) TABLESPACE pg_default;
COMMENT ON TABLE workspace_aadlfdftbt6gs.alert_record IS '预警记录表';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.alert_record.sellable_status IS '触发预警时的可售状态';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.alert_record.sellable_days IS '触发预警时的可售天数';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.alert_record.is_handled IS '是否已处理';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.alert_record.alert_type IS '预警类型: critical-缺货, shortage-临界值';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.alert_record._updated_by IS '更新人';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.alert_record._updated_at IS '更新时间';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.alert_record._created_by IS '创建人';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.alert_record._created_at IS '创建时间';


-- ==============================================
-- Table: order_number
CREATE  TABLE workspace_aadlfdftbt6gs.order_number (
CREATE INDEX IF NOT EXISTS idx_order_number_no ON workspace_aadlfdftbt6gs.order_number USING btree (order_no) TABLESPACE pg_default;
CREATE INDEX IF NOT EXISTS idx_order_number_type ON workspace_aadlfdftbt6gs.order_number USING btree (order_type) TABLESPACE pg_default;
COMMENT ON TABLE workspace_aadlfdftbt6gs.order_number IS '订单编号表，统一管理入库和出库订单号';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.order_number.reference_id IS '关联的业务记录ID';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.order_number.order_type IS '订单类型：inbound-入库，outbound-出库';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.order_number.order_no IS '订单编号，格式 aux-000100 开始';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.order_number._updated_by IS '更新人';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.order_number._updated_at IS '更新时间';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.order_number._created_by IS '创建人';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.order_number._created_at IS '创建时间';


-- ==============================================
-- Table: outbound_record
CREATE  TABLE workspace_aadlfdftbt6gs.outbound_record (
CREATE INDEX IF NOT EXISTS idx_outbound_product_id ON workspace_aadlfdftbt6gs.outbound_record USING btree (product_id) TABLESPACE pg_default;
CREATE INDEX IF NOT EXISTS idx_outbound_order_no ON workspace_aadlfdftbt6gs.outbound_record USING btree (order_no) TABLESPACE pg_default;
CREATE INDEX IF NOT EXISTS idx_outbound_type ON workspace_aadlfdftbt6gs.outbound_record USING btree (outbound_type) TABLESPACE pg_default;
CREATE INDEX IF NOT EXISTS idx_outbound_items_gin ON workspace_aadlfdftbt6gs.outbound_record USING gin (items jsonb_path_ops) TABLESPACE pg_default;
CREATE INDEX IF NOT EXISTS idx_outbound_out_type ON workspace_aadlfdftbt6gs.outbound_record USING btree (out_type) TABLESPACE pg_default;
CREATE INDEX IF NOT EXISTS idx_outbound_source_warehouse ON workspace_aadlfdftbt6gs.outbound_record USING btree (source_warehouse) TABLESPACE pg_default;
COMMENT ON TABLE workspace_aadlfdftbt6gs.outbound_record IS '出库记录表';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.outbound_record.warehouse IS '仓库名称';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.outbound_record.source_warehouse IS '调拨出库：来源仓库';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.outbound_record.remark IS '出库备注';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.outbound_record.quantity IS '出库数量';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.outbound_record.product_id IS '关联货品ID';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.outbound_record.out_type IS '出库类型：sales（销售出库）、transfer（调拨出库）、inventory_check（盘点出库）';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.outbound_record.order_no IS '出库订单编号';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.outbound_record.operator IS '出库操作人';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.outbound_record.items IS '出库货品项列表 [{productId, productName, quantity}]';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.outbound_record.attachments IS '@type { Array<{ bucket_id: string; file_path: string }> } @description 出库单附件列表';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.outbound_record._updated_by IS '更新人';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.outbound_record._updated_at IS '更新时间';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.outbound_record._created_by IS '创建人';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.outbound_record._created_at IS '创建时间';


-- ==============================================
-- Table: inbound_record
CREATE  TABLE workspace_aadlfdftbt6gs.inbound_record (
CREATE INDEX IF NOT EXISTS idx_inbound_product_id ON workspace_aadlfdftbt6gs.inbound_record USING btree (product_id) TABLESPACE pg_default;
CREATE INDEX IF NOT EXISTS idx_inbound_order_no ON workspace_aadlfdftbt6gs.inbound_record USING btree (order_no) TABLESPACE pg_default;
CREATE INDEX IF NOT EXISTS idx_inbound_in_type ON workspace_aadlfdftbt6gs.inbound_record USING btree (in_type) TABLESPACE pg_default;
COMMENT ON TABLE workspace_aadlfdftbt6gs.inbound_record IS '入库记录表';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.inbound_record.warehouse IS '仓库名称';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.inbound_record.remark IS '入库备注';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.inbound_record.quantity IS '入库数量';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.inbound_record.product_id IS '关联货品ID';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.inbound_record.order_no IS '入库订单编号';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.inbound_record.operator IS '入库操作人';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.inbound_record.items IS '入库货品项列表 [{productId, productName, quantity}]';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.inbound_record.in_type IS '入库类型：tear_order（撕单入库）、inventory_check（盘点入库）';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.inbound_record.attachments IS '@type { Array<{ bucket_id: string; file_path: string }> } @description 入库单附件列表';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.inbound_record._updated_by IS '更新人';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.inbound_record._updated_at IS '更新时间';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.inbound_record._created_by IS '创建人';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.inbound_record._created_at IS '创建时间';


-- ==============================================
-- Table: product
CREATE  TABLE workspace_aadlfdftbt6gs.product (
CREATE INDEX IF NOT EXISTS idx_product_code ON workspace_aadlfdftbt6gs.product USING btree (code) TABLESPACE pg_default;
CREATE INDEX IF NOT EXISTS idx_product_name ON workspace_aadlfdftbt6gs.product USING btree (name) TABLESPACE pg_default;
CREATE UNIQUE INDEX IF NOT EXISTS idx_product_code_unique ON workspace_aadlfdftbt6gs.product USING btree (code) TABLESPACE pg_default;
COMMENT ON TABLE workspace_aadlfdftbt6gs.product IS '货品基础信息表';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.product.sellable_status IS '可售状态：emergency-紧急、safe-安全、normal-正常、overstock-滞销';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.product.sellable_days IS '可售天数（当前库存/日均销量，保留1位小数）';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.product.safety_stock IS '安全库存线';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.product.name IS '货品名称';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.product.image_attachment IS '@type { bucket_id: string; file_path: string } @description 货品主图附件信息';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.product.current_stock IS '当前库存数量';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.product.cost_price IS '成本价';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.product.code IS '货品编码，唯一';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.product.category IS '产品分类';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.product._updated_by IS '更新人';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.product._updated_at IS '更新时间';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.product._created_by IS '创建人';
COMMENT ON COLUMN workspace_aadlfdftbt6gs.product._created_at IS '创建时间';


