#!/usr/bin/env node

/**
 * Database Backup Script
 * Usage: node src/scripts/backup.js [options]
 * Options:
 *   --create    Create a new backup
 *   --list      List available backups
 *   --cleanup   Clean up old backups
 *   --status    Show backup status
 */

require('dotenv').config();
const mongoose = require('mongoose');
const { logger } = require('../utils/logger');
const backupService = require('../services/backupService');

const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://localhost:27017/authsystem';

async function main() {
  const args = process.argv.slice(2);
  const command = args[0] || '--create';
  
  try {
    // Connect to database
    logger.info('Connecting to database...');
    await mongoose.connect(MONGODB_URI, {
      useNewUrlParser: true,
      useUnifiedTopology: true
    });
    logger.info('Connected to database');
    
    switch (command) {
      case '--create':
        logger.info('Creating backup...');
        const backup = await backupService.createFullBackup();
        logger.info('Backup created:', backup);
        break;
        
      case '--list':
        const backups = await backupService.getAvailableBackups();
        console.log('\nAvailable Backups:');
        if (backups.length === 0) {
          console.log('  No backups found');
        } else {
          backups.forEach(b => {
            const date = new Date(b.createdAt).toLocaleString();
            const size = (b.size / 1024 / 1024).toFixed(2);
            const checksum = b.checksumValid ? '✓' : '✗';
            console.log(`  ${checksum} ${b.filename} - ${size}MB - ${date}`);
          });
        }
        break;
        
      case '--cleanup':
        logger.info('Cleaning up old backups...');
        const deleted = await backupService.cleanupOldBackups();
        logger.info(`Cleaned up ${deleted.length} old backups`);
        break;
        
      case '--status':
        const status = await backupService.getBackupStatus();
        console.log('\nBackup Status:');
        console.log(`Total Backups: ${status.totalBackups}`);
        console.log(`Total Size: ${(status.totalSize / 1024 / 1024).toFixed(2)}MB`);
        console.log(`Oldest Backup: ${status.oldestBackup ? new Date(status.oldestBackup).toLocaleString() : 'None'}`);
        console.log(`Newest Backup: ${status.newestBackup ? new Date(status.newestBackup).toLocaleString() : 'None'}`);
        console.log(`Checksum Valid: ${status.checksumValid}`);
        console.log(`Checksum Invalid: ${status.checksumInvalid}`);
        console.log(`Retention Days: ${status.retentionDays}`);
        console.log(`Max Backups: ${status.maxBackups}`);
        break;
        
      default:
        console.log('Usage: node src/scripts/backup.js [options]');
        console.log('Options:');
        console.log('  --create   Create a new backup');
        console.log('  --list     List available backups');
        console.log('  --cleanup  Clean up old backups');
        console.log('  --status   Show backup status');
    }
    
    process.exit(0);
  } catch (error) {
    logger.error('Backup operation failed:', error);
    process.exit(1);
  } finally {
    await mongoose.connection.close();
  }
}

main();
