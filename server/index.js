require('dotenv').config();
const express = require('express');
const cors = require('cors');
const apiRoutes = require('./routes/api');
const { handleError } = require('./utils/errors');

// Fail fast instead of running with an unusable / guessable signing key.
if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
  console.error('FATAL: JWT_SECRET must be set in server/.env and be at least 32 characters. See .env.example.');
  process.exit(1);
}

const app = express();
const DEFAULT_PORT = Number(process.env.PORT) || 5005;

// Only the configured front-end origin(s) may call the API from a browser.
const allowedOrigins = (process.env.CORS_ORIGIN || 'http://localhost:5173')
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean);
app.use(
  cors({
    origin(origin, cb) {
      // No Origin header = same-origin / curl / server-to-server; allow. Otherwise must be whitelisted.
      if (!origin || allowedOrigins.includes(origin)) return cb(null, true);
      return cb(new Error('Origin not allowed by CORS'));
    }
  })
);
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(express.json({ limit: '100kb' }));

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', service: 'ProductionFlow API', timestamp: new Date() });
});

app.use('/api', apiRoutes);

// Unknown API routes -> JSON 404 (instead of Express' HTML page)
app.use('/api', (req, res) => res.status(404).json({ error: 'Endpoint not found.' }));

// Last-resort error handler: malformed JSON, CORS rejections, anything unexpected.
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Malformed JSON body.' });
  if (err.type === 'entity.too.large') return res.status(413).json({ error: 'Request body too large.' });
  if (err.message === 'Origin not allowed by CORS') return res.status(403).json({ error: err.message });
  handleError(res, err);
});

function startServer(port, attemptsLeft = 10) {
  const server = app.listen(port, () => {
    console.log(`ProductionFlow server running on http://localhost:${port}`);
    if (port !== DEFAULT_PORT) {
      console.warn(
        `WARNING: running on ${port}, not ${DEFAULT_PORT}. The Vite dev proxy targets port ${DEFAULT_PORT}, ` +
          `so update client/vite.config.js or free port ${DEFAULT_PORT}.`
      );
    }
  });

  server.on('error', (error) => {
    if (error.code === 'EADDRINUSE' && attemptsLeft > 0) {
      console.warn(`Port ${port} is busy. Retrying on ${port + 1}...`);
      return startServer(port + 1, attemptsLeft - 1);
    }
    if (error.code === 'EADDRINUSE') {
      console.error(`No available port found after ${port}.`);
      process.exit(1);
    }
    throw error;
  });
}

startServer(DEFAULT_PORT);
