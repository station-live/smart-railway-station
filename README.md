# Smart Railway Station

A mobile-first station operations dashboard for a college IoT project. It is a static site made with plain HTML, CSS and JavaScript; there is no build step or backend. The dashboard starts with realistic sample readings and runs a demo story if an MQTT broker is unavailable.

## Run locally

Open `index.html` in a modern browser, or serve the project folder with any static web server (for example, `python3 -m http.server 8000`) and visit `http://localhost:8000`. Internet access is needed to load the pinned MQTT.js CDN library. The default broker is `wss://localhost:9001`; if it cannot be reached, the connection badge changes to **Demo mode** automatically.

Sign in with one of the classroom-only PINs: guard `1111`, supervisor `2222`, or manager `3333`. Real accounts and authentication would need a server and are not provided by this static demo.

## MQTT setup

Change `brokerUrl` in `config.js` to the secure WebSocket URL of your MQTT broker. The client subscribes to `station/#`. Publish JSON messages to the topics below:

| Topic | Example payload |
| --- | --- |
| `station/washroom1/status` | `{"state":"green","busy":0,"visits":3,"water":"OK","smell":850,"soap_cm":4.2,"last_cleaned":"Cleaner 1 at 14:32"}` |
| `station/washroom1/cleaning` | `{"cleaner":"Cleaner 1","time":"14:32"}` |
| `station/platform2/luggage` | `{"bench":3}` or `{"bench":3,"state":"cleared"}` |
| `station/lostfound/tag` | `{"tag":"A1B2C3D4","platform":2,"bench":3}` |
| `station/platform1/crowd` | `{"count":5,"level":"green"}` |
| `station/platform1/yellowline` | `{"state":"idle","alert":0}` |
| `station/platform1/train` | `{"state":"approaching"}` |
| `station/air1/status` | `{"level":"green","gas":900,"temp":29.5,"humidity":55,"fan":0}` |
| `station/energy` | `{"steps":12,"volts":2.1,"energy_mj":2.2}` |
| `station/bins` | `{"bin1":40,"bin2":85,"littering":0}` |
| `station/gate1` | `{"result":"valid","card":"A1B2C3D4","time":"14:35"}` |

The page never displays a complete entry card ID: only its last four characters are shown. Lost-and-Found item tag IDs are displayed so staff can identify a tagged bag. Do not publish credentials or secrets to a browser dashboard; MQTT over WebSockets should be secured and access-controlled by your broker.

The escalation demo defaults to 15 and 30 seconds. To use the requested real-world intervals, set `escalationSupervisorMs` and `escalationManagerMs` in `config.js` to `15 * 60 * 1000` and `30 * 60 * 1000`. The same file controls the automatic demo story speed.

## Deploy to GitHub Pages

1. Commit `index.html`, `style.css`, `app.js`, `config.js` and `README.md` to your GitHub repository.
2. In the repository, open **Settings → Pages**.
3. Under **Build and deployment**, choose **Deploy from a branch**, then select the branch and folder containing `index.html` (usually `main` and `/ (root)`).
4. Save and open the Pages URL shown in the settings. Use a public, TLS-enabled MQTT WebSocket endpoint in `config.js`; `localhost` on a visitor's device will not connect to your station broker.

No API tokens or broker credentials belong in the client files. GitHub Pages is public static hosting, so use a broker configuration that is safe to expose.
