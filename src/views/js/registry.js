/**
 * Registry management page - Combined Pages and Elements management
 */

let pages = [];
let elements = [];
let selectedPageId = null;
let currentPage = 1;
let elementsCurrentPage = 1;

document.addEventListener('DOMContentLoaded', function() {
    initializeRegistryPage();
});

function initializeRegistryPage() {
    // Check authentication
    checkAuthentication();

    // Initialize UI
    initializeUI();

    // Load pages
    loadPages();
}

/**
 * Check if user is authenticated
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
    
    // Check if user has admin role
    if (userRole !== 'super-admin' && userRole !== 'admin') {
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
    // Add page button
    const addPageBtn = document.getElementById('addPageBtn');
    if (addPageBtn) addPageBtn.addEventListener('click', () => openPageModal());
    
    const refreshPagesBtn = document.getElementById('refreshPagesBtn');
    if (refreshPagesBtn) refreshPagesBtn.addEventListener('click', () => loadPages());

    // Page form
    const pageModalClose = document.getElementById('pageModalClose');
    if (pageModalClose) pageModalClose.addEventListener('click', closePageModal);
    
    const pageCancelBtn = document.getElementById('pageCancelBtn');
    if (pageCancelBtn) pageCancelBtn.addEventListener('click', closePageModal);
    
    const pageForm = document.getElementById('pageForm');
    if (pageForm) pageForm.addEventListener('submit', handlePageSubmit);

    // Page search
    const pagesSearchInput = document.getElementById('pagesSearchInput');
    if (pagesSearchInput) pagesSearchInput.addEventListener('input', UIUtils.debounce(handlePagesSearch, 300));

    // Add element button
    const addElementBtn = document.getElementById('addElementBtn');
    if (addElementBtn) addElementBtn.addEventListener('click', () => openElementModal());

    // Element search
    const elementsSearchInput = document.getElementById('elementsSearchInput');
    if (elementsSearchInput) elementsSearchInput.addEventListener('input', UIUtils.debounce(handleElementsSearch, 300));

    // Element form
    const elementModalClose = document.getElementById('elementModalClose');
    if (elementModalClose) elementModalClose.addEventListener('click', closeElementModal);
    
    const elementCancelBtn = document.getElementById('elementCancelBtn');
    if (elementCancelBtn) elementCancelBtn.addEventListener('click', closeElementModal);
    
    const elementForm = document.getElementById('elementForm');
    if (elementForm) elementForm.addEventListener('submit', handleElementSubmit);

    // Close modals on overlay click
    const pageModal = document.getElementById('pageModal');
    if (pageModal) pageModal.addEventListener('click', function(e) {
        if (e.target === this) closePageModal();
    });
    
    const elementModal = document.getElementById('elementModal');
    if (elementModal) elementModal.addEventListener('click', function(e) {
        if (e.target === this) closeElementModal();
    });
}

/**
 * Load all pages
 */
async function loadPages() {
    showPagesLoading();

    try {
        const response = await api.get('/registry/pages');
        
        if (response.success) {
            pages = response.data || [];
            renderPages(pages);
            
            // Auto-select first page if available
            if (pages.length > 0 && !selectedPageId) {
                selectPage(pages[0]._id);
            }
        } else {
            throw new Error(response.message || 'Failed to load pages');
        }
    } catch (error) {
        console.error('Error loading pages:', error);
        showPagesError();
    }
}

/**
 * Render pages list
 */
