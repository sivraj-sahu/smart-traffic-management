const express = require('express');
const cors = require('cors');
const sqlite3 = require('sqlite3').verbose();
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, '../frontend')));
// Database setup
const db = new sqlite3.Database(path.join(__dirname, 'traffic.db'), (err) => {
    if (err) console.error('DB error:', err);
    else console.log('✅ Connected to SQLite database');
});

// Create tables
db.serialize(() => {
    db.run(`CREATE TABLE IF NOT EXISTS events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        event_type TEXT NOT NULL,
        message TEXT,
        north_count INTEGER,
        south_count INTEGER,
        east_count INTEGER,
        west_count INTEGER,
        timestamp DATETIME DEFAULT CURRENT_TIMESTAMP
    )`);

    db.run(`CREATE TABLE IF NOT EXISTS signal_decisions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        winner_lane TEXT NOT NULL,
        vehicles_passed INTEGER,
        timestamp DATETIME DEFAULT CURRENT_TIMESTAMP
    )`);
});

// ===== API ROUTES =====

// Health check
app.get('/', (req, res) => {
    res.json({
        status: '🚦 Smart Traffic Backend is running',
        endpoints: [
            'POST /api/decide-signal',
            'POST /api/log',
            'GET /api/history',
            'GET /api/stats'
        ]
    });
});

// Core logic: decide which lane gets green
app.post('/api/decide-signal', (req, res) => {
    const { lanes } = req.body;

    if (!lanes) {
        return res.status(400).json({ error: 'Lanes data required' });
    }

    // Find lane with highest density
    let winnerLane = null;
    let maxCount = 0;

    for (let lane in lanes) {
        if (lanes[lane] > maxCount) {
            maxCount = lanes[lane];
            winnerLane = lane;
        }
    }

    if (maxCount === 0) {
        return res.json({ winnerLane: null, flowRate: 0, reason: 'No vehicles waiting' });
    }

    // Calculate flow rate based on density
    const flowRate = Math.min(Math.floor(maxCount / 2) + 3, 8);

    // Log the decision
    db.run(
        `INSERT INTO signal_decisions (winner_lane, vehicles_passed) VALUES (?, ?)`,
        [winnerLane, flowRate]
    );

    res.json({
        winnerLane,
        flowRate,
        reason: `${winnerLane} has highest density (${maxCount} vehicles)`,
        algorithm: 'density-based priority'
    });
});

// Log events
app.post('/api/log', (req, res) => {
    const { eventType, message, lanes } = req.body;

    db.run(
        `INSERT INTO events (event_type, message, north_count, south_count, east_count, west_count)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [eventType, message, lanes?.north || 0, lanes?.south || 0, lanes?.east || 0, lanes?.west || 0],
        function(err) {
            if (err) return res.status(500).json({ error: err.message });
            res.json({ success: true, id: this.lastID });
        }
    );
});

// Get event history
app.get('/api/history', (req, res) => {
    db.all(
        `SELECT * FROM events ORDER BY timestamp DESC LIMIT 50`,
        (err, rows) => {
            if (err) return res.status(500).json({ error: err.message });
            res.json(rows);
        }
    );
});

// Get aggregated stats
app.get('/api/stats', (req, res) => {
    const stats = {};

    db.get(`SELECT COUNT(*) as total FROM events`, (err, row) => {
        stats.totalEvents = row?.total || 0;

        db.get(`SELECT COUNT(*) as total FROM events WHERE event_type = 'EMERGENCY'`, (err, row) => {
            stats.emergencies = row?.total || 0;

            db.all(
                `SELECT winner_lane, COUNT(*) as count FROM signal_decisions GROUP BY winner_lane`,
                (err, rows) => {
                    stats.lanePriorities = rows || [];
                    res.json(stats);
                }
            );
        });
    });
});

// Start server
app.listen(PORT, () => {
    console.log(`🚦 Server running at http://localhost:${PORT}`);
});