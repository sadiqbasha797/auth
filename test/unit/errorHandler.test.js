const { 
  ApiError, 
  ErrorTypes, 
  errorHandler, 
  asyncHandler, 
  notFoundHandler,
  badRequest,
  unauthorized,
  forbidden,
  notFound,
  conflict,
  internalError
} = require('../../src/middleware/errorHandler');

describe('Error Handler Middleware', () => {
  describe('ApiError', () => {
    it('should create an error with status code and message', () => {
      const error = new ApiError(400, 'Bad request');

      expect(error.statusCode).toBe(400);
      expect(error.message).toBe('Bad request');
      expect(error.isOperational).toBe(true);
    });

    it('should create an error with details', () => {
      const details = { field: 'email', message: 'Invalid email format' };
      const error = new ApiError(400, 'Validation failed', details);

      expect(error.details).toEqual(details);
    });
  });

  describe('ErrorTypes', () => {
    it('should have all error types defined', () => {
      expect(ErrorTypes.VALIDATION_ERROR).toBe('VALIDATION_ERROR');
      expect(ErrorTypes.AUTHENTICATION_ERROR).toBe('AUTHENTICATION_ERROR');
      expect(ErrorTypes.AUTHORIZATION_ERROR).toBe('AUTHORIZATION_ERROR');
      expect(ErrorTypes.NOT_FOUND_ERROR).toBe('NOT_FOUND_ERROR');
      expect(ErrorTypes.CONFLICT_ERROR).toBe('CONFLICT_ERROR');
      expect(ErrorTypes.RATE_LIMIT_ERROR).toBe('RATE_LIMIT_ERROR');
      expect(ErrorTypes.INTERNAL_ERROR).toBe('INTERNAL_ERROR');
      expect(ErrorTypes.DATABASE_ERROR).toBe('DATABASE_ERROR');
    });
  });

  describe('errorHandler', () => {
    let mockReq;
    let mockRes;
    let mockNext;

    beforeEach(() => {
      mockReq = {
        path: '/test',
        method: 'GET',
        ip: '127.0.0.1',
        user: { id: 'user123' },
        requestId: 'req-123'
      };
      mockRes = {
        status: jest.fn().mockReturnThis(),
        json: jest.fn()
      };
      mockNext = jest.fn();
    });

    it('should handle ApiError correctly', () => {
      const error = new ApiError(400, 'Bad request');

      errorHandler(error, mockReq, mockRes, mockNext);

      expect(mockRes.status).toHaveBeenCalledWith(400);
      expect(mockRes.json).toHaveBeenCalledWith(
        expect.objectContaining({
          success: false,
          error: expect.objectContaining({
            type: ErrorTypes.VALIDATION_ERROR,
            message: 'Bad request'
          })
        })
      );
    });

    it('should handle Mongoose ValidationError', () => {
      const error = new Error('Validation failed');
      error.name = 'ValidationError';
      error.errors = { email: { message: 'Invalid email' } };

      errorHandler(error, mockReq, mockRes, mockNext);

      expect(mockRes.status).toHaveBeenCalledWith(400);
      expect(mockRes.json).toHaveBeenCalledWith(
        expect.objectContaining({
          success: false,
          error: expect.objectContaining({
            type: ErrorTypes.VALIDATION_ERROR,
            message: 'Validation failed'
          })
        })
      );
    });

    it('should handle Mongoose CastError', () => {
      const error = new Error('Cast failed');
      error.name = 'CastError';

      errorHandler(error, mockReq, mockRes, mockNext);

      expect(mockRes.status).toHaveBeenCalledWith(400);
      expect(mockRes.json).toHaveBeenCalledWith(
        expect.objectContaining({
          success: false,
          error: expect.objectContaining({
            message: 'Invalid ID format'
          })
        })
      );
    });

    it('should handle duplicate key error', () => {
      const error = new Error('Duplicate key');
      error.code = 11000;
      error.keyValue = { email: 'test@example.com' };

      errorHandler(error, mockReq, mockRes, mockNext);

      expect(mockRes.status).toHaveBeenCalledWith(409);
      expect(mockRes.json).toHaveBeenCalledWith(
        expect.objectContaining({
          success: false,
          error: expect.objectContaining({
            type: ErrorTypes.CONFLICT_ERROR,
            message: 'Resource already exists'
          })
        })
      );
    });

    it('should handle JsonWebTokenError', () => {
      const error = new Error('Invalid token');
      error.name = 'JsonWebTokenError';

      errorHandler(error, mockReq, mockRes, mockNext);

      expect(mockRes.status).toHaveBeenCalledWith(401);
      expect(mockRes.json).toHaveBeenCalledWith(
        expect.objectContaining({
          success: false,
          error: expect.objectContaining({
            type: ErrorTypes.AUTHENTICATION_ERROR,
            message: 'Invalid token'
          })
        })
      );
    });

    it('should handle TokenExpiredError', () => {
      const error = new Error('Token expired');
      error.name = 'TokenExpiredError';

      errorHandler(error, mockReq, mockRes, mockNext);

      expect(mockRes.status).toHaveBeenCalledWith(401);
      expect(mockRes.json).toHaveBeenCalledWith(
        expect.objectContaining({
          success: false,
          error: expect.objectContaining({
            type: ErrorTypes.AUTHENTICATION_ERROR,
            message: 'Token has expired'
          })
        })
      );
    });

    it('should default to 500 for unknown errors', () => {
      const error = new Error('Unknown error');

      errorHandler(error, mockReq, mockRes, mockNext);

      expect(mockRes.status).toHaveBeenCalledWith(500);
    });
  });

  describe('asyncHandler', () => {
    it('should call the handler and not call next on success', async () => {
      const mockHandler = jest.fn().mockResolvedValue('success');
      const mockReq = {};
      const mockRes = {};
      const mockNext = jest.fn();

      const wrappedHandler = asyncHandler(mockHandler);
      await wrappedHandler(mockReq, mockRes, mockNext);

      expect(mockHandler).toHaveBeenCalled();
      expect(mockNext).not.toHaveBeenCalled();
    });

    it('should catch errors and pass to next', async () => {
      const error = new Error('Async error');
      const mockHandler = jest.fn().mockRejectedValue(error);
      const mockReq = {};
      const mockRes = {};
      const mockNext = jest.fn();

      const wrappedHandler = asyncHandler(mockHandler);
      await wrappedHandler(mockReq, mockRes, mockNext);

      expect(mockNext).toHaveBeenCalledWith(error);
    });
  });

  describe('notFoundHandler', () => {
    it('should create 404 error for undefined routes', () => {
      const mockReq = { method: 'GET', path: '/undefined' };
      const mockRes = {
        status: jest.fn().mockReturnThis(),
        json: jest.fn()
      };

      notFoundHandler(mockReq, mockRes);

      expect(mockRes.status).toHaveBeenCalledWith(404);
      expect(mockRes.json).toHaveBeenCalledWith(
        expect.objectContaining({
          success: false,
          error: expect.objectContaining({
            message: 'Route GET /undefined not found'
          })
        })
      );
    });
  });

  describe('Error factory functions', () => {
    it('should create badRequest error', () => {
      const error = badRequest('Invalid input');

      expect(error.statusCode).toBe(400);
      expect(error.message).toBe('Invalid input');
    });

    it('should create unauthorized error', () => {
      const error = unauthorized();

      expect(error.statusCode).toBe(401);
      expect(error.message).toBe('Authentication required');
    });

    it('should create forbidden error', () => {
      const error = forbidden('Access denied');

      expect(error.statusCode).toBe(403);
      expect(error.message).toBe('Access denied');
    });

    it('should create notFound error', () => {
      const error = notFound('Resource not found');

      expect(error.statusCode).toBe(404);
      expect(error.message).toBe('Resource not found');
    });

    it('should create conflict error', () => {
      const error = conflict('Resource already exists');

      expect(error.statusCode).toBe(409);
      expect(error.message).toBe('Resource already exists');
    });

    it('should create internalError', () => {
      const error = internalError('Server error');

      expect(error.statusCode).toBe(500);
      expect(error.message).toBe('Server error');
    });
  });
});
