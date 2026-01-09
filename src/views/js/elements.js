/**
 * Elements management page functionality
 */

let currentPage = 1;
let totalPages = 1;
let currentFilters = {
    search: ''
};
let currentPageId = null;
let currentPageData = null;

document.addEventListener('DOMContentLoaded', function() {
    initializeElementsPage();
});

function initializeElementsPage() {
    // Get pageId from URL
    const urlParams = new URLSearchParams(window.location.search);
    currentPageId = urlParams.get('pageId');

    if (!currentPageId) {
        // No pageId provided, redirect to pages
        UIUtils.showToast('No page specified', 'error');
        window.location.href = 'pages.html';
        return;
    }

    // Check authentication
    checkAuthentication();

    // Initialize UI elements
    initializeUI();

    // Load page info and elements
    loadPageInfo();
    loadElements();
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
    
    // Check if user has admin role (required for elements management)
    if (userRole !== 'super-admin' && userRole !== 'admin') {
        // User doesn't have required role, redirect to users page
        UIUtils.showToast('Access denied. Admin privileges required.', 'error');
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
    // Add element button
    const addElementBtn = document.getElementById('addElementBtn');
    if (addElementBtn) addElementBtn.addEventListener('click', () => openElementModal());

    // Search
    const searchInput = document.getElementById('searchInput');
    if (searchInput) searchInput.addEventListener('input', UIUtils.debounce(handleSearch, 300));
    
    const clearFiltersBtn = document.getElementById('clearFiltersBtn');
    if (clearFiltersBtn) clearFiltersBtn.addEventListener('click', clearFilters);

    // Refresh button
    const refreshBtn = document.getElementById('refreshBtn');
    if (refreshBtn) refreshBtn.addEventListener('click', () => loadElements());

    // Pagination
    const prevPageBtn = document.getElementById('prevPageBtn');
    if (prevPageBtn) prevPageBtn.addEventListener('click', () => changePage(currentPage - 1));
    
    const nextPageBtn = document.getElementById('nextPageBtn');
    if (nextPageBtn) nextPageBtn.addEventListener('click', () => changePage(currentPage + 1));
    
    const retryBtn = document.getElementById('retryBtn');
    if (retryBtn) retryBtn.addEventListener('click', () => loadElements());

    // Modal
    const elementModalClose = document.getElementById('elementModalClose');
    if (elementModalClose) elementModalClose.addEventListener('click', closeElementModal);
    
    const cancelBtn = document.getElementById('cancelBtn');
    if (cancelBtn) cancelBtn.addEventListener('click', closeElementModal);

    // Element form
    const elementForm = document.getElementById('elementForm');
    if (elementForm) elementForm.addEventListener('submit', handleElementSubmit);

    // Close modal on overlay click
    const elementModal = document.getElementById('elementModal');
    if (elementModal) elementModal.addEventListener('click', function(e) {
        if (e.target === this) {
            closeElementModal();
        }
    });
}

/**
 * Load page information
 */
async function loadPageInfo() {
    try {
        // Get all pages and find the current one
        const response = await api.get('/registry/pages');
        
        if (response.success) {
            const pages = response.data || [];
            currentPageData = pages.find(p => p._id === currentPageId);
            
            if (currentPageData) {
                // Update UI with page info
                document.getElementById('pageKey').textContent = UIUtils.escapeHtml(currentPageData.key);
                document.getElementById('pageDescription').textContent = UIUtils.escapeHtml(currentPageData.description);
                document.getElementById('pageId').value = currentPageId;
            } else {
                // Page not found
                UIUtils.showToast('Page not found', 'error');
                window.location.href = 'pages.html';
            }
        } else {
            throw new Error(response.message || 'Failed to load page info');
        }
    } catch (error) {
        console.error('Error loading page info:', error);
        UIUtils.showToast('Failed to load page information', 'error');
        window.location.href = 'pages.html';
    }
}

/**
 * Load elements with pagination and filters
 */
async function loadElements(page = 1) {
    currentPage = page;

    showLoadingState();

    try {
        const params = new URLSearchParams({
            page: page.toString(),
            limit: '10',
            ...currentFilters
        });

        const response = await api.get(`/registry/pages/${currentPageId}/elements?${params}`);

        if (response.success) {
            renderElements(response.data || []);
            updatePagination(response.pagination || {});
            hideLoadingState();
        } else {
            throw new Error(response.message || 'Failed to load elements');
        }
    } catch (error) {
        console.error('Error loading elements:', error);
        showErrorState(error.message);
    }
}

/**
 * Render elements table
 */
function renderElements(elements) {
    const tbody = document.getElementById('elementsTableBody');

    if (elements.length === 0) {
        showEmptyState();
        return;
    }

    tbody.innerHTML = elements.map(element => `
        <tr data-element-id="${element._id}">
            <td>
                <div class="flex items-center gap-md">
                    <div class="role-icon" style="width: 36px; height: 36px;">
                        <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor" width="18" height="18">
                            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 5a1 1 0 011-1h14a1 1 0 011 1v2a1 1 0 01-1 1H5a1 1 0 01-1-1V5zM4 13a1 1 0 011-1h6a1 1 0 011 1v6a1 1 0 01-1 1H5a1 1 0 01-1-1v-6zM16 13a1 1 0 011-1h2a1 1 0 011 1v6a1 1 0 01-1 1h-2a1 1 0 01-1-1v-6z" />
                        </svg>
                    </div>
                    <div>
                        <div style="font-weight: 600; color: var(--gray-900); font-family: var(--font-mono);">
                            ${UIUtils.escapeHtml(element.key)}
                        </div>
                        <div style="font-size: 0.75rem; color: var(--gray-500);">
                            ID: ${element._id}
                        </div>
                    </div>
                </div>
            </td>
            <td>
                <div style="max-width: 300px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">
                    ${UIUtils.escapeHtml(element.description)}
                </div>
            </td>
            <td>${UIUtils.formatDate(element.createdAt)}</td>
            <td>${UIUtils.formatDate(element.updatedAt)}</td>
            <td>
                <div class="flex gap-sm">
                    <button class="btn btn-ghost btn-sm edit-element-btn" title="Edit">
                        <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor" width="16" height="16">
                            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
                        </svg>
                    </button>
                    <button class="btn btn-ghost btn-sm delete-element-btn" title="Delete" style="color: var(--error);">
                        <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor" width="16" height="16">
                            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                        </svg>
                    </button>
                </div>
            </td>
        </tr>
    `).join('');

    // Add event delegation for element actions
    tbody.querySelectorAll('.edit-element-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            const elementId = btn.closest('[data-element-id]').dataset.elementId;
            editElement(elementId);
        });
    });
    
    tbody.querySelectorAll('.delete-element-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            const elementId = btn.closest('[data-element-id]').dataset.elementId;
            deleteElement(elementId);
        });
    });

    hideEmptyState();
}

