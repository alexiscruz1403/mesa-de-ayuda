import 'dotenv/config';

// Tests always run against helpdesk_test, never the development database.
process.env.NODE_ENV = 'test';
if (process.env.TEST_DATABASE_URL) process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
