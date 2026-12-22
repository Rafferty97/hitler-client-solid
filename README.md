## Usage

Those templates dependencies are maintained via [pnpm](https://pnpm.io) via `pnpm up -Lri`.

This is the reason you see a `pnpm-lock.yaml`. That being said, any package manager will work. This file can be safely be removed once you clone a template.

```bash
$ npm install # or pnpm install or yarn install
```

### Learn more on the [Solid Website](https://solidjs.com) and come chat with us on our [Discord](https://discord.com/invite/solidjs)

## Available Scripts

In the project directory, you can run:

### `npm dev` or `npm start`

Runs the app in the development mode.<br>
Open [http://localhost:3000](http://localhost:3000) to view it in the browser.

The page will reload if you make edits.<br>

### `npm run build`

Builds the app for production to the `dist` folder.<br>
It correctly bundles Solid in production mode and optimizes the build for the best performance.

The build is minified and the filenames include the hashes.<br>
Your app is ready to be deployed!

## End-to-end tests

The Playwright tests in `e2e/` run the real client against the real Rust server. They need `cargo`, and the
server checked out at `../hitler-server-rs` (or wherever `HITLER_SERVER_DIR` says).

```bash
$ pnpm exec playwright install chromium   # first time only
$ pnpm test:e2e                           # everything
$ pnpm test:e2e election                  # just the files matching "election"
$ pnpm test:e2e:ui                        # interactively
```

- Both the server and client are built and started for you, on their own ports and with an empty database.
  `.env.local` is ignored and all other network access is blocked, so tests can't touch the production server.
- Tests ask for the situation that they need, for example
  `bots.reach(7, atPrompt('Execution'), favour('Fascist'), FASCIST_DECK)`. Bots then play a real game over the
  WebSocket until it gets there, which takes milliseconds, and browsers join in from that point.
  See `e2e/support/driver.ts`.
- Games are dealt the same way every time. A test can choose the roles, first president and deck with a
  `GameSetup`, and a seed decides the rest. Tests should pass with any seed; try another with `E2E_SEED=2`.
  This relies on the server's `test-api` Cargo feature, which release builds refuse to include.
- Use a recent Node. On Windows, 24.15.0 sometimes crashes while running the tests, which is reported as `worker process
  exited unexpectedly (code=3221226505)`. 24.24.0 doesn't.
- The XL roles and the communist party aren't covered, since games can't currently be created with them.

## Deployment

You can deploy the `dist` folder to any static host provider (netlify, surge, now, etc.)
