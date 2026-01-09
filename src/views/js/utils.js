/**
 * Shared utility functions for the admin panel
 */

// API Configuration
const API_BASE_URL = window.location.origin;

/**
 * API client for making HTTP requests with request deduplication
 */
class ApiClient {
    constructor(baseURL = API_BASE_URL) {
        this.baseURL = baseURL;
        this.token = this.getCookie('admin_token') || localStorage.getItem('admin_token');
        this.refreshToken = this.getCookie('admin_refresh_token') || localStorage.getItem('admin_refresh_token');
        this.isRefreshing = false;
        this.refreshQueue = [];
        // Request deduplication map
        this.pendingRequests = new Map();
    }

    /**
     * Get cookie value by name
     */
    getCookie(name) {
        if (typeof document === 'undefined') return null;
        const cookies = document.cookie.split(';');
        for (const cookie of cookies) {
            const [cookieName, cookieValue] = cookie.trim().split('=');
            if (cookieName === name) {
                return decodeURIComponent(cookieValue || '');
            }
        }
        return null;
    }

    /**
     * Set cookie with HttpOnly-like behavior (client-side)
     */
    setCookie(name, value, days = 7) {
        if (typeof document === 'undefined') return;
        const expires = new Date();
        expires.setTime(expires.getTime() + days * 24 * 60 * 60 * 1000);
        document.cookie = `${name}=${encodeURIComponent(value)};expires=${expires.toUTCString()};path=/;SameSite=Strict${process.env.NODE_ENV === 'production' ? ';Secure' : ''}`;
    }

    /**
     * Delete cookie by name
     */
    deleteCookie(name) {
        if (typeof document === 'undefined') return;
        document.cookie = `${name}=;expires=Thu, 01 Jan 1970 00:00:00 GMT;path=/`;
    }

    /**
     * Generate a cache key for request deduplication
     */
    getRequestKey(endpoint, options = {}) {
        return `${options.method || 'GET'}:${endpoint}`;
    }

    async request(endpoint, options = {}) {
        const url = `${this.baseURL}${endpoint}`;
        const requestKey = this.getRequestKey(endpoint, options);
        
        // Check for duplicate GET requests
        if (options.method === 'GET' || !options.method) {
            if (this.pendingRequests.has(requestKey)) {
                return this.pendingRequests.get(requestKey);
            }
        }

        const config = {
            headers: {
                'Content-Type': 'application/json',
                ...options.headers
            },
            ...options
        };

        // Add authorization header if token exists
        if (this.token) {
            config.headers['Authorization'] = `Bearer ${this.token}`;
        }

        // Add CSRF token if cookie exists
        const csrfToken = localStorage.getItem('csrf_token') || this.getCsrfTokenFromCookie();
        if (csrfToken) {
            config.headers['X-CSRF-Token'] = csrfToken;
        }

        try {
            // Track the request for deduplication
            const requestPromise = this.executeRequest(url, config, endpoint);
            if (options.method === 'GET' || !options.method) {
                this.pendingRequests.set(requestKey, requestPromise);
                requestPromise.finally(() => {
                    this.pendingRequests.delete(requestKey);
                });
            }
            
            return await requestPromise;
        } catch (error) {
            console.error('API request failed:', error);
            throw error;
        }
    }

    async executeRequest(url, config, originalEndpoint) {
        try {
            const response = await fetch(url, config);

            // Handle unauthorized access - try to refresh token
            if (response.status === 401 && this.refreshToken && originalEndpoint !== '/auth/refresh') {
                try {
                    await this.refreshAccessToken();
                    // Retry the original request with new token
                    config.headers['Authorization'] = `Bearer ${this.token}`;
                    const retryResponse = await fetch(url, config);
                    if (retryResponse.status === 401) {
                        this.handleUnauthorized();
                        throw new Error('Unauthorized access');
                    }
                    return await retryResponse.json();
                } catch (refreshError) {
                    this.handleUnauthorized();
                    throw new Error('Session expired, please login again');
                }
            }

            // Handle unauthorized access
            if (response.status === 401) {
                this.handleUnauthorized();
                throw new Error('Unauthorized access');
            }

            // Handle forbidden access
            if (response.status === 403) {
                this.handleForbidden();
                throw new Error('Forbidden access');
            }

            // Handle other error responses
            if (!response.ok) {
                const errorData = await response.json().catch(() => ({}));
                throw new Error(errorData.message || `HTTP ${response.status}: ${response.statusText}`);
            }

            return await response.json();
        } catch (error) {
            throw error;
        }
    }

