import pg from 'pg';
import './load-env.js';

// Force node-postgres to return DATE columns as raw strings (YYYY-MM-DD)
// OID 1082 is DATE
pg.types.setTypeParser(1082, (val) => val);

const { Pool } = pg;

// PostgreSQL connection configuration
const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    // Or use individual parameters:
    // host: process.env.POSTGRES_HOST || 'localhost',
    // port: parseInt(process.env.POSTGRES_PORT) || 5432,
    // database: process.env.POSTGRES_DB || 'sapa_ai',
    // user: process.env.POSTGRES_USER || 'sapa_user',
    // password: process.env.POSTGRES_PASSWORD,

    // Connection pool settings
    max: 20, // Maximum number of clients in the pool
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 10000,
});

// Test connection on startup
pool.on('connect', () => {
    // console.log('🔗 Connected to PostgreSQL database');
});

pool.on('error', (err) => {
    console.error('❌ Unexpected PostgreSQL error:', err);
    process.exit(-1);
});

// Convert SQLite placeholder (?) to PostgreSQL ($1, $2, etc.)
const convertPlaceholders = (sql) => {
    let counter = 0;
    return sql.replace(/\?/g, () => `$${++counter}`);
};

// Helper functions that match SQLite callback patterns for easy migration
const db = {
    // Get single row - supports callback pattern like SQLite
    get: (sql, params, callback) => {
        // Handle case where params is the callback (no params provided)
        if (typeof params === 'function') {
            callback = params;
            params = [];
        }

        pool.query(convertPlaceholders(sql), params)
            .then(result => {
                const row = result.rows[0] || null;
                if (callback) callback(null, row);
                return row;
            })
            .catch(err => {
                if (callback) callback(err, null);
                else throw err;
            });
    },

    // Get all rows - supports callback pattern like SQLite
    all: (sql, params, callback) => {
        if (typeof params === 'function') {
            callback = params;
            params = [];
        }

        pool.query(convertPlaceholders(sql), params)
            .then(result => {
                if (callback) callback(null, result.rows);
                return result.rows;
            })
            .catch(err => {
                if (callback) callback(err, null);
                else throw err;
            });
    },

    // Run insert/update/delete - supports callback pattern like SQLite
    run: function (sql, params, callback) {
        if (typeof params === 'function') {
            callback = params;
            params = [];
        }

        pool.query(convertPlaceholders(sql), params)
            .then(result => {
                // Create a context object similar to SQLite's 'this'
                const context = {
                    lastID: result.rows[0]?.id || null,
                    changes: result.rowCount
                };
                if (callback) callback.call(context, null);
                return context;
            })
            .catch(err => {
                if (callback) callback.call({}, err);
                else throw err;
            });
    },

    // Execute raw query
    query: async (sql, params = []) => {
        return pool.query(sql, params);
    },

    // Get pool for advanced usage
    getPool: () => pool,

    // Close all connections
    close: async () => {
        await pool.end();
        console.log('🔌 PostgreSQL connection pool closed');
    }
};

// Verify database connection
const verifyConnection = async () => {
    try {
        const result = await pool.query('SELECT NOW()');
        console.log('✅ PostgreSQL connection verified at:', result.rows[0].now);
        return true;
    } catch (err) {
        console.error('❌ Failed to connect to PostgreSQL:', err.message);
        return false;
    }
};

// Export both the helper object and verification function
export { verifyConnection };
export default db;
