const fs = require('fs').promises;
const path = require('path');
const crypto = require('crypto');
const Joi = require('joi');

/**
 * Enterprise JSON Store - Atomic operations with locking and encryption
 * Provides ACID-like properties for JSON file operations
 */
class JsonStore {
  constructor(filePath, schema = null, options = {}) {
    this.filePath = path.resolve(filePath);
    this.lockFilePath = `${this.filePath}.lock`;
    this.backupDir = options.backupDir || path.join(path.dirname(this.filePath), 'backups');
    this.schema = schema;
    this.encryption = options.encryption || false;
    this.encryptionKey = options.encryptionKey || process.env.JSON_STORE_KEY;
    this.maxBackups = options.maxBackups || 10;
    
    // Ensure backup directory exists
    this.ensureBackupDir();
  }

  async ensureBackupDir() {
    try {
      await fs.mkdir(this.backupDir, { recursive: true });
    } catch (error) {
      // Directory already exists
    }
  }

  /**
   * Acquire file lock for atomic operations
   */
  async acquireLock(timeout = 5000) {
    const start = Date.now();
    while (Date.now() - start < timeout) {
      try {
        await fs.writeFile(this.lockFilePath, process.pid.toString(), { flag: 'wx' });
        return true;
      } catch (error) {
        if (error.code === 'EEXIST') {
          // Lock exists, check if process is still alive
          try {
            const lockPid = await fs.readFile(this.lockFilePath, 'utf8');
            process.kill(parseInt(lockPid), 0);
            // Process is alive, wait
            await new Promise(resolve => setTimeout(resolve, 50));
          } catch (killError) {
            // Process is dead, remove stale lock
            await this.releaseLock();
          }
        } else {
          throw error;
        }
      }
    }
    throw new Error(`Failed to acquire lock for ${this.filePath} within ${timeout}ms`);
  }

  /**
   * Release file lock
   */
  async releaseLock() {
    try {
      await fs.unlink(this.lockFilePath);
    } catch (error) {
      // Lock file doesn't exist
    }
  }

  /**
   * Encrypt data using AES-256-GCM
   */
  encrypt(data) {
    if (!this.encryption || !this.encryptionKey) return data;

    // Derive/normalize a 32-byte key
    const key = Buffer.isBuffer(this.encryptionKey)
      ? this.encryptionKey
      : crypto.createHash('sha256').update(String(this.encryptionKey)).digest();

    // Use 12-byte IV for GCM
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    cipher.setAAD(Buffer.from('json-store'));

    const plaintext = Buffer.from(JSON.stringify(data), 'utf8');
    const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
    const authTag = cipher.getAuthTag();

    return {
      __encrypted: true,
      alg: 'AES-256-GCM',
      iv: iv.toString('hex'),
      tag: authTag.toString('hex'),
      data: encrypted.toString('hex')
    };
  }

  /**
   * Decrypt data using AES-256-GCM
   */
  decrypt(encryptedData) {
    if (!encryptedData) return encryptedData;

    // Backward-compat: support old shape { encrypted: true, iv, authTag, data }
    if (encryptedData.encrypted === true && encryptedData.data) {
      const legacy = {
        __encrypted: true,
        alg: 'AES-256-GCM',
        iv: encryptedData.iv,
        tag: encryptedData.authTag,
        data: encryptedData.data
      };
      return this.decrypt(legacy);
    }

    if (!encryptedData.__encrypted) return encryptedData;

    const key = Buffer.isBuffer(this.encryptionKey)
      ? this.encryptionKey
      : crypto.createHash('sha256').update(String(this.encryptionKey)).digest();

    const iv = Buffer.from(encryptedData.iv, 'hex');
    const tag = Buffer.from(encryptedData.tag, 'hex');
    const ciphertext = Buffer.from(encryptedData.data, 'hex');

    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAAD(Buffer.from('json-store'));
    decipher.setAuthTag(tag);

    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
    return JSON.parse(decrypted);
  }

  /**
   * Validate data against schema
   */
  validateData(data) {
    if (!this.schema) return { error: null, value: data };
    return this.schema.validate(data, { abortEarly: false });
  }

  /**
   * Create backup before write operations
   */
  async createBackup() {
    try {
      const data = await this.read();
      const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
      const backupPath = path.join(this.backupDir, `${path.basename(this.filePath)}.${timestamp}.backup`);
      
      await fs.writeFile(backupPath, JSON.stringify(data, null, 2));
      
      // Clean old backups
      await this.cleanOldBackups();
      
      return backupPath;
    } catch (error) {
      // File doesn't exist yet, no backup needed
      return null;
    }
  }

