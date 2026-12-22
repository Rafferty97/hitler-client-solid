import type { Page } from '@playwright/test'
import { FASCIST_DECK, NAMES, type GameSetup } from './support/driver'
import { WS_URL } from './support/env'
import { expect, test } from './support/fixtures'
import type { PlayerScreen } from './support/screens'

/** Answers whatever is on the player's screen, as a person would. Returns whether there was anything to do. */
async function takeTurn(player: PlayerScreen): Promise<boolean> {
  const press = async (name: string) => {
    if (!(await player.button(name).isVisible())) return false
    // The screen may move on between looking and clicking.
    await player.button(name).click({ timeout: 1000 }).catch(() => {})
    return true
  }
  for (const name of ['Reveal role', 'Reveal cards', 'View', 'Done', 'Ja!', 'Yes', 'Confirm', 'Reject']) {
    if (await press(name)) return true
  }
  if (await player.options.first().isVisible()) {
    await player.options.first().click({ timeout: 1000 }).catch(() => {})
    return true
  }
  if (await player.cards.first().isVisible()) {
    await player.cards.first().click({ position: { x: 50, y: 112 }, timeout: 1000 }).catch(() => {})
    return true
  }
  return false
}

/** Decides how the games that a page creates will be dealt. */
async function fixDeal(page: Page, setup: GameSetup) {
  await page.routeWebSocket(
    url => url.href.startsWith(WS_URL),
    ws => {
      const server = ws.connectToServer()
      ws.onMessage(data => {
        const msg = JSON.parse(data.toString())
        server.send(msg.CreateGame ? JSON.stringify({ CreateTestGame: { ...msg.CreateGame, setup } }) : data)
      })
    }
  )
}

test('five people play a whole game, using only the screens', async ({ openBoard, openPlayer }) => {
  test.setTimeout(120_000)

  const board = await openBoard()
  // Shortens the board's dramatic pauses, which would otherwise take most of the time.
  await board.page.addInitScript(() => {
    const { setTimeout, setInterval } = window
    window.setTimeout = ((fn: () => void, ms = 0) => setTimeout(fn, ms / 10)) as typeof window.setTimeout
    window.setInterval = ((fn: () => void, ms = 0) => setInterval(fn, ms / 10)) as typeof window.setInterval
  })
  await fixDeal(board.page, {
    ...FASCIST_DECK,
    roles: ['Liberal', 'Fascist', 'Liberal', 'Hitler', 'Liberal'],
    first_president: 0,
  })
  await board.page.goto('/home.html')
  await board.page.getByRole('link', { name: 'Create Game' }).click()
  await board.resume()
  const code = await board.roomCode.innerText()

  const players: PlayerScreen[] = []
  for (const name of NAMES.slice(0, 5)) {
    const player = await openPlayer()
    await player.join(code, name)
    await expect(board.player(name)).toBeVisible()
    players.push(player)
  }
  await players[0].button('Start').click()
  await expect(board.title).toHaveText('Night round')

  const gameOver = board.page.getByText(/The (liberals|fascists) win!/)
  await expect(async () => {
    await Promise.all(players.map(takeTurn))
    expect(await gameOver.isVisible()).toBe(true)
  }).toPass({ timeout: 100_000, intervals: [50] })

  const liberalsWin = (await gameOver.innerText()).toLowerCase().includes('liberals')
  for (const player of players) {
    await expect(player.text('Game over')).toBeVisible()
    const role = await player.page.locator('.PlayerApp__Role').textContent()
    const won = (role === 'Liberal') === liberalsWin
    await expect(player.text(won ? 'You have won!' : 'You have been defeated!')).toBeVisible()
  }
})
