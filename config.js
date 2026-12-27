/* Demo timings are short; change these to 15 and 30 minutes for a live station. */
window.STATION_CONFIG = Object.freeze({
  brokerUrl: "wss://localhost:9001",
  escalationSupervisorMs: 15 * 1000,
  escalationManagerMs: 30 * 1000,
  demoStepMs: 3500,
  runDemoStory: true
});
