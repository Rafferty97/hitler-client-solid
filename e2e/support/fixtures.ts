import { test as base, devices, type Browser, type BrowserContext, type Page } from '@playwright/test'
import { BotGame, type GameSetup, type Strategy } from './driver'
import { APP_URL, WS_URL } from './env'
import { BoardScreen, PlayerScreen } from './screens'

interface Fixtures {
  /** Opens a new player device, optionally straight into a game. */
  openPlayer(gameId?: string, name?: string): Promise<PlayerScreen>
  /** Opens a new board screen, optionally straight into a game. */
  openBoard(gameId?: string): Promise<BoardScreen>
  /** Games whose seats are all played by bots until a browser takes over. */
  bots: {
    lobby(numPlayers: number, setup?: GameSetup | null): Promise<BotGame>
    /** Starts a game, leaving it in the night round. */
    started(numPlayers: number, setup?: GameSetup | null): Promise<BotGame>
    /** Starts a game and plays it until `goal` is met. */
    reach(
      numPlayers: number,
      goal: (game: BotGame) => boolean,
      strategy?: Strategy,
      setup?: GameSetup
    ): Promise<BotGame>
  }
}

interface InternalFixtures {
  /** Problems on any page, which fail the test even if nothing visible went wrong. */
  problems: string[]
  newPage(options: Parameters<Browser['newContext']>[0]): Promise<Page>
}

/** Tests must never reach the internet, and above all not the production game server. */
async function isolate(context: BrowserContext, problems: string[]) {
  await context.route(
    url => url.origin !== APP_URL && !['data:', 'blob:'].includes(url.protocol),
    route => route.abort()
  )
  await context.routeWebSocket(
    url => !url.href.startsWith(WS_URL),
    ws => {
      problems.push(`Attempted to connect to ${ws.url()}`)
      void ws.close()
    }
  )
}

function collectProblems(page: Page, problems: string[]) {
  page.on('pageerror', error => {
    // Browsers refuse to play sound before the first click, and interrupting a sound rejects its promise.
    if (/play\(\)/.test(error.message)) return
    problems.push(`Uncaught error on ${page.url()}: ${error.message}`)
  })
  page.on('console', msg => {
    if (msg.text().includes('Could not parse message')) problems.push(msg.text())
  })
}

export const test = base.extend<Fixtures & InternalFixtures>({
  problems: async ({}, use) => {
    const problems: string[] = []
    await use(problems)
    if (problems.length) throw new Error(`Problems were found during the test:\n${problems.join('\n')}`)
  },

  // Applies the same protections to the built-in `page`.
  context: async ({ context, problems }, use) => {
    await isolate(context, problems)
    context.on('page', page => collectProblems(page, problems))
    await use(context)
  },

  newPage: async ({ browser, problems }, use) => {
    const contexts: BrowserContext[] = []
    await use(async options => {
      const context = await browser.newContext({ baseURL: APP_URL, ...options })
      contexts.push(context)
      await isolate(context, problems)
      const page = await context.newPage()
      collectProblems(page, problems)
      return page
    })
    await Promise.all(contexts.map(context => context.close()))
  },

  openPlayer: async ({ newPage }, use) => {
    await use(async (gameId, name) => {
      const screen = new PlayerScreen(await newPage(devices['Pixel 7']))
      await screen.goto(gameId, name)
      return screen
    })
  },

  openBoard: async ({ newPage }, use) => {
    await use(async gameId => {
      const screen = new BoardScreen(await newPage({ viewport: { width: 1280, height: 720 } }))
      if (gameId) await screen.open(gameId)
      else await screen.page.goto('/board')
      return screen
    })
  },

  bots: async ({}, use) => {
    const games: BotGame[] = []
    const track = (game: BotGame) => {
      games.push(game)
      return game
    }
    await use({
      lobby: async (n, setup) => track(await BotGame.lobby(n, setup)),
      started: async (n, setup) => track(await BotGame.started(n, setup)),
      reach: async (n, goal, strategy, setup) => {
        const game = track(await BotGame.started(n, setup))
        await game.playUntil(goal, strategy)
        return game
      },
    })
    games.forEach(game => game.close())
  },
})

export { expect } from '@playwright/test'
