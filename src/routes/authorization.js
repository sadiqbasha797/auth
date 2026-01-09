const express = require('express');
const registryRoutes = require('./registry');
const roleRoutes = require('./roles');
const permissionRoutes = require('./permissions');
const permissionBulkRoutes = require('./permissionsBulk');

const router = express.Router();

// Mount all authorization routes
router.use('/registry', registryRoutes);
router.use('/roles', roleRoutes);
router.use('/permissions', permissionRoutes);
router.use('/permissions', permissionBulkRoutes);

module.exports = router;