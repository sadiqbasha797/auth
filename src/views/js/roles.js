/**
 * Roles management page functionality
 * Security-first implementation with scalability considerations
 */

let currentPage = 1;
let totalPages = 1;
let currentFilters = {
    search: '',
    accessLevel: ''
};

// Available pages for permissions (loaded from server or default)
let availablePages = [];
let availableElements = [];

document.addEventListener('DOMContentLoaded', function() {
    initializeRolesPage();
});

function initializeRolesPage() {
    // Check authentication and authorization
    checkAuthentication();

    // Initialize UI elements
    initializeUI();

    // Load initial data
    loadRoles();

    // Load user info
    loadUserInfo();

    // Load available pages for permissions
    loadAvailablePages();
}

/**
 * Check if user is authenticated and has super-admin privileges
 */
function checkAuthentication() {
    const token = localStorage.getItem('admin_token');
    if (!token) {
        window.location.href = 'login.html';
        return;
    }

    // Get user data and check role
    const userData = JSON.parse(localStorage.getItem('admin_user') || '{}');
    const userRole = userData.role || '';

    // Only super-admin can manage roles
    if (userRole !== 'super-admin') {
        UIUtils.showToast('You do not have permission to manage roles', 'error');
        // Redirect to users page or dashboard
        window.location.href = 'users.html';
        return;
    }

    // Verify token is still valid
    api.get('/auth/verify')
        .then(response => {
            if (!response.success) {
                throw new Error('Invalid token');
            }
        })
        .catch(() => {
            api.setToken(null);
            api.setRefreshToken(null);
            localStorage.removeItem('admin_user');
            localStorage.removeItem('admin_refresh_token');
            window.location.href = 'login.html';
        });
}

/**
 * Initialize UI event listeners
 */
function initializeUI() {
    // Sidebar toggle
    document.getElementById('sidebarToggle').addEventListener('click', function() {
        document.getElementById('sidebar').classList.toggle('open');
    });

    // Navigation
    document.querySelectorAll('.nav-item[data-page]').forEach(item => {
        item.addEventListener('click', function(e) {
            e.preventDefault();
            const page = this.dataset.page;
            if (page === 'users') {
                window.location.href = 'users.html';
            } else if (page === 'roles') {
                // Already on roles page
            } else if (page === 'permissions') {
                UIUtils.showToast('Permissions page coming soon', 'info');
            }
        });
    });

    // Logout
    document.getElementById('logoutBtn').addEventListener('click', handleLogout);

    // Add role button
    document.getElementById('addRoleBtn').addEventListener('click', () => openRoleModal());

    // Event delegation for role actions (View, Edit, Delete)
    document.getElementById('rolesGrid').addEventListener('click', function(e) {
        console.log('Click detected on rolesGrid:', e.target);
        const button = e.target.closest('button[data-action]');
        if (!button) {
            console.log('No button with data-action found');
            return;
        }
        
        const roleId = button.dataset.roleId;
        const action = button.dataset.action;
        console.log('Action:', action, 'Role ID:', roleId);
        
        if (action === 'view') {
            viewRole(roleId);
        } else if (action === 'edit') {
            editRole(roleId);
        } else if (action === 'delete') {
            deleteRole(roleId);
        }
    });

    // Search and filters
    document.getElementById('searchInput').addEventListener('input', UIUtils.debounce(handleSearch, 300));
    document.getElementById('accessLevelFilter').addEventListener('change', handleFilterChange);
    document.getElementById('clearFiltersBtn').addEventListener('click', clearFilters);

    // Refresh button
    document.getElementById('refreshBtn').addEventListener('click', () => loadRoles());

    // Pagination
    document.getElementById('prevPageBtn').addEventListener('click', () => changePage(currentPage - 1));
    document.getElementById('nextPageBtn').addEventListener('click', () => changePage(currentPage + 1));
    document.getElementById('retryBtn').addEventListener('click', () => loadRoles());

    // Modal close buttons
    document.getElementById('roleModalClose').addEventListener('click', closeRoleModal);
    document.getElementById('cancelBtn').addEventListener('click', closeRoleModal);
    document.getElementById('viewRoleModalClose').addEventListener('click', closeViewRoleModal);
    document.getElementById('viewCloseBtn').addEventListener('click', closeViewRoleModal);

    // Role form
    document.getElementById('roleForm').addEventListener('submit', handleRoleSubmit);

    // Close modals on overlay click
    document.getElementById('roleModal').addEventListener('click', function(e) {
        if (e.target === this) {
            closeRoleModal();
        }
    });
    document.getElementById('viewRoleModal').addEventListener('click', function(e) {
        if (e.target === this) {
            closeViewRoleModal();
        }
    });
}

