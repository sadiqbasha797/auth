/**
 * Backup and Recovery Service
 * Provides automated backup and recovery procedures for the database
 */

const mongoose = require('mongoose');
const fs = require('fs').promises;
const path = require('path');
const crypto = require('crypto');
const { logger } = require('../utils/logger');

// Backup configuration
const BACKUP_DIR = process.env.BACKUP_DIR || './backups';
const BACKUP_RETENTION_DAYS = parseInt(process.env.BACKUP_RETENTION_DAYS) || 30;
const MAX_BACKUPS = parseInt(process.env.MAX_BACKUPS) || 10;

/**
 * Ensure backup directory exists
 */
const ensureBackupDir = async () => {
  try {
    await fs.access(BACKUP_DIR);
  } catch {
    await fs.mkdir(BACKUP_DIR, { recursive: true });
    logger.info(`Created backup directory: ${BACKUP_DIR}`);
  }
};

/**
 * Generate backup filename
 */
const generateBackupFilename = (type = 'full') => {
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  return `backup_${type}_${timestamp}.json`;
};

/**
 * Calculate file checksum
 */
const calculateChecksum = async (filePath) => {
  const data = await fs.readFile(filePath);
  return crypto.createHash('sha256').update(data).digest('hex');
};

/**
 * Create a full database backup
 */
const createFullBackup = async () => {
  await ensureBackupDir();
  
  const filename = generateBackupFilename('full');
  const filePath = path.join(BACKUP_DIR, filename);
  
  logger.info(`Starting full database backup: ${filename}`);
  
  try {
    const collections = mongoose.connection.collections;
    const backup = {
      version: '1.0',
      timestamp: new Date().toISOString(),
      type: 'full',
      collections: {}
    };
    
    // Backup each collection
    for (const [name, collection] of Object.entries(collections)) {
      const documents = await collection.find({}).toArray();
      backup.collections[name] = documents;
      logger.info(`Backed up ${documents.length} documents from ${name}`);
    }
    
    // Write backup file
    await fs.writeFile(filePath, JSON.stringify(backup, null, 2));
    
    // Calculate checksum
    const checksum = await calculateChecksum(filePath);
    const checksumPath = `${filePath}.sha256`;
    await fs.writeFile(checksumPath, checksum);
    
    logger.info(`Full backup completed: ${filename}`);
    
    return {
      filename,
      filePath,
      checksum,
      collections: Object.keys(backup.collections).length,
      timestamp: backup.timestamp
    };
  } catch (error) {
    logger.error(`Full backup failed: ${error.message}`);
    // Clean up partial backup
    try {
      await fs.unlink(filePath);
    } catch {}
    throw error;
  }
};

/**
 * Create an incremental backup (only changes since last backup)
 */
const createIncrementalBackup = async (lastBackupTime) => {
  await ensureBackupDir();
  
  const filename = generateBackupFilename('incremental');
  const filePath = path.join(BACKUP_DIR, filename);
  
  logger.info(`Starting incremental backup since: ${lastBackupTime}`);
  
  try {
    const collections = mongoose.connection.collections;
    const backup = {
      version: '1.0',
      timestamp: new Date().toISOString(),
      type: 'incremental',
      since: lastBackupTime,
      changes: {}
    };
    
    // Backup only changed documents
    for (const [name, collection] of Object.entries(collections)) {
      const changes = await collection.find({
        updatedAt: { $gte: new Date(lastBackupTime) }
      }).toArray();
      
      if (changes.length > 0) {
        backup.changes[name] = {
          updated: changes,
          count: changes.length
        };
      }
    }
    
    // Write backup file
    await fs.writeFile(filePath, JSON.stringify(backup, null, 2));
    
    const checksum = await calculateChecksum(filePath);
    const checksumPath = `${filePath}.sha256`;
    await fs.writeFile(checksumPath, checksum);
    
    logger.info(`Incremental backup completed: ${filename}`);
    
    return {
      filename,
      filePath,
      checksum,
      changes: Object.keys(backup.changes).length,
      timestamp: backup.timestamp
    };
  } catch (error) {
    logger.error(`Incremental backup failed: ${error.message}`);
    try {
      await fs.unlink(filePath);
    } catch {}
    throw error;
  }
};

/**
 * Restore database from backup
 */
