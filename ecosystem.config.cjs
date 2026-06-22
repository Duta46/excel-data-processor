const { config } = require('dotenv');

// Load environment variables from .env file
const envConfig = config({ path: '.env' }).parsed;

// Helper function to get environment variable with fallback
const getEnvVar = (key, fallback) => envConfig?.[key] || fallback;

module.exports = {
  apps: [
    {
      name: 'sapa-frontend',
      script: 'node_modules/serve/build/main.js',
      args: ['-s', 'dist', '-l', getEnvVar('FRONTEND_SERVE_PORT', 4173)],
      instances: 1,
      exec_mode: 'fork',
      watch: false,
      max_memory_restart: '200M',
      env: {
        NODE_ENV: 'production',
        ...envConfig
      },
      error_file: './logs/frontend-err.log',
      out_file: './logs/frontend-out.log',
      log_file: './logs/frontend.log',
      time: true
    },
    {
      name: 'sapa-auth',
      script: 'server/auth-server.js',
      instances: 1,
      exec_mode: 'fork',
      watch: false,
      max_memory_restart: '200M',
      env: {
        NODE_ENV: 'production',
        AUTH_SERVER_PORT: getEnvVar('AUTH_SERVER_PORT', 3002),
        // Pass all environment variables to the server
        ...envConfig
      },
      error_file: './logs/auth-err.log',
      out_file: './logs/auth-out.log',
      log_file: './logs/auth.log',
      time: true
    },
    {
      name: 'sapa-activity',
      script: 'server/activity-upload-server.js',
      instances: 1,
      exec_mode: 'fork',
      watch: false,
      max_memory_restart: '200M',
      env: {
        NODE_ENV: 'production',
        ACTIVITY_SERVER_PORT: getEnvVar('ACTIVITY_SERVER_PORT', 3001),
        // Pass all environment variables to the server
        ...envConfig
      },
      error_file: './logs/activity-err.log',
      out_file: './logs/activity-out.log',
      log_file: './logs/activity.log',
      time: true
    },
    {
      name: 'sapa-wa',
      script: 'server/webhook-server.js',
      instances: 1,
      exec_mode: 'fork',
      watch: false,
      max_memory_restart: '200M',
      env: {
        NODE_ENV: 'production',
        WHATSAPP_SERVER_PORT: getEnvVar('WHATSAPP_SERVER_PORT', 3003),
        ...envConfig
      },
      error_file: './logs/webhook-err.log',
      out_file: './logs/webhook-out.log',
      log_file: './logs/webhook.log',
      time: true
    },
    {
      name: 'sapa-data',
      script: 'server/data-server.js',
      instances: 1,
      exec_mode: 'fork',
      watch: false,
      max_memory_restart: '200M',
      env: {
        NODE_ENV: 'production',
        DATA_SERVER_PORT: getEnvVar('DATA_SERVER_PORT', 3004),
        ...envConfig
      },
      error_file: './logs/data-err.log',
      out_file: './logs/data-out.log',
      log_file: './logs/data.log',
      time: true
    }
  ]
};