/**
 * Load current user information
 */
async function loadUserInfo() {
    try {
        const userData = JSON.parse(localStorage.getItem('admin_user') || '{}');

        if (userData.firstName && userData.lastName) {
            document.getElementById('userName').textContent = `${userData.firstName} ${userData.lastName}`;
            document.getElementById('userAvatar').textContent = UIUtils.getInitials(`${userData.firstName} ${userData.lastName}`);
        }

        if (userData.role) {
            document.getElementById('userRole').textContent = userData.role.charAt(0).toUpperCase() + userData.role.slice(1);
        }
    } catch (error) {
        console.error('Error loading user info:', error);
    }
}

/**
 * Load available pages for permissions configuration
 */
async function loadAvailablePages() {
    try {
        const response = await api.get('/registry/pages-with-elements');
        console.log('Pages with elements response:', response);
        
        if (response.success && response.data && response.data.length > 0) {
            availablePages = response.data;
        } else {
            // Use default pages if server doesn't return any
            console.log('Using default pages - server returned no data');
            availablePages = getDefaultPagesWithElements();
        }
        
        console.log('Final availablePages:', availablePages);
        renderPermissionsSection();
    } catch (error) {
        console.error('Error loading pages:', error);
        console.log('Using default pages due to error');
        availablePages = getDefaultPagesWithElements();
        renderPermissionsSection();
    }
}

/**
 * Get default pages with elements if server data unavailable
 */
function getDefaultPagesWithElements() {
    return [
        {
            _id: 'dashboard',
            name: 'Dashboard',
            key: 'dashboard',
            elements: [
                { _id: 'stats', id: 'stats', name: 'View Statistics' },
                { _id: 'charts', id: 'charts', name: 'View Charts' },
                { _id: 'activity', id: 'activity', name: 'View Activity' }
            ]
        },
        {
            _id: 'users',
            name: 'Users Management',
            key: 'users',
            elements: [
                { _id: 'list', id: 'list', name: 'User List' },
                { _id: 'create', id: 'create', name: 'Create User' },
                { _id: 'edit', id: 'edit', name: 'Edit User' },
                { _id: 'delete', id: 'delete', name: 'Delete User' },
                { _id: 'export', id: 'export', name: 'Export Users' }
            ]
        },
        {
            _id: 'roles',
            name: 'Roles Management',
            key: 'roles',
            elements: [
                { _id: 'list', id: 'list', name: 'Role List' },
                { _id: 'create', id: 'create', name: 'Create Role' },
                { _id: 'edit', id: 'edit', name: 'Edit Role' },
                { _id: 'delete', id: 'delete', name: 'Delete Role' }
            ]
        },
        {
            _id: 'settings',
            name: 'Settings',
            key: 'settings',
            elements: [
                { _id: 'general', id: 'general', name: 'General Settings' },
                { _id: 'security', id: 'security', name: 'Security Settings' }
            ]
        },
        {
            _id: 'reports',
            name: 'Reports',
            key: 'reports',
            elements: [
                { _id: 'view', id: 'view', name: 'View Reports' },
                { _id: 'export', id: 'export', name: 'Export Reports' },
                { _id: 'schedule', id: 'schedule', name: 'Schedule Reports' }
            ]
        }
    ];
}

/**
 * Render permissions configuration section
 */
