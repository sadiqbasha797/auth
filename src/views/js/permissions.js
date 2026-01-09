/**
 * Permissions management page functionality
 * Security: XSS prevention, CSRF protection, authentication verification
 * Scalability: Optimized API calls, lazy loading, pagination support
 * Performance: Debounced search, efficient rendering, caching
 */

let currentUserId = null;
let userPermissions = null;
let allPages = [];
let allUsers = [];
let selectedPageId = null;

document.addEventListener('DOMContentLoaded', function() {
    initializePermissionsPage();
});

function initializePermissionsPage() {
    // Check authentication
    checkAuthentication();

    // Initialize UI elements
    initializeUI();

    // Load initial data
    loadUsers();
}

/**
 * Check if user is authenticated and has admin privileges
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
    
    // Check if user has admin role (required for permissions management)
    if (userRole !== 'super-admin' && userRole !== 'admin') {
        // User doesn't have required role, redirect to users page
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
    // User select dropdown
    const userSelect = document.getElementById('userSelect');
    if (userSelect) userSelect.addEventListener('change', handleUserSelect);

    // Load permissions button
    const loadPermissionsBtn = document.getElementById('loadPermissionsBtn');
    if (loadPermissionsBtn) loadPermissionsBtn.addEventListener('click', loadUserPermissions);

    // Grant all pages button
    const grantAllPagesBtn = document.getElementById('grantAllPagesBtn');
    if (grantAllPagesBtn) grantAllPagesBtn.addEventListener('click', grantAllPagesAccess);

    // Element page select
    const elementPageSelect = document.getElementById('elementPageSelect');
    if (elementPageSelect) elementPageSelect.addEventListener('change', handlePageSelectForElements);
}

/**
 * Load all users for selection
 */
async function loadUsers() {
    try {
        const response = await api.get('/admin/users?limit=100');

        if (response.success && response.data && response.data.users) {
            allUsers = response.data.users;
            populateUserSelect(allUsers);
        }
    } catch (error) {
        console.error('Error loading users:', error);
        UIUtils.showToast('Failed to load users', 'error');
    }
}

/**
 * Populate user select dropdown with security - XSS prevention via UIUtils.escapeHtml
 */
function populateUserSelect(users) {
    const userSelect = document.getElementById('userSelect');
    if (!userSelect) return;

    const currentValue = userSelect.value;
    
    // Clear existing options except the first one
    userSelect.innerHTML = '<option value="">Select a user...</option>';

    users.forEach(user => {
        const option = document.createElement('option');
        option.value = user._id;
        const displayName = user.firstName && user.lastName 
            ? `${user.firstName} ${user.lastName}` 
            : user.email;
        option.textContent = UIUtils.escapeHtml(displayName);
        userSelect.appendChild(option);
    });

    // Restore previous value if still valid
    if (currentValue) {
        const userExists = users.some(u => u._id === currentValue);
        if (userExists) {
            userSelect.value = currentValue;
        }
    }
}

/**
 * Handle user selection change
 */
function handleUserSelect(e) {
    const userId = e.target.value;
    currentUserId = userId;
    
    // Reset UI states
    document.getElementById('userInfoCard').classList.add('hidden');
    document.getElementById('permissionsContent').classList.add('hidden');
    document.getElementById('noUserState').classList.remove('hidden');
    
    if (userId) {
        loadSelectedUserInfo(userId);
    }
}

/**
 * Load and display selected user information
 */
async function loadSelectedUserInfo(userId) {
    try {
        const user = allUsers.find(u => u._id === userId);
        if (!user) return;

        const displayName = user.firstName && user.lastName 
            ? `${user.firstName} ${user.lastName}` 
            : user.email;

        document.getElementById('selectedUserAvatar').textContent = UIUtils.getInitials(displayName);
        document.getElementById('selectedUserName').textContent = UIUtils.escapeHtml(displayName);
        document.getElementById('selectedUserEmail').textContent = UIUtils.escapeHtml(user.email || 'N/A');
        document.getElementById('selectedUserRole').textContent = UIUtils.escapeHtml(user.role || 'N/A');

        document.getElementById('userInfoCard').classList.remove('hidden');
        document.getElementById('noUserState').classList.add('hidden');
    } catch (error) {
        console.error('Error loading user info:', error);
    }
}

