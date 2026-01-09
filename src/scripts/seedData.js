/**
 * Database Seeding Script
 * Registers sample users, pages, elements, and roles
 * 
 * Usage: node src/scripts/seedData.js
 */

require('dotenv').config();
const mongoose = require('mongoose');
const bcrypt = require('bcrypt');
const { logger } = require('../utils/logger');

// Import models
const User = require('../models/User');
const Page = require('../models/Page');
const Element = require('../models/Element');
const Role = require('../models/Role');

// Sample data configurations
const samplePages = [
  { key: 'dashboard', description: 'Main dashboard page' },
  { key: 'users', description: 'User management page' },
  { key: 'settings', description: 'Application settings page' },
  { key: 'reports', description: 'Reports and analytics page' },
  { key: 'profile', description: 'User profile page' }
];

const sampleElements = [
  // Dashboard elements
  { key: 'welcome-banner', description: 'Welcome message banner' },
  { key: 'stats-cards', description: 'Statistics overview cards' },
  { key: 'recent-activity', description: 'Recent activity feed' },
  { key: 'quick-actions', description: 'Quick action buttons' },
  
  // Users page elements
  { key: 'user-table', description: 'User listing table' },
  { key: 'add-user-btn', description: 'Add new user button' },
  { key: 'search-box', description: 'User search input' },
  { key: 'filter-dropdown', description: 'Role filter dropdown' },
  
  // Settings page elements
  { key: 'general-settings', description: 'General settings form' },
  { key: 'security-settings', description: 'Security settings form' },
  { key: 'notification-settings', description: 'Notification preferences' },
  { key: 'theme-toggle', description: 'Dark/light theme toggle' },
  
  // Reports page elements
  { key: 'report-chart', description: 'Data visualization chart' },
  { key: 'export-btn', description: 'Export report button' },
  { key: 'date-range-picker', description: 'Date range selector' },
  
  // Profile page elements
  { key: 'profile-info', description: 'User information display' },
  { key: 'edit-profile-btn', description: 'Edit profile button' },
  { key: 'password-change', description: 'Password change form' }
];

const sampleRoles = [
  {
    name: 'super-admin',
    description: 'Full system access with all permissions',
    isSystemRole: true
  },
  {
    name: 'admin',
    description: 'Administrative access to most features',
    isSystemRole: true
  },
  {
    name: 'moderator',
    description: 'Content moderation and user management',
    isSystemRole: true
  },
  {
    name: 'user',
    description: 'Standard user with basic access',
    isSystemRole: true
  }
];

const sampleUsers = [
  {
    username: 'superadmin',
    email: 'superadmin@example.com',
    password: 'SuperAdmin@123',
    role: 'super-admin',
    status: 'active'
  },
  {
    username: 'admin',
    email: 'admin@example.com',
    password: 'Admin@123',
    role: 'admin',
    status: 'active'
  },
  {
    username: 'moderator',
    email: 'moderator@example.com',
    password: 'Moderator@123',
    role: 'moderator',
    status: 'active'
  },
  {
    username: 'johndoe',
    email: 'johndoe@example.com',
    password: 'User@123',
    role: 'user',
    status: 'active'
  },
  {
    username: 'janedoe',
    email: 'janedoe@example.com',
    password: 'User@123',
    role: 'user',
    status: 'active'
  }
];

/**
 * Connect to MongoDB
 */
const connectDB = async () => {
  try {
    const mongoUri = process.env.MONGODB_URI || 'mongodb://localhost:27017/authsystem';
    await mongoose.connect(mongoUri, {
      useNewUrlParser: true,
      useUnifiedTopology: true
    });
    logger.info('MongoDB connected for seeding');
  } catch (error) {
    logger.error('MongoDB connection failed', { error: error.message });
    process.exit(1);
  }
};

/**
 * Seed Roles
 */
const seedRoles = async () => {
  logger.info('Seeding roles...');
  const createdRoles = [];
  
  for (const roleData of sampleRoles) {
    try {
      const existingRole = await Role.findOne({ name: roleData.name });
      
      if (existingRole) {
        logger.info(`Role "${roleData.name}" already exists, skipping...`);
        createdRoles.push(existingRole);
      } else {
        const role = new Role({
          name: roleData.name,
          description: roleData.description,
          permissions: {
            pages: []
          }
        });
        await role.save();
        logger.info(`Role "${roleData.name}" created successfully`);
        createdRoles.push(role);
      }
    } catch (error) {
      logger.error(`Failed to create role "${roleData.name}"`, { error: error.message });
    }
  }
  
  return createdRoles;
};

/**
 * Seed Pages
 */
const seedPages = async () => {
  logger.info('Seeding pages...');
  const createdPages = [];
  
  for (const pageData of samplePages) {
    try {
      const existingPage = await Page.findOne({ key: pageData.key });
      
      if (existingPage) {
        logger.info(`Page "${pageData.key}" already exists, skipping...`);
        createdPages.push(existingPage);
      } else {
        const page = new Page({
          key: pageData.key,
          description: pageData.description
        });
        await page.save();
        logger.info(`Page "${pageData.key}" created successfully`);
        createdPages.push(page);
      }
    } catch (error) {
      logger.error(`Failed to create page "${pageData.key}"`, { error: error.message });
    }
  }
  
  return createdPages;
};

/**
 * Seed Elements
 */