function renderPermissionsSection() {
    const container = document.getElementById('permissionsContainer');
    
    if (!container) return;

    if (availablePages.length === 0) {
        container.innerHTML = '<p class="text-muted">No pages available for permission configuration.</p>';
        return;
    }

    container.innerHTML = `
        <div class="permissions-list">
            ${availablePages.map(page => `
                <div class="permission-item" data-page-id="${page._id}">
                    <div class="permission-header">
                        <label class="checkbox-container">
                            <input type="checkbox" class="permission-access" data-page-id="${page._id}">
                            <span class="permission-name">${page.name}</span>
                        </label>
                    </div>
                    <div class="permission-elements hidden" id="elements-${page._id}">
                        <label class="form-label text-small">Elements with access:</label>
                        <div class="elements-list">
                            ${(page.elements || []).map(element => `
                                <label class="checkbox-container checkbox-sm">
                                    <input type="checkbox" class="permission-element" data-page-id="${page._id}" data-element-id="${element._id}">
                                    <span>${element.name}</span>
                                </label>
                            `).join('')}
                            ${(!page.elements || page.elements.length === 0) ? '<p class="text-small text-muted">No elements configured for this page</p>' : ''}
                        </div>
                    </div>
                </div>
            `).join('')}
        </div>
    `;

    // Add event listeners for permission toggles
    container.querySelectorAll('.permission-access').forEach(checkbox => {
        checkbox.addEventListener('change', function() {
            const pageId = this.dataset.pageId;
            const elementsSection = document.getElementById(`elements-${pageId}`);
            if (elementsSection) {
                elementsSection.classList.toggle('hidden', !this.checked);
            }
        });
    });
}

/**
 * Get default elements for a page
 */
function getPageElements(pageId) {
    const elements = {
        'dashboard': [
            { _id: 'stats', id: 'stats', name: 'View Statistics' },
            { _id: 'charts', id: 'charts', name: 'View Charts' },
            { _id: 'activity', id: 'activity', name: 'View Activity' }
        ],
        'users': [
            { _id: 'list', id: 'list', name: 'User List' },
            { _id: 'create', id: 'create', name: 'Create User' },
            { _id: 'edit', id: 'edit', name: 'Edit User' },
            { _id: 'delete', id: 'delete', name: 'Delete User' },
            { _id: 'export', id: 'export', name: 'Export Users' }
        ],
        'roles': [
            { _id: 'list', id: 'list', name: 'Role List' },
            { _id: 'create', id: 'create', name: 'Create Role' },
            { _id: 'edit', id: 'edit', name: 'Edit Role' },
            { _id: 'delete', id: 'delete', name: 'Delete Role' }
        ],
        'settings': [
            { _id: 'general', id: 'general', name: 'General Settings' },
            { _id: 'security', id: 'security', name: 'Security Settings' },
            { _id: 'integrations', id: 'integrations', name: 'Integrations' }
        ],
        'reports': [
            { _id: 'view', id: 'view', name: 'View Reports' },
            { _id: 'export', id: 'export', name: 'Export Reports' },
            { _id: 'schedule', id: 'schedule', name: 'Schedule Reports' }
        ]
    };
    return elements[pageId] || [{ _id: 'default', id: 'default', name: 'Default Access' }];
}

/**
 * Load roles with pagination and filters
 */
async function loadRoles(page = 1) {
    currentPage = page;

    showLoadingState();

    try {
        const params = new URLSearchParams({
            page: page.toString(),
            limit: '12',
            ...currentFilters
        });

        const response = await api.get(`/roles?${params}`);

        if (response.success) {
            renderRoles(response.data || []);
            updatePagination(response.pagination || {});
            hideLoadingState();
        } else {
            throw new Error(response.message || 'Failed to load roles');
        }
    } catch (error) {
        console.error('Error loading roles:', error);
        showErrorState(error.message);
    }
}

/**
 * Render roles grid
 */
