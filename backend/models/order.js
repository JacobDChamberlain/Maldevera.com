// models/order.js
'use strict';

module.exports = (sequelize, DataTypes) => {
    const Order = sequelize.define('Order', {
        id: {
            type: DataTypes.INTEGER,
            primaryKey: true,
            autoIncrement: true,
            allowNull: false
        },
        stripe_session_id: {
            type: DataTypes.STRING,
            allowNull: false,
            unique: true
        },
        stripe_payment_intent_id: {
            type: DataTypes.STRING
        },
        customer_name: {
            type: DataTypes.STRING
        },
        customer_email: {
            type: DataTypes.STRING
        },
        customer_phone: {
            type: DataTypes.STRING
        },
        shipping_name: {
            type: DataTypes.STRING
        },
        shipping_address: {
            type: DataTypes.JSONB
        },
        items: {
            type: DataTypes.JSONB,
            allowNull: false,
            defaultValue: []
        },
        total: {
            type: DataTypes.DECIMAL(10, 2),
            allowNull: false
        },
        status: {
            type: DataTypes.ENUM('paid', 'shipped', 'cancelled'),
            allowNull: false,
            defaultValue: 'paid'
        },
        carrier: {
            type: DataTypes.STRING
        },
        tracking_number: {
            type: DataTypes.STRING
        },
        shipped_at: {
            type: DataTypes.DATE
        },
        shipped_email_sent_at: {
            type: DataTypes.DATE
        },
        is_test: {
            type: DataTypes.BOOLEAN,
            allowNull: false,
            defaultValue: false
        },
        source: {
            type: DataTypes.STRING,
            allowNull: false,
            defaultValue: 'webhook'
        },
        placed_at: {
            type: DataTypes.DATE,
            allowNull: false
        },
        createdAt: {
            type: DataTypes.DATE,
            allowNull: false
        },
        updatedAt: {
            type: DataTypes.DATE,
            allowNull: false
        }
    }, {
        tableName: 'orders',
        timestamps: true
    });

    return Order;
};
