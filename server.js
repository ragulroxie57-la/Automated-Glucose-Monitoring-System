// server.js
// Simple Express backend for glucose readings
// Supports optional MongoDB (MONGO_URI env) via Mongoose; falls back to in-memory store.

const express = require('express');
const cors = require('cors');
const bodyParser = require('body-parser');
const path = require('path');
const crypto = require('crypto');

const app = express();
app.use(cors());
app.use(bodyParser.json());

// Serve frontend static files (index.html is in the parent folder)
const rootDir = path.resolve(__dirname, '..');
app.use(express.static(rootDir));
app.get('/', (req, res) => res.sendFile(path.join(rootDir, 'index.html')));

// Config
const PORT = process.env.PORT || 4000;
const MONGO_URI = process.env.MONGO_URI || '';
const USE_DB = !!MONGO_URI;

// Storage fallback
let store = {
  readings: [] // { id, value, date, meal, notes, mood }
};

// Simple in-memory users & sessions for demo (NOT FOR PRODUCTION)
const users = {}; // username -> { passwordHash }
const sessions = {}; // token -> username

function hashPassword(pw) {
  return crypto.createHash('sha256').update(pw || '').digest('hex');
}

// Auth endpoints (demo)
app.post('/api/register', (req, res) => {
  const { username, password } = req.body || {};
  if (!username || !password) return res.status(400).json({ message: 'username and password required' });
  if (users[username]) return res.status(409).json({ message: 'user exists' });
  users[username] = { passwordHash: hashPassword(password) };
  return res.status(201).json({ username });
});

app.post('/api/login', (req, res) => {
  const { username, password } = req.body || {};
  if (!username || !password) return res.status(400).json({ message: 'username and password required' });
  const u = users[username];
  if (!u || u.passwordHash !== hashPassword(password)) return res.status(401).json({ message: 'invalid credentials' });
  const token = uuidv4();
  sessions[token] = username;
  return res.json({ token, username });
});

app.get('/api/me', (req, res) => {
  const auth = req.headers.authorization || '';
  const m = auth.match(/^Bearer\s+(.+)$/);
  if (!m) return res.status(401).json({ message: 'missing token' });
  const token = m[1];
  const username = sessions[token];
  if (!username) return res.status(401).json({ message: 'invalid token' });
  return res.json({ username });
});

// Helper to generate ID
const { v4: uuidv4 } = require('uuid');

if (USE_DB) {
  // If user provided MONGO_URI, use mongoose
  const mongoose = require('mongoose');
  mongoose.connect(MONGO_URI, { useNewUrlParser: true, useUnifiedTopology: true })
    .then(()=> console.log('Connected to MongoDB'))
    .catch(err => {
      console.error('MongoDB connection error:', err);
      process.exit(1);
    });

  const { Schema } = mongoose;
  const ReadingSchema = new Schema({
    value: { type: Number, required: true },
    date: { type: Date, required: true, default: Date.now },
    meal: { type: String },
    notes: { type: String },
    mood: { type: String }
  }, { timestamps: true });

  const Reading = mongoose.model('Reading', ReadingSchema);

  // Replace store methods with DB-backed methods
  store.createReading = async (data) => {
    const r = await Reading.create(data);
    return r.toObject();
  };
  store.listReadings = async (limit = 100) => {
    const arr = await Reading.find().sort({ date: -1 }).limit(limit).lean();
    return arr;
  };
} else {
  // In-memory store implementation
  store.createReading = async (data) => {
    const r = { id: uuidv4(), ...data, date: new Date(data.date || Date.now()) };
    store.readings.unshift(r);
    // keep reasonable size
    if (store.readings.length > 1000) store.readings.pop();
    return r;
  };
  store.listReadings = async (limit = 100) => {
    return store.readings.slice(0, limit);
  };
}

// Simple endpoints

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', db: USE_DB ? 'mongo' : 'memory' });
});

app.get('/api/readings', async (req, res) => {
  const limit = parseInt(req.query.limit) || 100;
  try {
    const arr = await store.listReadings(limit);
    // Ensure we return in ascending chronological order for charts (oldest first)
    const ordered = arr.slice().sort((a,b) => new Date(a.date) - new Date(b.date));
    res.json(ordered);
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Server error' });
  }
});

app.post('/api/readings', async (req, res) => {
  try {
    const { value, date, meal, notes, mood } = req.body;
    if (typeof value !== 'number') {
      return res.status(400).json({ message: 'value (number) is required' });
    }
    const r = await store.createReading({ value, date: date || new Date(), meal, notes, mood });
    res.status(201).json(r);
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Server error' });
  }
});

// Start server
app.listen(PORT, () => {
  console.log(`Server listening on ${PORT} (DB: ${USE_DB ? 'MONGO' : 'IN-MEMORY'})`);
});