function renderRoles(roles) {
    const grid = document.getElementById('rolesGrid');

    if (roles.length === 0) {
        showEmptyState();
        return;
    }

    grid.innerHTML = roles.map(role => `
        <div class="role-card" data-role-id="${role._id}">
            <div class="role-card-header">
                <div class="role-icon">
                    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
                    </svg>
                </div>
                <div class="role-info">
                    <h4 class="role-name">${escapeHtml(role.name)}</h4>
                    <span class="badge badge-${getAccessLevelBadgeClass(role.name)}">${getAccessLevel(role.name)}</span>
                </div>
            </div>
            <div class="role-card-body">
                <p class="role-description">${escapeHtml(role.description)}</p>
                <div class="role-meta">
                    <span class="meta-item">
                        <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor" width="14" height="14">
                            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                        </svg>
                        ${UIUtils.formatRelativeTime(role.createdAt)}
                    </span>
                    <span class="meta-item">
                        <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor" width="14" height="14">
                            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                        </svg>
                        Updated ${UIUtils.formatRelativeTime(role.updatedAt)}
                    </span>
                </div>
            </div>
            <div class="role-card-footer">
                <button class="btn btn-ghost btn-sm" data-action="view" data-role-id="${role._id}" title="View Details">
                    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor" width="16" height="16">
                        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                    </svg>
                    View
                </button>
                <button class="btn btn-ghost btn-sm" data-action="edit" data-role-id="${role._id}" title="Edit">
                    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor" width="16" height="16">
                        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
                    </svg>
                    Edit
                </button>
                ${role.name !== 'super-admin' ? `
                    <button class="btn btn-ghost btn-sm" data-action="delete" data-role-id="${role._id}" title="Delete" style="color: var(--error);">
                        <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor" width="16" height="16">
                            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                        </svg>
                        Delete
                    </button>
                ` : ''}
            </div>
        </div>
    `).join('');

    hideEmptyState();
}

/**
 * Get access level badge class
 */
function getAccessLevelBadgeClass(roleName) {
    const name = roleName.toLowerCase();
    if (name.includes('admin') || name.includes('super')) return 'error';
    if (name.includes('moderator') || name.includes('manager')) return 'warning';
    if (name.includes('editor') || name.includes('content')) return 'info';
    return 'success';
}

/**
 * Get access level from role name
 */
function getAccessLevel(roleName) {
    const name = roleName.toLowerCase();
    if (name.includes('super')) return 'Super Admin';
    if (name.includes('admin')) return 'Admin';
    if (name.includes('moderator')) return 'Moderator';
    if (name.includes('manager')) return 'Manager';
    if (name.includes('editor')) return 'Editor';
    if (name.includes('user')) return 'User';
    return 'Custom';
}

/**
 * Update pagination controls
 */
function updatePagination(pagination) {
    const { page = 1, total: totalCount = 0, limit = 12 } = pagination;
    const calculatedTotalPages = Math.ceil(totalCount / limit);
    totalPages = calculatedTotalPages;
    currentPage = page;

    const start = (page - 1) * limit + 1;
    const end = Math.min(page * limit, totalCount);

    document.getElementById('paginationInfo').textContent =
        `Showing ${start} to ${end} of ${totalCount} roles`;

    document.getElementById('prevPageBtn').disabled = page <= 1;
    document.getElementById('nextPageBtn').disabled = page >= totalPages;
}

/**
 * Handle search input
 */
function handleSearch(e) {
    currentFilters.search = e.target.value.trim();
    loadRoles(1);
}

/**
 * Handle filter changes
 */
function handleFilterChange() {
    currentFilters.accessLevel = document.getElementById('accessLevelFilter').value;
    loadRoles(1);
}

/**
 * Clear all filters
 */
function clearFilters() {
    document.getElementById('searchInput').value = '';
    document.getElementById('accessLevelFilter').value = '';

    currentFilters = { search: '', accessLevel: '' };
    loadRoles(1);
}

/**
 * Change page
 */
function changePage(page) {
    if (page >= 1 && page <= totalPages) {
        loadRoles(page);
    }
}

/**
 * Show loading state
 */
function showLoadingState() {
    document.getElementById('loadingState').classList.remove('hidden');
    document.getElementById('emptyState').classList.add('hidden');
    document.getElementById('errorState').classList.add('hidden');
    document.getElementById('rolesGrid').classList.add('hidden');
}

/**
 * Hide loading state
 */
function hideLoadingState() {
    document.getElementById('loadingState').classList.add('hidden');
    document.getElementById('rolesGrid').classList.remove('hidden');
}

/**
 * Show empty state
 */
function showEmptyState() {
    document.getElementById('emptyState').classList.remove('hidden');
    document.getElementById('rolesGrid').classList.add('hidden');
}