function renderPages(pagesList) {
    const container = document.getElementById('pagesList');
    
    if (pagesList.length === 0) {
        document.getElementById('pagesList').innerHTML = '';
        document.getElementById('pagesEmptyState').classList.remove('hidden');
        document.getElementById('pagesLoadingState').classList.add('hidden');
        return;
    }

    document.getElementById('pagesEmptyState').classList.add('hidden');
    document.getElementById('pagesLoadingState').classList.add('hidden');
    document.getElementById('pagesList').classList.remove('hidden');

    container.innerHTML = pagesList.map(page => `
        <div class="page-item ${selectedPageId === page._id ? 'active' : ''}" 
             data-page-id="${page._id}">
            <div style="display: flex; justify-content: space-between; align-items: center;">
                <div>
                    <div class="page-item-key">
                        ${UIUtils.escapeHtml(page.key)}
                    </div>
                    <div class="page-item-description">
                        ${UIUtils.escapeHtml(page.description)}
                    </div>
                </div>
                <div class="flex gap-xs" data-page-id="${page._id}">
                    <button class="btn btn-ghost btn-sm page-edit-btn" title="Edit page">
                        <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor" width="16" height="16">
                            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
                        </svg>
                    </button>
                    <button class="btn btn-ghost btn-sm page-delete-btn" title="Delete page" style="color: var(--error);">
                        <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor" width="16" height="16">
                            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                        </svg>
                    </button>
                </div>
            </div>
        </div>
    `).join('');

    // Add event delegation for page actions
    container.querySelectorAll('.page-item').forEach(item => {
        item.addEventListener('click', (e) => {
            // Don't trigger if clicking on buttons
            if (e.target.closest('.page-edit-btn') || e.target.closest('.page-delete-btn')) return;
            selectPage(item.dataset.pageId);
        });
    });
    
    container.querySelectorAll('.page-edit-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            const pageId = btn.closest('[data-page-id]').dataset.pageId;
            openPageModal(pageId);
        });
    });
    
    container.querySelectorAll('.page-delete-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            const pageId = btn.closest('[data-page-id]').dataset.pageId;
            deletePage(pageId);
        });
    });
}

/**
 * Select a page and load its elements
 */
function selectPage(pageId) {
    selectedPageId = pageId;
    const page = pages.find(p => p._id === pageId);
    
    if (page) {
        // Update UI
        document.getElementById('selectedPageKey').textContent = page.key;
        document.getElementById('elementsTitle').textContent = 'Elements';
        document.getElementById('addElementBtn').classList.remove('hidden');
        
        // Show elements panel
        document.getElementById('noPageSelectedState').classList.add('hidden');
        document.getElementById('elementsTableContainer').classList.remove('hidden');
        
        // Re-render pages to update active state
        renderPages(pages);
        
        // Load elements
        loadElements();
    }
}

/**
 * Load elements for selected page
 */
async function loadElements() {
    if (!selectedPageId) return;

    showElementsLoading();

    try {
        const response = await api.get(`/registry/pages/${selectedPageId}/elements`);
        
        if (response.success) {
            elements = response.data || [];
            renderElements(elements);
        } else {
            throw new Error(response.message || 'Failed to load elements');
        }
    } catch (error) {
        console.error('Error loading elements:', error);
        showElementsError(error.message);
    }
}

/**
 * Render elements table
 */
function renderElements(elementsList) {
    const tbody = document.getElementById('elementsTableBody');
    
    if (elementsList.length === 0) {
        document.getElementById('elementsLoadingState').classList.add('hidden');
        document.getElementById('elementsTableContainer').classList.add('hidden');
        document.getElementById('elementsEmptyState').classList.remove('hidden');
        return;
    }

    document.getElementById('elementsLoadingState').classList.add('hidden');
    document.getElementById('elementsEmptyState').classList.add('hidden');
    document.getElementById('elementsTableContainer').classList.remove('hidden');

    tbody.innerHTML = elementsList.map(element => `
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
            <td>
                <div class="flex gap-sm">
                    <button class="btn btn-ghost btn-sm element-edit-btn" title="Edit" style="color: var(--gray-600);">
                        <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor" width="16" height="16">
                            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
                        </svg>
                    </button>
                    <button class="btn btn-ghost btn-sm element-delete-btn" title="Delete" style="color: var(--error);">
                        <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor" width="16" height="16">
                            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                        </svg>
                    </button>
                </div>
            </td>
        </tr>
    `).join('');

    // Add event delegation for element actions
    tbody.querySelectorAll('.element-edit-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            const elementId = btn.closest('[data-element-id]').dataset.elementId;
            openElementModal(elementId);
        });
    });
    
    tbody.querySelectorAll('.element-delete-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            const elementId = btn.closest('[data-element-id]').dataset.elementId;
            deleteElement(elementId);
        });
    });
}

/**
 * Page Modal Functions
 */
