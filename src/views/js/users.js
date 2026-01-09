/**
 * Users management page functionality
 */

let currentPage = 1;
let totalPages = 1;
let currentFilters = {
    search: '',
    role: '',
    status: ''
};

document.addEventListener('DOMContentLoaded', function() {
    initializeUsersPage();
});

async function initializeUsersPage() {
    try {
        // Check authentication
        await checkAuthentication();

        // Initialize UI elements (sidebar is initialized by shared module)
        initializeUI();

        // Load initial data
        loadUsers();
    } catch (error) {
        console.error('Error initializing users page:', error);
        UIUtils.showToast('Failed to initialize users page', 'error');
    }
    // User info is loaded by shared sidebar.js module
}

/**
 * Check if user is authenticated and has admin privileges
 */
async function checkAuthentication() {
    const token = localStorage.getItem('admin_token');
    if (!token) {
        window.location.href = 'login.html';
        return;
    }

    // Verify token is still valid first
    try {
        const response = await api.get('/auth/verify');
        if (!response.success) {
            throw new Error('Invalid token');
        }
    } catch (error) {
        api.setToken(null);
        api.setRefreshToken(null);
        localStorage.removeItem('admin_user');
        localStorage.removeItem('admin_token');
        localStorage.removeItem('admin_refresh_token');
        window.location.href = 'login.html';
        return;
    }

    // Get user data and check role
    const userData = JSON.parse(localStorage.getItem('admin_user') || '{}');
    const userRole = userData.role || '';
    
    // Check if user has admin or super-admin role
    if (!['super-admin', 'admin'].includes(userRole)) {
        // User doesn't have required role, logout and redirect
        api.setToken(null);
        api.setRefreshToken(null);
        localStorage.removeItem('admin_user');
        localStorage.removeItem('admin_token');
        localStorage.removeItem('admin_refresh_token');
        window.location.href = 'login.html';
        return;
    }
}

/**
 * Initialize UI event listeners
 */
function initializeUI() {
    // Add user button
    const addUserBtn = document.getElementById('addUserBtn');
    if (addUserBtn) {
        addUserBtn.addEventListener('click', () => {
            openUserModal();
        });
    }

    // Search and filters
    document.getElementById('searchInput').addEventListener('input', UIUtils.debounce(handleSearch, 300));
    document.getElementById('roleFilter').addEventListener('change', handleFilterChange);
    document.getElementById('statusFilter').addEventListener('change', handleFilterChange);
    document.getElementById('clearFiltersBtn').addEventListener('click', clearFilters);

    // Refresh button
    document.getElementById('refreshBtn').addEventListener('click', () => loadUsers());

    // Pagination
    document.getElementById('prevPageBtn').addEventListener('click', () => changePage(currentPage - 1));
    document.getElementById('nextPageBtn').addEventListener('click', () => changePage(currentPage + 1));
    document.getElementById('retryBtn').addEventListener('click', () => loadUsers());

    // Modal
    document.getElementById('userModalClose').addEventListener('click', closeUserModal);
    document.getElementById('cancelBtn').addEventListener('click', closeUserModal);

    // User form
    document.getElementById('userForm').addEventListener('submit', handleUserSubmit);

    // Close modal on overlay click
    document.getElementById('userModal').addEventListener('click', function(e) {
        if (e.target === this) {
            closeUserModal();
        }
    });

    // Also ensure the modal container doesn't close when clicking inside the modal
    document.querySelector('.modal').addEventListener('click', function(e) {
        e.stopPropagation();
    });

    // Event delegation for action buttons in the table
    document.getElementById('usersTableBody').addEventListener('click', function(e) {
        const button = e.target.closest('.action-btn');
        if (!button) return;
        
        const action = button.dataset.action;
        const userId = button.dataset.userId;
        const currentStatus = button.dataset.currentStatus;
        
        switch (action) {
            case 'edit':
                editUser(userId);
                break;
            case 'reset-password':
                resetPassword(userId);
                break;
            case 'toggle-status':
                toggleUserStatus(userId, currentStatus);
                break;
            case 'delete':
                deleteUser(userId);
                break;
        }
    });
}