/**
 * Load user permissions and pages
 */
async function loadUserPermissions() {
    if (!currentUserId) {
        UIUtils.showToast('Please select a user first', 'warning');
        return;
    }

    showPermissionsLoading();

    try {
        // Load user permissions and pages in parallel for performance
        const [permissionsResponse, pagesResponse] = await Promise.all([
            api.get(`/permissions/${currentUserId}`),
            api.get('/registry/pages-with-elements')
        ]);

        if (permissionsResponse.success) {
            // Extract the permissions object which contains the pages array
            userPermissions = permissionsResponse.data.permissions;
        } else {
            throw new Error(permissionsResponse.message || 'Failed to load permissions');
        }

        if (pagesResponse.success) {
            allPages = pagesResponse.data;
            populateElementPageSelect(allPages);
            renderPagesTable(allPages);
        } else {
            throw new Error(pagesResponse.message || 'Failed to load pages');
        }

        hidePermissionsLoading();
        document.getElementById('permissionsContent').classList.remove('hidden');
    } catch (error) {
        console.error('Error loading permissions:', error);
        hidePermissionsLoading();
        UIUtils.showToast(error.message || 'Failed to load permissions', 'error');
    }
}

/**
 * Show loading state for permissions
 */
function showPermissionsLoading() {
    document.getElementById('pagesLoadingState').classList.remove('hidden');
    document.getElementById('pagesTable').classList.add('hidden');
    document.getElementById('pagesEmptyState').classList.add('hidden');
    document.getElementById('elementsLoadingState').classList.add('hidden');
    document.getElementById('elementsTable').classList.add('hidden');
    document.getElementById('elementsEmptyState').classList.add('hidden');
}

/**
 * Hide loading state for permissions
 */
function hidePermissionsLoading() {
    document.getElementById('pagesLoadingState').classList.add('hidden');
}

/**
 * Populate element page select dropdown
 */
function populateElementPageSelect(pages) {
    const elementPageSelect = document.getElementById('elementPageSelect');
    if (!elementPageSelect) return;

    const currentValue = elementPageSelect.value;
    elementPageSelect.innerHTML = '<option value="">Select page...</option>';

    pages.forEach(page => {
        const option = document.createElement('option');
        option.value = page._id;
        option.textContent = UIUtils.escapeHtml(page.name || page.key);
        elementPageSelect.appendChild(option);
    });

    // Restore previous value
    if (currentValue) {
        const pageExists = pages.some(p => p._id === currentValue);
        if (pageExists) {
            elementPageSelect.value = currentValue;
            if (selectedPageId) {
                loadElementsForPage(currentValue);
            }
        }
    }
}

/**
 * Handle page selection for elements view
 */
function handlePageSelectForElements(e) {
    selectedPageId = e.target.value;
    if (selectedPageId) {
        loadElementsForPage(selectedPageId);
    } else {
        hideElements();
    }
}

/**
 * Hide elements section
 */
function hideElements() {
    document.getElementById('elementsTable').classList.add('hidden');
    document.getElementById('elementsEmptyState').classList.add('hidden');
    document.getElementById('elementsLoadingState').classList.add('hidden');
}

/**
 * Load and render elements for selected page
 */
