// ===== Smart Traffic Management - Frontend =====
const API_URL = 'http://localhost:3000';

let lanes = { north: 0, south: 0, east: 0, west: 0 };
let interval = null;
let currentLane = null;
let emergencyLane = null;
let emergencyTimer = 0;
let totalProcessed = 0;
let emergencyCount = 0;
let totalWaitTime = 0;
let waitSamples = 0;

console.log("Script loaded successfully");

function startSimulation() {
    console.log("startSimulation called");
    if (interval) {
        console.log("Already running");
        return;
    }
    addLog("▶ Simulation started");
    logToBackend("SIMULATION_START", "Simulation started").catch(e => console.warn("Log failed:", e));

    interval = setInterval(() => {
        generateTraffic();

        if (emergencyLane) {
            handleEmergencyMode();
        } else {
            decideSignalFromBackend().catch(e => {
                console.warn("Backend down, using local:", e);
                decideSignalLocal();
            });
        }

        updateUI();
        updateStats();
    }, 1000);
    console.log("Interval started:", interval);
}

function stopSimulation() {
    if (interval) {
        clearInterval(interval);
        interval = null;
        addLog("⏸ Simulation paused");
        logToBackend("SIMULATION_PAUSE", "Simulation paused").catch(e => console.warn(e));
    }
}

function resetSimulation() {
    stopSimulation();
    lanes = { north: 0, south: 0, east: 0, west: 0 };
    currentLane = null;
    emergencyLane = null;
    emergencyTimer = 0;
    totalProcessed = 0;
    emergencyCount = 0;
    totalWaitTime = 0;
    waitSamples = 0;
    updateUI();
    updateStats();
    document.getElementById("logBox").innerHTML = '<p class="log-entry">System reset. Ready to start.</p>';
    logToBackend("RESET", "Simulation reset").catch(e => console.warn(e));
}

function generateTraffic() {
    for (let lane in lanes) {
        lanes[lane] += Math.floor(Math.random() * 3);
    }
}

async function decideSignalFromBackend() {
    const response = await fetch(`${API_URL}/api/decide-signal`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lanes })
    });

    if (!response.ok) throw new Error(`HTTP ${response.status}`);

    const data = await response.json();

    if (data.winnerLane === null) {
        currentLane = null;
        return;
    }

    if (currentLane !== data.winnerLane) {
        addLog(`🟢 GREEN → ${data.winnerLane.toUpperCase()} (${lanes[data.winnerLane]} vehicles)`);
    }

    currentLane = data.winnerLane;
    let passed = Math.min(data.flowRate, lanes[currentLane]);
    lanes[currentLane] -= passed;
    totalProcessed += passed;

    for (let lane in lanes) {
        if (lane !== currentLane && lanes[lane] > 0) {
            totalWaitTime += lanes[lane];
            waitSamples++;
        }
    }
}

function decideSignalLocal() {
    let maxLane = Object.keys(lanes).reduce((a, b) => lanes[a] > lanes[b] ? a : b);
    if (lanes[maxLane] === 0) { currentLane = null; return; }
    if (currentLane !== maxLane) addLog(`🟢 GREEN → ${maxLane.toUpperCase()} (local)`);
    currentLane = maxLane;
    let flow = Math.floor(Math.random() * 3) + 3;
    let passed = Math.min(flow, lanes[currentLane]);
    lanes[currentLane] -= passed;
    totalProcessed += passed;
}

function triggerEmergency(lane) {
    if (emergencyLane) return;
    emergencyLane = lane;
    emergencyTimer = 5;
    emergencyCount++;
    addLog(`🚑 EMERGENCY triggered on ${lane.toUpperCase()}`, true);
    logToBackend("EMERGENCY", `Emergency triggered on ${lane}`).catch(e => console.warn(e));
}

function handleEmergencyMode() {
    currentLane = emergencyLane;
    let cleared = Math.min(8, lanes[currentLane]);
    lanes[currentLane] -= cleared;
    totalProcessed += cleared;
    emergencyTimer--;
    if (emergencyTimer <= 0) {
        addLog(`✅ Emergency cleared on ${emergencyLane.toUpperCase()}`);
        logToBackend("EMERGENCY_CLEARED", `Emergency cleared on ${emergencyLane}`).catch(e => console.warn(e));
        emergencyLane = null;
    }
}

async function logToBackend(eventType, message) {
    try {
        await fetch(`${API_URL}/api/log`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ eventType, message, lanes })
        });
    } catch (err) {
        console.warn("Log failed:", err.message);
    }
}

function updateUI() {
    document.getElementById("northCount").innerText = lanes.north;
    document.getElementById("southCount").innerText = lanes.south;
    document.getElementById("eastCount").innerText = lanes.east;
    document.getElementById("westCount").innerText = lanes.west;

    ["north", "south", "east", "west"].forEach(dir => {
        let signal = document.getElementById(dir + "Signal");
        if (!signal) return;
        signal.classList.remove("red", "green", "emergency");

        if (emergencyLane === dir) {
            signal.classList.add("emergency");
            signal.innerText = "EMG";
        } else if (dir === currentLane) {
            signal.classList.add("green");
            signal.innerText = "GREEN";
        } else {
            signal.classList.add("red");
            signal.innerText = "RED";
        }
    });
}

function updateStats() {
    const curr = document.getElementById("currentGreen");
    if (curr) curr.innerText = emergencyLane ? emergencyLane.toUpperCase() + " (EMG)" : currentLane ? currentLane.toUpperCase() : "-";

    const tp = document.getElementById("totalProcessed");
    if (tp) tp.innerText = totalProcessed;

    const ec = document.getElementById("emergencyCount");
    if (ec) ec.innerText = emergencyCount;

    const aw = document.getElementById("avgWait");
    if (aw) {
        let avg = waitSamples > 0 ? (totalWaitTime / waitSamples).toFixed(1) : 0;
        aw.innerText = avg + "s";
    }
}

function addLog(msg, isEmergency = false) {
    let logBox = document.getElementById("logBox");
    if (!logBox) return;
    let entry = document.createElement("p");
    entry.className = "log-entry" + (isEmergency ? " emergency-log" : "");
    let time = new Date().toLocaleTimeString();
    entry.innerHTML = `[${time}] ${msg}`;
    logBox.insertBefore(entry, logBox.firstChild);
    while (logBox.children.length > 20) logBox.removeChild(logBox.lastChild);
}

async function loadHistory() {
    try {
        const response = await fetch(`${API_URL}/api/history`);
        const data = await response.json();
        if (data.length > 0) {
            addLog(`📊 Loaded ${data.length} previous events from database`);
        }
    } catch (err) {
        addLog("⚠️ Backend offline - running in local mode");
    }
}

// Initialize
updateUI();
updateStats();
loadHistory();