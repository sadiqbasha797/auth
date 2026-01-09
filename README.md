# Production-Ready User & Authentication System

A secure, scalable authentication system built with Node.js, MongoDB, and JWT tokens with comprehensive security features.

## 🚀 Features

### Core Authentication
- **Secure User Management**: Password hashing with bcrypt, user status management
- **JWT Access Tokens**: Stateless authentication with configurable expiration
- **Refresh Tokens**: Long-lived tokens with rotation and revocation
- **Multi-device Sessions**: Support for multiple concurrent sessions per user
- **Token Rotation**: Automatic refresh token rotation on each use
- **Session Management**: Complete session lifecycle with status tracking
- **Permission Versioning**: Forced logout capability for security

### Security Enhancements (Tasks 11-20)
- **Database Migration Strategy**: Version-controlled schema migrations with rollback
- **API Documentation**: Swagger/OpenAPI 3.0 documentation
- **Monitoring & Metrics**: Comprehensive metrics collection with Prometheus support
- **Backup & Recovery**: Automated backups with verification and restore
- **Session Cleanup**: Automated cleanup of expired and idle sessions
- **Input Sanitization**: XSS, SQL injection, and NoSQL injection prevention
- **Security Testing**: Comprehensive security test suite
- **Session Timeout Handling**: Configurable idle and absolute timeouts
- **Password Change Session Invalidation**: Automatic logout on password change
- **Audit Trail**: Complete audit logging for all admin actions

## 📁 Project Structure

```
auth/
├── index.js                          # Main application entry point
├── package.json                      # Dependencies and scripts
├── .env                              # Environment configuration
├── src/
│   ├── middleware/
│   │   ├── authMiddleware.js         # Token authentication
│   │   ├── auditMiddleware.js        # Basic audit logging
│   │   ├── enhancedAudit.js          # Comprehensive audit logging
│   │   ├── securityValidation.js     # Enhanced input validation
│   │   ├── validation.js             # Basic validation
│   │   ├── csrfMiddleware.js         # CSRF protection
│   │   ├── errorHandler.js           # Error handling
│   │   ├── rateLimit.js              # Rate limiting
│   │   └── requestLogger.js          # Request logging
│   ├── models/
│   │   ├── User.js                   # User model
│   │   ├── Session.js                # Session model
│   │   ├── Role.js                   # Role model
│   │   ├── AuditLog.js               # Audit log model (enhanced)
│   │   └── ...
│   ├── routes/
│   │   ├── auth.js                   # Authentication routes
│   │   ├── admin.js                  # Admin routes
│   │   └── authorization.js          # Authorization routes
│   ├── services/
│   │   ├── authService.js            # Authentication logic
│   │   ├── sessionService.js         # Session management (enhanced)
│   │   ├── passwordService.js        # Password change with invalidation
│   │   ├── metricsService.js         # Metrics collection
│   │   ├── backupService.js          # Backup & recovery
│   │   └── ...
│   ├── utils/
│   │   ├── migration.js              # Database migrations
│   │   ├── swagger.js                # Swagger configuration
│   │   ├── configUtils.js            # Configuration utilities
│   │   ├── jwtUtils.js               # JWT utilities
│   │   ├── securityUtils.js          # Security utilities
│   │   └── ...
│   └── scripts/
│       ├── migrate.js                # Migration script
│       └── backup.js                 # Backup script
└── test/
    ├── security.test.js              # Security tests
    └── ...
```

## 🛠️ Installation

1. Clone the repository
2. Install dependencies:
```bash
npm install
```

3. Create a `.env` file with the following variables:
```env
# Server
NODE_ENV=development
PORT=5000

# Database
MONGODB_URI=mongodb://localhost:27017/authsystem

# JWT
JWT_SECRET=your-super-secret-jwt-key-at-least-32-chars
ACCESS_TOKEN_EXPIRATION=900        # 15 minutes
REFRESH_TOKEN_EXPIRATION=604800    # 7 days

# Session
SESSION_TIMEOUT_MS=1800000         # 30 minutes idle
ABSOLUTE_TIMEOUT_MS=86400000       # 24 hours absolute
IDLE_TIMEOUT_MS=900000             # 15 minutes inactivity

# Redis (optional)
REDIS_HOST=localhost
REDIS_PORT=6379

# Backup
BACKUP_DIR=./backups
BACKUP_RETENTION_DAYS=30
MAX_BACKUPS=10

# Admin
ADMIN_ROLE_IDS=role_id_1,role_id_2
SUPER_ADMIN_ROLE_ID=super_admin_role_id
```

4. Run migrations:
```bash
npm run migrate
```

5. Start the server:
```bash
npm run dev
```

## 📡 API Endpoints

### Authentication (Task 11, 12, 18, 19)

| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/auth/register` | Register new user |
| POST | `/auth/login` | Login with credentials |
| POST | `/auth/refresh` | Refresh access token |
| POST | `/auth/logout` | Logout from current session |
| POST | `/auth/logout-all` | Logout from all sessions |
| POST | `/auth/change-password` | Change password (invalidates all sessions) |
| GET | `/auth/sessions` | Get user's active sessions |

### Admin (Task 11, 12, 14, 20)

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/admin/audit-logs` | Get audit logs |
| GET | `/admin/security-summary` | Get security events summary |
| POST | `/admin/backup` | Create database backup |
| GET | `/admin/backups` | List available backups |
| POST | `/admin/restore` | Restore database from backup |
| POST | `/admin/user/action` | Perform action on user |
| GET | `/admin/user/:id/sessions` | Get user sessions |
| POST | `/admin/user/:id/sessions/revoke` | Revoke user sessions |
| POST | `/admin/cleanup-logs` | Clean up old audit logs |

