/**
 * Database Migration Framework
 * Provides version-controlled database schema changes with rollback capability
 */

const mongoose = require('mongoose');
const { logger } = require('./logger');

// Migration state tracking
const MIGRATION_COLLECTION = 'migrations';

// Migration version schema
const migrationSchema = new mongoose.Schema({
  version: {
    type: String,
    required: true,
    unique: true
  },
  name: {
    type: String,
    required: true
  },
  appliedAt: {
    type: Date,
    default: Date.now
  },
  checksum: {
    type: String,
    required: true
  }
});

// Migration registry
const migrations = new Map();

/**
 * Register a new migration
 * @param {string} version - Migration version (e.g., '1.0.0')
 * @param {string} name - Migration name
 * @param {Function} up - Migration up function
 * @param {Function} down - Migration down function (optional)
 */
const registerMigration = (version, name, up, down = null) => {
  migrations.set(version, { version, name, up, down });
};

/**
 * Get migration collection
 */
const getMigrationCollection = async () => {
  const conn = mongoose.connection;
  return conn.collection(MIGRATION_COLLECTION);
};

/**
 * Calculate checksum for migration integrity
 */
const calculateChecksum = (content) => {
  const crypto = require('crypto');
  return crypto.createHash('sha256').update(content).digest('hex');
};

/**
 * Apply a single migration
 */
const applyMigration = async (version, migration) => {
  const collection = await getMigrationCollection();
  
  // Check if migration already applied
  const existing = await collection.findOne({ version });
  if (existing) {
    logger.info(`Migration ${version} already applied, skipping`);
    return false;
  }
  
  logger.info(`Applying migration: ${version} - ${migration.name}`);
  
  try {
    // Apply the migration
    await migration.up();
    
    // Record the migration
    await collection.insertOne({
      version,
      name: migration.name,
      appliedAt: new Date(),
      checksum: calculateChecksum(`${version}:${migration.name}`)
    });
    
    logger.info(`Migration ${version} applied successfully`);
    return true;
  } catch (error) {
    logger.error(`Migration ${version} failed: ${error.message}`);
    throw error;
  }
};

/**
 * Rollback a single migration
 */
const rollbackMigration = async (version, migration) => {
  if (!migration.down) {
    throw new Error(`Migration ${version} has no rollback function`);
  }
  
  const collection = await getMigrationCollection();
  
  // Check if migration exists
  const existing = await collection.findOne({ version });
  if (!existing) {
    logger.warn(`Migration ${version} not found, cannot rollback`);
    return false;
  }
  
  logger.info(`Rolling back migration: ${version} - ${migration.name}`);
  
  try {
    // Rollback the migration
    await migration.down();
    
    // Remove migration record
    await collection.deleteOne({ version });
    
    logger.info(`Migration ${version} rolled back successfully`);
    return true;
  } catch (error) {
    logger.error(`Rollback of ${version} failed: ${error.message}`);
    throw error;
  }
};

/**
 * Run all pending migrations
 */
const runMigrations = async () => {
  const collection = await getMigrationCollection();
  
  // Ensure migration collection exists
  await collection.createIndex({ version: 1 }, { unique: true });
  
  // Get applied migrations
  const appliedMigrations = await collection.find({}).toArray();
  const appliedVersions = new Set(appliedMigrations.map(m => m.version));
  
  // Sort migrations by version
  const sortedMigrations = Array.from(migrations.values())
    .sort((a, b) => a.version.localeCompare(b.version));
  
  const applied = [];
  const skipped = [];
  
  for (const migration of sortedMigrations) {
    if (appliedVersions.has(migration.version)) {
      skipped.push(migration.version);
    } else {
      await applyMigration(migration.version, migration);
      applied.push(migration.version);
    }
  }
  
  return { applied, skipped };
};

/**
 * Rollback to a specific version
 */
const rollbackToVersion = async (targetVersion) => {
  const collection = await getMigrationCollection();
  
  // Get applied migrations
  const appliedMigrations = await collection.find({}).toArray();
  const sortedApplied = appliedMigrations
    .sort((a, b) => b.version.localeCompare(a.version)); // Descending
  
  const rolledBack = [];
  
  for (const applied of sortedApplied) {
    if (applied.version === targetVersion) {
      break;
    }
    
    const migration = migrations.get(applied.version);
    if (migration) {
      await rollbackMigration(applied.version, migration);
      rolledBack.push(applied.version);
    }
  }
  
  return rolledBack;
};

/**
 * Rollback last N migrations
 */
const rollbackLast = async (count = 1) => {
  const collection = await getMigrationCollection();
  
  // Get applied migrations
  const appliedMigrations = await collection.find({})
    .sort({ appliedAt: -1 })
    .limit(count)
    .toArray();
  
  const rolledBack = [];
  
  for (const applied of appliedMigrations) {
    const migration = migrations.get(applied.version);
    if (migration) {
      await rollbackMigration(applied.version, migration);
      rolledBack.push(applied.version);
    }
  }
  
  return rolledBack;
};

/**
 * Get migration status
 */
const getMigrationStatus = async () => {
  const collection = await getMigrationCollection();
  const appliedMigrations = await collection.find({}).toArray();
  const appliedVersions = new Set(appliedMigrations.map(m => m.version));
  
  const status = {
    applied: [],
    pending: [],
    local: []
  };
  
  for (const migration of migrations.values()) {
    status.local.push(migration.version);
    if (appliedVersions.has(migration.version)) {
      status.applied.push(migration.version);
    } else {
      status.pending.push(migration.version);
    }
  }
  
  return status;
};

// ============================================
// Define Migrations
// ============================================

// Migration 1.0.0 - Initial schema
registerMigration(
  '1.0.0',
  'Initial schema setup',
  async () => {
    logger.info('Running migration 1.0.0: Initial schema setup');
    // Indexes are created by mongoose when models are loaded
  },
  async () => {
    logger.info('Rolling back migration 1.0.0');
    // Cleanup would be handled manually in production
  }
);

// Migration 1.1.0 - Add session timeout fields
registerMigration(
  '1.1.0',
  'Add session timeout fields',
  async () => {
    const collection = mongoose.connection.collection('sessions');
    await collection.updateMany(
      {},
      { $set: { last_activity_at: new Date() } }
    );
  },
  async () => {
    const collection = mongoose.connection.collection('sessions');
    await collection.updateMany(
      {},
      { $unset: { last_activity_at: "" } }
    );
  }
);

// Migration 1.2.0 - Add audit log enhancements
registerMigration(
  '1.2.0',
  'Add audit log enhancements',
  async () => {
    const collection = mongoose.connection.collection('auditlogs');
    await collection.createIndex({ metadata: 1 });
  },
  async () => {
    const collection = mongoose.connection.collection('auditlogs');
    await collection.dropIndex('metadata_1');
  }
);

module.exports = {
  registerMigration,
  runMigrations,
  rollbackToVersion,
  rollbackLast,
  getMigrationStatus,
  getMigrationCollection
};
