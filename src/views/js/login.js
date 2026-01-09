/**
 * Login page functionality
 */

document.addEventListener('DOMContentLoaded', function() {
    initializeLoginPage();
});

function initializeLoginPage() {
    // Get form elements
    const loginForm = document.getElementById('loginForm');
    const emailInput = document.getElementById('email');
    const passwordInput = document.getElementById('password');
    const passwordToggle = document.getElementById('passwordToggle');
    const rememberMeCheckbox = document.getElementById('rememberMe');
    const loginBtn = document.getElementById('loginBtn');
    const loginSpinner = document.getElementById('loginSpinner');

    // Password visibility toggle
    passwordToggle.addEventListener('click', function() {
        const type = passwordInput.type === 'password' ? 'text' : 'password';
        passwordInput.type = type;

        // Update icon
        const icon = passwordToggle.querySelector('svg');
        if (type === 'password') {
            icon.innerHTML = '<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" /><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />';
        } else {
            icon.innerHTML = '<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.878 9.878L3 3m6.878 6.878L21 21" />';
        }
    });

    // Form submission
    loginForm.addEventListener('submit', async function(e) {
        e.preventDefault();

        // Clear previous errors
        UIUtils.clearFormErrors(loginForm);

        // Get form data
        const email = emailInput.value.trim();
        const password = passwordInput.value;
        const rememberMe = rememberMeCheckbox.checked;

        // Validate inputs
        let hasErrors = false;

        const emailError = ValidationUtils.validateEmail(email);
        if (emailError) {
            UIUtils.setFormError(emailInput, emailError);
            hasErrors = true;
        }

        const passwordError = ValidationUtils.validateRequired(password, 'Password');
        if (passwordError) {
            UIUtils.setFormError(passwordInput, passwordError);
            hasErrors = true;
        }

        if (hasErrors) return;

        // Show loading state
        UIUtils.showLoading(loginBtn, true);
        loginBtn.textContent = 'Signing In...';

        try {
            // Get device info for security (server will detect IP)
            const device = navigator.userAgent;
            
            // Attempt login
            const response = await api.post('/auth/login', {
                email,
                password,
                device
            });

            if (response.success) {
                // Store tokens
                api.setToken(response.data.tokens.access_token);
                api.setRefreshToken(response.data.tokens.refresh_token);

                // Store user info including role if available
                if (response.data.user) {
                    localStorage.setItem('admin_user', JSON.stringify(response.data.user));
                }

                // Show success message
                UIUtils.showToast('Login successful! Redirecting...', 'success');

                // Redirect to admin panel after a short delay
                setTimeout(() => {
                    window.location.href = 'users.html';
                }, 1000);
            } else {
                throw new Error(response.message || 'Login failed');
            }
        } catch (error) {
            console.error('Login error:', error);

            // Show error message
            UIUtils.showToast(error.message || 'Login failed. Please try again.', 'error');

            // Set specific field errors if available
            if (error.message.includes('email')) {
                UIUtils.setFormError(emailInput, 'Invalid email or password');
            } else if (error.message.includes('password')) {
                UIUtils.setFormError(passwordInput, 'Invalid email or password');
            }
        } finally {
            // Hide loading state
            UIUtils.showLoading(loginBtn, false);
            loginBtn.innerHTML = '<span class="spinner hidden" id="loginSpinner"></span>Sign In';
        }
    });

    // Auto-focus email field
    emailInput.focus();

    // Check if user is already logged in
    checkExistingSession();

    // Handle enter key navigation
    emailInput.addEventListener('keydown', function(e) {
        if (e.key === 'Enter') {
            e.preventDefault();
            passwordInput.focus();
        }
    });

    passwordInput.addEventListener('keydown', function(e) {
        if (e.key === 'Enter') {
            e.preventDefault();
            loginForm.dispatchEvent(new Event('submit'));
        }
    });
}

/**
 * Check if user has an existing session
 */
async function checkExistingSession() {
    const token = localStorage.getItem('admin_token');
    if (!token) return;

    try {
        // Verify token with server
        const response = await api.get('/auth/verify');

        if (response.success) {
            // Token is valid, redirect to admin panel
            UIUtils.showToast('Already logged in. Redirecting...', 'info');
            setTimeout(() => {
                window.location.href = 'users.html';
            }, 1000);
        } else {
            // Token is invalid, clear it
            api.setToken(null);
            api.setRefreshToken(null);
            localStorage.removeItem('admin_user');
            localStorage.removeItem('admin_refresh_token');
        }
    } catch (error) {
        // Token verification failed, clear it
        api.setToken(null);
        api.setRefreshToken(null);
        localStorage.removeItem('admin_user');
        localStorage.removeItem('admin_refresh_token');
    }
}

/**
 * Handle browser back/forward navigation
 */
window.addEventListener('pageshow', function(event) {
    if (event.persisted) {
        // Page was restored from cache, re-check session
        checkExistingSession();
    }
});