/**
 * Hide empty state
 */
function hideEmptyState() {
    document.getElementById('emptyState').classList.add('hidden');
    document.getElementById('rolesGrid').classList.remove('hidden');
}

/**
 * Show error state
 */
function showErrorState(message = 'Failed to load roles') {
    document.getElementById('errorMessage').textContent = message;
    document.getElementById('errorState').classList.remove('hidden');
    document.getElementById('loadingState').classList.add('hidden');
    document.getElementById('emptyState').classList.add('hidden');
    document.getElementById('rolesGrid').classList.add('hidden');
}

/**
 * Open role modal for adding/editing
 */
function openRoleModal(roleId = null) {
    const modal = document.getElementById('roleModal');
    const form = document.getElementById('roleForm');
    const title = document.getElementById('roleModalTitle');

    // Reset form
    form.reset();
    UIUtils.clearFormErrors(form);

    // Reset permissions - wait for permissions to be rendered first
    console.log('Available pages before reset:', availablePages.length, 'pages');
    
    if (availablePages.length === 0) {
        console.warn('availablePages is empty, loading default pages...');
        availablePages = getDefaultPagesWithElements();
        renderPermissionsSection();
    }
    
    // Small delay to ensure DOM is updated
    setTimeout(() => {
        resetPermissions();
        console.log('Permissions reset complete');
        console.log('Permission checkboxes found:', document.querySelectorAll('.permission-access').length);
    }, 100);

    if (roleId) {
        // Edit mode
        title.textContent = 'Edit Role';
        document.getElementById('roleId').value = roleId;

        // Load role data
        loadRoleForEdit(roleId);
    } else {
        // Add mode
        title.textContent = 'Add Role';
        document.getElementById('roleId').value = '';
    }

    modal.classList.remove('hidden');
    modal.classList.add('active');
}

/**
 * Close role modal
 */
function closeRoleModal() {
    const modal = document.getElementById('roleModal');
    modal.classList.remove('active');
    modal.classList.add('hidden');
}

/**
 * Close view role modal
 */
function closeViewRoleModal() {
    const modal = document.getElementById('viewRoleModal');
    modal.classList.remove('active');
    modal.classList.add('hidden');
}

/**
 * Reset permissions section
 */
function resetPermissions() {
    document.querySelectorAll('.permission-access').forEach(checkbox => {
        checkbox.checked = false;
    });
    document.querySelectorAll('.permission-element').forEach(checkbox => {
        checkbox.checked = false;
    });
    document.querySelectorAll('.permission-elements').forEach(section => {
        section.classList.add('hidden');
    });
}

/**
 * Load role data for editing
 */
async function loadRoleForEdit(roleId) {
    try {
        const response = await api.get(`/roles/${roleId}`);

        if (response.success) {
            const role = response.data;
            document.getElementById('roleName').value = role.name || '';
            document.getElementById('roleDescription').value = role.description || '';

            // Set permissions
            setRolePermissions(role.permissions);
        } else {
            throw new Error(response.message || 'Failed to load role');
        }
    } catch (error) {
        UIUtils.showToast('Failed to load role data', 'error');
        closeRoleModal();
    }
}

/**
 * Set permissions in the form
 */
function setRolePermissions(permissions) {
    if (!permissions || !permissions.pages) return;

    resetPermissions();

    permissions.pages.forEach(pagePermission => {
        const pageCheckbox = document.querySelector(`.permission-access[data-page-id="${pagePermission.page_id}"]`);
        if (pageCheckbox) {
            pageCheckbox.checked = pagePermission.access || false;
            
            // Show elements section if access is enabled
            const elementsSection = document.getElementById(`elements-${pagePermission.page_id}`);
            if (elementsSection) {
                elementsSection.classList.toggle('hidden', !pagePermission.access);
            }

            // Set element permissions
            if (pagePermission.elements) {
                pagePermission.elements.forEach(elementId => {
                    const elementCheckbox = document.querySelector(
                        `.permission-element[data-page-id="${pagePermission.page_id}"][data-element-id="${elementId}"]`
                    );
                    if (elementCheckbox) {
                        elementCheckbox.checked = true;
                    }
                });
            }
        }
    });
}

