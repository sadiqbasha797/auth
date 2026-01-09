const jwt = require('jsonwebtoken');
const { generateAccessToken, verifyAccessToken, decodeAccessToken } = require('../../src/utils/jwtUtils');

describe('JWT Utilities', () => {
  const testSecret = 'test-jwt-secret';
  const testPayload = { 
    sub: 'user123', 
    email: 'test@example.com',
    role_id: 'role456' 
  };

  describe('generateAccessToken', () => {
    it('should generate a valid JWT token', () => {
      const token = generateAccessToken(testPayload, testSecret, '1h');

      expect(token).toBeDefined();
      expect(typeof token).toBe('string');
      expect(token.split('.')).toHaveLength(3);
    });

    it('should include payload in token', () => {
      const token = generateAccessToken(testPayload, testSecret, '1h');
      const decoded = jwt.decode(token);

      expect(decoded.sub).toBe(testPayload.sub);
      expect(decoded.email).toBe(testPayload.email);
    });

    it('should throw error when payload is missing', () => {
      expect(() => generateAccessToken(null, testSecret)).toThrow('Payload and secret are required');
    });

    it('should throw error when secret is missing', () => {
      expect(() => generateAccessToken(testPayload, null)).toThrow('Payload and secret are required');
    });

    it('should use default expiration if not provided', () => {
      const token = generateAccessToken(testPayload, testSecret);
      const decoded = jwt.decode(token);

      expect(decoded.exp).toBeDefined();
    });

    it('should respect custom expiration', () => {
      const token = generateAccessToken(testPayload, testSecret, '15m');
      const decoded = jwt.decode(token);
      const expirationTime = decoded.exp - decoded.iat;

      // 15 minutes in seconds
      expect(expirationTime).toBe(15 * 60);
    });
  });

  describe('verifyAccessToken', () => {
    it('should verify a valid token', () => {
      const token = generateAccessToken(testPayload, testSecret, '1h');
      const decoded = verifyAccessToken(token, testSecret);

      expect(decoded.sub).toBe(testPayload.sub);
      expect(decoded.email).toBe(testPayload.email);
    });

    it('should throw error for invalid token', () => {
      expect(() => verifyAccessToken('invalid-token', testSecret)).toThrow('Invalid access token');
    });

    it('should throw error for token with wrong secret', () => {
      const token = generateAccessToken(testPayload, testSecret, '1h');
      
      expect(() => verifyAccessToken(token, 'wrong-secret')).toThrow('Invalid access token');
    });

    it('should throw error when token is missing', () => {
      expect(() => verifyAccessToken(null, testSecret)).toThrow('Token and secret are required');
    });

    it('should throw error when secret is missing', () => {
      const token = generateAccessToken(testPayload, testSecret, '1h');
      
      expect(() => verifyAccessToken(token, null)).toThrow('Token and secret are required');
    });

    it('should throw specific error for expired token', async () => {
      // Generate a token that expires immediately
      const token = generateAccessToken(testPayload, testSecret, '-1s');
      
      // Wait a moment for the token to expire
      await new Promise(resolve => setTimeout(resolve, 100));
      
      expect(() => verifyAccessToken(token, testSecret)).toThrow('Access token has expired');
    });
  });

  describe('decodeAccessToken', () => {
    it('should return decoded token without verification', () => {
      const token = generateAccessToken(testPayload, testSecret, '1h');
      const decoded = decodeAccessToken(token);

      expect(decoded.sub).toBe(testPayload.sub);
      expect(decoded.email).toBe(testPayload.email);
    });

    it('should return null for completely malformed token', () => {
      const decoded = decodeAccessToken('not-a-valid-jwt');
      expect(decoded).toBeNull();
    });

    it('should throw error when token is missing', () => {
      expect(() => decodeAccessToken(null)).toThrow('Token is required');
    });

    it('should throw error for empty token', () => {
      expect(() => decodeAccessToken('')).toThrow('Token is required');
    });
  });
});
