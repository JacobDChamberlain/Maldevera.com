-- Create the orders table and drop the legacy items table — manual SQL
-- equivalent of migrations 20261011120000-create-orders and
-- 20261011120001-drop-items-table.
--
-- Use this ONLY if applying the change by hand (e.g. in Postico) instead of
-- running `npx sequelize-cli db:migrate`. It records the migrations in
-- SequelizeMeta so a later `db:migrate` correctly treats them as applied.
--
-- Run it right after the orders code is deployed: until the table exists,
-- the new webhook can't record purchases (it returns 500 and Stripe retries
-- for up to 3 days, so nothing is lost — but stock won't update meanwhile).
--
-- Prerequisites / notes:
--   * Confirm you are connected to the intended database before running.
--   * Wrapped in a transaction: any error rolls the whole thing back.

BEGIN;

CREATE TYPE enum_orders_status AS ENUM ('paid', 'shipped', 'cancelled');

CREATE TABLE orders (
    id                       SERIAL PRIMARY KEY,
    stripe_session_id        VARCHAR(255) NOT NULL UNIQUE,
    stripe_payment_intent_id VARCHAR(255),
    customer_name            VARCHAR(255),
    customer_email           VARCHAR(255),
    customer_phone           VARCHAR(255),
    shipping_name            VARCHAR(255),
    shipping_address         JSONB,
    items                    JSONB NOT NULL DEFAULT '[]'::jsonb,
    total                    NUMERIC(10, 2) NOT NULL,
    status                   enum_orders_status NOT NULL DEFAULT 'paid',
    carrier                  VARCHAR(255),
    tracking_number          VARCHAR(255),
    shipped_at               TIMESTAMPTZ,
    shipped_email_sent_at    TIMESTAMPTZ,
    is_test                  BOOLEAN NOT NULL DEFAULT false,
    source                   VARCHAR(255) NOT NULL DEFAULT 'webhook',
    placed_at                TIMESTAMPTZ NOT NULL,
    "createdAt"              TIMESTAMPTZ NOT NULL,
    "updatedAt"              TIMESTAMPTZ NOT NULL
);

CREATE INDEX orders_placed_at ON orders (placed_at);

DROP TABLE IF EXISTS items;

INSERT INTO "SequelizeMeta" (name) VALUES
    ('20261011120000-create-orders.js'),
    ('20261011120001-drop-items-table.js');

COMMIT;
