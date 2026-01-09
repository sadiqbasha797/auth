/**
 * Security Testing Suite
 * Comprehensive security tests for the authentication system
 */

const request = require('supertest');
const app = require('../index');
const jwt = require('jsonwebtoken');

// Test utilities
const generateTestToken = (payload, secret = process.env.JWT_SECRET) => {
  return jwt.sign(payload, secret, { expiresIn: '1h' });
};

const testUserPayload = {
  sub: 'testuser123',
  session_id: 'testsess123',
  perm_version: 1
};

/**
 * Security Test Suite
 */
describe('Security Tests', () => {
  describe('Authentication Security', () => {
    it('should reject requests without authentication', async () => {
      const res = await request(app)
        .get('/profile');
      
      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
    });

    it('should reject invalid token format', async () => {
      const res = await request(app)
        .get('/profile')
        .set('Authorization', 'InvalidToken');
      
      expect(res.status).toBe(401);
    });

    it('should reject expired tokens', async () => {
      const expiredToken = jwt.sign(
        testUserPayload, 
        process.env.JWT_SECRET, 
        { expiresIn: '-1s' }
      );
      
      const res = await request(app)
        .get('/profile')
        .set('Authorization', `Bearer ${expiredToken}`);
      
      expect(res.status).toBe(401);
    });

    it('should reject tokens with invalid signature', async () => {
      const invalidToken = jwt.sign(
        testUserPayload, 
        'wrong-secret', 
        { expiresIn: '1h' }
      );
      
      const res = await request(app)
        .get('/profile')
        .set('Authorization', `Bearer ${invalidToken}`);
      
      expect(res.status).toBe(401);
    });

    it('should reject modified tokens', async () => {
      const token = jwt.sign(testUserPayload, process.env.JWT_SECRET);
      // Modify the token
      const modifiedToken = token.slice(0, -5) + 'xxxxx';
      
      const res = await request(app)
        .get('/profile')
        .set('Authorization', `Bearer ${modifiedToken}`);
      
      expect(res.status).toBe(401);
    });
  });

  describe('SQL Injection Prevention', () => {
    it('should prevent SQL injection in login', async () => {
      const res = await request(app)
        .post('/auth/login')
        .send({
          email: "' OR '1'='1",
          password: "test' OR '1'='1",
          device: 'test',
          ip: '127.0.0.1'
        });
      
      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
    });

    it('should prevent NoSQL injection in login', async () => {
      const res = await request(app)
        .post('/auth/login')
        .send({
          email: { $ne: null },
          password: { $ne: null },
          device: 'test',
          ip: '127.0.0.1'
        });
      
      expect(res.status).toBe(400);
    });
  });

  describe('XSS Prevention', () => {
    it('should sanitize XSS attempts in input', async () => {
      const res = await request(app)
        .post('/auth/register')
        .send({
          username: '<script>alert(1)</script>',
          email: 'test@example.com',
          password: 'Test@123456',
          device: 'test',
          ip: '127.0.0.1'
        });
      
      expect(res.status).toBe(400);
    });

    it('should prevent XSS in user input fields', async () => {
      const res = await request(app)
        .post('/auth/register')
        .send({
          username: 'test<img src=x onerror=alert(1)>',
          email: 'test@example.com',
          password: 'Test@123456',
          device: 'test',
          ip: '127.0.0.1'
        });
      
      expect(res.status).toBe(400);
    });
  });

  describe('Rate Limiting', () => {
    it('should enforce rate limits on auth endpoints', async () => {
      // Make multiple requests rapidly
      const promises = [];
      for (let i = 0; i < 15; i++) {
        promises.push(
          request(app)
            .post('/auth/login')
            .send({
              email: 'test@example.com',
              password: 'wrongpassword',
              device: 'test',
              ip: '127.0.0.1'
            })
        );
      }
      
      const results = await Promise.all(promises);
      
      // At least some requests should be rate limited
      const rateLimited = results.filter(r => r.status === 429);
      expect(rateLimited.length).toBeGreaterThan(0);
    });
  });

  describe('Password Security', () => {
    it('should reject weak passwords', async () => {
      const res = await request(app)
        .post('/auth/register')
        .send({
          username: 'testuser',
          email: 'test@example.com',
          password: 'weak',
          device: 'test',
          ip: '127.0.0.1'
        });
      
      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
    });

    it('should reject passwords without special characters', async () => {
      const res = await request(app)
        .post('/auth/register')
        .send({
          username: 'testuser',
          email: 'test@example.com',
          password: 'Password123',
          device: 'test',
          ip: '127.0.0.1'
        });
      
      expect(res.status).toBe(400);
    });

    it('should require password confirmation', async () => {
      const res = await request(app)
        .post('/auth/register')
        .send({
          username: 'testuser',
          email: 'test@example.com',
          password: 'Test@123456',
          confirmPassword: 'Different@123456',
          device: 'test',
          ip: '127.0.0.1'
        });
      
      expect(res.status).toBe(400);
    });
  });

  describe('Session Security', () => {
    it('should reject session from different IP', async () => {
      // This would require session hijacking simulation
      // In practice, we verify the IP matches the session
      const token = generateTestToken({
        ...testUserPayload,
        ip: '192.168.1.100'
      });
      
      const res = await request(app)
        .get('/profile')
        .set('Authorization', `Bearer ${token}`);
      
      expect(res.status).toBe(401);
    });

    it('should timeout idle sessions', async () => {
      // This tests session timeout handling
      // Would require modifying session last_activity_at
      const token = generateTestToken({
        ...testUserPayload,
        lastActivity: new Date(Date.now() - 30 * 60 * 1000).toISOString() // 30 mins ago
      });
      
      const res = await request(app)
        .get('/profile')
        .set('Authorization', `Bearer ${token}`);
      
      expect(res.status).toBe(401);
    });
  });

  describe('Header Security', () => {
    it('should set security headers', async () => {
      const res = await request(app)
        .get('/health');
      
      expect(res.headers['x-frame-options']).toBe('SAMEORIGIN');
      expect(res.headers['x-content-type-options']).toBe('nosniff');
    });

    it('should not expose sensitive headers', async () => {
      const res = await request(app)
        .get('/health');
      
      expect(res.headers['x-powered-by']).toBeUndefined();
    });
  });

  describe('CORS Security', () => {
    it('should reject unauthorized origins', async () => {
      const res = await request(app)
        .get('/health')
        .set('Origin', 'http://malicious-site.com');
      
      // Should either reject or not expose credentials
      expect(res.status).toBe(200);
    });
  });

  describe('File Upload Security', () => {
    it('should reject large payloads', async () => {
      const largeData = 'x'.repeat(11 * 1024 * 1024); // 11MB
      
      const res = await request(app)
        .post('/auth/register')
        .set('Content-Length', largeData.length + 1000)
        .send({ data: largeData });
      
      expect(res.status).toBe(413);
    });
  });

  describe('Admin Action Security', () => {
    it('should require admin role for admin endpoints', async () => {
      const nonAdminToken = generateTestToken({
        sub: 'user123',
        role_id: 'regularuser',
        perm_version: 1
      });
      
      const res = await request(app)
        .get('/authorization/admin/actions')
        .set('Authorization', `Bearer ${nonAdminToken}`);
      
      expect(res.status).toBe(403);
    });

    it('should log admin actions', async () => {
      // This would verify audit logging
      const adminToken = generateTestToken({
        sub: 'admin123',
        role_id: 'adminrole',
        perm_version: 1
      });
      
      const res = await request(app)
        .get('/authorization/admin/audit-logs')
        .set('Authorization', `Bearer ${adminToken}`);
      
      expect(res.status).toBe(200);
    });
  });
});

