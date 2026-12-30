// Temporary local-only mode for exercising the UI without entering credentials.
// The auth service ignores this flag whenever NODE_ENV is production.
process.env.NODE_ENV = 'development';
process.env.LOCAL_AUTH_DISABLED = 'true';
require('dotenv').config({ path: '.env.local' });
require('dotenv').config({ path: '.env' });
require('../dist/server/main.js');