function openPageModal(pageId = null) {
    const modal = document.getElementById('pageModal');
    const form = document.getElementById('pageForm');
    const title = document.getElementById('pageModalTitle');

    form.reset();
    UIUtils.clearFormErrors(form);

    if (pageId) {
        const page = pages.find(p => p._id === pageId);
        if (page) {
            title.textContent = 'Edit Page';
            document.getElementById('pageId').value = pageId;
            document.getElementById('pageKey').value = page.key;
            document.getElementById('pageDescription').value = page.description;
        }
    } else {
        title.textContent = 'Add Page';
        document.getElementById('pageId').value = '';
    }

    modal.classList.remove('hidden');
    // Add active class for CSS transition
    setTimeout(() => modal.classList.add('active'), 10);
}

function closePageModal() {
    const modal = document.getElementById('pageModal');
    modal.classList.remove('active');
    setTimeout(() => modal.classList.add('hidden'), 300);
}

async function handlePageSubmit(e) {
    e.preventDefault();

    const form = e.target;
    const formData = new FormData(form);
    const pageId = formData.get('pageId');
    const isEdit = !!pageId;

    UIUtils.clearFormErrors(form);

    // Validate
    const pageKey = formData.get('pageKey').trim();
    const pageDescription = formData.get('pageDescription').trim();
    let isValid = true;

    if (!pageKey) {
        UIUtils.setFormError(document.getElementById('pageKey'), 'Page key is required');
        isValid = false;
    } else if (pageKey.length > 100) {
        UIUtils.setFormError(document.getElementById('pageKey'), 'Page key must not exceed 100 characters');
        isValid = false;
    }

    if (!pageDescription) {
        UIUtils.setFormError(document.getElementById('pageDescription'), 'Description is required');
        isValid = false;
    } else if (pageDescription.length > 200) {
        UIUtils.setFormError(document.getElementById('pageDescription'), 'Description must not exceed 200 characters');
        isValid = false;
    }

    if (!isValid) return;

    // Show loading
    const saveBtn = document.getElementById('pageSaveBtn');
    UIUtils.showLoading(saveBtn, true);
    saveBtn.textContent = isEdit ? 'Updating...' : 'Creating...';

    try {
        const pageData = {
            key: pageKey,
            description: pageDescription
        };

        let response;
        if (isEdit) {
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
            loadPages();
        } else {
            throw new Error(response.message || 'Failed to save page');
        }
    } catch (error) {
        console.error('Error saving page:', error);
        if (error.message.includes('key')) {
            UIUtils.setFormError(document.getElementById('pageKey'), 'Page with this key already exists');
        } else {
            UIUtils.showToast(error.message || 'Failed to save page', 'error');
        }
    } finally {
        UIUtils.showLoading(saveBtn, false);
        saveBtn.textContent = 'Save Page';
    }
}

/**
 * Delete page
 */
async function deletePage(pageId) {
    const confirmed = await UIUtils.confirm(
        'This will permanently delete this page and all its elements. This action cannot be undone.',
        'Delete Page'
    );

    if (!confirmed) return;

    try {
        const response = await api.delete(`/registry/pages/${pageId}`);

        if (response.success) {
            UIUtils.showToast('Page deleted successfully', 'success');
            
            // If deleted page was selected, clear selection
            if (selectedPageId === pageId) {
                selectedPageId = null;
                document.getElementById('selectedPageKey').textContent = '';
                document.getElementById('addElementBtn').classList.add('hidden');
                document.getElementById('elementsTableContainer').classList.add('hidden');
                document.getElementById('noPageSelectedState').classList.remove('hidden');
            }
            
            loadPages();
        } else {
            throw new Error(response.message || 'Failed to delete page');
        }
    } catch (error) {
        UIUtils.showToast(error.message || 'Failed to delete page', 'error');
    }
}

/**
 * Element Modal Functions
 */
function openElementModal(elementId = null) {
    const modal = document.getElementById('elementModal');
    const form = document.getElementById('elementForm');
    const title = document.getElementById('elementModalTitle');

    form.reset();
    UIUtils.clearFormErrors(form);

    if (elementId) {
        const element = elements.find(e => e._id === elementId);
        if (element) {
            title.textContent = 'Edit Element';
            document.getElementById('elementId').value = elementId;
            document.getElementById('elementKey').value = element.key;
            document.getElementById('elementDescription').value = element.description;
        }
    } else {
        title.textContent = 'Add Element';
        document.getElementById('elementId').value = '';
    }

    modal.classList.remove('hidden');
    // Add active class for CSS transition
    setTimeout(() => modal.classList.add('active'), 10);
}

