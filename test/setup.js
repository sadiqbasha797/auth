// Jest test setup file
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

// Set test environment
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-jwt-secret-for-testing';
process.env.JWT_REFRESH_SECRET = 'test-refresh-secret-for-testing';
process.env.SUPER_ADMIN_ROLE_ID = '607d1f1e8c363445f8e5a1b2';
process.env.ADMIN_ROLE_IDS = '607d1f1e8c363445f8e5a1b2,607d1f1e8c363445f8e5a1b3';

let mongoServer;
let mongoServerReady = false;

// Setup before all tests
beforeAll(async () => {
  try {
    // Create in-memory MongoDB instance with longer timeout
    mongoServer = await MongoMemoryServer.create({
      instance: {
        launchTimeout: 120000, // 2 minutes for initial download
      }
    });
    const mongoUri = mongoServer.getUri();
    
    await mongoose.connect(mongoUri, {
      useNewUrlParser: true,
      useUnifiedTopology: true,
    });
    mongoServerReady = true;
  } catch (error) {
    console.warn('MongoDB Memory Server setup failed:', error.message);
    mongoServerReady = false;
  }
}, 180000); // 3 minutes timeout for beforeAll

// Cleanup after each test
afterEach(async () => {
  if (mongoServerReady) {
    const collections = mongoose.connection.collections;
    for (const key in collections) {
      await collections[key].deleteMany({});
    }
  }
});

// Cleanup after all tests
afterAll(async () => {
  if (mongoServerReady && mongoose.connection.readyState !== 0) {
    try {
      await mongoose.disconnect();
    } catch (e) {
      // Ignore disconnect errors
    }
  }
  if (mongoServer) {
    try {
      await mongoServer.stop();
    } catch (e) {
      // Ignore stop errors
    }
  }
}, 60000);

// Global test timeout
jest.setTimeout(60000);
