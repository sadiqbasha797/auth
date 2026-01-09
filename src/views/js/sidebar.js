/**
 * Shared Sidebar Component
 * Handles sidebar navigation, toggle, and user info loading
 */

class SidebarComponent {
    constructor() {
        this.currentPage = this.detectCurrentPage();
    }

    /**
     * Detect current page from URL
     */
    detectCurrentPage() {
        const path = window.location.pathname;
        if (path.includes('users.html')) return 'users';
        if (path.includes('roles.html')) return 'roles';
        if (path.includes('permissions.html')) return 'permissions';
        if (path.includes('registry.html')) return 'registry';
        if (path.includes('dashboard.html')) return 'dashboard';
        return 'users';
    }

    /**
     * Initialize sidebar
     */
    init() {
        this.initToggle();
        this.initNavigation();
        this.initLogout();
        this.setActiveNavItem();
    }

    /**
     * Initialize sidebar toggle
     */
    initToggle() {
        const toggleBtn = document.getElementById('sidebarToggle');
        const sidebar = document.getElementById('sidebar');
        
        if (toggleBtn && sidebar) {
            toggleBtn.addEventListener('click', function() {
                sidebar.classList.toggle('open');
            });
        }
    }

    /**
     * Initialize navigation links
     */
    initNavigation() {
        document.querySelectorAll('.nav-item[data-page]').forEach(item => {
            item.addEventListener('click', (e) => {
                e.preventDefault();
                const targetPage = item.dataset.page;
                this.navigateTo(targetPage);
            });
        });
    }

    /**
     * Navigate to target page
     */
    navigateTo(targetPage) {
        const pageMap = {
            'users': 'users.html',
            'roles': 'roles.html',
            'permissions': 'permissions.html',
            'registry': 'registry.html',
            'dashboard': 'dashboard.html'
        };

        const targetUrl = pageMap[targetPage];
        if (targetUrl) {
            window.location.href = targetUrl;
        }
    }

    /**
     * Set active navigation item
     */
    setActiveNavItem() {
        document.querySelectorAll('.nav-item').forEach(item => {
            item.classList.remove('active');
            if (item.dataset.page === this.currentPage) {
                item.classList.add('active');
            }
        });
    }

    /**
     * Initialize logout button
     */
    initLogout() {
        const logoutBtn = document.getElementById('logoutBtn');
        if (logoutBtn) {
            logoutBtn.addEventListener('click', () => this.handleLogout());
        }
    }

    /**
     * Handle logout
     */
    async handleLogout() {
        const confirmed = await UIUtils.confirm('Are you sure you want to logout?', 'Logout');
        
        if (!confirmed) return;

        try {
            await api.post('/auth/logout');
        } catch (error) {
            console.error('Logout error:', error);
        } finally {
            api.setToken(null);
            api.setRefreshToken(null);
            localStorage.removeItem('admin_user');
            localStorage.removeItem('admin_refresh_token');
            window.location.href = 'login.html';
        }
    }

    /**
     * Load user info into sidebar
     */
    async loadUserInfo() {
        const userNameEl = document.getElementById('userName');
        const userAvatarEl = document.getElementById('userAvatar');
        const userRoleEl = document.getElementById('userRole');

        try {
            const userData = JSON.parse(localStorage.getItem('admin_user') || '{}');

            if (userNameEl && userAvatarEl) {
                if (userData.firstName && userData.lastName) {
                    const fullName = `${userData.firstName} ${userData.lastName}`;
                    userNameEl.textContent = fullName;
                    userAvatarEl.textContent = UIUtils.getInitials(fullName);
                } else {
                    userNameEl.textContent = 'Admin User';
                    userAvatarEl.textContent = 'A';
                }
            }

            if (userRoleEl && userData.role) {
                userRoleEl.textContent = userData.role.charAt(0).toUpperCase() + userData.role.slice(1);
            }
        } catch (error) {
            console.error('Error loading user info:', error);
        }
    }
}

// Create global instance
const sidebar = new SidebarComponent();

// Initialize on DOM ready
document.addEventListener('DOMContentLoaded', function() {
    sidebar.init();
    sidebar.loadUserInfo();
});

// Export for global access
window.sidebar = sidebar;
window.SidebarComponent = SidebarComponent;