    // Refresh access token
    async refreshAccessToken() {
        if (this.isRefreshing) {
            // Wait for the current refresh to complete
            return new Promise((resolve, reject) => {
                this.refreshQueue.push({ resolve, reject });
            });
        }

        this.isRefreshing = true;

        try {
            const url = `${this.baseURL}/auth/refresh`;
            const response = await fetch(url, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({ refresh_token: this.refreshToken })
            });

            if (!response.ok) {
                throw new Error('Token refresh failed');
            }

            const data = await response.json();

            if (data.success) {
                // Update tokens
                this.setToken(data.data.access_token);
                this.setRefreshToken(data.data.refresh_token);

                // Resolve all queued requests
                this.refreshQueue.forEach(({ resolve }) => resolve());
                this.refreshQueue = [];

                return data.data;
            } else {
                throw new Error(data.message || 'Token refresh failed');
            }
        } catch (error) {
            // Reject all queued requests
            this.refreshQueue.forEach(({ reject }) => reject(error));
            this.refreshQueue = [];
            throw error;
        } finally {
            this.isRefreshing = false;
        }
    }

    // Get CSRF token from cookie
    getCsrfTokenFromCookie() {
        const cookies = document.cookie.split(';');
        for (const cookie of cookies) {
            const [name, value] = cookie.trim().split('=');
            if (name === 'csrf_token') {
                return value;
            }
        }
        return null;
    }

    async get(endpoint, options = {}) {
        return this.request(endpoint, { ...options, method: 'GET' });
    }

    async post(endpoint, data, options = {}) {
        return this.request(endpoint, {
            ...options,
            method: 'POST',
            body: JSON.stringify(data)
        });
    }

    async put(endpoint, data, options = {}) {
        return this.request(endpoint, {
            ...options,
            method: 'PUT',
            body: JSON.stringify(data)
        });
    }

    async patch(endpoint, data, options = {}) {
        return this.request(endpoint, {
            ...options,
            method: 'PATCH',
            body: JSON.stringify(data)
        });
    }

    async delete(endpoint, options = {}) {
        return this.request(endpoint, { ...options, method: 'DELETE' });
    }

    setToken(token) {
        this.token = token;
        if (token) {
            // Store in both cookie and localStorage for backward compatibility
            this.setCookie('admin_token', token, 1); // 1 day
            localStorage.setItem('admin_token', token);
        } else {
            this.deleteCookie('admin_token');
            localStorage.removeItem('admin_token');
        }
    }

    setRefreshToken(token) {
        this.refreshToken = token;
        if (token) {
            // Store in both cookie and localStorage for backward compatibility
            this.setCookie('admin_refresh_token', token, 7); // 7 days
            localStorage.setItem('admin_refresh_token', token);
        } else {
            this.deleteCookie('admin_refresh_token');
            localStorage.removeItem('admin_refresh_token');
        }
    }

    handleUnauthorized() {
        this.setToken(null);
        this.setRefreshToken(null);
        
        // Show notification if not on login page
        if (!window.location.pathname.includes('login.html')) {
            // Try to show toast, fallback to alert
            if (typeof UIUtils !== 'undefined' && UIUtils.showToast) {
                UIUtils.showToast('Your session has expired. Please login again.', 'error');
            }
            // Small delay before redirect
            setTimeout(() => {
                window.location.href = 'login.html';
            }, 1500);
        } else {
            window.location.href = 'login.html';
        }
    }

    handleForbidden() {
        // Show notification for forbidden access
        if (typeof UIUtils !== 'undefined' && UIUtils.showToast) {
            UIUtils.showToast('You do not have permission to perform this action. Super admin privileges required.', 'error');
        } else {
            console.error('Access forbidden: Super admin privileges required');
        }
    }
}

// Global API client instance
const api = new ApiClient();

/**
 * UI Utilities
 */
class UIUtils {
    /**
     * Show a toast notification
     */
    static showToast(message, type = 'info', duration = 5000) {
        const toastContainer = document.getElementById('toastContainer');
        if (!toastContainer) return;

        const toast = document.createElement('div');
        toast.className = `toast toast-${type}`;

        const iconMap = {
            success: '<svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7"/></svg>',
            error: '<svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"/></svg>',
            warning: '<svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 9v2m0 4h.01 m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-2.5L13.732 4c-.77-.833-1.964-.833-2.732 0L3.732 16.5c-.77.833.192 2.5 1.732 2.5z"/></svg>',
            info: '<svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"/></svg>'
        };

        toast.innerHTML = `
            ${iconMap[type] || iconMap.info}
            <span>${message}</span>
        `;

        toastContainer.appendChild(toast);

        // Auto remove after duration
        setTimeout(() => {
            toast.style.animation = 'slideOut 0.3s ease forwards';
            setTimeout(() => toast.remove(), 300);
        }, duration);
    }