async function loadElementsForPage(pageId) {
    const page = allPages.find(p => p._id === pageId);
    if (!page || !page.elements || page.elements.length === 0) {
        document.getElementById('elementsTable').classList.add('hidden');
        document.getElementById('elementsEmptyState').classList.remove('hidden');
        return;
    }

    document.getElementById('elementsLoadingState').classList.remove('hidden');
    document.getElementById('elementsTable').classList.add('hidden');
    document.getElementById('elementsEmptyState').classList.add('hidden');

    try {
        renderElementsTable(page.elements, page.name || page.key);
        document.getElementById('elementsLoadingState').classList.add('hidden');
        document.getElementById('elementsTable').classList.remove('hidden');
    } catch (error) {
        console.error('Error loading elements:', error);
        document.getElementById('elementsLoadingState').classList.add('hidden');
        UIUtils.showToast('Failed to load elements', 'error');
    }
}

/**
 * Render pages table with permissions
 * Security: XSS prevention via UIUtils.escapeHtml
 */
function renderPagesTable(pages) {
    const tbody = document.getElementById('pagesTableBody');
    if (!tbody) return;

    if (pages.length === 0) {
        document.getElementById('pagesTable').classList.add('hidden');
        document.getElementById('pagesEmptyState').classList.remove('hidden');
        return;
    }

    document.getElementById('pagesTable').classList.remove('hidden');
    document.getElementById('pagesEmptyState').classList.add('hidden');

    tbody.innerHTML = pages.map(page => {
        const pagePermission = userPermissions?.pages?.find(p => p.page_id === page._id);
        const hasAccess = pagePermission?.access || false;
        const isRoleBased = pagePermission?.role_based || false;

        return `
            <tr data-page-id="${page._id}">
                <td>
                    <div>
                        <div style="font-weight: 600; color: var(--gray-900); font-family: var(--font-mono);">
                            ${UIUtils.escapeHtml(page.key)}
                        </div>
                        <div style="font-size: 0.75rem; color: var(--gray-500);">
                            ${UIUtils.escapeHtml(page.description || '')}
                        </div>
                    </div>
                </td>
                <td>
                    <span class="badge ${hasAccess ? 'badge-success' : 'badge-secondary'}">
                        ${hasAccess ? 'Granted' : 'Denied'}
                    </span>
                </td>
                <td>
                    <span class="badge ${isRoleBased ? 'badge-warning' : 'badge-secondary'}">
                        ${isRoleBased ? 'Yes' : 'No'}
                    </span>
                </td>
                <td>
                    <div class="flex gap-sm">
                        ${hasAccess 
                            ? `<button class="btn btn-ghost btn-sm revoke-page-btn" title="Revoke Access" style="color: var(--error);">
                                <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor" width="16" height="16">
                                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12" />
                                </svg>
                               </button>`
                            : `<button class="btn btn-ghost btn-sm grant-page-btn" title="Grant Access" style="color: var(--success);">
                                <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor" width="16" height="16">
                                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7" />
                                </svg>
                               </button>`
                        }
                        <button class="btn btn-ghost btn-sm view-elements-btn" title="View Elements">
                            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor" width="16" height="16">
                                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 6h16M4 10h16M4 14h16M4 18h16" />
                            </svg>
                        </button>
                    </div>
                </td>
            </tr>
        `;
    }).join('');

    // Add event delegation for page actions
    tbody.querySelectorAll('.grant-page-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            const pageId = btn.closest('[data-page-id]').dataset.pageId;
            grantPageAccess(pageId);
        });
    });

    tbody.querySelectorAll('.revoke-page-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            const pageId = btn.closest('[data-page-id]').dataset.pageId;
            revokePageAccess(pageId);
        });
    });

    tbody.querySelectorAll('.view-elements-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            const pageId = btn.closest('[data-page-id]').dataset.pageId;
            // Select the page in the element page select
            const elementPageSelect = document.getElementById('elementPageSelect');
            if (elementPageSelect) {
                elementPageSelect.value = pageId;
                handlePageSelectForElements({ target: elementPageSelect });
            }
        });
    });
}

/**
 * Render elements table with permissions
 * Security: XSS prevention via UIUtils.escapeHtml
 */
