# Before You Ride

Tells bike riders and drivers about closed or slow roads before they set off, then stays silent while they ride.

**This is a demo.** The commuters and alerts are invented, junction positions are approximate and travel times are estimates. No real messages are sent. Don't use it to plan a real trip. It is not connected to any police service.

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

Run the tests with Node.js 20 or later:

```
node --test test.js
```

## Files

| File | What it is |
|---|---|
| `index.html` | The screen: map, alert form, phone preview |
| `engine.js` | Roads, sample commuters, alert reading, matching and routing |
| `test.js` | Checks, including that nobody is messaged after setting off |
| `ARCHITECTURE.md` | Diagrams and the proposed technology |

## Not built yet

- Real road data, including where two-wheelers aren't allowed
- Sign-up, saved routes and a commuter app that detects movement
- Real phone alerts
- Alerts in Telugu, Hindi and Urdu
