-- IntelliBI – Autonomous AI Data Analyst
-- Standalone PostgreSQL Initialization Schema (compatible with PostgreSQL 15/16)

CREATE TABLE IF NOT EXISTS customers (
  customer_id SERIAL PRIMARY KEY,
  customer_name VARCHAR(120) NOT NULL,
  email VARCHAR(160) NOT NULL UNIQUE,
  city VARCHAR(80) NOT NULL,
  region VARCHAR(60) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS products (
  product_id SERIAL PRIMARY KEY,
  product_name VARCHAR(140) NOT NULL,
  category VARCHAR(80) NOT NULL,
  price NUMERIC(10, 2) NOT NULL CHECK (price >= 0),
  cost NUMERIC(10, 2) NOT NULL CHECK (cost >= 0),
  stock_quantity INTEGER NOT NULL DEFAULT 0 CHECK (stock_quantity >= 0)
);

CREATE TABLE IF NOT EXISTS orders (
  order_id SERIAL PRIMARY KEY,
  customer_id INTEGER NOT NULL REFERENCES customers(customer_id) ON DELETE RESTRICT,
  order_date DATE NOT NULL,
  order_status VARCHAR(30) NOT NULL,
  total_amount NUMERIC(12, 2) NOT NULL CHECK (total_amount >= 0)
);

CREATE TABLE IF NOT EXISTS order_items (
  order_item_id SERIAL PRIMARY KEY,
  order_id INTEGER NOT NULL REFERENCES orders(order_id) ON DELETE CASCADE,
  product_id INTEGER NOT NULL REFERENCES products(product_id) ON DELETE RESTRICT,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  unit_price NUMERIC(10, 2) NOT NULL CHECK (unit_price >= 0)
);

CREATE TABLE IF NOT EXISTS payments (
  payment_id SERIAL PRIMARY KEY,
  order_id INTEGER NOT NULL REFERENCES orders(order_id) ON DELETE CASCADE,
  payment_method VARCHAR(50) NOT NULL,
  payment_status VARCHAR(30) NOT NULL,
  amount NUMERIC(12, 2) NOT NULL CHECK (amount >= 0)
);

CREATE INDEX IF NOT EXISTS idx_customers_region ON customers(region);
CREATE INDEX IF NOT EXISTS idx_customers_created_at ON customers(created_at);
CREATE INDEX IF NOT EXISTS idx_products_category ON products(category);
CREATE INDEX IF NOT EXISTS idx_orders_customer_id ON orders(customer_id);
CREATE INDEX IF NOT EXISTS idx_orders_order_date ON orders(order_date);
CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(order_status);
CREATE INDEX IF NOT EXISTS idx_order_items_order_id ON order_items(order_id);
CREATE INDEX IF NOT EXISTS idx_order_items_product_id ON order_items(product_id);
CREATE INDEX IF NOT EXISTS idx_payments_order_id ON payments(order_id);

-- Application persistence tables (isolated from AI analytics SQL queries)
CREATE TABLE IF NOT EXISTS app_users (
  id SERIAL PRIMARY KEY,
  supabase_uid TEXT UNIQUE,
  name VARCHAR(120) NOT NULL,
  email VARCHAR(160) NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role VARCHAR(40) NOT NULL DEFAULT 'analyst',
  token_version INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE app_users ADD COLUMN IF NOT EXISTS token_version INTEGER NOT NULL DEFAULT 0;
ALTER TABLE app_users ADD COLUMN IF NOT EXISTS supabase_uid TEXT UNIQUE;

CREATE TABLE IF NOT EXISTS app_revoked_sessions (
  session_id TEXT PRIMARY KEY,
  expires_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS app_settings (
  user_id INTEGER PRIMARY KEY REFERENCES app_users(id) ON DELETE CASCADE,
  max_rows INTEGER NOT NULL DEFAULT 250,
  query_timeout_ms INTEGER NOT NULL DEFAULT 5000,
  data_mode VARCHAR(20) NOT NULL DEFAULT 'real',
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE app_settings ADD COLUMN IF NOT EXISTS data_mode VARCHAR(20) NOT NULL DEFAULT 'real';

CREATE TABLE IF NOT EXISTS app_custom_datasets (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  name VARCHAR(140) NOT NULL,
  source_type VARCHAR(40) NOT NULL,
  source_label VARCHAR(200) NOT NULL,
  columns_json JSONB NOT NULL,
  rows_json JSONB NOT NULL,
  row_count INTEGER NOT NULL DEFAULT 0,
  gemini_brief TEXT,
  gemini_insights JSONB,
  suggested_prompts JSONB,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_app_custom_datasets_user ON app_custom_datasets(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS app_query_history (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  conversation_id VARCHAR(80) NOT NULL,
  question TEXT NOT NULL,
  generated_sql TEXT,
  sql_explanation TEXT,
  validation_status VARCHAR(30) NOT NULL,
  execution_status VARCHAR(30) NOT NULL,
  execution_time_ms INTEGER NOT NULL DEFAULT 0,
  row_count INTEGER NOT NULL DEFAULT 0,
  retry_count INTEGER NOT NULL DEFAULT 0,
  result_summary TEXT,
  result_payload JSONB,
  visualization_config JSONB,
  insights_payload JSONB,
  pipeline_trace JSONB,
  feedback VARCHAR(20),
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_app_query_history_user ON app_query_history(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS app_reports (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  query_history_id INTEGER REFERENCES app_query_history(id) ON DELETE SET NULL,
  title VARCHAR(200) NOT NULL,
  description TEXT,
  question TEXT NOT NULL,
  generated_sql TEXT,
  summary TEXT,
  insights_payload JSONB,
  visualization_config JSONB,
  result_payload JSONB,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_app_reports_user ON app_reports(user_id, created_at DESC);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'analytics_reader') THEN
    CREATE ROLE analytics_reader NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
  END IF;
  IF NOT pg_has_role(CURRENT_USER, 'analytics_reader', 'SET') THEN
    GRANT analytics_reader TO CURRENT_USER;
  END IF;
END $$;

REVOKE ALL ON TABLE app_users, app_revoked_sessions, app_settings, app_custom_datasets, app_query_history, app_reports FROM PUBLIC;
REVOKE ALL ON TABLE app_users, app_revoked_sessions, app_settings, app_custom_datasets, app_query_history, app_reports FROM analytics_reader;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM PUBLIC;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM analytics_reader;
GRANT USAGE ON SCHEMA public TO analytics_reader;
GRANT SELECT ON TABLE customers, products, orders, order_items, payments TO analytics_reader;

ALTER TABLE customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE products ENABLE ROW LEVEL SECURITY;
ALTER TABLE orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_revoked_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_custom_datasets ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_query_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_reports ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['customers','products','orders','order_items','payments'] LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = t AND policyname = 'analytics_reader_select'
    ) THEN
      EXECUTE format('CREATE POLICY analytics_reader_select ON public.%I FOR SELECT TO analytics_reader USING (true)', t);
    END IF;
  END LOOP;
END $$;
