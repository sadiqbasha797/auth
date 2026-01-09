/**
 * Pages management page functionality
 */

let currentPage = 1;
let totalPages = 1;
let currentFilters = {
    search: ''
};

document.addEventListener('DOMContentLoaded', function() {
    initializePagesPage();
});

function initializePagesPage() {
    // Check authentication
    checkAuthentication();

    // Initialize UI elements
    initializeUI();

    // Load initial data
    loadPages();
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
    
    // Check if user has super-admin role (required for pages management)
    if (userRole !== 'super-admin') {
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
    // Add page button
    const addPageBtn = document.getElementById('addPageBtn');
    if (addPageBtn) addPageBtn.addEventListener('click', () => openPageModal());

    // Search
    const searchInput = document.getElementById('searchInput');
    if (searchInput) searchInput.addEventListener('input', UIUtils.debounce(handleSearch, 300));
    
    const clearFiltersBtn = document.getElementById('clearFiltersBtn');
    if (clearFiltersBtn) clearFiltersBtn.addEventListener('click', clearFilters);

    // Refresh button
    const refreshBtn = document.getElementById('refreshBtn');
    if (refreshBtn) refreshBtn.addEventListener('click', () => loadPages());

    // Pagination
    const prevPageBtn = document.getElementById('prevPageBtn');
    if (prevPageBtn) prevPageBtn.addEventListener('click', () => changePage(currentPage - 1));
    
    const nextPageBtn = document.getElementById('nextPageBtn');
    if (nextPageBtn) nextPageBtn.addEventListener('click', () => changePage(currentPage + 1));
    
    const retryBtn = document.getElementById('retryBtn');
    if (retryBtn) retryBtn.addEventListener('click', () => loadPages());

    // Modal
    const pageModalClose = document.getElementById('pageModalClose');
    if (pageModalClose) pageModalClose.addEventListener('click', closePageModal);
    
    const cancelBtn = document.getElementById('cancelBtn');
    if (cancelBtn) cancelBtn.addEventListener('click', closePageModal);

    // Page form
    const pageForm = document.getElementById('pageForm');
    if (pageForm) pageForm.addEventListener('submit', handlePageSubmit);

    // Close modal on overlay click
    const pageModal = document.getElementById('pageModal');
    if (pageModal) pageModal.addEventListener('click', function(e) {
        if (e.target === this) {
            closePageModal();
        }
    });
}

/**
 * Load pages with pagination and filters
 */
async function loadPages(page = 1) {
    currentPage = page;

    showLoadingState();

    try {
        const params = new URLSearchParams({
            page: page.toString(),
            limit: '10',
            ...currentFilters
        });

        const response = await api.get(`/registry/pages?${params}`);

        if (response.success) {
            renderPages(response.data || []);
            updatePagination(response.pagination || {});
            hideLoadingState();
        } else {
            throw new Error(response.message || 'Failed to load pages');
        }
    } catch (error) {
        console.error('Error loading pages:', error);
        showErrorState(error.message);
    }
}

/**
 * Render pages table
 */
function renderPages(pages) {
    const tbody = document.getElementById('pagesTableBody');

    if (pages.length === 0) {
        showEmptyState();
        return;
    }

    tbody.innerHTML = pages.map(page => `
        <tr data-page-id="${page._id}">
            <td>
                <div class="flex items-center gap-md">
                    <div class="role-icon" style="width: 36px; height: 36px;">
                        <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor" width="18" height="18">
                            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                        </svg>
                    </div>
                    <div>
                        <div style="font-weight: 600; color: var(--gray-900); font-family: var(--font-mono);">
                            ${UIUtils.escapeHtml(page.key)}
                        </div>
                        <div style="font-size: 0.75rem; color: var(--gray-500);">
                            ID: ${page._id}
                        </div>
                    </div>
                </div>
            </td>
            <td>
                <div style="max-width: 300px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">
                    ${UIUtils.escapeHtml(page.description)}
                </div>
            </td>
            <td>${UIUtils.formatDate(page.createdAt)}</td>
            <td>${UIUtils.formatDate(page.updatedAt)}</td>
            <td>
                <div class="flex gap-sm">
                    <button class="btn btn-ghost btn-sm view-elements-btn" title="View Elements">
                        <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor" width="16" height="16">
                            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 6h16M4 10h16M4 14h16M4 18h16" />
                        </svg>
                    </button>
                    <button class="btn btn-ghost btn-sm edit-page-btn" title="Edit">
                        <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor" width="16" height="16">
                            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
                        </svg>
                    </button>
                    <button class="btn btn-ghost btn-sm delete-page-btn" title="Delete" style="color: var(--error);">
                        <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor" width="16" height="16">
                            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                        </svg>
                    </button>
                </div>
            </td>
        </tr>
    `).join('');

    // Add event delegation for page actions
    tbody.querySelectorAll('.view-elements-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            const pageId = btn.closest('[data-page-id]').dataset.pageId;
            viewElements(pageId);
        });
    });
    
    tbody.querySelectorAll('.edit-page-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            const pageId = btn.closest('[data-page-id]').dataset.pageId;
            editPage(pageId);
        });
    });
    
    tbody.querySelectorAll('.delete-page-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            const pageId = btn.closest('[data-page-id]').dataset.pageId;
            deletePage(pageId);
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
        `Showing ${start} to ${end} of ${totalCount} pages`;

    document.getElementById('prevPageBtn').disabled = page <= 1;
    document.getElementById('nextPageBtn').disabled = page >= totalPages;
}

