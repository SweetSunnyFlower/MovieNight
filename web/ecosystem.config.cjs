const path = require("node:path")

const configFile = path.resolve(
  process.env.CONFIG_FILE || path.join(__dirname, "config.yaml"),
)

module.exports = {
  apps: [
    {
      name: "movie-night-admin",
      script: "./web-server",
      args: `-config "${configFile}"`,
      cwd: __dirname,
      interpreter: "none",
      exec_mode: "fork",
      instances: 1,
      autorestart: true,
      watch: false,
      restart_delay: 3000,
      kill_timeout: 15000,
      min_uptime: "10s",
      max_restarts: 10,
      time: true,
      merge_logs: true,
      out_file: "./logs/movie-night-admin.out.log",
      error_file: "./logs/movie-night-admin.err.log",
      env: {
        NODE_ENV: "production",
      },
    },
  ],
}
