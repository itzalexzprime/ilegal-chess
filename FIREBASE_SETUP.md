# Turning on online play

The site works without this: bots and two-players-on-one-screen need no server. "Find a match"
and "Invite a friend" appear once these steps are done. The free Spark plan is enough.

## 1. Create the project
1. Open <https://console.firebase.google.com> and choose **Add project**. Any name works.
2. Google Analytics is not needed; leave it off.

## 2. Register a web app
1. On the project overview, click the **Web** icon (`</>`).
2. Give it a nickname. Do **not** tick Firebase Hosting.
3. Keep the `firebaseConfig` block it shows; step 5 needs it.

## 3. Allow anonymous sign-in
1. **Build > Authentication > Get started**.
2. **Sign-in method > Anonymous > Enable > Save**.
3. **Settings > Authorized domains > Add domain**: `itzalexzprime.github.io`

## 4. Create the database and its rules
1. **Build > Realtime Database > Create database**.
2. Pick the location closest to your players. Start in **locked mode**.
3. Open the **Rules** tab, replace everything with the contents of
   [database.rules.json](database.rules.json), and click **Publish**.

If the config block from step 2 has no `databaseURL`, copy the URL shown above the data on the
Realtime Database **Data** tab.

## 5. Give the build your settings
In the GitHub repository: **Settings > Secrets and variables > Actions > Variables > New repository
variable**. Add these five (variables, not secrets):

| Variable | From `firebaseConfig` |
|---|---|
| `VITE_FIREBASE_API_KEY` | `apiKey` |
| `VITE_FIREBASE_AUTH_DOMAIN` | `authDomain` |
| `VITE_FIREBASE_DATABASE_URL` | `databaseURL` |
| `VITE_FIREBASE_PROJECT_ID` | `projectId` |
| `VITE_FIREBASE_APP_ID` | `appId` |

Then **Actions > Deploy to GitHub Pages > Run workflow**.

These values ship inside the website and are meant to be public. The security rules are what
protect the data.

## 6. Check it
Open the site, click **Invite a friend**, and open the link on a second device (or a private
window). Make a few moves on both.

## Running it on your own computer
With your real project, put the same five lines (`VITE_FIREBASE_API_KEY=...`) in a file called
`.env.local`, then `npm run dev`.

Without any Firebase project, use the local emulator (needs Java 21 or newer), in two terminals:

```powershell
npm run emulators
```

```powershell
npm run dev:emulator
```

Each browser tab is then a separate player.

## What the rules guarantee, and what they can't

The database rules make sure that:
- only a game's two players can read it, and nobody else can take a seat;
- each hand and set of traps is readable only by its owner;
- the move list is append-only and in order, and nobody can write as someone else;
- a win for "opponent left" is accepted only after they have been offline for a minute.

The rules can't understand chess, so each browser checks every move it receives with the same
rules engine and stops the game on an illegal one. Card draws and traps are sealed with hashes
and checked when the game ends.

Without a game server some things cannot be stopped: someone using a chess program for advice,
someone abandoning a game before their cards can be checked, or someone filling the matchmaking
slot to be a nuisance.

## Housekeeping
Finished games stay in the database. On the free plan this takes a long time to matter, but you can
delete the `games` and `private` nodes from the console whenever you like.
