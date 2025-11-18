const { Pool } = require('pg');

const pool = new Pool({
  host: process.env.DB_HOST,
  user: process.env.DB_USER,
  password: process.env.POSTGRES_PASSWORD,
  database: process.env.DB_NAME,
  port: 5432,
});

const initializeDb = async () => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(`CREATE TABLE IF NOT EXISTS users (telegram_id BIGINT PRIMARY KEY, username VARCHAR(255), created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP);`);
    await client.query(`CREATE TABLE IF NOT EXISTS safes (id SERIAL PRIMARY KEY, user_telegram_id BIGINT REFERENCES users(telegram_id), safe_address VARCHAR(42) UNIQUE NOT NULL, is_active BOOLEAN DEFAULT TRUE, created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP);`);
    await client.query(`CREATE TABLE IF NOT EXISTS constitutions (id SERIAL PRIMARY KEY, safe_id INT REFERENCES safes(id), rules JSONB NOT NULL, created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP, UNIQUE(safe_id));`);
    await client.query('COMMIT');
    console.log('--> Схема базы данных успешно верифицирована/создана.');
  } catch (e) {
    await client.query('ROLLBACK');
    console.error('!!! Ошибка при инициализации схемы БД:', e);
    throw e;
  } finally {
    client.release();
  }
};

async function findOrCreateUser(telegramId, username) {
  const query = `
    INSERT INTO users (telegram_id, username)
    VALUES ($1, $2)
    ON CONFLICT (telegram_id) DO UPDATE SET username = $2
    RETURNING *;
  `;
  const { rows } = await pool.query(query, [telegramId, username]);
  return rows[0];
}

async function addSafeToUser(telegramId, safeAddress) {
  await findOrCreateUser(telegramId, null);
  
  const query = `
    INSERT INTO safes (user_telegram_id, safe_address, is_active)
    VALUES ($1, $2, TRUE)
    ON CONFLICT (safe_address) DO UPDATE 
    SET user_telegram_id = EXCLUDED.user_telegram_id, is_active = TRUE
    RETURNING *;
  `;
  const { rows } = await pool.query(query, [telegramId, safeAddress]);
  return rows[0];
}

async function upsertConstitution(safeAddress, rulesJson) {
  const safeQuery = 'SELECT id FROM safes WHERE safe_address = $1';
  const safeResult = await pool.query(safeQuery, [safeAddress]);
  
  if (safeResult.rows.length === 0) {
    throw new Error('Сейф с таким адресом не найден в базе данных.');
  }
  const safeId = safeResult.rows[0].id;

  const constitutionQuery = `
    INSERT INTO constitutions (safe_id, rules)
    VALUES ($1, $2)
    ON CONFLICT (safe_id) DO UPDATE
    SET rules = EXCLUDED.rules
    RETURNING *;
  `;
  const { rows } = await pool.query(constitutionQuery, [safeId, rulesJson]);
  return rows[0];
}

async function getActiveConstitution(telegramId) {
    const query = `
        SELECT c.rules
        FROM constitutions c
        JOIN safes s ON c.safe_id = s.id
        WHERE s.user_telegram_id = $1 AND s.is_active = TRUE
        ORDER BY s.created_at DESC
        LIMIT 1;
    `;
    const { rows } = await pool.query(query, [telegramId]);
    return rows.length > 0 ? rows[0].rules : null;
}

module.exports = {
  pool,
  initializeDb,
  findOrCreateUser,
  addSafeToUser,
  upsertConstitution,
  getActiveConstitution,
};
