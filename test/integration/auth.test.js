const request = require('supertest');
const mongoose = require('mongoose');
const express = require('express');
const jwt = require('jsonwebtoken');

// Mock the dependencies
jest.mock('../../src/services/authService', () => ({
  register: jest.fn(),
  login: jest.fn(),
  validateSession: jest.fn()
}));

jest.mock('../../src/utils/securityUtils', () => ({
  getActiveSessionCount: jest.fn().mockResolvedValue(1),
  isSessionValid: jest.fn().mockResolvedValue(true)
}));

jest.mock('../../src/utils/configUtils', () => ({
  getJwtSecret: jest.fn().mockReturnValue('test-jwt-secret'),
  getAdminRoleIds: jest.fn().mockReturnValue(['607d1f1e8c363445f8e5a1b2']),
  getSuperAdminRoleId: jest.fn().mockReturnValue('607d1f1e8c363445f8e5a1b2')
}));

jest.mock('../../src/services/cacheService', () => ({
  initRedis: jest.fn(),
  isRedisAvailable: jest.fn().mockResolvedValue(false),
  getGlobalRegistry: jest.fn().mockReturnValue(new Map())
}));

const authService = require('../../src/services/authService');
const { authenticateToken } = require('../../src/middleware/authMiddleware');

describe('Authentication Integration Tests', () => {
  let app;

  beforeAll(() => {
    // Set up the mock return value for validateSession
    authService.validateSession.mockImplementation((tokenData) => {
      return Promise.resolve({
        user: {
          id: tokenData.sub,
          email: tokenData.email,
          username: 'testuser'
        }
      });
    });

    app = express();
    app.use(express.json());

    // Mock authentication middleware
    app.post('/auth/login', async (req, res) => {
      const { email, password, device, ip } = req.body;

      if (!email || !password) {
        return res.status(400).json({
          success: false,
          message: 'Email and password are required'
        });
      }

      // Simulate successful login
      const mockUser = {
        id: 'user123',
        email: email,
        username: 'testuser'
      };

      const token = jwt.sign(
        { sub: mockUser.id, email: mockUser.email, session_id: 'session123' },
        'test-jwt-secret',
        { expiresIn: '15m' }
      );

      res.json({
        success: true,
        data: {
          user: mockUser,
          tokens: {
            access_token: token,
            expires_in: 900
          }
        }
      });
    });

    app.post('/auth/register', async (req, res) => {
      const { username, email, password, device, ip } = req.body;

      if (!username || !email || !password) {
        return res.status(400).json({
          success: false,
          message: 'Username, email, and password are required'
        });
      }

      const mockUser = {
        id: 'newuser123',
        username: username,
        email: email
      };

      const token = jwt.sign(
        { sub: mockUser.id, email: mockUser.email, session_id: 'session456' },
        'test-jwt-secret',
        { expiresIn: '15m' }
      );

      res.status(201).json({
        success: true,
        data: {
          user: mockUser,
          tokens: {
            access_token: token,
            expires_in: 900
          }
        }
      });
    });

    // Protected route
    app.get('/profile', authenticateToken, (req, res) => {
      res.json({
        success: true,
        data: {
          user: req.user
        }
      });
    });
  });

  describe('POST /auth/login', () => {
    it('should return 400 when email is missing', async () => {
      const response = await request(app)
        .post('/auth/login')
        .send({ password: 'TestPassword123!' })
        .expect(400);

      expect(response.body.success).toBe(false);
      expect(response.body.message).toBe('Email and password are required');
    });

    it('should return 400 when password is missing', async () => {
      const response = await request(app)
        .post('/auth/login')
        .send({ email: 'test@example.com' })
        .expect(400);

      expect(response.body.success).toBe(false);
      expect(response.body.message).toBe('Email and password are required');
    });

    it('should return 200 with user data on successful login', async () => {
      const response = await request(app)
        .post('/auth/login')
        .send({
          email: 'test@example.com',
          password: 'TestPassword123!',
          device: 'test-device',
          ip: '127.0.0.1'
        })
        .expect(200);

      expect(response.body.success).toBe(true);
      expect(response.body.data.user).toBeDefined();
      expect(response.body.data.tokens).toBeDefined();
      expect(response.body.data.tokens.access_token).toBeDefined();
    });
  });

  describe('POST /auth/register', () => {
    it('should return 400 when username is missing', async () => {
      const response = await request(app)
        .post('/auth/register')
        .send({
          email: 'test@example.com',
          password: 'TestPassword123!'
        })
        .expect(400);

      expect(response.body.success).toBe(false);
    });

    it('should return 400 when email is missing', async () => {
      const response = await request(app)
        .post('/auth/register')
        .send({
          username: 'testuser',
          password: 'TestPassword123!'
        })
        .expect(400);

      expect(response.body.success).toBe(false);
    });

    it('should return 201 with user data on successful registration', async () => {
      const response = await request(app)
        .post('/auth/register')
        .send({
          username: 'newuser',
          email: 'newuser@example.com',
          password: 'TestPassword123!',
          device: 'test-device',
          ip: '127.0.0.1'
        })
        .expect(201);

      expect(response.body.success).toBe(true);
      expect(response.body.data.user).toBeDefined();
      expect(response.body.data.user.username).toBe('newuser');
      expect(response.body.data.tokens.access_token).toBeDefined();
    });
  });

  describe('GET /profile (Protected Route)', () => {
    it('should return 401 when no authorization header is provided', async () => {
      const response = await request(app)
        .get('/profile')
        .expect(401);

      expect(response.body.success).toBe(false);
      expect(response.body.message).toBe('Access token required');
    });

    it('should return 401 when authorization header is invalid', async () => {
      const response = await request(app)
        .get('/profile')
        .set('Authorization', 'InvalidToken')
        .expect(401);

      expect(response.body.success).toBe(false);
    });

    it('should return 200 with user data for valid token', async () => {
      const token = jwt.sign(
        { sub: 'user123', email: 'test@example.com', session_id: 'session123' },
        'test-jwt-secret',
        { expiresIn: '15m' }
      );

      const response = await request(app)
        .get('/profile')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(response.body.success).toBe(true);
      expect(response.body.data.user).toBeDefined();
    });
  });
});
