// Keep the production startup command portable to Windows PowerShell and cmd.exe.
process.env.NODE_ENV = 'production';
require('dotenv').config({ path: '.env.local' });
require('dotenv').config({ path: '.env' });
require('../dist/server/main.js');
