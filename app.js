/* Small, dependency-free dashboard logic; MQTT is loaded from the pinned CDN build. */
(() => {
  "use strict";

  const config = window.STATION_CONFIG || {
    brokerUrl: "wss://localhost:9001",
    escalationSupervisorMs: 15_000,
    escalationManagerMs: 30_000,
    demoStepMs: 3500
  };
  const byId = (id) => document.getElementById(id);
  const roles = { "1111": "Guard", "2222": "Supervisor", "3333": "Manager" };
  const validLevels = ["green", "yellow", "red"];
  const state = {
    user: null,
    alerts: [],
    lostFound: [],
    cleanings: [],
    pendingTags: new Map(),
    nextAlertId: 1,
    nextItemId: 1,
    demoStarted: false,
    gate: { result: "", cardSuffix: "", time: "", valid: 0, denied: 0, day: localDay() },
    washroom: { level: "green", visits: 4, busy: 0, water: "OK", soap: 4.2, smell: 850, cleanNotice: "", lastCleaned: "" },
    demoAlertId: null
  };

  function localDay() {
    const now = new Date();
    return `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`;
  }

  function setConnection(label, mode) {
    const badge = byId("connectionStatus");
    badge.textContent = label;
    badge.dataset.state = mode;
    if (mode === "demo" && config.runDemoStory !== false && !state.demoStarted) {
      state.demoStarted = true;
      window.setTimeout(startDemoStory, config.demoStepMs);
    }
  }

  function updateTile(name, level, label, metric, detail) {
    const card = byId(`${name}Card`);
    card.classList.remove("state-green", "state-amber", "state-red");
    const normalized = level === "yellow" || level === "warming" || level === "amber" ? "amber" :
      level === "red" ? "red" : "green";
    card.classList.add(`state-${normalized}`);
    card.querySelector(".status-label").textContent = label;
    byId(`${name}Metric`).textContent = metric;
    byId(`${name}Detail`).textContent = detail;
  }

  function updateWashroom() {
    const wash = state.washroom;
    const level = wash.water === "EMPTY" || wash.water === "LOW" ? "red" : wash.level;
    const label = level === "red" ? "Needs attention" : level === "yellow" ? "Check soon" : "Operational";
    const detail = wash.cleanNotice || `${wash.busy ? "Occupied" : "Available"} · Water ${wash.water} · Soap ${wash.soap} cm · Air ${wash.smell}${wash.lastCleaned ? ` · ${wash.lastCleaned}` : ""}`;
    updateTile("washroom", level, label, `${wash.visits} visits`, detail);
  }

  function updateAlertTiles() {
    const active = state.alerts.filter((alert) => alert.status === "active");
    const count = active.length;
    updateTile("luggage", count ? "red" : "green", count ? "Unattended bag" : "All clear",
      `${count} active ${count === 1 ? "alert" : "alerts"}`, count ? `Platform 2 · Bench ${active[0].bench}` : "Platform 2 unattended bags");
    updateTile("lostFound", state.lostFound.length ? "amber" : "green",
      state.lostFound.length ? "Awaiting return" : "No items", `${state.lostFound.length} bags`,
      "Collected items awaiting return");
    byId("activeAlertCount").textContent = String(count);
  }

  function updateGateTile() {
    const gate = state.gate;
    const label = gate.result === "denied" ? "Access denied" : gate.result === "valid" ? "Access valid" : "Ready";
    const level = gate.result === "denied" ? "red" : "green";
    const metric = gate.cardSuffix ? `••••${gate.cardSuffix} · ${gate.result}` : "No recent taps";
    updateTile("gate", level, label, metric,
      `${gate.time ? `${gate.time} · ` : ""}Valid ${gate.valid} · Denied ${gate.denied} today`);
  }

  function updateEscalation() {
    const active = state.alerts.filter((alert) => alert.status === "active");
    if (!active.length) {
      updateTile("escalation", "green", "No escalation", "All clear", "No active luggage alerts");
      return;
    }
    const oldest = active.reduce((a, b) => a.raisedAt < b.raisedAt ? a : b);
    const elapsed = Date.now() - oldest.raisedAt;
    const level = elapsed >= config.escalationManagerMs ? "red" :
      elapsed >= config.escalationSupervisorMs ? "amber" : "green";
    const label = level === "red" ? "Manager flagged" :
      level === "amber" ? "Supervisor notified" : "Monitoring";
    updateTile("escalation", level, label, label, `Oldest alert · ${formatDuration(elapsed)}`);
  }

  function formatDuration(milliseconds) {
    const seconds = Math.max(0, Math.floor(milliseconds / 1000));
    return `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
  }

  function renderAlerts() {
    const list = byId("activeAlerts");
    list.replaceChildren();
    const active = state.alerts.filter((alert) => alert.status === "active");
    if (!active.length) {
      const empty = document.createElement("li");
      empty.className = "empty-state";
      empty.textContent = "No active luggage alerts.";
      list.append(empty);
    }

    for (const alert of active) {
      const elapsed = Date.now() - alert.raisedAt;
      const escalation = elapsed >= config.escalationManagerMs ? "red" :
        elapsed >= config.escalationSupervisorMs ? "amber" : "";
      const item = document.createElement("li");
      item.className = `alert-item${escalation ? ` escalation-${escalation}` : ""}`;
      const copy = document.createElement("div");
      copy.className = "alert-copy";
      const title = document.createElement("strong");
      title.textContent = `Platform ${alert.platform} · Bench ${alert.bench}`;
      const raised = document.createElement("span");
      raised.textContent = `Raised ${new Date(alert.raisedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })} · ${formatDuration(elapsed)} ago`;
      const tag = document.createElement("span");
      tag.textContent = alert.tagId ? `Tag ${alert.tagId}` : "RFID tag not scanned";
      copy.append(title, raised, tag);
      const collect = document.createElement("button");
      collect.type = "button";
      collect.className = "button button-primary button-small";
      collect.textContent = "Collected";
      collect.setAttribute("aria-label", `Mark bag at platform ${alert.platform}, bench ${alert.bench} as collected`);
      collect.addEventListener("click", () => collectAlert(alert.id));
      item.append(copy, collect);
      list.append(item);
    }
    updateAlertTiles();
    updateEscalation();
  }

  function renderCleaningLog() {
    const body = byId("cleaningLog");
    body.replaceChildren();
    if (!state.cleanings.length) {
      const row = body.insertRow();
      const cell = row.insertCell();
      cell.colSpan = 3;
      cell.className = "empty-state";
      cell.textContent = "No cleanings recorded yet.";
      return;
    }
    for (const cleaning of state.cleanings.slice(0, 10)) {
      const row = body.insertRow();
      row.insertCell().textContent = "Washroom 1";
      row.insertCell().textContent = cleaning.cleaner;
      row.insertCell().textContent = cleaning.time;
    }
  }

  function renderLostFound() {
    const body = byId("lostFoundItems");
    body.replaceChildren();
    if (!state.lostFound.length) {
      const row = body.insertRow();
      const cell = row.insertCell();
      cell.colSpan = 4;
      cell.className = "empty-state";
      cell.textContent = "No collected bags yet.";
      return;
    }
    for (const bag of [...state.lostFound].reverse()) {
      const row = body.insertRow();
      row.insertCell().textContent = bag.description;
      const tag = row.insertCell();
      tag.className = "tag-value";
      tag.textContent = bag.tagId || "Pending tag";
      row.insertCell().textContent = bag.returned ? "Returned" : "Awaiting return";
      const action = row.insertCell();
      if (bag.returned) {
        action.textContent = "—";
      } else {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "button button-quiet button-small";
        button.textContent = "Mark returned";
        button.setAttribute("aria-label", `Mark ${bag.description} as returned`);
        button.addEventListener("click", () => {
          bag.returned = true;
          renderLostFound();
        });
        action.append(button);
      }
    }
  }

  function raiseAlert(platform, bench) {
    const key = `${platform}:${bench}`;
    const existing = state.alerts.find((alert) => alert.status === "active" && `${alert.platform}:${alert.bench}` === key);
    if (existing) return existing;
    const alert = {
      id: state.nextAlertId++, platform, bench, raisedAt: Date.now(), status: "active",
      tagId: state.pendingTags.get(key) || ""
    };
    state.alerts.push(alert);
    state.pendingTags.delete(key);
    renderAlerts();
    byId("alertAnnouncement").textContent = `New unattended luggage alert at platform ${platform}, bench ${bench}.`;
    playAlertBeep();
    return alert;
  }

  function collectAlert(id, descriptionValue) {
    const alert = state.alerts.find((entry) => entry.id === id && entry.status === "active");
    if (!alert) return;
    const description = descriptionValue === undefined ?
      window.prompt("Describe the collected bag:") : descriptionValue;
    if (description === null) return;
    const cleanDescription = description.trim();
    if (!cleanDescription) {
      window.alert("Enter a short description before collecting the bag.");
      return;
    }
    alert.status = "collected";
    state.lostFound.push({
      id: state.nextItemId++, platform: alert.platform, bench: alert.bench,
      description: cleanDescription, tagId: alert.tagId, returned: false
    });
    renderAlerts();
    renderLostFound();
  }

  function applyTopic(topic, payload) {
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) return;
    switch (topic) {
      case "station/washroom1/status": {
        const level = validLevels.includes(payload.state) ? payload.state : state.washroom.level;
        const water = ["OK", "LOW", "EMPTY"].includes(payload.water) ? payload.water : state.washroom.water;
        state.washroom = {
          ...state.washroom, level, water,
          busy: finiteNumber(payload.busy, state.washroom.busy),
          visits: finiteNumber(payload.visits, state.washroom.visits),
          soap: finiteNumber(payload.soap_cm, state.washroom.soap),
          smell: finiteNumber(payload.smell, state.washroom.smell),
          cleanNotice: "",
          lastCleaned: typeof payload.last_cleaned === "string" ? payload.last_cleaned.slice(0, 80) : state.washroom.lastCleaned
        };
        updateWashroom();
        break;
      }
      case "station/washroom1/cleaning": {
        if (typeof payload.cleaner !== "string" || typeof payload.time !== "string") return;
        const cleaner = payload.cleaner.trim().slice(0, 80);
        const time = payload.time.trim().slice(0, 40);
        if (!cleaner || !time) return;
        state.cleanings.unshift({ cleaner, time });
        state.cleanings.length = Math.min(state.cleanings.length, 10);
        state.washroom.level = "green";
        state.washroom.water = "OK";
        state.washroom.cleanNotice = `Cleaned by ${cleaner} at ${time}`;
        state.washroom.lastCleaned = state.washroom.cleanNotice;
        updateWashroom();
        renderCleaningLog();
        break;
      }
      case "station/platform2/luggage": {
        const bench = finiteNumber(payload.bench, NaN);
        if (!Number.isInteger(bench) || bench < 0) return;
        if (payload.state === "cleared") {
          const alert = state.alerts.find((entry) => entry.status === "active" && entry.platform === 2 && entry.bench === bench);
          if (alert) alert.status = "cleared";
          renderAlerts();
        } else {
          raiseAlert(2, bench);
        }
        break;
      }
      case "station/lostfound/tag": {
        if (typeof payload.tag !== "string" || !payload.tag.trim()) return;
        const platform = finiteNumber(payload.platform, NaN);
        const bench = finiteNumber(payload.bench, NaN);
        if (!Number.isInteger(platform) || !Number.isInteger(bench)) return;
        const key = `${platform}:${bench}`;
        const tagId = payload.tag.trim().slice(0, 80);
        const alert = state.alerts.find((entry) => entry.status === "active" &&
          entry.platform === platform && entry.bench === bench);
        const bag = state.lostFound.find((entry) => entry.platform === platform && entry.bench === bench);
        if (alert) alert.tagId = tagId;
        else if (bag) bag.tagId = tagId;
        else state.pendingTags.set(key, tagId);
        renderAlerts();
        renderLostFound();
        break;
      }
      case "station/platform1/crowd": {
        const count = finiteNumber(payload.count, NaN);
        if (!Number.isFinite(count)) return;
        const level = validLevels.includes(payload.level) ? payload.level : "green";
        updateTile("crowd", level, level === "yellow" ? "Moderate density" : level === "red" ? "High density" : "Low density",
          `${count} people`, "Platform 1");
        break;
      }
      case "station/platform1/yellowline": {
        const lineState = ["idle", "approaching", "boarding", "departing"].includes(payload.state) ? payload.state : "idle";
        const alert = finiteNumber(payload.alert, 0) === 1;
        updateTile("yellowLine", alert ? "red" : lineState === "idle" ? "green" : "amber",
          alert ? "Safety alert" : lineState === "idle" ? "Clear" : "Caution",
          lineState[0].toUpperCase() + lineState.slice(1), "Platform 1");
        break;
      }
      case "station/platform1/train": {
        const trainState = ["idle", "approaching", "boarding", "departing"].includes(payload.state) ? payload.state : "idle";
        updateTile("train", trainState === "idle" ? "green" : "amber",
          trainState === "idle" ? "On schedule" : "Service active",
          trainState[0].toUpperCase() + trainState.slice(1), "Platform 1");
        break;
      }
      case "station/air1/status": {
        const level = ["green", "yellow", "red", "warming"].includes(payload.level) ? payload.level : "green";
        updateTile("air", level, level === "red" ? "Poor" : level === "yellow" ? "Elevated" : level === "warming" ? "Warming" : "Good",
          `${finiteNumber(payload.gas, 0)} ppm`,
          `${finiteNumber(payload.temp, 0)}° · ${finiteNumber(payload.humidity, 0)}% humidity · Fan ${finiteNumber(payload.fan, 0) ? "on" : "off"}`);
        break;
      }
      case "station/energy":
        updateTile("energy", "green", "Generating", `${finiteNumber(payload.energy_mj, 0)} mJ`,
          `${finiteNumber(payload.steps, 0)} steps · ${finiteNumber(payload.volts, 0)} V`);
        break;
      case "station/bins": {
        const bin1 = finiteNumber(payload.bin1, 0);
        const bin2 = finiteNumber(payload.bin2, 0);
        const littering = finiteNumber(payload.littering, 0) === 1;
        const level = littering ? "red" : Math.max(bin1, bin2) >= 80 ? "yellow" : "green";
        updateTile("bins", level, littering ? "Litter detected" : level === "yellow" ? "Nearly full" : "Clear",
          `${bin1}% · ${bin2}%`, littering ? "Track littering reported" : "Bin 1 · Bin 2");
        break;
      }
      case "station/gate1": {
        if (payload.result === "valid" || payload.result === "denied") {
          const today = localDay();
          if (state.gate.day !== today) {
            state.gate.valid = 0;
            state.gate.denied = 0;
            state.gate.day = today;
          }
          state.gate.result = payload.result;
          if (typeof payload.card === "string") state.gate.cardSuffix = payload.card.slice(-4);
          state.gate.time = typeof payload.time === "string" ? payload.time.slice(0, 40) : "";
          state.gate[payload.result] += 1;
          updateGateTile();
        }
        if (payload.open === 0 || payload.open === 1) {
          byId("gateDetail").textContent = `${payload.open ? "Gate open" : "Gate closed"} · Valid ${state.gate.valid} · Denied ${state.gate.denied} today`;
        }
        break;
      }
      default:
        break;
    }
  }

  function finiteNumber(value, fallback) {
    return typeof value === "number" && Number.isFinite(value) ? value : fallback;
  }

  function onMqttMessage(topic, message) {
    try {
      const payload = JSON.parse(message.toString());
      applyTopic(topic, payload);
    } catch (error) {
      console.warn(`Ignored malformed MQTT message on ${topic}`, error);
    }
  }

  function connectMqtt() {
    if (!window.mqtt || typeof window.mqtt.connect !== "function") {
      setConnection("Demo mode", "demo");
      return;
    }
    try {
      const client = window.mqtt.connect(config.brokerUrl, { connectTimeout: 5000, reconnectPeriod: 5000 });
      client.on("connect", () => {
        client.subscribe("station/#", (error) => {
          if (error) {
            console.error("Could not subscribe to station topics.", error);
            setConnection("Demo mode", "demo");
            return;
          }
          setConnection("Connected", "connected");
        });
      });
      client.on("reconnect", () => setConnection("Connecting", "connecting"));
      client.on("close", () => setConnection("Demo mode", "demo"));
      client.on("offline", () => setConnection("Demo mode", "demo"));
      client.on("error", (error) => {
        console.warn("MQTT connection unavailable; the dashboard remains in demo mode.", error);
        setConnection("Demo mode", "demo");
      });
      window.setTimeout(() => {
        if (byId("connectionStatus").dataset.state !== "connected") setConnection("Demo mode", "demo");
      }, 5000);
    } catch (error) {
      console.warn("MQTT could not start; the dashboard remains in demo mode.", error);
      setConnection("Demo mode", "demo");
    }
  }

  function playAlertBeep() {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return;
    try {
      const context = new AudioContextClass();
      context.resume().then(() => {
        const oscillator = context.createOscillator();
        const gain = context.createGain();
        oscillator.type = "sine";
        oscillator.frequency.value = 880;
        gain.gain.setValueAtTime(0.12, context.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, context.currentTime + 0.18);
        oscillator.connect(gain);
        gain.connect(context.destination);
        oscillator.start();
        oscillator.stop(context.currentTime + 0.18);
        oscillator.onended = () => context.close();
      }).catch(() => {
        // Browsers can block audio until staff interact with the page.
      });
    } catch (error) {
      console.warn("Alert sound is unavailable.", error);
    }
  }

  function startDemoStory() {
    const story = [
      () => applyTopic("station/platform1/train", { state: "approaching" }),
      () => applyTopic("station/platform1/crowd", { count: 28, level: "yellow" }),
      () => applyTopic("station/platform1/crowd", { count: 46, level: "red" }),
      () => applyTopic("station/platform1/yellowline", { state: "approaching", alert: 1 }),
      () => { state.demoAlertId = raiseAlert(2, 3).id; },
      () => applyTopic("station/bins", { bin1: 40, bin2: 85, littering: 1 }),
      () => applyTopic("station/washroom1/status", { state: "red", busy: 1, visits: 9, water: "EMPTY", smell: 1200, soap_cm: 0 }),
      () => applyTopic("station/washroom1/cleaning", { cleaner: "Cleaner 1", time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) }),
      () => applyTopic("station/lostfound/tag", { tag: "A1B2C3D4", platform: 2, bench: 3 }),
      () => applyTopic("station/gate1", { result: "denied", card: "DEMO-RFID-4729", time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) }),
      () => {
        if (state.demoAlertId !== null) collectAlert(state.demoAlertId, "Blue carry-on suitcase");
      }
    ];
    let index = 0;
    const runNext = () => {
      if (index >= story.length) return;
      const isCollection = index === story.length - 1;
      const delay = isCollection ? config.demoStepMs * 9 : config.demoStepMs;
      window.setTimeout(() => {
        story[index]();
        index += 1;
        runNext();
      }, delay);
    };
    runNext();
  }

  function initLogin() {
    const gate = byId("loginGate");
    const input = byId("pinInput");
    byId("loginForm").addEventListener("submit", (event) => {
      event.preventDefault();
      const role = roles[input.value];
      if (!role) {
        byId("loginError").textContent = "PIN not recognized. Try one of the demo staff PINs.";
        input.select();
        return;
      }
      state.user = role;
      byId("loginError").textContent = "";
      byId("userName").textContent = role;
      byId("userRole").textContent = `${role} · Station staff`;
      byId("simulateButton").disabled = false;
      byId("logoutButton").hidden = false;
      gate.hidden = true;
      byId("simulateButton").focus();
    });
    byId("logoutButton").addEventListener("click", () => {
      state.user = null;
      byId("userName").textContent = "Staff";
      byId("userRole").textContent = "Sign in required";
      byId("simulateButton").disabled = true;
      byId("logoutButton").hidden = true;
      gate.hidden = false;
      input.value = "";
      input.focus();
    });
    input.focus();
  }

  function simulateAlert() {
    const bench = 4 + (state.nextAlertId % 5);
    raiseAlert(2, bench);
  }

  function initializeDemoValues() {
    updateWashroom();
    updateTile("crowd", "green", "Low density", "8 people", "Platform 1");
    updateAlertTiles();
    updateTile("yellowLine", "green", "Clear", "Idle", "Platform 1");
    updateGateTile();
    updateTile("train", "green", "On schedule", "Idle", "Platform 1");
    updateTile("air", "green", "Good", "900 ppm", "29.5° · 55% humidity · Fan off");
    updateTile("bins", "yellow", "Nearly full", "40% · 85%", "Bin 1 · Bin 2");
    updateTile("energy", "green", "Generating", "2.2 mJ", "12 steps · 2.1 V");
    updateEscalation();
    renderAlerts();
    renderCleaningLog();
    renderLostFound();
  }

  initLogin();
  initializeDemoValues();
  byId("simulateButton").addEventListener("click", simulateAlert);
  window.setInterval(renderAlerts, 1000);
  connectMqtt();
})();