/**
 * Update pagination controls
 */
function updatePagination(pagination) {
    const { page = 1, total: totalCount = 0, limit = 10 } = pagination;
    totalPages = Math.ceil(totalCount / limit);
    currentPage = page;

    const start = (page - 1) * limit + 1;
    const end = Math.min(page * limit, totalCount);

    document.getElementById('paginationInfo').textContent =
        `Showing ${start} to ${end} of ${totalCount} elements`;

    document.getElementById('prevPageBtn').disabled = page <= 1;
    document.getElementById('nextPageBtn').disabled = page >= totalPages;
}

/**
 * Handle search input
 */
function handleSearch(e) {
    currentFilters.search = e.target.value.trim();
    loadElements(1);
}

/**
 * Clear all filters
 */
function clearFilters() {
    document.getElementById('searchInput').value = '';
    currentFilters = { search: '' };
    loadElements(1);
}

/**
 * Change page
 */
function changePage(page) {
    if (page >= 1 && page <= totalPages) {
        loadElements(page);
    }
}

/**
 * Show loading state
 */
function showLoadingState() {
    document.getElementById('loadingState').classList.remove('hidden');
    document.getElementById('emptyState').classList.add('hidden');
    document.getElementById('errorState').classList.add('hidden');
    document.getElementById('elementsTable').classList.add('hidden');
}

/**
 * Hide loading state
 */
function hideLoadingState() {
    document.getElementById('loadingState').classList.add('hidden');
    document.getElementById('elementsTable').classList.remove('hidden');
}

/**
 * Show empty state
 */
function showEmptyState() {
    document.getElementById('emptyState').classList.remove('hidden');
    document.getElementById('elementsTable').classList.add('hidden');
}

/**
 * Hide empty state
 */
function hideEmptyState() {
    document.getElementById('emptyState').classList.add('hidden');
    document.getElementById('elementsTable').classList.remove('hidden');
}

/**
 * Show error state
 */
function showErrorState(message = 'Failed to load elements') {
    document.getElementById('errorMessage').textContent = message;
    document.getElementById('errorState').classList.remove('hidden');
    document.getElementById('loadingState').classList.add('hidden');
    document.getElementById('emptyState').classList.add('hidden');
    document.getElementById('elementsTable').classList.add('hidden');
}

/**
 * Open element modal for adding
 */
function openElementModal(elementId = null) {
    const modal = document.getElementById('elementModal');
    const form = document.getElementById('elementForm');
    const title = document.getElementById('elementModalTitle');

    // Reset form
    form.reset();
    UIUtils.clearFormErrors(form);

    // Set page ID
    document.getElementById('pageId').value = currentPageId;

    if (elementId) {
        title.textContent = 'Edit Element';
        document.getElementById('elementId').value = elementId;
        // Load element data for edit
        loadElementForEdit(elementId);
    } else {
        title.textContent = 'Add Element';
        document.getElementById('elementId').value = '';
    }

    modal.classList.remove('hidden');
    // Add active class for CSS transition
    setTimeout(() => modal.classList.add('active'), 10);
}