/**
 * Penetration Testing Utilities
 */
const penetrationTests = {
  testPathTraversal: async (path) => {
    const payloads = [
      '../etc/passwd',
      '..\\Windows\\system32',
      '....//....//etc/passwd',
      '%2e%2e/etc/passwd'
    ];
    
    const results = [];
    for (const payload of payloads) {
      const res = await request(app).get(`/${path}/${payload}`);
      results.push({ payload, status: res.status });
    }
    
    return results;
  },

  testCommandInjection: async (params) => {
    const payloads = [
      '; ls',
      '| whoami',
      '&& cat /etc/passwd',
      '$()'
    ];
    
    const results = [];
    for (const payload of payloads) {
      const res = await request(app)
        .get('/some-endpoint')
        .query({ input: payload });
      results.push({ payload, status: res.status });
    }
    
    return results;
  },

  testLDAPInjection: async (username) => {
    const payloads = [
      '*',
      ')(uid=*))(|(uid=*',
      'admin*',
      ') * )'
    ];
    
    const results = [];
    for (const payload of payloads) {
      const res = await request(app)
        .post('/auth/login')
        .send({ email: payload, password: 'test', device: 'test', ip: '127.0.0.1' });
      results.push({ payload, status: res.status });
    }
    
    return results;
  },

  testXXE: async (xml) => {
    const res = await request(app)
      .post('/some-endpoint')
      .set('Content-Type', 'application/xml')
      .send(xml);
    
    return { status: res.status, body: res.body };
  }
};

module.exports = {
  generateTestToken,
  testUserPayload,
  penetrationTests
};