/**
 * Load current user information - now handled by shared sidebar.js
 * This function is kept for backwards compatibility
 */
async function loadUserInfo() {
    // User info is now loaded by the shared sidebar module
}

/**
 * Load users with pagination and filters
 */
async function loadUsers(page = 1) {
    currentPage = page;

    showLoadingState();

    try {
        const params = new URLSearchParams({
            page: page.toString(),
            limit: '10',
            ...currentFilters
        });

        console.log('Fetching users with params:', `/admin/users?${params}`);
        const response = await api.get(`/admin/users?${params}`);
        console.log('Users API response:', response);

        if (response.success) {
            renderUsers(response.data.users || []);
            updatePagination(response.data.pagination || {});
            hideLoadingState();
        } else {
            throw new Error(response.message || 'Failed to load users');
        }
    } catch (error) {
        console.error('Error loading users:', error);
        showErrorState(error.message);
    }
}

/**
 * Render users table
 */
function renderUsers(users) {
    const tbody = document.getElementById('usersTableBody');

    if (users.length === 0) {
        showEmptyState();
        return;
    }

    tbody.innerHTML = users.map(user => `
        <tr>
            <td>
                <div class="flex items-center gap-md">
                    <div class="user-avatar" style="width: 36px; height: 36px; font-size: 0.875rem;">
                        ${UIUtils.getInitials(UIUtils.escapeHtml(user.username))}
                    </div>
                    <div>
                        <div style="font-weight: 500; color: var(--gray-900);">
                            ${UIUtils.escapeHtml(user.username)}
                        </div>
                        <div style="font-size: 0.75rem; color: var(--gray-500);">
                            ID: ${UIUtils.escapeHtml(user._id)}
                        </div>
                    </div>
                </div>
            </td>
            <td>${UIUtils.escapeHtml(user.email)}</td>
            <td>
                <span class="badge badge-primary">${UIUtils.escapeHtml(user.role)}</span>
            </td>
            <td>
                <span class="badge badge-${getStatusBadgeClass(user.status)}">${UIUtils.escapeHtml(user.status)}</span>
            </td>
            <td>${UIUtils.formatDate(user.createdAt)}</td>
            <td>${user.lastLogin ? UIUtils.formatDate(user.lastLogin) : 'Never'}</td>
            <td>
                <div class="flex gap-sm">
                    <button class="btn btn-ghost btn-sm action-btn" data-action="edit" data-user-id="${user._id}" title="Edit">
                        <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor" width="16" height="16">
                            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
                        </svg>
                    </button>
                    <button class="btn btn-ghost btn-sm action-btn" data-action="reset-password" data-user-id="${user._id}" title="Reset Password">
                        <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor" width="16" height="16">
                            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 7a2 2 0 012 2m4 0a6 6 0 01-7.743 5.743L11 17H9v2H7v2H4a1 1 0 01-1-1v-2.586a1 1 0 01.293-.707l5.964-5.964A6 6 0 1121 9z" />
                        </svg>
                    </button>
                    <button class="btn btn-ghost btn-sm action-btn" data-action="toggle-status" data-user-id="${user._id}" data-current-status="${user.status}" title="${user.status === 'active' ? 'Suspend' : 'Activate'}">
                        <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor" width="16" height="16">
                            ${user.status === 'active'
                                ? '<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M18.364 5.636l-3.536 3.536m0 5.656l3.536 3.536M9.172 9.172L5.636 5.636m3.536 9.192L5.636 18.364M21 12a9 9 0 11-18 0 9 9 0 0118 0zM12 9v3m0 3h.01" />'
                                : '<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />'
                            }
                        </svg>
                    </button>
                    <button class="btn btn-ghost btn-sm action-btn" data-action="delete" data-user-id="${user._id}" title="Delete" style="color: var(--error);">
                        <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor" width="16" height="16">
                            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                        </svg>
                    </button>
                </div>
            </td>
        </tr>
    `).join('');

    hideEmptyState();
}