const restoreFromBackup = async (backupPath, options = {}) => {
  const { dropExisting = true, skipErrors = false } = options;
  
  logger.info(`Starting database restore from: ${backupPath}`);
  
  try {
    // Read backup file
    const data = await fs.readFile(backupPath, 'utf8');
    const backup = JSON.parse(data);
    
    // Verify checksum if available
    const checksumPath = `${backupPath}.sha256`;
    try {
      const expectedChecksum = await fs.readFile(checksumPath, 'utf8');
      const actualChecksum = await calculateChecksum(backupPath);
      if (expectedChecksum.trim() !== actualChecksum) {
        throw new Error('Backup file checksum mismatch - file may be corrupted');
      }
      logger.info('Backup checksum verified');
    } catch {
      logger.warn('Checksum verification skipped - no checksum file found');
    }
    
    const collections = mongoose.connection.collections;
    
    // Drop existing collections if requested
    if (dropExisting) {
      for (const name of Object.keys(backup.collections)) {
        if (collections[name]) {
          await collections[name].deleteMany({});
          logger.info(`Cleared existing collection: ${name}`);
        }
      }
    }
    
    // Restore each collection
    for (const [name, documents] of Object.entries(backup.collections)) {
      if (documents.length > 0) {
        try {
          if (collections[name]) {
            await collections[name].insertMany(documents);
            logger.info(`Restored ${documents.length} documents to ${name}`);
          }
        } catch (error) {
          if (!skipErrors) {
            throw error;
          }
          logger.warn(`Skipped error restoring ${name}: ${error.message}`);
        }
      }
    }
    
    logger.info('Database restore completed successfully');
    
    return {
      success: true,
      collectionsRestored: Object.keys(backup.collections).length,
      timestamp: new Date().toISOString()
    };
  } catch (error) {
    logger.error(`Database restore failed: ${error.message}`);
    throw error;
  }
};

/**
 * Get list of available backups
 */
const getAvailableBackups = async () => {
  await ensureBackupDir();
  
  const files = await fs.readdir(BACKUP_DIR);
  const backups = [];
  
  for (const file of files) {
    if (file.endsWith('.json') && !file.endsWith('.sha256')) {
      const filePath = path.join(BACKUP_DIR, file);
      const stats = await fs.stat(filePath);
      
      // Check for checksum
      let checksumValid = false;
      try {
        const checksumPath = `${filePath}.sha256`;
        await fs.access(checksumPath);
        const expectedChecksum = await fs.readFile(checksumPath, 'utf8');
        const actualChecksum = await calculateChecksum(filePath);
        checksumValid = expectedChecksum.trim() === actualChecksum;
      } catch {
        checksumValid = false;
      }
      
      backups.push({
        filename: file,
        path: filePath,
        size: stats.size,
        createdAt: stats.birthtime,
        modifiedAt: stats.mtime,
        checksumValid
      });
    }
  }
  
  // Sort by creation date (newest first)
  backups.sort((a, b) => b.createdAt - a.createdAt);
  
  return backups;
};

/**
 * Clean up old backups
 */
const cleanupOldBackups = async () => {
  const backups = await getAvailableBackups();
  const now = new Date();
  const cutoffDate = new Date(now.getTime() - BACKUP_RETENTION_DAYS * 24 * 60 * 60 * 1000);
  
  const toDelete = backups.filter(backup => 
    backup.createdAt < cutoffDate || 
    (backups.length > MAX_BACKUPS && backups.indexOf(backup) >= MAX_BACKUPS)
  );
  
  const deleted = [];
  
  for (const backup of toDelete) {
    try {
      await fs.unlink(backup.path);
      // Also delete checksum file
      try {
        await fs.unlink(`${backup.path}.sha256`);
      } catch {}
      deleted.push(backup.filename);
      logger.info(`Deleted old backup: ${backup.filename}`);
    } catch (error) {
      logger.warn(`Failed to delete backup ${backup.filename}: ${error.message}`);
    }
  }
  
  return deleted;
};

/**
 * Schedule automated backup
 */
const scheduleBackup = (intervalHours = 24) => {
  logger.info(`Scheduling automated backups every ${intervalHours} hours`);
  
  const intervalId = setInterval(async () => {
    try {
      await createFullBackup();
      await cleanupOldBackups();
    } catch (error) {
      logger.error(`Scheduled backup failed: ${error.message}`);
    }
  }, intervalHours * 60 * 60 * 1000);
  
  // Run initial backup
  createFullBackup().catch(error => {
    logger.error(`Initial backup failed: ${error.message}`);
  });
  
  return intervalId;
};

/**
 * Get backup status and statistics
 */
const getBackupStatus = async () => {
  const backups = await getAvailableBackups();
  const now = new Date();
  
  const stats = {
    totalBackups: backups.length,
    totalSize: backups.reduce((sum, b) => sum + b.size, 0),
    oldestBackup: backups.length > 0 ? backups[backups.length - 1].createdAt : null,
    newestBackup: backups.length > 0 ? backups[0].createdAt : null,
    checksumValid: backups.filter(b => b.checksumValid).length,
    checksumInvalid: backups.filter(b => !b.checksumValid).length,
    retentionDays: BACKUP_RETENTION_DAYS,
    maxBackups: MAX_BACKUPS,
    upcomingCleanup: null
  };
  
  // Calculate next cleanup
  const oldestAllowed = new Date(now.getTime() - BACKUP_RETENTION_DAYS * 24 * 60 * 60 * 1000);
  if (backups.some(b => b.createdAt < oldestAllowed)) {
    stats.upcomingCleanup = 'Cleanup needed';
  }
  
  return stats;
};

module.exports = {
  createFullBackup,
  createIncrementalBackup,
  restoreFromBackup,
  getAvailableBackups,
  cleanupOldBackups,
  scheduleBackup,
  getBackupStatus,
  ensureBackupDir
};