  /**
   * Clean old backup files
   */
  async cleanOldBackups() {
    try {
      const files = await fs.readdir(this.backupDir);
      const backupFiles = files
        .filter(file => file.startsWith(path.basename(this.filePath)) && file.endsWith('.backup'))
        .map(file => ({
          name: file,
          path: path.join(this.backupDir, file),
          stat: null
        }));

      // Get file stats
      for (const file of backupFiles) {
        file.stat = await fs.stat(file.path);
      }

      // Sort by creation time (newest first)
      backupFiles.sort((a, b) => b.stat.mtime.getTime() - a.stat.mtime.getTime());

      // Remove excess backups
      const toDelete = backupFiles.slice(this.maxBackups);
      for (const file of toDelete) {
        await fs.unlink(file.path);
      }
    } catch (error) {
      console.warn('Failed to clean old backups:', error.message);
    }
  }

  /**
   * Atomic read operation
   */
  async read() {
    try {
      const data = await fs.readFile(this.filePath, 'utf8');
      const parsed = JSON.parse(data);
      return this.decrypt(parsed);
    } catch (error) {
      if (error.code === 'ENOENT') {
        return null; // File doesn't exist
      }
      throw error;
    }
  }

  /**
   * Atomic write operation with locking and backup
   */
  async write(data) {
    // Validate data
    const { error, value } = this.validateData(data);
    if (error) {
      throw new Error(`Schema validation failed: ${error.details.map(d => d.message).join(', ')}`);
    }

    await this.acquireLock();
    
    try {
      // Create backup
      await this.createBackup();
      
      // Encrypt and write data
      const finalData = this.encrypt(value);
      await fs.writeFile(this.filePath, JSON.stringify(finalData, null, 2));
      
      return value;
    } finally {
      await this.releaseLock();
    }
  }

  /**
   * Atomic update operation (read-modify-write)
   */
  async update(updateFn) {
    await this.acquireLock();
    
    try {
      const currentData = await this.read() || {};
      const updatedData = await updateFn(currentData);
      
      // Validate updated data
      const { error, value } = this.validateData(updatedData);
      if (error) {
        throw new Error(`Schema validation failed: ${error.details.map(d => d.message).join(', ')}`);
      }

      // Create backup and write
      await this.createBackup();
      const finalData = this.encrypt(value);
      await fs.writeFile(this.filePath, JSON.stringify(finalData, null, 2));
      
      return value;
    } finally {
      await this.releaseLock();
    }
  }

  /**
   * Append to array field atomically
   */
  async append(arrayPath, item) {
    return this.update(data => {
      const pathParts = arrayPath.split('.');
      let current = data;
      
      // Navigate to parent object
      for (let i = 0; i < pathParts.length - 1; i++) {
        if (!current[pathParts[i]]) {
          current[pathParts[i]] = {};
        }
        current = current[pathParts[i]];
      }
      
      // Ensure array exists
      const arrayKey = pathParts[pathParts.length - 1];
      if (!Array.isArray(current[arrayKey])) {
        current[arrayKey] = [];
      }
      
      // Add item with timestamp
      const itemWithMetadata = {
        ...item,
        _timestamp: new Date().toISOString(),
        _id: crypto.randomUUID()
      };
      
      current[arrayKey].push(itemWithMetadata);
      
      return data;
    });
  }

  /**
   * Get history of all backups
   */
  async getHistory() {
    try {
      const files = await fs.readdir(this.backupDir);
      const backupFiles = files
        .filter(file => file.startsWith(path.basename(this.filePath)) && file.endsWith('.backup'))
        .map(file => ({
          name: file,
          path: path.join(this.backupDir, file)
        }));

      const history = [];
      for (const file of backupFiles) {
        const stat = await fs.stat(file.path);
        const data = JSON.parse(await fs.readFile(file.path, 'utf8'));
        
        history.push({
          timestamp: stat.mtime,
          file: file.name,
          data: this.decrypt(data)
        });
      }

      return history.sort((a, b) => b.timestamp.getTime() - a.timestamp.getTime());
    } catch (error) {
      return [];
    }
  }

  /**
   * Restore from backup
   */
  async restore(backupFile) {
    const backupPath = path.join(this.backupDir, backupFile);
    const data = JSON.parse(await fs.readFile(backupPath, 'utf8'));
    return this.write(this.decrypt(data));
  }
}

module.exports = JsonStore;
