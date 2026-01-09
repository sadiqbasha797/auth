#!/usr/bin/env node

/**
 * Database Migration Script
 * Usage: node src/scripts/migrate.js [options]
 * Options:
 *   --run       Run pending migrations
 *   --rollback  Rollback last migration
 *   --rollback-to <version>  Rollback to specific version
 *   --status    Show migration status
 */

require('dotenv').config();
const mongoose = require('mongoose');
const { logger } = require('../utils/logger');
const { runMigrations, rollbackToVersion, rollbackLast, getMigrationStatus } = require('../utils/migration');

const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://localhost:27017/authsystem';

async function main() {
  const args = process.argv.slice(2);
  const command = args[0] || '--run';
  
  try {
    // Connect to database
    logger.info('Connecting to database...');
    await mongoose.connect(MONGODB_URI, {
      useNewUrlParser: true,
      useUnifiedTopology: true
    });
    logger.info('Connected to database');
    
    switch (command) {
      case '--run':
        logger.info('Running migrations...');
        const runResult = await runMigrations();
        logger.info('Migrations completed', runResult);
        break;
        
      case '--rollback':
        logger.info('Rolling back last migration...');
        const rolledBack = await rollbackLast(1);
        logger.info('Rollback completed', { rolledBack });
        break;
        
      case '--rollback-to':
        const targetVersion = args[1];
        if (!targetVersion) {
          console.error('Error: --rollback-to requires a version argument');
          process.exit(1);
        }
        logger.info(`Rolling back to version ${targetVersion}...`);
        const rolledBackTo = await rollbackToVersion(targetVersion);
        logger.info('Rollback completed', { rolledBackTo });
        break;
        
      case '--status':
        const status = await getMigrationStatus();
        console.log('\nMigration Status:');
        console.log(`Applied: ${status.applied.length}`);
        console.log(`Pending: ${status.pending.length}`);
        console.log(`Local: ${status.local.length}`);
        if (status.applied.length > 0) {
          console.log('\nApplied migrations:');
          status.applied.forEach(v => console.log(`  - ${v}`));
        }
        if (status.pending.length > 0) {
          console.log('\nPending migrations:');
          status.pending.forEach(v => console.log(`  - ${v}`));
        }
        break;
        
      default:
        console.log('Usage: node src/scripts/migrate.js [options]');
        console.log('Options:');
        console.log('  --run           Run pending migrations');
        console.log('  --rollback      Rollback last migration');
        console.log('  --rollback-to <version>  Rollback to specific version');
        console.log('  --status        Show migration status');
    }
    
    process.exit(0);
  } catch (error) {
    logger.error('Migration failed:', error);
    process.exit(1);
  } finally {
    await mongoose.connection.close();
  }
}

main();