/**
 * Handle search input
 */
function handleSearch(e) {
    currentFilters.search = e.target.value.trim();
    loadPages(1);
}

/**
 * Clear all filters
 */
function clearFilters() {
    document.getElementById('searchInput').value = '';
    currentFilters = { search: '' };
    loadPages(1);
}

/**
 * Change page
 */
function changePage(page) {
    if (page >= 1 && page <= totalPages) {
        loadPages(page);
    }
}

/**
 * Show loading state
 */
function showLoadingState() {
    document.getElementById('loadingState').classList.remove('hidden');
    document.getElementById('emptyState').classList.add('hidden');
    document.getElementById('errorState').classList.add('hidden');
    document.getElementById('pagesTable').classList.add('hidden');
}

/**
 * Hide loading state
 */
function hideLoadingState() {
    document.getElementById('loadingState').classList.add('hidden');
    document.getElementById('pagesTable').classList.remove('hidden');
}

/**
 * Show empty state
 */
function showEmptyState() {
    document.getElementById('emptyState').classList.remove('hidden');
    document.getElementById('pagesTable').classList.add('hidden');
}

/**
 * Hide empty state
 */
function hideEmptyState() {
    document.getElementById('emptyState').classList.add('hidden');
    document.getElementById('pagesTable').classList.remove('hidden');
}

/**
 * Show error state
 */
function showErrorState(message = 'Failed to load pages') {
    document.getElementById('errorMessage').textContent = message;
    document.getElementById('errorState').classList.remove('hidden');
    document.getElementById('loadingState').classList.add('hidden');
    document.getElementById('emptyState').classList.add('hidden');
    document.getElementById('pagesTable').classList.add('hidden');
}

/**
 * Open page modal for adding
 */
function openPageModal(pageId = null) {
    const modal = document.getElementById('pageModal');
    const form = document.getElementById('pageForm');
    const title = document.getElementById('pageModalTitle');

    // Reset form
    form.reset();
    UIUtils.clearFormErrors(form);

    if (pageId) {
        title.textContent = 'Edit Page';
        document.getElementById('pageId').value = pageId;
    } else {
        title.textContent = 'Add Page';
        document.getElementById('pageId').value = '';
    }

    modal.classList.remove('hidden');
    // Add active class for CSS transition
    setTimeout(() => modal.classList.add('active'), 10);
}

/**
 * Close page modal
 */
function closePageModal() {
    const modal = document.getElementById('pageModal');
    modal.classList.remove('active');
    setTimeout(() => modal.classList.add('hidden'), 300);
}

