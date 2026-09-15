module.exports = {
  apps: [{
    name: 'authority-outreach',
    script: 'server.js',
    cwd: '/home/setupinbahrain/apps/authority-outreach',
    instances: 1,
    exec_mode: 'fork',
    autorestart: true,
    max_memory_restart: '400M',
    env_production: {
      NODE_ENV: 'production',
      HOST: '127.0.0.1',
      PORT: '4720',
      BASE_PATH: '/authority',
      DATAFORSEO_LIVE: 'false',
    },
  }],
};