/**
 * Get permissions from form
 */
function getPermissionsFromForm() {
    const pages = [];
    
    console.log('=== getPermissionsFromForm() called ===');
    console.log('availablePages count:', availablePages.length);
    
    // First, let's log all permission checkboxes in the DOM
    const allCheckboxes = document.querySelectorAll('.permission-access');
    console.log('Permission checkboxes in DOM:', allCheckboxes.length);
    allCheckboxes.forEach((cb, idx) => {
        console.log(`  Checkbox ${idx}: data-page-id="${cb.dataset.pageId}", checked=${cb.checked}`);
    });
    
    if (availablePages.length === 0) {
        console.warn('No available pages to collect permissions from');
        return { pages };
    }

    availablePages.forEach(page => {
        const pageId = page._id;
        const accessCheckbox = document.querySelector(`.permission-access[data-page-id="${pageId}"]`);
        
        console.log(`Checking page: "${page.name}" (id: ${pageId})`);
        console.log(`  Checkbox found:`, !!accessCheckbox);
        if (accessCheckbox) {
            console.log(`  Checkbox checked:`, accessCheckbox.checked);
        }
        
        if (accessCheckbox && accessCheckbox.checked) {
            const elements = [];
            document.querySelectorAll(`.permission-element[data-page-id="${pageId}"]:checked`).forEach(el => {
                elements.push(el.dataset.elementId);
            });

            console.log(`  -> Adding page with elements:`, elements);

            pages.push({
                page_id: pageId,
                access: true,
                elements: elements
            });
        }
    });

    console.log('Final permissions result:', { pages });
    console.log('=== getPermissionsFromForm() complete ===\n');
    return { pages };
}

/**
 * View role details
 */
async function viewRole(roleId) {
    console.log('Viewing role:', roleId);
    try {
        const response = await api.get(`/roles/${roleId}`);
        console.log('View role response:', response);

        if (response.success) {
            const role = response.data;
            renderRoleDetails(role);
            
            const modal = document.getElementById('viewRoleModal');
            modal.classList.remove('hidden');
            modal.classList.add('active');
        } else {
            throw new Error(response.message || 'Failed to load role');
        }
    } catch (error) {
        console.error('Error viewing role:', error);
        UIUtils.showToast('Failed to load role details: ' + error.message, 'error');
    }
}

/**
 * Render role details in view modal
 */
function renderRoleDetails(role) {
    const container = document.getElementById('roleDetails');
    
    const permissionsHtml = role.permissions && role.permissions.pages 
        ? role.permissions.pages.map(p => `
            <div class="permission-detail">
                <span class="permission-detail-name">${getPageName(p.page_id)}</span>
                <span class="badge badge-${p.access ? 'success' : 'warning'}">
                    ${p.access ? 'Enabled' : 'Disabled'}
                </span>
                ${p.elements && p.elements.length > 0 ? `
                    <div class="permission-elements-list">
                        ${p.elements.map(e => `<span class="element-tag">${e}</span>`).join('')}
                    </div>
                ` : ''}
            </div>
        `).join('')
        : '<p class="text-muted">No permissions configured</p>';

    container.innerHTML = `
        <div class="role-detail-header">
            <div class="role-detail-icon">
                <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
                </svg>
            </div>
            <div>
                <h4>${escapeHtml(role.name)}</h4>
                <span class="badge badge-${getAccessLevelBadgeClass(role.name)}">${getAccessLevel(role.name)}</span>
            </div>
        </div>
        <div class="role-detail-body">
            <div class="detail-section">
                <label>Description</label>
                <p>${escapeHtml(role.description)}</p>
            </div>
            <div class="detail-section">
                <label>Created</label>
                <p>${UIUtils.formatDate(role.createdAt)}</p>
            </div>
            <div class="detail-section">
                <label>Last Updated</label>
                <p>${UIUtils.formatDate(role.updatedAt)}</p>
            </div>
            <div class="detail-section">
                <label>Permissions</label>
                <div class="permissions-list-detail">
                    ${permissionsHtml}
                </div>
            </div>
        </div>
    `;
}

/**
 * Get page name by ID
 */