/**
 * Close element modal
 */
function closeElementModal() {
    const modal = document.getElementById('elementModal');
    modal.classList.remove('active');
    setTimeout(() => modal.classList.add('hidden'), 300);
}

/**
 * Load element data for editing
 */
async function loadElementForEdit(elementId) {
    try {
        // Get elements for this page
        const response = await api.get(`/registry/pages/${currentPageId}/elements`);
        
        if (response.success) {
            const elements = response.data || [];
            const element = elements.find(e => e._id === elementId);
            
            if (element) {
                document.getElementById('elementKey').value = element.key || '';
                document.getElementById('elementDescription').value = element.description || '';
            } else {
                throw new Error('Element not found');
            }
        } else {
            throw new Error(response.message || 'Failed to load element');
        }
    } catch (error) {
        console.error('Error loading element:', error);
        UIUtils.showToast('Failed to load element data', 'error');
        closeElementModal();
    }
}

/**
 * Handle element form submission
 */
async function handleElementSubmit(e) {
    e.preventDefault();

    const form = e.target;
    const formData = new FormData(form);
    const elementId = formData.get('elementId');
    const isEdit = !!elementId;

    // Clear previous errors
    UIUtils.clearFormErrors(form);

    // Validate form
    if (!validateElementForm(formData)) {
        return;
    }

    // Show loading
    const saveBtn = document.getElementById('saveBtn');
    UIUtils.showLoading(saveBtn, true);
    saveBtn.textContent = isEdit ? 'Updating...' : 'Creating...';

    try {
        const elementData = {
            page_id: currentPageId,
            key: formData.get('elementKey').trim(),
            description: formData.get('elementDescription').trim()
        };

        let response;
        if (isEdit) {
            // For edit, we would need to add a PUT endpoint
            response = await api.put(`/registry/elements/${elementId}`, elementData);
        } else {
            response = await api.post('/registry/elements', elementData);
        }

        if (response.success) {
            UIUtils.showToast(
                isEdit ? 'Element updated successfully' : 'Element created successfully',
                'success'
            );
            closeElementModal();
            loadElements(currentPage);
        } else {
            throw new Error(response.message || 'Failed to save element');
        }
    } catch (error) {
        console.error('Error saving element:', error);

        // Handle validation errors
        if (error.message.includes('key')) {
            UIUtils.setFormError(document.getElementById('elementKey'), 'Element with this key already exists for this page');
        } else if (error.message.includes('description')) {
            UIUtils.setFormError(document.getElementById('elementDescription'), 'Description is invalid');
        } else {
            UIUtils.showToast(error.message || 'Failed to save element', 'error');
        }
    } finally {
        UIUtils.showLoading(saveBtn, false);
        saveBtn.textContent = 'Save Element';
    }
}

/**
 * Validate element form
 */
function validateElementForm(formData) {
    let isValid = true;

    // Element key
    const elementKey = formData.get('elementKey').trim();
    if (!elementKey) {
        UIUtils.setFormError(document.getElementById('elementKey'), 'Element key is required');
        isValid = false;
    } else if (elementKey.length > 100) {
        UIUtils.setFormError(document.getElementById('elementKey'), 'Element key must not exceed 100 characters');
        isValid = false;
    } else if (!/^[a-zA-Z][a-zA-Z0-9_-]*$/.test(elementKey)) {
        UIUtils.setFormError(document.getElementById('elementKey'), 'Element key must start with a letter and contain only letters, numbers, underscores, and hyphens');
        isValid = false;
    }

    // Description
    const elementDescription = formData.get('elementDescription').trim();
    if (!elementDescription) {
        UIUtils.setFormError(document.getElementById('elementDescription'), 'Description is required');
        isValid = false;
    } else if (elementDescription.length > 200) {
        UIUtils.setFormError(document.getElementById('elementDescription'), 'Description must not exceed 200 characters');
        isValid = false;
    }

    return isValid;
}

/**
 * Delete element
 */
async function deleteElement(elementId) {
    const confirmed = await UIUtils.confirm(
        'This will permanently delete this element. This action cannot be undone.',
        'Delete Element'
    );

    if (!confirmed) return;

    try {
        const response = await api.delete(`/registry/elements/${elementId}`);

        if (response.success) {
            UIUtils.showToast('Element deleted successfully', 'success');
            loadElements(currentPage);
        } else {
            throw new Error(response.message || 'Failed to delete element');
        }
    } catch (error) {
        UIUtils.showToast(error.message || 'Failed to delete element', 'error');
    }
}

/**
 * Edit element
 */
function editElement(elementId) {
    openElementModal(elementId);
}

// Make functions globally available
window.deleteElement = deleteElement;
window.editElement = editElement;
window.openElementModal = openElementModal;
