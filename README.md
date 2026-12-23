# Before You Ride

Tells bike riders and drivers about closed or slow roads before they set off, then stays silent while they ride.

**This is a demo.** The roads are real, but the commuters and alerts are invented and travel times are estimates. No real messages are sent. Don't use it to plan a real trip. It is not connected to any police service.

## The problem

Traffic police announce closures, but few people see them in time. Many people in Hyderabad ride bikes, and a phone alert while riding is a danger in itself.

## How it works

1. Someone enters a traffic alert in plain words. The demo reads the road, direction, closed or slow, how long, and whether it is only for bikes or cars. A person checks it before sending.
2. It finds the people whose route and time the alert affects.
3. What happens next depends on where they are:
   - **Not left yet:** a phone alert 10 minutes before leaving, with another route if one is quicker.
   - **Already on the road:** no message. The map marks the junction where a sign board or officer would help the most people turn off.
   - **Not affected:** nothing.

## Try it

Open `index.html` in a browser. There is nothing to install.

- **Rider page** (`index.html`): enter a trip and see whether the way is clear.
- **Alert page** (`alerts.html`): enter a blocked road. In this demo, the rider page sees it only in the same browser.

Run the tests with Node.js 20 or later:

```
node --test test.js
```

## Live traffic (on your own computer)

1. Make a free key at [developer.tomtom.com](https://developer.tomtom.com).
2. Put it in a file named `.env`, as `TOMTOM_KEY=your-key`. Never commit or share this file.
3. Run `node server.js` and open http://localhost:8000/alerts.html.

**Check roads now** suggests alerts for roads that are closed or moving at half their usual speed or less. A person checks each one before sending. To try it without a key, run `node server.js --sample`.

TomTom's free plan is for testing only, and its results may not be saved, so live traffic is not part of the public demo.

## Files

| File | What it is |
|---|---|
| `index.html` | Rider page: enter a trip, get one clear answer |
| `alerts.html` | Alert page: alert form, map, sample commuters |
| `style.css` | How both pages look |
| `roads-data.js` | Real junction positions, distances and road shapes. Made by the tool below |
| `tools/build-roads.js` | Rebuilds `roads-data.js` from OpenStreetMap: `node tools/build-roads.js` |
| `engine.js` | Sample commuters, alert reading, matching and routing |
| `traffic.js` | Asks TomTom for road speeds and picks out slow or closed roads |
| `server.js` | Runs the demo on your computer and keeps the key private |
| `test.js` | Checks, including that nobody is messaged after setting off |
| `ARCHITECTURE.md` | Diagrams and the proposed technology |

## Not built yet

- Smaller roads, live traffic for the public, and a checked list of where two-wheelers aren't allowed
- Sign-up, saved routes and a commuter app that detects movement
- Real phone alerts
- Alerts in Telugu, Hindi and Urdu

## Map data

Road data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), available under the Open Database Licence.
