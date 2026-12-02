/**
 * Migration: add ack_enabled column to monitor table
 *
 * Place this file in:  db/knex_migrations/
 * Filename must sort AFTER all existing migration files so it runs last.
 */

exports.up = function (knex) {
    return knex.schema.alterTable("monitor", function (table) {
        // 1 = feature enabled (default), 0 = feature disabled
        table.boolean("ack_enabled").notNullable().defaultTo(true);
    });
};

exports.down = function (knex) {
    return knex.schema.alterTable("monitor", function (table) {
        table.dropColumn("ack_enabled");
    });
};
