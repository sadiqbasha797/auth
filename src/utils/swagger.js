/**
 * Swagger API Documentation Setup
 * Provides OpenAPI 3.0 documentation for all API endpoints
 */

const swaggerJsdoc = require('swagger-jsdoc');

const options = {
  definition: {
    openapi: '3.0.0',
    info: {
      title: 'Authentication System API',
      version: '1.0.0',
      description: `
# Authentication System API Documentation

## Overview
This API provides secure authentication and authorization services for the application.

## Authentication
All protected endpoints require a valid JWT access token in the Authorization header:
\`\`\`
Authorization: Bearer <access_token>
\`\`\`

## Rate Limiting
- Auth endpoints: 10 requests per 15 minutes
- General endpoints: 100 requests per minute
- Admin endpoints: 30 requests per 15 minutes

## Error Responses
All errors follow the same format:
\`\`\`json
{
  "success": false,
  "message": "Error description",
  "error": {
    "type": "ERROR_TYPE",
    "details": []
  }
}
\`\`\`
      `,
      contact: {
        name: 'API Support',
        email: 'support@example.com'
      },
      license: {
        name: 'MIT',
        url: 'https://opensource.org/licenses/MIT'
      }
    },
    servers: [
      {
        url: 'http://localhost:5000',
        description: 'Development server'
      },
      {
        url: 'https://api.example.com',
        description: 'Production server'
      }
    ],
    components: {
      securitySchemes: {
        bearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT',
          description: 'JWT authorization header using the Bearer scheme'
        }
      },
      schemas: {
        User: {
          type: 'object',
          properties: {
            id: {
              type: 'string',
              format: 'objectid',
              description: 'Unique user identifier'
            },
            username: {
              type: 'string',
              minLength: 3,
              maxLength: 30,
              description: 'Username'
            },
            email: {
              type: 'string',
              format: 'email',
              description: 'User email address'
            },
            status: {
              type: 'string',
              enum: ['active', 'disabled'],
              description: 'Account status'
            },
            role_id: {
              type: 'string',
              format: 'objectid',
              description: 'User role identifier'
            },
            createdAt: {
              type: 'string',
              format: 'date-time'
            },
            updatedAt: {
              type: 'string',
              format: 'date-time'
            }
          }
        },
        AuthTokens: {
          type: 'object',
          properties: {
            access_token: {
              type: 'string',
              description: 'JWT access token (expires in 15 minutes)'
            },
            refresh_token: {
              type: 'string',
              description: 'Refresh token for obtaining new access tokens'
            }
          }
        },
        Error: {
          type: 'object',
          properties: {
            success: {
              type: 'boolean',
              example: false
            },
            message: {
              type: 'string',
              example: 'Error description'
            },
            error: {
              type: 'object',
              properties: {
                type: {
                  type: 'string',
                  example: 'VALIDATION_ERROR'
                },
                details: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      field: { type: 'string' },
                      message: { type: 'string' }
                    }
                  }
                }
              }
            }
          }
        },
        SuccessResponse: {
          type: 'object',
          properties: {
            success: {
              type: 'boolean',
              example: true
            },
            message: {
              type: 'string',
              example: 'Operation successful'
            },
            data: {
              type: 'object'
            }
          }
        }
      }
    },
    security: [
      {
        bearerAuth: []
      }
    ]
  },
  // Path to files containing Swagger annotations
  apis: ['./src/routes/*.js', './src/**/*.js']
};

// Generate Swagger specification
const swaggerSpec = swaggerJsdoc(options);

module.exports = swaggerSpec;
