# Architecture

Warn only the people a road closure affects, before they set off. Once they are riding or driving, their phone stays silent.

This follows the C4 model: who uses it (C1), the technology (C2), then the parts inside the alert engine (C3). C4, the code level, is left out because the code itself shows it.

The technology is a proposal. Today only a demo exists: one web page and one JavaScript file.

## C1: Who uses it

```mermaid
flowchart TD
  officer(["Police control room<br/>enters and checks alerts"]) --> sys["Hyderabad route alerts"]
  commuter(["Commuter, bike or car<br/>saves route and leaving time"]) --> sys
  sys -->|"alert before leaving"| commuter
  sys -->|"best junction for a board"| officer
  osm["OpenStreetMap<br/>roads and access rules"] --> sys
  sys --> fcm["Firebase Cloud Messaging<br/>delivers phone alerts"]
```

## C2: The technology

Dashed boxes are not built yet. The other two exist only in demo form.

```mermaid
flowchart TD
  officer(["Police control room"]) --> console["Police console<br/><i>React web app</i>"]
  commuter(["Commuter"]) --> app["Commuter app<br/><i>React Native, Android first</i>"]
  console -->|HTTPS| api["API and alert engine<br/><i>Node.js</i>"]
  app -->|HTTPS| api
  api --> db[("Database and job queue<br/><i>PostgreSQL, PostGIS, pg-boss</i>")]
  api --> router["Routing service<br/><i>Valhalla on OpenStreetMap data</i>"]
  api --> fcm["Firebase Cloud Messaging"]
  fcm --> app

  classDef later stroke-dasharray: 6 4
  class app,db,router,fcm later
```

| Part | Choice | Why |
|---|---|---|
| Alert engine | Node.js | The demo's rules and tests are already JavaScript, so they move across |
| Police console | React | The demo's form and map become its first screen |
| Commuter app | React Native, Android first | One JavaScript codebase. Must be an installed app, because it has to detect movement and hold alerts while someone rides |
| Database | PostgreSQL with PostGIS | Stores routes and can ask which ones cross a closed road |
| Job queue | pg-boss, inside PostgreSQL | Sends each alert at the right minute without running another server |
| Routing | Valhalla | Has motorcycle routing and can avoid given places per request. Its scooter mode is in beta, and results depend on two-wheeler bans being marked in OpenStreetMap, so check them locally |
| Phone alerts | Firebase Cloud Messaging | Standard way to reach Android phones |

Left for later: live traffic, which usually means a paid service, and SMS or WhatsApp. Those can't be held back while someone is riding, so they break rule 1 if a person leaves early.

## C3: Inside the alert engine

Dashed boxes are not built yet. Names in brackets are the functions in `engine.js` today.

```mermaid
flowchart TD
  reader["Alert reader<br/>(readAlert)"] --> approve["Approval<br/>a person confirms"]
  approve --> matcher["Matcher<br/>(run)"]
  matcher -->|"not left yet"| sched["Departure scheduler<br/>(run)"]
  matcher -->|"on the road"| boardf["Board finder<br/>(bestBoard)"]
  sched --> finder["Route finder<br/>(quickest)"]
  boardf --> finder
  finder --- balance["Detour balancer<br/>(conditions)"]
  sched --> writer["Message writer<br/>(wording)"]
  writer --> notify["Notifier"]
  boardf --> feed["Console feed"]

  classDef later stroke-dasharray: 6 4
  class notify,feed later
```

| Part | Demo today | Needed for real use |
|---|---|---|
| Alert reader | English keywords | Telugu, Hindi and Urdu |
| Approval | Check the form, press Send | Officer accounts and a record of who sent what |
| Matcher | 24 invented people | Saved routes from the database |
| Departure scheduler | Simulated clock | Jobs in pg-boss |
| Route finder | 21 junctions, real distances, assumed speeds | Calls to Valhalla |
| Detour balancer | 5% slower per person sent | Tuning with real road capacity |
| Board finder | Works on sample people | Same rules, only counts shown to police |
| Message writer | English | More languages |

## How one alert flows

Solid boxes work in the demo today. Dashed boxes are not built yet.

```mermaid
flowchart TD
  police["Traffic police alert"] --> read["Read the alert<br/>road, direction, closed or slow, how long"]
  read --> check["A person checks it and sends"]
  check --> match["Match: whose route and time does it affect?"]

  people[("Commuters<br/>route, leaving time, bike or car")] --> match
  roads[("Road network<br/>junctions, roads, usual speeds")] --> match

  match -->|Not affected| none["No message"]
  match -->|Not left yet| route["Find a quicker route<br/>share detours between people"]
  match -->|Already on the road| board["Find the best junction<br/>for a board or officer"]

  route --> phone["Phone alert<br/>10 minutes before leaving"]
  board --> control["Shown to police<br/>phone stays silent"]

  signup["Sign-up app"] -.-> people
  maps["Real map data, live traffic,<br/>two-wheeler bans"] -.-> roads
  phone -.-> send["Firebase, to the commuter app"]

  classDef later stroke-dasharray: 6 4
  class signup,maps,send later
```

## Rules the design must keep

1. No message is sent to anyone who has already set off. The commuter app checks for movement on the phone itself and holds the alert, so live location never has to leave the phone.
2. People who aren't affected hear nothing.
3. A person checks every alert before it goes out.
4. Home, work and leaving times are private. Police see how many people are affected, not who they are. The demo shows names only because they are invented.