/**
 * Get status badge class
 */
function getStatusBadgeClass(status) {
    switch (status) {
        case 'active': return 'success';
        case 'inactive': return 'warning';
        case 'suspended': return 'error';
        default: return 'info';
    }
}

/**
 * Update pagination controls
 */
function updatePagination(pagination) {
    const { page = 1, total: totalCount = 0, limit = 10 } = pagination;
    const totalPages = Math.ceil(totalCount / limit);
    currentPage = page;

    const start = (page - 1) * limit + 1;
    const end = Math.min(page * limit, totalCount);

    document.getElementById('paginationInfo').textContent =
        `Showing ${start} to ${end} of ${totalCount} users`;

    document.getElementById('prevPageBtn').disabled = page <= 1;
    document.getElementById('nextPageBtn').disabled = page >= totalPages;
}

/**
 * Handle search input
 */
function handleSearch(e) {
    currentFilters.search = e.target.value.trim();
    loadUsers(1);
}

/**
 * Handle filter changes
 */
function handleFilterChange() {
    currentFilters.role = document.getElementById('roleFilter').value;
    currentFilters.status = document.getElementById('statusFilter').value;
    loadUsers(1);
}

/**
 * Clear all filters
 */
function clearFilters() {
    document.getElementById('searchInput').value = '';
    document.getElementById('roleFilter').value = '';
    document.getElementById('statusFilter').value = '';

    currentFilters = { search: '', role: '', status: '' };
    loadUsers(1);
}

/**
 * Change page
 */
function changePage(page) {
    if (page >= 1 && page <= totalPages) {
        loadUsers(page);
    }
}

/**
 * Show loading state
 */
function showLoadingState() {
    document.getElementById('loadingState').classList.remove('hidden');
    document.getElementById('emptyState').classList.add('hidden');
    document.getElementById('errorState').classList.add('hidden');
    document.getElementById('usersTable').classList.add('hidden');
}

/**
 * Hide loading state
 */
function hideLoadingState() {
    document.getElementById('loadingState').classList.add('hidden');
    document.getElementById('usersTable').classList.remove('hidden');
}

/**
 * Show empty state
 */
function showEmptyState() {
    document.getElementById('emptyState').classList.remove('hidden');
    document.getElementById('usersTable').classList.add('hidden');
}

/**
 * Hide empty state
 */
function hideEmptyState() {
    document.getElementById('emptyState').classList.add('hidden');
    document.getElementById('usersTable').classList.remove('hidden');
}

/**
 * Show error state
 */
function showErrorState(message = 'Failed to load users') {
    document.getElementById('errorMessage').textContent = message;
    document.getElementById('errorState').classList.remove('hidden');
    document.getElementById('loadingState').classList.add('hidden');
    document.getElementById('emptyState').classList.add('hidden');
    document.getElementById('usersTable').classList.add('hidden');
}

/**
 * Open user modal for adding/editing
 */
function openUserModal(userId = null) {
    const modal = document.getElementById('userModal');
    const form = document.getElementById('userForm');
    const title = document.getElementById('userModalTitle');

    console.log('Opening modal for user:', userId);

    // Reset form
    form.reset();
    UIUtils.clearFormErrors(form);

    if (userId) {
        // Edit mode
        title.textContent = 'Edit User';
        document.getElementById('userId').value = userId;
        document.getElementById('passwordGroup').classList.add('hidden');
        document.getElementById('confirmPasswordGroup').classList.add('hidden');

        // Load user data
        loadUserForEdit(userId);
    } else {
        // Add mode
        title.textContent = 'Add User';
        document.getElementById('userId').value = '';
        document.getElementById('passwordGroup').classList.remove('hidden');
        document.getElementById('confirmPasswordGroup').classList.remove('hidden');
    }

    // Remove hidden class and add active class to show modal
    modal.classList.remove('hidden');
    // Ensure the display is set to flex to override the hidden class display: none
    modal.style.display = 'flex';
    modal.classList.add('active');
    console.log('Modal classes after update:', modal.className);
}

