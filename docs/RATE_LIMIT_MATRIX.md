# Rate Limiting Strategy - Production Grade

## Overview

This document describes the intent-aware rate limiting strategy for all APIs. Rate limiting is **tier-based** and **never revokes sessions** automatically.

---

## 🔥 Tier 1: Authentication Endpoints (Very Strict)

These are brute-force targets. Failed attempts trigger strict limits.

| Endpoint | Method | Limit | Window | Key Type | Behavior |
|----------|--------|-------|--------|----------|----------|
| `/auth/login` | POST | 5 | 15 min | IP + Email | Block on failure, reset on success |
| `/auth/register` | POST | 10 | 60 min | IP | Block excessive registration |
| `/auth/forgot-password` | POST | 3 | 60 min | IP + Email | Prevent abuse |

### Key Rules
- **Per IP + Per Email** for login
- **Successful login resets counter**
- **Exponential backoff** for repeated failures

---

## 🔥 Tier 2: Token & Session Endpoints (Strict but Fair)

These are automatic operations that may retry.

| Endpoint | Method | Limit | Window | Key Type | Behavior |
|----------|--------|-------|--------|----------|----------|
| `/auth/refresh` | POST | 30 | 1 min | Session ID | Allow bursts |
| `/auth/logout` | POST | 50 | 1 min | Session ID | No session invalidation |

### Key Rules
- **Per session_id**, not per IP
- **Allow bursts** - frontend retries are normal
- **Never revoke session on 429**

---

## 🟢 Tier 3: Authenticated Read APIs (Relaxed)

These should **never log a user out**. High limits for admin dashboards.

| Endpoint | Method | Limit | Window | Key Type | Behavior |
|----------|--------|-------|--------|----------|----------|
| `/users` | GET | 200 | 1 min | User ID | Cache-friendly |
| `/users/:id` | GET | 300 | 1 min | User ID | Individual fetches |
| `/permissions` | GET | 200 | 1 min | User ID | Read-heavy |
| `/permissions/:id` | GET | 300 | 1 min | User ID | Individual fetches |
| `/roles` | GET | 200 | 1 min | User ID | List operations |
| `/roles/:id` | GET | 300 | 1 min | User ID | Individual fetches |
| `/registry/*` | GET | 300 | 1 min | User ID | All registry reads |
| `/admin/dashboard` | GET | 200 | 1 min | User ID | Dashboard stats |
| `/admin/stats` | GET | 200 | 1 min | User ID | Statistics |

### Key Rules
- **Per user_id**, not per IP
- **Higher limits** for authenticated users
- **Return 429 but keep session alive**
- **Cache responses** where possible

---

## 🟡 Tier 4: Admin Mutation APIs (Moderate)

| Endpoint | Method | Limit | Window | Key Type | Behavior |
|----------|--------|-------|--------|----------|----------|
| `/users` | POST | 30 | 1 min | User ID | Create user |
| `/users/:id` | PUT | 30 | 1 min | User ID | Update user |
| `/users/:id` | DELETE | 20 | 1 min | User ID | Delete user |
| `/permissions` | POST | 30 | 1 min | User ID | Create permission |
| `/permissions/:id` | PUT | 30 | 1 min | User ID | Update permission |
| `/permissions/:id` | DELETE | 20 | 1 min | User ID | Delete permission |
| `/permissions/bulk` | POST | 20 | 1 min | User ID | Bulk operations |
| `/roles` | POST | 30 | 1 min | User ID | Create role |
| `/roles/:id` | PUT | 30 | 1 min | User ID | Update role |
| `/roles/:id` | DELETE | 20 | 1 min | User ID | Delete role |
| `/admin/*` | POST | 30 | 1 min | User ID | Admin operations |
| `/admin/*` | PUT | 30 | 1 min | User ID | Admin updates |
| `/admin/*` | DELETE | 20 | 1 min | User ID | Admin deletions |

### Key Rules
- **Per user_id + Per action**
- **Moderate limits** to prevent abuse
- **Audit every call** (enabled via audit middleware)

---

## 🟠 Tier 5: Public/Registry Read APIs (Relaxed)

| Endpoint | Method | Limit | Window | Key Type | Behavior |
|----------|--------|-------|--------|----------|----------|
| `/registry/elements` | GET | 500 | 1 min | IP | Public read |
| `/registry/pages` | GET | 500 | 1 min | IP | Public read |
| `/registry/roles` | GET | 500 | 1 min | IP | Public read |
| `/registry/permissions` | GET | 500 | 1 min | IP | Public read |

### Key Rules
- **Per IP** for public endpoints
- **Higher limits** for read operations
- **Cache aggressively**

---

## Rate Limit Matrix Summary

| Tier | Type | Limit | Window | Session Revoked? |
|------|------|-------|--------|------------------|
| 1 | Auth (failed) | 5-10 | 15 min | ❌ NO |
| 1 | Auth (success) | 50 | 1 min | ❌ NO |
| 2 | Session | 30 | 1 min | ❌ NO |
| 3 | Read APIs | 200-300 | 1 min | ❌ NO |
| 4 | Mutations | 20-30 | 1 min | ❌ NO |
| 5 | Public | 500 | 1 min | ❌ NO |

---

## Key Principles

### ✅ Correct Behavior

```javascript
// Rate limiting NEVER revokes sessions
if (error.status === 429) {
  // Return error, keep session alive
  return res.status(429).json({ error: 'Too Many Requests' });
}
```

### ❌ Wrong Behavior (DO NOT IMPLEMENT)

```javascript
// NEVER do this
if (error.status === 429) {
  logout(); // ❌ WRONG - rate limit ≠ auth failure
}
```

---

## Implementation Notes

### Rate Limit Key Generation

```javascript
// Tier 1: IP + Email (for login)
const key1 = `${ip}:${email}`;

// Tier 2: Session ID (for token operations)
const key2 = `session:${sessionId}`;

// Tier 3-4: User ID (for authenticated operations)
const key3 = `user:${userId}`;

// Tier 5: IP only (for public endpoints)
const key5 = `public:${ip}`;
```

### Response Headers

All rate-limited responses include:

```
X-RateLimit-Limit: 200
X-RateLimit-Remaining: 0
X-RateLimit-Reset: 1640995200
X-RateLimit-Tier: 3
```

### Soft Limits + Warnings

Consider adding warnings at 80% of limit:

```javascript
if (remaining < limit * 0.2) {
  // Log warning or return in response
  res.set('X-RateLimit-Warning', 'Approaching limit');
}
```

---

## Frontend Recommendations

1. **Cache permissions in memory** - don't refetch on every render
2. **Debounce API calls** - especially for search/typeahead
3. **Cancel duplicate requests** - use AbortController
4. **Exponential backoff** - on 429, wait before retrying
5. **Don't logout on 429** - handle gracefully, keep user logged in
