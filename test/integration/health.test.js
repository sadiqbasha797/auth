const request = require('supertest');
const mongoose = require('mongoose');
const express = require('express');

// Mock the cache service before requiring the app
jest.mock('../../src/services/cacheService', () => ({
  initRedis: jest.fn(),
  isRedisAvailable: jest.fn().mockResolvedValue(false),
  getGlobalRegistry: jest.fn().mockReturnValue(new Map())
}));

// Mock the circuit breaker
jest.mock('../../src/utils/circuitBreaker', () => ({
  getAllStats: jest.fn().mockReturnValue([])
}));

describe('Health Check Endpoints', () => {
  let app;

  beforeAll(() => {
    // Create a minimal Express app for health check testing
    app = express();
    app.use(express.json());

    // Basic health check (no rate limiting)
    app.get('/health', (req, res) => {
      res.status(200).json({
        success: true,
        message: 'Server is running',
        timestamp: new Date().toISOString(),
        version: process.env.npm_package_version || '1.0.0',
        uptime: process.uptime()
      });
    });

    // Liveness check
    app.get('/live', (req, res) => {
      res.status(200).json({
        live: true,
        timestamp: new Date().toISOString()
      });
    });

    // Readiness check
    app.get('/ready', (req, res) => {
      try {
        if (mongoose.connection.readyState !== 1) {
          return res.status(503).json({
            ready: false,
            reason: 'Database not connected'
          });
        }

        res.status(200).json({
          ready: true,
          timestamp: new Date().toISOString()
        });
      } catch (error) {
        res.status(503).json({
          ready: false,
          reason: error.message
        });
      }
    });

    // Detailed health check
    app.get('/health/details', async (req, res) => {
      try {
        const mongooseState = mongoose.connection.readyState;
        const states = {
          0: 'disconnected',
          1: 'connected',
          2: 'connecting',
          3: 'disconnecting'
        };

        const healthStatus = {
          status: mongooseState === 1 ? 'healthy' : 'unhealthy',
          timestamp: new Date().toISOString(),
          components: {
            database: {
              status: mongooseState === 1 ? 'healthy' : 'unhealthy',
              state: states[mongooseState]
            },
            cache: {
              status: 'degraded'
            }
          },
          metrics: {
            uptime: process.uptime(),
            memoryUsage: process.memoryUsage(),
            cpuUsage: process.cpuUsage()
          }
        };

        const statusCode = healthStatus.status === 'healthy' ? 200 : 503;
        res.status(statusCode).json(healthStatus);
      } catch (error) {
        res.status(503).json({
          success: false,
          status: 'unhealthy',
          error: error.message
        });
      }
    });
  });

  describe('GET /health', () => {
    it('should return 200 with success message', async () => {
      const response = await request(app)
        .get('/health')
        .expect(200);

      expect(response.body.success).toBe(true);
      expect(response.body.message).toBe('Server is running');
      expect(response.body.timestamp).toBeDefined();
      expect(response.body.uptime).toBeDefined();
    });

    it('should return uptime value', async () => {
      const response = await request(app)
        .get('/health')
        .expect(200);

      expect(typeof response.body.uptime).toBe('number');
      expect(response.body.uptime).toBeGreaterThanOrEqual(0);
    });
  });

  describe('GET /live', () => {
    it('should return 200 with live true', async () => {
      const response = await request(app)
        .get('/live')
        .expect(200);

      expect(response.body.live).toBe(true);
      expect(response.body.timestamp).toBeDefined();
    });
  });

  describe('GET /ready', () => {
    it('should return 200 when database is connected', async () => {
      const response = await request(app)
        .get('/ready')
        .expect(200);

      expect(response.body.ready).toBe(true);
      expect(response.body.timestamp).toBeDefined();
    });

    it('should return 503 when database is not connected', async () => {
      // Mock disconnected state
      const originalReadyState = mongoose.connection.readyState;
      mongoose.connection.readyState = 0;

      const response = await request(app)
        .get('/ready')
        .expect(503);

      expect(response.body.ready).toBe(false);
      expect(response.body.reason).toBe('Database not connected');

      // Restore original state
      mongoose.connection.readyState = originalReadyState;
    });
  });

  describe('GET /health/details', () => {
    it('should return detailed health status when healthy', async () => {
      const response = await request(app)
        .get('/health/details')
        .expect(200);

      expect(response.body.status).toBe('healthy');
      expect(response.body.timestamp).toBeDefined();
      expect(response.body.components).toBeDefined();
      expect(response.body.components.database).toBeDefined();
      expect(response.body.components.cache).toBeDefined();
      expect(response.body.metrics).toBeDefined();
      expect(response.body.metrics.uptime).toBeDefined();
      expect(response.body.metrics.memoryUsage).toBeDefined();
    });

    it('should return 503 when database is unhealthy', async () => {
      // Mock disconnected state
      const originalReadyState = mongoose.connection.readyState;
      mongoose.connection.readyState = 0;

      const response = await request(app)
        .get('/health/details')
        .expect(503);

      expect(response.body.status).toBe('unhealthy');

      // Restore original state
      mongoose.connection.readyState = originalReadyState;
    });
  });
});