    /**
     * Show loading spinner on element
     */
    static showLoading(element, show = true) {
        const spinner = element.querySelector('.spinner');
        if (spinner) {
            spinner.classList.toggle('hidden', !show);
        }

        // Disable/enable button
        if (element.tagName === 'BUTTON') {
            element.disabled = show;
        }
    }

    /**
     * Show/hide element
     */
    static toggleVisibility(element, show = true) {
        element.classList.toggle('hidden', !show);
    }

    /**
     * Set form error
     */
    static setFormError(inputElement, errorMessage) {
        const errorElement = inputElement.parentElement.querySelector('.form-error');
        if (errorElement) {
            errorElement.textContent = errorMessage;
            inputElement.classList.toggle('error', !!errorMessage);
        }
    }

    /**
     * Clear all form errors
     */
    static clearFormErrors(formElement) {
        formElement.querySelectorAll('.form-error').forEach(el => el.textContent = '');
        formElement.querySelectorAll('.form-input').forEach(el => el.classList.remove('error'));
    }

    /**
     * Format date for display
     */
    static formatDate(dateString) {
        if (!dateString) return 'N/A';
        const date = new Date(dateString);
        return date.toLocaleDateString('en-US', {
            year: 'numeric',
            month: 'short',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit'
        });
    }

    /**
     * Format relative time
     */
    static formatRelativeTime(dateString) {
        if (!dateString) return 'N/A';
        const date = new Date(dateString);
        const now = new Date();
        const diffInSeconds = Math.floor((now - date) / 1000);

        if (diffInSeconds < 60) return 'Just now';
        if (diffInSeconds < 3600) return `${Math.floor(diffInSeconds / 60)}m ago`;
        if (diffInSeconds < 86400) return `${Math.floor(diffInSeconds / 3600)}h ago`;
        if (diffInSeconds < 604800) return `${Math.floor(diffInSeconds / 86400)}d ago`;

        return this.formatDate(dateString);
    }

    /**
     * Confirm dialog
     */
    static async confirm(message, title = 'Confirm Action') {
        return new Promise((resolve) => {
            const result = confirm(`${title}\n\n${message}`);
            resolve(result);
        });
    }

    /**
     * Debounce function
     */
    static debounce(func, wait) {
        let timeout;
        return function executedFunction(...args) {
            const later = () => {
                clearTimeout(timeout);
                func(...args);
            };
            clearTimeout(timeout);
            timeout = setTimeout(later, wait);
        };
    }

    /**
     * Get user initials from name
     */
    static getInitials(name) {
        if (!name) return 'U';
        return name
            .split(' ')
            .map(word => word.charAt(0))
            .join('')
            .toUpperCase()
            .slice(0, 2);
    }

    /**
     * Escape HTML special characters to prevent XSS
     */
    static escapeHtml(text) {
        if (!text) return '';
        const div = document.createElement('div');
        div.textContent = text;
        return div.innerHTML;
    }
}

/**
 * Form validation utilities
 */
class ValidationUtils {
    static emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    // Password must be at least 12 chars with uppercase, lowercase, number, special char
    static passwordRegex = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])[A-Za-z\d@$!%*?&]{12,}$/;

    static validateEmail(email) {
        if (!email) return 'Email is required';
        if (!this.emailRegex.test(email)) return 'Please enter a valid email address';
        return null;
    }

    static validatePassword(password) {
        if (!password) return 'Password is required';
        if (password.length < 12) return 'Password must be at least 12 characters long';
        if (!this.passwordRegex.test(password)) {
            return 'Password must contain at least one uppercase letter, one lowercase letter, one number, and one special character';
        }
        return null;
    }

    static validateRequired(value, fieldName) {
        if (!value || value.trim() === '') return `${fieldName} is required`;
        return null;
    }

    static validateMinLength(value, minLength, fieldName) {
        if (value && value.length < minLength) return `${fieldName} must be at least ${minLength} characters long`;
        return null;
    }

    static validateMaxLength(value, maxLength, fieldName) {
        if (value && value.length > maxLength) return `${fieldName} must not exceed ${maxLength} characters`;
        return null;
    }
}

/**
 * Modal utilities
 */
class ModalUtils {
    static showModal(modalId) {
        const modal = document.getElementById(modalId);
        if (modal) {
            modal.classList.add('active');
            document.body.style.overflow = 'hidden';
        }
    }

    static hideModal(modalId) {
        const modal = document.getElementById(modalId);
        if (modal) {
            modal.classList.remove('active');
            document.body.style.overflow = '';
        }
    }

    static hideAllModals() {
        document.querySelectorAll('.modal-overlay').forEach(modal => {
            modal.classList.remove('active');
        });
        document.body.style.overflow = '';
    }
}

// Global utilities
window.ApiClient = ApiClient;
window.api = api;
window.UIUtils = UIUtils;
window.ValidationUtils = ValidationUtils;
window.ModalUtils = ModalUtils;