/**
 * Close user modal
 */
function closeUserModal() {
    const modal = document.getElementById('userModal');
    modal.classList.remove('active');
    // Add hidden class after animation completes for better UX
    setTimeout(() => {
        if (!modal.classList.contains('active')) {
            modal.classList.add('hidden');
            // Reset display style
            modal.style.display = '';
        }
    }, 300); // Match the CSS transition time
}

/**
 * Load user data for editing
 */
async function loadUserForEdit(userId) {
    try {
        const response = await api.get(`/admin/users/${userId}`);

        if (response.success) {
            const user = response.data;
            document.getElementById('username').value = user.username || '';
            document.getElementById('email').value = user.email || '';
            document.getElementById('role').value = user.role || '';
            document.getElementById('status').value = user.status || 'active';
        } else {
            throw new Error(response.message || 'Failed to load user');
        }
    } catch (error) {
        UIUtils.showToast('Failed to load user data', 'error');
        closeUserModal();
    }
}

/**
 * Handle user form submission
 */
async function handleUserSubmit(e) {
    e.preventDefault();

    const form = e.target;
    const formData = new FormData(form);
    const userId = formData.get('userId');
    const isEdit = !!userId;

    // Clear previous errors
    UIUtils.clearFormErrors(form);
    // Specifically clear username error as well
    const usernameError = document.getElementById('usernameError');
    if (usernameError) usernameError.textContent = '';

    // Validate form
    if (!validateUserForm(formData, isEdit)) {
        return;
    }

    // Show loading
    const saveBtn = document.getElementById('saveBtn');
    UIUtils.showLoading(saveBtn, true);
    saveBtn.textContent = isEdit ? 'Updating...' : 'Creating...';

    try {
        const userData = {
            username: formData.get('username').trim(),
            email: formData.get('email').trim(),
            role: formData.get('role'),
            status: formData.get('status')
        };

        if (!isEdit) {
            userData.password = formData.get('password');
        }

        let response;
        if (isEdit) {
            response = await api.put(`/admin/users/${userId}`, userData);
        } else {
            response = await api.post('/admin/users', userData);
        }

        if (response.success) {
            UIUtils.showToast(
                isEdit ? 'User updated successfully' : 'User created successfully',
                'success'
            );
            closeUserModal();
            loadUsers(currentPage);
        } else {
            throw new Error(response.message || 'Failed to save user');
        }
    } catch (error) {
        // Handle validation errors
        if (error.message.includes('email')) {
            UIUtils.setFormError(document.getElementById('email'), 'Email already exists or is invalid');
        } else {
            UIUtils.showToast(error.message || 'Failed to save user', 'error');
        }
    } finally {
        UIUtils.showLoading(saveBtn, false);
        saveBtn.textContent = 'Save User';
    }
}

/**
 * Validate user form
 */