### Health & Metrics (Task 13)

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/health` | Basic health check |
| GET | `/health/details` | Detailed health status |
| GET | `/health/scalability` | Scalability status |
| GET | `/ready` | Kubernetes readiness probe |
| GET | `/live` | Kubernetes liveness probe |
| GET | `/metrics` | Application metrics (JSON) |
| GET | `/metrics/prometheus` | Prometheus metrics |

## 🔐 Security Features

### Input Validation & Sanitization (Task 16)
- **Joi Schema Validation**: All inputs validated against schemas
- **XSS Prevention**: HTML tag and script removal
- **SQL Injection Prevention**: Special character escaping
- **NoSQL Injection Prevention**: Operator detection and blocking
- **Password Strength Validation**: Complex password requirements
- **Brute Force Protection**: Rate limiting per endpoint

### Session Security (Task 15, 18)
- **Idle Timeout**: Automatic logout after inactivity
- **Absolute Timeout**: Maximum session duration
- **Session Cleanup**: Automated removal of expired sessions
- **Concurrent Session Limits**: Maximum sessions per user

### Password Security (Task 19)
- **Secure Password Hashing**: bcrypt with 12 rounds
- **Password Change Invalidation**: All sessions revoked on password change
- **Password History**: Prevent password reuse
- **Temporary Passwords**: Admin-initiated password resets

### Audit Logging (Task 20)
- **Comprehensive Logging**: All admin actions logged
- **Severity Levels**: Info, Warning, Critical, Emergency
- **IP Tracking**: Client IP address logging
- **User Agent Tracking**: Browser/device information
- **Request/Response Logging**: Complete request context

## 📊 Monitoring & Metrics (Task 13)

### Available Metrics
- HTTP request counts and response times
- Authentication events (login, logout, failures)
- Session statistics (active, expired, revoked)
- System metrics (memory, CPU, uptime)
- Response time percentiles (p50, p95, p99)

### Prometheus Integration
```bash
curl http://localhost:5000/metrics/prometheus
```

## 💾 Backup & Recovery (Task 14)

### Create Backup
```bash
npm run backup -- --create
```

### List Backups
```bash
npm run backup -- --list
```

### Restore Database
```bash
npm run restore -- <filename>
```

### Automated Backups
Configure cron job for automated backups:
```bash
0 2 * * * cd /path/to/auth && npm run backup -- --create
```

## 🗃️ Database Migrations (Task 11)

### Run Migrations
```bash
npm run migrate
```

### Migration Status
```bash
npm run migrate -- --status
```

### Rollback Last Migration
```bash
npm run migrate -- --rollback
```

### Rollback to Specific Version
```bash
npm run migrate -- --rollback-to 1.0.0
```

## 🧪 Security Testing (Task 17)

### Run Security Tests
```bash
npm run test:security
```

### Test Coverage
- Authentication security (token validation, expiry)
- SQL injection prevention
- NoSQL injection prevention
- XSS prevention
- Rate limiting
- Password security
- Session security
- Header security

## 🚀 Deployment

### Production Checklist
1. Set `NODE_ENV=production`
2. Use strong `JWT_SECRET` (32+ characters)
3. Configure `MONGODB_URI` with replica set
4. Enable Redis for caching
5. Set up automated backups
6. Configure rate limiting
7. Enable SSL/TLS
8. Set up monitoring and alerting
9. Configure log aggregation
10. Set up audit log retention

### Docker Deployment
```dockerfile
FROM node:18-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --only=production
COPY . .
EXPOSE 5000
CMD ["npm", "start"]
```

### Kubernetes
```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: auth-service
spec:
  replicas: 3
  selector:
    matchLabels:
      app: auth-service
  template:
    spec:
      containers:
      - name: auth
        image: auth-service:latest
        ports:
        - containerPort: 5000
        env:
        - name: MONGODB_URI
          valueFrom:
            secretKeyRef:
              name: mongodb-secret
              key: uri
```

## 📋 Environment Variables

| Variable | Description | Default |
|----------|-------------|---------|
| `NODE_ENV` | Environment | `development` |
| `PORT` | Server port | `5000` |
| `MONGODB_URI` | Database connection | `mongodb://localhost:27017/authsystem` |
| `JWT_SECRET` | JWT signing key | Required |
| `SESSION_TIMEOUT_MS` | Idle timeout | `1800000` |
| `ABSOLUTE_TIMEOUT_MS` | Max session duration | `86400000` |
| `IDLE_TIMEOUT_MS` | Inactivity timeout | `900000` |
| `BACKUP_DIR` | Backup directory | `./backups` |
| `BACKUP_RETENTION_DAYS` | Days to keep backups | `30` |
| `MAX_BACKUPS` | Max backup count | `10` |
| `ADMIN_ROLE_IDS` | Admin role IDs | Required |
| `SUPER_ADMIN_ROLE_ID` | Super admin role ID | Required |

## 🛡️ Security Best Practices

1. **Never commit `.env` files**
2. **Use HTTPS in production**
3. **Rotate JWT secrets regularly**
4. **Monitor audit logs for suspicious activity**
5. **Implement proper backup testing**
6. **Use rate limiting on all endpoints**
7. **Validate and sanitize all inputs**
8. **Keep dependencies updated**
9. **Implement proper session management**
10. **Regular security audits**

## 📄 License

This project is licensed under the MIT License.