/**
 * Handle page form submission
 */
async function handlePageSubmit(e) {
    e.preventDefault();

    const form = e.target;
    const formData = new FormData(form);
    const pageId = formData.get('pageId');
    const isEdit = !!pageId;

    // Clear previous errors
    UIUtils.clearFormErrors(form);

    // Validate form
    if (!validatePageForm(formData)) {
        return;
    }

    // Show loading
    const saveBtn = document.getElementById('saveBtn');
    UIUtils.showLoading(saveBtn, true);
    saveBtn.textContent = isEdit ? 'Updating...' : 'Creating...';

    try {
        const pageData = {
            key: formData.get('pageKey').trim(),
            description: formData.get('pageDescription').trim()
        };

        let response;
        if (isEdit) {
            // For edit, we would need to add a PUT endpoint
            response = await api.put(`/registry/pages/${pageId}`, pageData);
        } else {
            response = await api.post('/registry/pages', pageData);
        }

        if (response.success) {
            UIUtils.showToast(
                isEdit ? 'Page updated successfully' : 'Page created successfully',
                'success'
            );
            closePageModal();
            loadPages(currentPage);
        } else {
            throw new Error(response.message || 'Failed to save page');
        }
    } catch (error) {
        console.error('Error saving page:', error);

        // Handle validation errors
        if (error.message.includes('key')) {
            UIUtils.setFormError(document.getElementById('pageKey'), 'Page with this key already exists');
        } else if (error.message.includes('description')) {
            UIUtils.setFormError(document.getElementById('pageDescription'), 'Description is invalid');
        } else {
            UIUtils.showToast(error.message || 'Failed to save page', 'error');
        }
    } finally {
        UIUtils.showLoading(saveBtn, false);
        saveBtn.textContent = 'Save Page';
    }
}

/**
 * Validate page form
 */
function validatePageForm(formData) {
    let isValid = true;

    // Page key
    const pageKey = formData.get('pageKey').trim();
    if (!pageKey) {
        UIUtils.setFormError(document.getElementById('pageKey'), 'Page key is required');
        isValid = false;
    } else if (pageKey.length > 100) {
        UIUtils.setFormError(document.getElementById('pageKey'), 'Page key must not exceed 100 characters');
        isValid = false;
    } else if (!/^[a-zA-Z][a-zA-Z0-9_-]*$/.test(pageKey)) {
        UIUtils.setFormError(document.getElementById('pageKey'), 'Page key must start with a letter and contain only letters, numbers, underscores, and hyphens');
        isValid = false;
    }

    // Description
    const pageDescription = formData.get('pageDescription').trim();
    if (!pageDescription) {
        UIUtils.setFormError(document.getElementById('pageDescription'), 'Description is required');
        isValid = false;
    } else if (pageDescription.length > 200) {
        UIUtils.setFormError(document.getElementById('pageDescription'), 'Description must not exceed 200 characters');
        isValid = false;
    }

    return isValid;
}

/**
 * View elements for a page
 */
function viewElements(pageId) {
    window.location.href = `elements.html?pageId=${pageId}`;
}

/**
 * Edit page
 */
function editPage(pageId) {
    openPageModal(pageId);
}

/**
 * Delete page
 */
async function deletePage(pageId) {
    const confirmed = await UIUtils.confirm(
        'This will permanently delete the page and all its associated elements. This action cannot be undone.',
        'Delete Page'
    );

    if (!confirmed) return;

    try {
        const response = await api.delete(`/registry/pages/${pageId}`);

        if (response.success) {
            UIUtils.showToast('Page deleted successfully', 'success');
            loadPages(currentPage);
        } else {
            throw new Error(response.message || 'Failed to delete page');
        }
    } catch (error) {
        UIUtils.showToast(error.message || 'Failed to delete page', 'error');
    }
}

// Make functions globally available
window.viewElements = viewElements;
window.editPage = editPage;
window.deletePage = deletePage;
window.openPageModal = openPageModal;