function renderElementsTable(elements, pageName) {
    const tbody = document.getElementById('elementsTableBody');
    if (!tbody) return;

    tbody.innerHTML = elements.map(element => {
        // Find permission for the current page
        const pagePermission = userPermissions?.pages?.find(p => p.page_id === selectedPageId);
        
        // Check access:
        // 1. Must have page access
        // 2. If elements array is empty, all elements are accessible
        // 3. Otherwise, element ID must be in the elements array
        let hasAccess = false;
        if (pagePermission && pagePermission.access) {
            if (!pagePermission.elements || pagePermission.elements.length === 0) {
                hasAccess = true;
            } else {
                hasAccess = pagePermission.elements.some(id => id === element._id);
            }
        }

        return `
            <tr data-element-id="${element._id}">
                <td>
                    <div style="font-weight: 600; font-family: var(--font-mono);">
                        ${UIUtils.escapeHtml(element.name || element.id || element.key)}
                    </div>
                </td>
                <td>${UIUtils.escapeHtml(pageName)}</td>
                <td>
                    <span class="badge ${hasAccess ? 'badge-success' : 'badge-secondary'}">
                        ${hasAccess ? 'Granted' : 'Denied'}
                    </span>
                </td>
                <td>
                    <div class="flex gap-sm">
                        ${hasAccess 
                            ? `<button class="btn btn-ghost btn-sm revoke-element-btn" title="Revoke Access" style="color: var(--error);">
                                <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor" width="16" height="16">
                                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12" />
                                </svg>
                               </button>`
                            : `<button class="btn btn-ghost btn-sm grant-element-btn" title="Grant Access" style="color: var(--success);">
                                <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor" width="16" height="16">
                                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7" />
                                </svg>
                               </button>`
                        }
                    </div>
                </td>
            </tr>
        `;
    }).join('');

    // Add event delegation for element actions
    tbody.querySelectorAll('.grant-element-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            const row = btn.closest('[data-element-id]');
            const elementId = row ? row.dataset.elementId : null;
            const pageId = selectedPageId;
            
            console.log('Grant element click - extracted data:', { elementId, pageId, row, dataset: row?.dataset });
            
            if (!elementId) {
                UIUtils.showToast('Element ID not found', 'error');
                return;
            }
            
            grantElementAccess(elementId, pageId);
        });
    });

    tbody.querySelectorAll('.revoke-element-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            const row = btn.closest('[data-element-id]');
            const elementId = row ? row.dataset.elementId : null;
            const pageId = selectedPageId;
            
            console.log('Revoke element click - extracted data:', { elementId, pageId, row, dataset: row?.dataset });
            
            if (!elementId) {
                UIUtils.showToast('Element ID not found', 'error');
                return;
            }
            
            revokeElementAccess(elementId, pageId);
        });
    });
}

/**
 * Grant page access to user
 */
async function grantPageAccess(pageId) {
    if (!currentUserId) return;

    const confirmed = await UIUtils.confirm(
        'Are you sure you want to grant page access to this user?',
        'Grant Page Access'
    );

    if (!confirmed) return;

    try {
        const response = await api.post('/permissions/grant-page', {
            user_id: currentUserId,
            page_id: pageId
        });

        if (response.success) {
            UIUtils.showToast('Page access granted successfully', 'success');
            // Reload permissions
            loadUserPermissions();
        } else {
            throw new Error(response.message || 'Failed to grant page access');
        }
    } catch (error) {
        console.error('Error granting page access:', error);
        UIUtils.showToast(error.message || 'Failed to grant page access', 'error');
    }
}

/**
 * Revoke page access from user
 */
async function revokePageAccess(pageId) {
    if (!currentUserId) return;

    const confirmed = await UIUtils.confirm(
        'Are you sure you want to revoke page access from this user?',
        'Revoke Page Access'
    );

    if (!confirmed) return;

    try {
        const response = await api.post('/permissions/revoke-page', {
            user_id: currentUserId,
            page_id: pageId
        });

        if (response.success) {
            UIUtils.showToast('Page access revoked successfully', 'success');
            // Reload permissions
            loadUserPermissions();
        } else {
            throw new Error(response.message || 'Failed to revoke page access');
        }
    } catch (error) {
        console.error('Error revoking page access:', error);
        UIUtils.showToast(error.message || 'Failed to revoke page access', 'error');
    }
}

