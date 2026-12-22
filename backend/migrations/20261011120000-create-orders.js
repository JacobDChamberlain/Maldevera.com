'use strict';

/**
 * One row per completed Stripe Checkout session.
 *
 * - stripe_session_id is UNIQUE: Stripe can deliver the same webhook more than
 *   once, and the webhook relies on this to record (and decrement stock for)
 *   each purchase exactly once.
 * - items is a snapshot taken at purchase time ([{ variant_id, name, image,
 *   unit_price, quantity }]) so an order still reads correctly after the
 *   product is renamed, repriced or deleted.
 * - is_test marks the band's own purchases so the admin can hide them.
 */
module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.createTable('orders', {
      id: {
        allowNull: false,
        autoIncrement: true,
        primaryKey: true,
        type: Sequelize.INTEGER
      },
      stripe_session_id: {
        type: Sequelize.STRING,
        allowNull: false,
        unique: true
      },
      stripe_payment_intent_id: {
        type: Sequelize.STRING
      },
      customer_name: {
        type: Sequelize.STRING
      },
      customer_email: {
        type: Sequelize.STRING
      },
      customer_phone: {
        type: Sequelize.STRING
      },
      shipping_name: {
        type: Sequelize.STRING
      },
      // { line1, line2, city, state, postal_code, country }
      shipping_address: {
        type: Sequelize.JSONB
      },
      items: {
        type: Sequelize.JSONB,
        allowNull: false,
        defaultValue: []
      },
      total: {
        type: Sequelize.DECIMAL(10, 2),
        allowNull: false
      },
      status: {
        type: Sequelize.ENUM('paid', 'shipped', 'cancelled'),
        allowNull: false,
        defaultValue: 'paid'
      },
      carrier: {
        type: Sequelize.STRING
      },
      tracking_number: {
        type: Sequelize.STRING
      },
      shipped_at: {
        type: Sequelize.DATE
      },
      shipped_email_sent_at: {
        type: Sequelize.DATE
      },
      is_test: {
        type: Sequelize.BOOLEAN,
        allowNull: false,
        defaultValue: false
      },
      // 'webhook' for live orders, 'stripe-backfill' for ones imported later
      source: {
        type: Sequelize.STRING,
        allowNull: false,
        defaultValue: 'webhook'
      },
      // When the customer paid (Stripe session creation time), not row creation
      placed_at: {
        type: Sequelize.DATE,
        allowNull: false
      },
      createdAt: {
        allowNull: false,
        type: Sequelize.DATE
      },
      updatedAt: {
        allowNull: false,
        type: Sequelize.DATE
      }
    });
    await queryInterface.addIndex('orders', ['placed_at']);
  },
  down: async (queryInterface, Sequelize) => {
    await queryInterface.dropTable('orders');
    // Postgres keeps the ENUM type around after the table is dropped
    await queryInterface.sequelize.query('DROP TYPE IF EXISTS "enum_orders_status";');
  }
};