function validateUserForm(formData, isEdit) {
    let isValid = true;

    // Username
    const username = formData.get('username').trim();
    if (!username) {
        UIUtils.setFormError(document.getElementById('username'), 'Username is required');
        isValid = false;
    } else if (username.length < 3) {
        UIUtils.setFormError(document.getElementById('username'), 'Username must be at least 3 characters');
        isValid = false;
    } else if (username.length > 30) {
        UIUtils.setFormError(document.getElementById('username'), 'Username must not exceed 30 characters');
        isValid = false;
    }

    // Email
    const email = formData.get('email').trim();
    const emailError = ValidationUtils.validateEmail(email);
    if (emailError) {
        UIUtils.setFormError(document.getElementById('email'), emailError);
        isValid = false;
    }

    // Role
    const role = formData.get('role');
    if (!role) {
        UIUtils.setFormError(document.getElementById('role'), 'Role is required');
        isValid = false;
    }

    // Password (only for new users)
    if (!isEdit) {
        const password = formData.get('password');
        const confirmPassword = formData.get('confirmPassword');

        const passwordError = ValidationUtils.validatePassword(password);
        if (passwordError) {
            UIUtils.setFormError(document.getElementById('password'), passwordError);
            isValid = false;
        }

        if (password !== confirmPassword) {
            UIUtils.setFormError(document.getElementById('confirmPassword'), 'Passwords do not match');
            isValid = false;
        }
    }

    return isValid;
}

// Make functions globally available
window.editUser = editUser;
window.resetPassword = resetPassword;
window.toggleUserStatus = toggleUserStatus;
window.deleteUser = deleteUser;

/**
 * Edit user
 */
function editUser(userId) {
    openUserModal(userId);
}

/**
 * Reset user password
 */
async function resetPassword(userId) {
    const confirmed = await UIUtils.confirm(
        'This will generate a new temporary password for the user. They will need to change it on first login.',
        'Reset Password'
    );

    if (!confirmed) {
        return;
    }

    try {
        const response = await api.post(`/admin/users/${userId}/reset-password`);

        if (response.success) {
            UIUtils.showToast('Password reset successfully. New password sent to user email.', 'success');
        } else {
            throw new Error(response.message || 'Failed to reset password');
        }
    } catch (error) {
        UIUtils.showToast(error.message || 'Failed to reset password', 'error');
    }
}

/**
 * Toggle user status
 */
async function toggleUserStatus(userId, currentStatus) {
    const newStatus = currentStatus === 'active' ? 'suspended' : 'active';
    const action = newStatus === 'active' ? 'activate' : 'suspend';

    const confirmed = await UIUtils.confirm(
        `Are you sure you want to ${action} this user?`,
        `${action.charAt(0).toUpperCase() + action.slice(1)} User`
    );

    if (!confirmed) {
        return;
    }

    try {
        const response = await api.patch(`/admin/users/${userId}/status`, { status: newStatus });

        if (response.success) {
            UIUtils.showToast(`User ${action}d successfully`, 'success');
            loadUsers(currentPage);
        } else {
            throw new Error(response.message || `Failed to ${action} user`);
        }
    } catch (error) {
        UIUtils.showToast(error.message || `Failed to ${action} user`, 'error');
    }
}

/**
 * Delete user
 */
async function deleteUser(userId) {
    const confirmed = await UIUtils.confirm(
        'This action cannot be undone. All user data will be permanently deleted.',
        'Delete User'
    );

    if (!confirmed) {
        return;
    }

    try {
        const response = await api.delete(`/admin/users/${userId}`);

        if (response.success) {
            UIUtils.showToast('User deleted successfully', 'success');
            loadUsers(currentPage);
        } else {
            throw new Error(response.message || 'Failed to delete user');
        }
    } catch (error) {
        UIUtils.showToast(error.message || 'Failed to delete user', 'error');
    }
}

/**
 * Handle logout
 */
async function handleLogout() {
    const confirmed = await UIUtils.confirm('Are you sure you want to logout?', 'Logout');

    if (!confirmed) return;

    try {
        await api.post('/auth/logout');
    } catch (error) {
        // Continue with logout even if API call fails
    } finally {
        // Clear local storage
        api.setToken(null);
        api.setRefreshToken(null);
        localStorage.removeItem('admin_user');
        localStorage.removeItem('admin_refresh_token');

        // Redirect to login
        window.location.href = 'login.html';
    }
}

// Make functions globally available
window.editUser = editUser;
window.resetPassword = resetPassword;
window.toggleUserStatus = toggleUserStatus;
window.deleteUser = deleteUser;
