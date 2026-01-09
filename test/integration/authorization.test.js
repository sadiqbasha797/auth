const request = require('supertest');
const express = require('express');
const jwt = require('jsonwebtoken');

// Mock dependencies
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

// Mock in-memory data store
let roles = [];
let permissions = [];

describe('Authorization Integration Tests', () => {
  let app;
  let adminToken;
  let userToken;

  beforeAll(() => {
    app = express();
    app.use(express.json());

    // Helper to generate tokens
    const generateToken = (userId, roleId = null) => {
      return jwt.sign(
        { sub: userId, role_id: roleId, session_id: 'session123' },
        'test-jwt-secret',
        { expiresIn: '15m' }
      );
    };

    adminToken = generateToken('admin123', '607d1f1e8c363445f8e5a1b2');
    userToken = generateToken('user123', 'userrole123');

    // Mock authorization middleware
    const authenticateToken = (req, res, next) => {
      const authHeader = req.headers.authorization;
      if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return res.status(401).json({
          success: false,
          message: 'Access token required'
        });
      }
      try {
        const token = authHeader.substring(7);
        const decoded = jwt.verify(token, 'test-jwt-secret');
        req.user = decoded;
        next();
      } catch (error) {
        res.status(401).json({
          success: false,
          message: 'Invalid token'
        });
      }
    };

    // Mock admin middleware
    const requireAdmin = (req, res, next) => {
      if (!req.user?.role_id || !['607d1f1e8c363445f8e5a1b2'].includes(req.user.role_id)) {
        return res.status(403).json({
          success: false,
          message: 'Admin privileges required'
        });
      }
      next();
    };

    // Roles endpoints
    app.get('/authorization/roles', authenticateToken, (req, res) => {
      res.json({
        success: true,
        data: roles
      });
    });

    app.post('/authorization/roles', authenticateToken, requireAdmin, (req, res) => {
      const { name, description, permissions: rolePermissions } = req.body;

      if (!name) {
        return res.status(400).json({
          success: false,
          message: 'Role name is required'
        });
      }

      const newRole = {
        _id: `role${Date.now()}`,
        name,
        description: description || '',
        permissions: rolePermissions || { pages: [] },
        createdAt: new Date().toISOString()
      };

      roles.push(newRole);

      res.status(201).json({
        success: true,
        data: newRole
      });
    });

    app.get('/authorization/roles/:id', authenticateToken, (req, res) => {
      const role = roles.find(r => r._id === req.params.id);

      if (!role) {
        return res.status(404).json({
          success: false,
          message: 'Role not found'
        });
      }

      res.json({
        success: true,
        data: role
      });
    });

    // Permissions endpoints
    app.get('/authorization/permissions/:userId', authenticateToken, (req, res) => {
      const userPermissions = permissions.filter(p => p.user_id === req.params.userId);

      res.json({
        success: true,
        data: {
          user_id: req.params.userId,
          permissions: userPermissions
        }
      });
    });

    app.post('/authorization/permissions/grant-page', authenticateToken, requireAdmin, (req, res) => {
      const { user_id, page_id, access } = req.body;

      if (!user_id || !page_id) {
        return res.status(400).json({
          success: false,
          message: 'User ID and page ID are required'
        });
      }

      const existingIndex = permissions.findIndex(
        p => p.user_id === user_id && p.page_id === page_id
      );

      if (existingIndex >= 0) {
        permissions[existingIndex].access = access !== false;
      } else {
        permissions.push({
          _id: `perm${Date.now()}`,
          user_id,
          page_id,
          access: access !== false,
          elements: [],
          grantedAt: new Date().toISOString()
        });
      }

      res.json({
        success: true,
        message: 'Page access granted successfully'
      });
    });
  });

  beforeEach(() => {
    roles = [];
    permissions = [];
  });

  describe('GET /authorization/roles', () => {
    it('should return 401 without authorization', async () => {
      const response = await request(app)
        .get('/authorization/roles')
        .expect(401);

      expect(response.body.success).toBe(false);
    });

    it('should return empty array when no roles exist', async () => {
      const response = await request(app)
        .get('/authorization/roles')
        .set('Authorization', `Bearer ${userToken}`)
        .expect(200);

      expect(response.body.success).toBe(true);
      expect(response.body.data).toEqual([]);
    });

    it('should return roles when they exist', async () => {
      roles.push({ _id: 'role1', name: 'admin' });

      const response = await request(app)
        .get('/authorization/roles')
        .set('Authorization', `Bearer ${userToken}`)
        .expect(200);

      expect(response.body.success).toBe(true);
      expect(response.body.data.length).toBe(1);
    });
  });

  describe('POST /authorization/roles', () => {
    it('should return 403 without admin privileges', async () => {
      const response = await request(app)
        .post('/authorization/roles')
        .set('Authorization', `Bearer ${userToken}`)
        .send({ name: 'newrole' })
        .expect(403);

      expect(response.body.success).toBe(false);
      expect(response.body.message).toBe('Admin privileges required');
    });

    it('should create role with admin privileges', async () => {
      const response = await request(app)
        .post('/authorization/roles')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ name: 'editor', description: 'Editor role' })
        .expect(201);

      expect(response.body.success).toBe(true);
      expect(response.body.data.name).toBe('editor');
      expect(response.body.data._id).toBeDefined();
    });

    it('should return 400 when name is missing', async () => {
      const response = await request(app)
        .post('/authorization/roles')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ description: 'No name role' })
        .expect(400);

      expect(response.body.success).toBe(false);
    });
  });

  describe('GET /authorization/permissions/:userId', () => {
    it('should return user permissions', async () => {
      permissions.push({
        _id: 'perm1',
        user_id: 'user123',
        page_id: 'page1',
        access: true
      });

      const response = await request(app)
        .get('/authorization/permissions/user123')
        .set('Authorization', `Bearer ${userToken}`)
        .expect(200);

      expect(response.body.success).toBe(true);
      expect(response.body.data.user_id).toBe('user123');
      expect(response.body.data.permissions.length).toBe(1);
    });
  });

  describe('POST /authorization/permissions/grant-page', () => {
    it('should return 403 without admin privileges', async () => {
      const response = await request(app)
        .post('/authorization/permissions/grant-page')
        .set('Authorization', `Bearer ${userToken}`)
        .send({ user_id: 'user123', page_id: 'page1' })
        .expect(403);

      expect(response.body.success).toBe(false);
    });

    it('should grant page access with admin privileges', async () => {
      const response = await request(app)
        .post('/authorization/permissions/grant-page')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ user_id: 'user123', page_id: 'page1' })
        .expect(200);

      expect(response.body.success).toBe(true);
      expect(response.body.message).toBe('Page access granted successfully');
    });

    it('should return 400 when user_id is missing', async () => {
      const response = await request(app)
        .post('/authorization/permissions/grant-page')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ page_id: 'page1' })
        .expect(400);

      expect(response.body.success).toBe(false);
    });

    it('should return 400 when page_id is missing', async () => {
      const response = await request(app)
        .post('/authorization/permissions/grant-page')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ user_id: 'user123' })
        .expect(400);

      expect(response.body.success).toBe(false);
    });
  });
});