function getPageName(pageId) {
    const page = availablePages.find(p => p._id === pageId);
    return page ? page.name : pageId;
}

/**
 * Handle role form submission
 */
async function handleRoleSubmit(e) {
    e.preventDefault();

    const form = e.target;
    const formData = new FormData(form);
    const roleId = formData.get('roleId');
    const isEdit = !!roleId;

    // Clear previous errors
    UIUtils.clearFormErrors(form);

    // Validate form
    if (!validateRoleForm(formData, isEdit)) {
        return;
    }

    // Show loading
    const saveBtn = document.getElementById('saveBtn');
    UIUtils.showLoading(saveBtn, true);
    saveBtn.textContent = isEdit ? 'Updating...' : 'Creating...';

    try {
        const permissions = getPermissionsFromForm();
        console.log('Submitting role with permissions:', permissions);
        
        const roleData = {
            name: formData.get('roleName').trim(),
            description: formData.get('roleDescription').trim(),
            permissions: permissions
        };
        
        console.log('Full role data:', roleData);

        let response;
        if (isEdit) {
            response = await api.put(`/roles/${roleId}`, roleData);
        } else {
            response = await api.post('/roles', roleData);
        }

        if (response.success) {
            UIUtils.showToast(
                isEdit ? 'Role updated successfully' : 'Role created successfully',
                'success'
            );
            closeRoleModal();
            loadRoles(currentPage);
        } else {
            throw new Error(response.message || 'Failed to save role');
        }
    } catch (error) {
        console.error('Error saving role:', error);

        // Handle validation errors
        if (error.message.includes('name')) {
            UIUtils.setFormError(document.getElementById('roleName'), 'Role name already exists or is invalid');
        } else {
            UIUtils.showToast(error.message || 'Failed to save role', 'error');
        }
    } finally {
        UIUtils.showLoading(saveBtn, false);
        saveBtn.textContent = 'Save Role';
    }
}

/**
 * Validate role form
 */
function validateRoleForm(formData, isEdit) {
    let isValid = true;

    // Role name
    const roleName = formData.get('roleName').trim();
    const nameError = ValidationUtils.validateRequired(roleName, 'Role name');
    if (nameError) {
        UIUtils.setFormError(document.getElementById('roleName'), nameError);
        isValid = false;
    } else {
        const maxLengthError = ValidationUtils.validateMaxLength(roleName, 50, 'Role name');
        if (maxLengthError) {
            UIUtils.setFormError(document.getElementById('roleName'), maxLengthError);
            isValid = false;
        }
    }

    // Description
    const description = formData.get('roleDescription').trim();
    const descError = ValidationUtils.validateRequired(description, 'Description');
    if (descError) {
        UIUtils.setFormError(document.getElementById('roleDescription'), descError);
        isValid = false;
    } else {
        const maxLengthError = ValidationUtils.validateMaxLength(description, 200, 'Description');
        if (maxLengthError) {
            UIUtils.setFormError(document.getElementById('roleDescription'), maxLengthError);
            isValid = false;
        }
    }

    return isValid;
}

/**
 * Edit role
 */
function editRole(roleId) {
    console.log('Editing role:', roleId);
    openRoleModal(roleId);
}

/**
 * Delete role
 */
async function deleteRole(roleId) {
    console.log('Deleting role:', roleId);
    const confirmed = await UIUtils.confirm(
        'This action cannot be undone. All users with this role will need to be reassigned.',
        'Delete Role'
    );

    if (!confirmed) return;

    try {
        const response = await api.delete(`/roles/${roleId}`);
        console.log('Delete role response:', response);

        if (response.success) {
            UIUtils.showToast('Role deleted successfully', 'success');
            loadRoles(currentPage);
        } else {
            throw new Error(response.message || 'Failed to delete role');
        }
    } catch (error) {
        console.error('Error deleting role:', error);
        UIUtils.showToast(error.message || 'Failed to delete role', 'error');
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
        console.error('Logout error:', error);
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

/**
 * Escape HTML to prevent XSS
 */
function escapeHtml(text) {
    if (!text) return '';
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

// Make functions globally available
window.viewRole = viewRole;
window.editRole = editRole;
window.deleteRole = deleteRole;