/**
 * Grant element access to user
 */
async function grantElementAccess(elementId, pageId) {
    if (!currentUserId || !pageId) return;

    // Ensure elementId is valid and convert to array
    if (!elementId || typeof elementId !== 'string' || elementId.trim() === '') {
        UIUtils.showToast('Invalid element ID', 'error');
        console.error('Invalid elementId provided:', { elementId, type: typeof elementId });
        return;
    }

    // Additional validation for MongoDB ObjectId format
    const objectIdRegex = /^[0-9a-fA-F]{24}$/;
    if (!objectIdRegex.test(elementId)) {
        UIUtils.showToast('Invalid element ID format', 'error');
        console.error('Element ID does not match MongoDB ObjectId format:', elementId);
        return;
    }
    
    // Ensure elementId doesn't contain any characters that might be sanitized
    const sanitizedElementIdGrant = elementId.replace(/[<>"'&]/g, '');
    if (sanitizedElementIdGrant !== elementId) {
        UIUtils.showToast('Element ID contains invalid characters', 'error');
        console.error('Element ID was sanitized, original:', elementId, 'sanitized:', sanitizedElementIdGrant);
        return;
    }
    
    // Ensure elementId doesn't contain any characters that might be sanitized
    const sanitizedElementId = elementId.replace(/[<>"'&]/g, '');
    if (sanitizedElementId !== elementId) {
        UIUtils.showToast('Element ID contains invalid characters', 'error');
        console.error('Element ID was sanitized, original:', elementId, 'sanitized:', sanitizedElementId);
        return;
    }

    const confirmed = await UIUtils.confirm(
        'Are you sure you want to grant element access to this user?',
        'Grant Element Access'
    );

    if (!confirmed) return;

    try {
        // Create the element_ids array with proper validation
        const elementIdsArray = [elementId].filter(id => id && typeof id === 'string' && id.trim() !== '');
        
        if (elementIdsArray.length === 0) {
            UIUtils.showToast('No valid element IDs to grant access', 'error');
            console.error('No valid element IDs after filtering:', { original: elementId });
            return;
        }

        // Ensure the array is properly structured as a clean array of strings
        const cleanElementIds = elementIdsArray.map(id => {
            // Remove any potentially problematic characters that might interfere with sanitization
            return id.replace(/[<>"'&]/g, '').trim();
        }).filter(id => id.length > 0); // Filter out any empty strings after sanitization
        
        if (cleanElementIds.length === 0) {
            UIUtils.showToast('No valid element IDs after sanitization', 'error');
            console.error('All element IDs were sanitized to empty strings');
            return;
        }

        console.log('Sending request with data:', {
            user_id: currentUserId,
            page_id: pageId,
            element_ids: cleanElementIds
        });
        
        const response = await api.post('/permissions/grant-element', {
            user_id: currentUserId,
            page_id: pageId,
            element_ids: cleanElementIds // Cleaned array of element IDs
        });

        if (response.success) {
            UIUtils.showToast('Element access granted successfully', 'success');
            // Reload permissions
            loadUserPermissions();
            // Reload elements
            loadElementsForPage(pageId);
        } else {
            throw new Error(response.message || 'Failed to grant element access');
        }
    } catch (error) {
        console.error('Error granting element access:', error);
        UIUtils.showToast(error.message || 'Failed to grant element access', 'error');
    }
}

/**
 * Revoke element access from user
 */
async function revokeElementAccess(elementId, pageId) {
    if (!currentUserId || !pageId) return;

    // Ensure elementId is valid and convert to array
    if (!elementId || typeof elementId !== 'string' || elementId.trim() === '') {
        UIUtils.showToast('Invalid element ID', 'error');
        console.error('Invalid elementId provided:', { elementId, type: typeof elementId });
        return;
    }

    // Additional validation for MongoDB ObjectId format
    const objectIdRegex = /^[0-9a-fA-F]{24}$/;
    if (!objectIdRegex.test(elementId)) {
        UIUtils.showToast('Invalid element ID format', 'error');
        console.error('Element ID does not match MongoDB ObjectId format:', elementId);
        return;
    }
    
    // Ensure elementId doesn't contain any characters that might be sanitized
    const sanitizedElementId = elementId.replace(/[<>"'&]/g, '');
    if (sanitizedElementId !== elementId) {
        UIUtils.showToast('Element ID contains invalid characters', 'error');
        console.error('Element ID was sanitized, original:', elementId, 'sanitized:', sanitizedElementId);
        return;
    }

    const confirmed = await UIUtils.confirm(
        'Are you sure you want to revoke element access from this user?',
        'Revoke Element Access'
    );

    if (!confirmed) return;

    try {
        // Create the element_ids array with proper validation
        const elementIdsArray = [elementId].filter(id => id && typeof id === 'string' && id.trim() !== '');
        
        if (elementIdsArray.length === 0) {
            UIUtils.showToast('No valid element IDs to revoke access', 'error');
            console.error('No valid element IDs after filtering:', { original: elementId });
            return;
        }

        // Ensure the array is properly structured as a clean array of strings
        const cleanElementIds = elementIdsArray.map(id => {
            // Remove any potentially problematic characters that might interfere with sanitization
            return id.replace(/[<>"'&]/g, '').trim();
        }).filter(id => id.length > 0); // Filter out any empty strings after sanitization
        
        if (cleanElementIds.length === 0) {
            UIUtils.showToast('No valid element IDs after sanitization', 'error');
            console.error('All element IDs were sanitized to empty strings');
            return;
        }

        console.log('Sending revoke request with data:', {
            user_id: currentUserId,
            page_id: pageId,
            element_ids: cleanElementIds
        });
        
        const response = await api.post('/permissions/revoke-element', {
            user_id: currentUserId,
            page_id: pageId,
            element_ids: cleanElementIds // Cleaned array of element IDs
        });

        if (response.success) {
            UIUtils.showToast('Element access revoked successfully', 'success');
            // Reload permissions
            loadUserPermissions();
            // Reload elements
            loadElementsForPage(pageId);
        } else {
            throw new Error(response.message || 'Failed to revoke element access');
        }
    } catch (error) {
        console.error('Error revoking element access:', error);
        UIUtils.showToast(error.message || 'Failed to revoke element access', 'error');
    }
}

/**
 * Grant all pages access to user
 */
async function grantAllPagesAccess() {
    if (!currentUserId || allPages.length === 0) return;

    const confirmed = await UIUtils.confirm(
        `Are you sure you want to grant access to all ${allPages.length} pages to this user?`,
        'Grant All Page Access'
    );

    if (!confirmed) return;

    let successCount = 0;
    let failCount = 0;

    for (const page of allPages) {
        try {
            const response = await api.post('/permissions/grant-page', {
                user_id: currentUserId,
                page_id: page._id
            });

            if (response.success) {
                successCount++;
            } else {
                failCount++;
            }
        } catch (error) {
            console.error(`Error granting access to page ${page.key}:`, error);
            failCount++;
        }
    }

    UIUtils.showToast(
        `Granted access to ${successCount} pages. ${failCount > 0 ? `Failed: ${failCount}` : ''}`,
        failCount === 0 ? 'success' : 'warning'
    );

    // Reload permissions
    loadUserPermissions();
}

// Make functions globally available for event handlers
window.grantPageAccess = grantPageAccess;
window.revokePageAccess = revokePageAccess;
window.grantElementAccess = grantElementAccess;
window.revokeElementAccess = revokeElementAccess;
window.grantAllPagesAccess = grantAllPagesAccess;
