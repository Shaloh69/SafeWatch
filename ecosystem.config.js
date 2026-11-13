// SUPERSEDED 2026-11-13: production does not use pm2. The services run under NSSM, see
// deploy/server-pc/prod-services.ps1 and deploy/server-pc/README.md. Kept for history.
// pm2 process definitions for the Node/Next.js services on the host PC
// (SAFEWATCH_DESIGN_AND_HOSTING.md §4.4, DEPLOYMENT.md). AIserver stays on
// its existing start.bat (GPU/model-path concerns don't fit a generic pm2
// entry cleanly); MediaMTX stays in media-server/docker-compose.yml (already
// built in the camera-agent work). This covers just the three Node services.
//
// Each app's real JS entrypoint is invoked directly (not `npm run start`) --
// confirmed while building this that pm2 on Windows resolves `script: 'npm'`
// to npm.cmd and then tries to execute that batch file *as a Node script*
// (SyntaxError: Unexpected token ':' on the .cmd's first line), rather than
// running it through a shell. Pointing pm2 straight at next's CLI entry /
// APIserver's index.js sidesteps that entirely and works the same on Linux.
//
// Usage: pm2 start ecosystem.config.js
module.exports = {
  apps: [
    {
      name: 'safewatch-api',
      cwd: './server/APIserver',
      script: 'src/index.js',
      env: { NODE_ENV: 'production' },
    },
    {
      name: 'safewatch-admin',
      cwd: './client/adminConsole',
      script: 'node_modules/next/dist/bin/next',
      args: 'start -p 3000',
      env: { NODE_ENV: 'production' },
    },
    {
      name: 'safewatch-teacher',
      cwd: './client/teacherPortal',
      script: 'node_modules/next/dist/bin/next',
      args: 'start -p 3002',
      env: { NODE_ENV: 'production' },
    },
  ],
};