const seedElements = async (pages) => {
  logger.info('Seeding elements...');
  const createdElements = [];
  
  // Group elements by page (first 4 for dashboard, next 4 for users, etc.)
  const elementsPerPage = 4;
  
  for (let i = 0; i < sampleElements.length; i++) {
    try {
      const elementData = sampleElements[i];
      const pageIndex = Math.min(Math.floor(i / elementsPerPage), pages.length - 1);
      const page = pages[pageIndex];
      
      if (!page) {
        logger.warn(`No page found for element "${elementData.key}", skipping...`);
        continue;
      }
      
      const existingElement = await Element.findOne({ page_id: page._id, key: elementData.key });
      
      if (existingElement) {
        logger.info(`Element "${elementData.key}" already exists on page "${page.key}", skipping...`);
        createdElements.push(existingElement);
      } else {
        const element = new Element({
          page_id: page._id,
          key: elementData.key,
          description: elementData.description
        });
        await element.save();
        logger.info(`Element "${elementData.key}" created successfully on page "${page.key}"`);
        createdElements.push(element);
      }
    } catch (error) {
      logger.error(`Failed to create element "${elementData.key}"`, { error: error.message });
    }
  }
  
  return createdElements;
};

/**
 * Seed Users
 */
const seedUsers = async (roles) => {
  logger.info('Seeding users...');
  const createdUsers = [];
  
  // Create role ID mapping
  const roleMap = {};
  for (const role of roles) {
    roleMap[role.name] = role._id;
  }
  
  for (const userData of sampleUsers) {
    try {
      const existingUser = await User.findOne({ 
        $or: [{ username: userData.username }, { email: userData.email }] 
      });
      
      if (existingUser) {
        logger.info(`User "${userData.username}" already exists, skipping...`);
        createdUsers.push(existingUser);
      } else {
        // Hash password
        const salt = await bcrypt.genSalt(10);
        const passwordHash = await bcrypt.hash(userData.password, salt);
        
        const user = new User({
          username: userData.username,
          email: userData.email,
          password_hash: passwordHash,
          role: userData.role,
          role_id: roleMap[userData.role] || null,
          status: userData.status
        });
        
        await user.save();
        logger.info(`User "${userData.username}" created successfully`);
        createdUsers.push(user);
      }
    } catch (error) {
      logger.error(`Failed to create user "${userData.username}"`, { error: error.message });
    }
  }
  
  return createdUsers;
};

/**
 * Update Role Permissions (assign page access to roles)
 */
const updateRolePermissions = async (roles, pages, elements) => {
  logger.info('Updating role permissions...');
  
  // Get super-admin role
  const superAdminRole = roles.find(r => r.name === 'super-admin');
  if (superAdminRole) {
    superAdminRole.permissions.pages = pages.map(page => ({
      page_id: page._id,
      access: true,
      elements: elements.filter(e => e.page_id.toString() === page._id.toString()).map(e => e._id)
    }));
    await superAdminRole.save();
    logger.info('Super admin role permissions updated');
  }
  
  // Get admin role
  const adminRole = roles.find(r => r.name === 'admin');
  if (adminRole) {
    adminRole.permissions.pages = pages.map(page => ({
      page_id: page._id,
      access: true,
      elements: elements.filter(e => e.page_id.toString() === page._id.toString()).map(e => e._id)
    }));
    await adminRole.save();
    logger.info('Admin role permissions updated');
  }
  
  // Get moderator role
  const moderatorRole = roles.find(r => r.name === 'moderator');
  if (moderatorRole) {
    // Moderators get access to dashboard, users, and reports
    const modPages = pages.filter(p => ['dashboard', 'users', 'reports'].includes(p.key));
    moderatorRole.permissions.pages = modPages.map(page => ({
      page_id: page._id,
      access: true,
      elements: elements.filter(e => e.page_id.toString() === page._id.toString()).map(e => e._id)
    }));
    await moderatorRole.save();
    logger.info('Moderator role permissions updated');
  }
  
  // Get user role
  const userRole = roles.find(r => r.name === 'user');
  if (userRole) {
    // Regular users only get access to dashboard and profile
    const userPages = pages.filter(p => ['dashboard', 'profile'].includes(p.key));
    userRole.permissions.pages = userPages.map(page => ({
      page_id: page._id,
      access: true,
      elements: elements.filter(e => e.page_id.toString() === page._id.toString()).map(e => e._id)
    }));
    await userRole.save();
    logger.info('User role permissions updated');
  }
};

/**
 * Main seeding function
 */
const seedDatabase = async () => {
  try {
    // Connect to database
    await connectDB();
    
    logger.info('='.repeat(50));
    logger.info('Starting database seeding...');
    logger.info('='.repeat(50));
    
    // Seed data in order (roles first, then pages, then elements, then users)
    const roles = await seedRoles();
    const pages = await seedPages();
    const elements = await seedElements(pages);
    const users = await seedUsers(roles);
    
    // Update role permissions after all data is created
    await updateRolePermissions(roles, pages, elements);
    
    logger.info('='.repeat(50));
    logger.info('Seeding completed successfully!');
    logger.info(`  - Created/Verified ${roles.length} roles`);
    logger.info(`  - Created/Verified ${pages.length} pages`);
    logger.info(`  - Created/Verified ${elements.length} elements`);
    logger.info(`  - Created/Verified ${users.length} users`);
    logger.info('='.repeat(50));
    
    // Print login credentials for testing
    logger.info('Test credentials:');
    logger.info('  superadmin@/SuperAdmin@123 (super-admin)');
    logger.info('  admin@/Admin@123 (admin)');
    logger.info('  moderator@/Moderator@123 (moderator)');
    logger.info('  johndoe@/User@123 (user)');
    
  } catch (error) {
    logger.error('Seeding failed', { error: error.message, stack: error.stack });
  } finally {
    // Close database connection
    await mongoose.connection.close();
    logger.info('Database connection closed');
    process.exit(0);
  }
};

// Run the seeding
seedDatabase();