function closeElementModal() {
    const modal = document.getElementById('elementModal');
    modal.classList.remove('active');
    setTimeout(() => modal.classList.add('hidden'), 300);
}

async function handleElementSubmit(e) {
    e.preventDefault();

    const form = e.target;
    const formData = new FormData(form);
    const elementId = formData.get('elementId');
    const isEdit = !!elementId;

    UIUtils.clearFormErrors(form);

    // Validate
    const elementKey = formData.get('elementKey').trim();
    const elementDescription = formData.get('elementDescription').trim();
    let isValid = true;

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

    if (!elementDescription) {
        UIUtils.setFormError(document.getElementById('elementDescription'), 'Description is required');
        isValid = false;
    } else if (elementDescription.length > 200) {
        UIUtils.setFormError(document.getElementById('elementDescription'), 'Description must not exceed 200 characters');
        isValid = false;
    }

    if (!isValid) return;

    // Show loading
    const saveBtn = document.getElementById('elementSaveBtn');
    UIUtils.showLoading(saveBtn, true);
    saveBtn.textContent = isEdit ? 'Updating...' : 'Creating...';

    try {
        const elementData = {
            page_id: selectedPageId,
            key: elementKey,
            description: elementDescription
        };

        let response;
        if (isEdit) {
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
            loadElements();
        } else {
            throw new Error(response.message || 'Failed to save element');
        }
    } catch (error) {
        console.error('Error saving element:', error);
        if (error.message.includes('key')) {
            UIUtils.setFormError(document.getElementById('elementKey'), 'Element with this key already exists for this page');
        } else {
            UIUtils.showToast(error.message || 'Failed to save element', 'error');
        }
    } finally {
        UIUtils.showLoading(saveBtn, false);
        saveBtn.textContent = 'Save Element';
    }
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
            loadElements();
        } else {
            throw new Error(response.message || 'Failed to delete element');
        }
    } catch (error) {
        UIUtils.showToast(error.message || 'Failed to delete element', 'error');
    }
}

/**
 * Search handlers
 */
function handlePagesSearch(e) {
    const query = e.target.value.trim().toLowerCase();
    const filtered = pages.filter(page => 
        page.key.toLowerCase().includes(query) || 
        page.description.toLowerCase().includes(query)
    );
    renderPages(filtered);
}

function handleElementsSearch(e) {
    const query = e.target.value.trim().toLowerCase();
    const filtered = elements.filter(element => 
        element.key.toLowerCase().includes(query) || 
        element.description.toLowerCase().includes(query)
    );
    renderElements(filtered);
}

/**
 * UI State functions
 */
function showPagesLoading() {
    document.getElementById('pagesList').classList.add('hidden');
    document.getElementById('pagesEmptyState').classList.add('hidden');
    document.getElementById('pagesLoadingState').classList.remove('hidden');
}

function showPagesError() {
    document.getElementById('pagesList').classList.add('hidden');
    document.getElementById('pagesLoadingState').classList.add('hidden');
    document.getElementById('pagesEmptyState').classList.remove('hidden');
}

function showElementsLoading() {
    document.getElementById('elementsTableBody').innerHTML = '';
    document.getElementById('elementsTableContainer').classList.add('hidden');
    document.getElementById('elementsEmptyState').classList.add('hidden');
    document.getElementById('elementsLoadingState').classList.remove('hidden');
}

function showElementsError(message) {
    document.getElementById('elementsLoadingState').classList.add('hidden');
    document.getElementById('elementsEmptyState').classList.remove('hidden');
    document.querySelector('#elementsEmptyState .empty-state-title').textContent = 'Failed to load elements';
    document.querySelector('#elementsEmptyState .empty-state-description').textContent = message || 'Please try again later.';
}

// Make functions globally available
window.deletePage = deletePage;
window.deleteElement = deleteElement;
window.openPageModal = openPageModal;
window.openElementModal = openElementModal;
