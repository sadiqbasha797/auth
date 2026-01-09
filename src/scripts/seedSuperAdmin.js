/**
 * Seed Super Admin User Script
 * Run this script to create a superadmin user in the database
 *
 * Usage: node src/scripts/seedSuperAdmin.js
 */

const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
require('dotenv').config();

// Use the actual User model
const User = require('../models/User');

async function seedSuperAdmin() {
  try {
    // Connect to MongoDB
    const mongoUri = process.env.MONGODB_URI || process.env.MONGO_URI;
    if (!mongoUri) {
      console.error('Error: MONGODB_URI not found in environment variables');
      process.exit(1);
    }

    console.log('Connecting to MongoDB...');
    await mongoose.connect(mongoUri);
    console.log('Connected to MongoDB successfully');

    // Superadmin credentials
    const superAdminData = {
      username: 'superadmin',
      email: 'superadmin@example.com',
      password: 'SuperAdmin123!@#',
      role: 'super-admin',
      status: 'active'
    };

    // Check if superadmin already exists
    const existingUser = await User.findOne({ email: superAdminData.email.toLowerCase() });
    if (existingUser) {
      console.log('Super Admin user already exists!');
      console.log('Email:', existingUser.email);
      console.log('Role:', existingUser.role);
      console.log('Status:', existingUser.status);
      
      // Update existing user to super-admin if needed
      if (existingUser.role !== 'super-admin') {
        existingUser.role = 'super-admin';
        existingUser.status = 'active';
        await existingUser.save();
        console.log('Updated existing user to super-admin role');
      }
    } else {
      // Hash password
      console.log('Hashing password...');
      const salt = await bcrypt.genSalt(12);
      const hashedPassword = await bcrypt.hash(superAdminData.password, salt);

      // Create superadmin user
      const superAdmin = new User({
        username: superAdminData.username,
        email: superAdminData.email.toLowerCase(),
        password_hash: hashedPassword,
        role: superAdminData.role,
        status: superAdminData.status
      });

      await superAdmin.save();
      console.log('Super Admin user created successfully!');
      console.log('Email:', superAdmin.email);
      console.log('Role:', superAdmin.role);
      console.log('Status:', superAdmin.status);
    }

    console.log('\n--- Super Admin Login Credentials ---');
    console.log('Email: superadmin@example.com');
    console.log('Password: SuperAdmin123!@#');
    console.log('--------------------------------------\n');

  } catch (error) {
    console.error('Error seeding super admin:', error.message);
    process.exit(1);
  } finally {
    await mongoose.disconnect();
    console.log('Disconnected from MongoDB');
  }
}

// Run the seed function
seedSuperAdmin();
