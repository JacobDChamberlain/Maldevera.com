'use strict';

/**
 * Drops the legacy `items` table.
 *
 * Everything moved to products + variants in the merch revamp
 * (20260801120003 backfilled from it and deliberately left it in place).
 * Nothing reads it anymore, so it's just stale data.
 *
 * IF EXISTS keeps this a no-op on any DB where it's already gone.
 */
module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.sequelize.query('DROP TABLE IF EXISTS items;');
  },

  down: async (queryInterface, Sequelize) => {
    // Intentionally irreversible — products + variants are the source of truth.
  }
};
