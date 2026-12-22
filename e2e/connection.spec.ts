import type { Page, WebSocketRoute } from '@playwright/test'
import WebSocket from 'ws'
import { atPhase, atVote, BotGame } from './support/driver'
import { WS_URL } from './support/env'
import { expect, test } from './support/fixtures'
import { launchServer } from './support/server-process.cjs'

const isGameServer = (url: URL) => url.href.startsWith(WS_URL)

/** Makes it possible to cut a page off from the server. Takes effect when the page next loads. */
async function controlConnection(page: Page) {
  let online = true
  const sockets: WebSocketRoute[] = []
  await page.routeWebSocket(isGameServer, ws => {
    if (!online) return void ws.close()
    ws.connectToServer()
    sockets.push(ws)
  })
  return {
    async disconnect() {
      online = false
      await Promise.all(sockets.splice(0).map(ws => ws.close()))
    },
    reconnect() {
      online = true
    },
  }
}

test('a player who loses connection catches up on returning', async ({ bots, openPlayer }) => {
  const game = await bots.reach(5, atVote)
  const player = await openPlayer()
  const connection = await controlConnection(player.page)
  await player.goto(game.id, 'ALEX')
  await expect(player.text('Cast your vote')).toBeVisible()

  await connection.disconnect()
  await expect(player.status).toContainText('Disconnected')
  // Voting now has no effect, so the question must stay on the screen.
  await player.button('Ja!').click()
  await expect(player.text('Cast your vote')).toBeVisible()

  connection.reconnect()
  await expect(player.status).toContainText(/^Connected/)
  await player.button('Ja!').click()
  await player.expectWaiting()

  await connection.disconnect()
  await expect(player.status).toContainText('Disconnected')
  await game.vote(true, ['ALEX'])
  await game.waitForBoard('the result', p => p.type === 'Election' && p.outcome === true)
  await game.playUntil(g => g.prompt.type === 'CardReveal' && !g.prompt.can_end)
  connection.reconnect()
  await expect(player.text('Ready to continue?')).toBeVisible()
})

test('a board that loses connection catches up on returning', async ({ bots, openBoard }) => {
  const game = await bots.reach(5, atVote)
  const board = await openBoard()
  const connection = await controlConnection(board.page)
  await board.open(game.id)
  await expect(board.title).toHaveText('Election')

  await connection.disconnect()
  await expect(board.status).toContainText('Disconnected')
  await game.vote(true)
  await game.playUntil(atPhase('Chancellor'))
  connection.reconnect()
  await expect(board.title).toHaveText('Legislative Session')
  await expect(board.scene).toContainText('The chancellor is discarding a policy.')
})

test('pages opened while the server is down connect when it comes back', async ({ bots, openPlayer }) => {
  const game = await bots.lobby(1)
  const player = await openPlayer()
  const connection = await controlConnection(player.page)
  await connection.disconnect()
  await player.goto(game.id, 'ZOE')
  await expect(player.status).toContainText('Disconnected')
  await expect(player.text('Joining game...')).toBeVisible()
  connection.reconnect()
  await expect(player.text('2 players have joined')).toBeVisible()
})

test('refreshing in the middle of a turn does not lose it', async ({ bots, openBoard, openPlayer }) => {
  const game = await bots.reach(5, atPhase('President'))
  const { cards } = await game.waitForPrompt(game.president, 'PresidentDiscard')
  const player = await openPlayer(game.id, game.president)
  await player.expectCards(cards)
  await player.page.reload()
  await player.expectCards(cards)

  const board = await openBoard(game.id)
  await board.page.reload()
  await board.resume()
  await expect(board.title).toHaveText('Legislative Session')
})

test('the same player can use two devices', async ({ bots, openPlayer }) => {
  const game = await bots.reach(5, atVote)
  const phone = await openPlayer(game.id, 'ALEX')
  const tablet = await openPlayer(game.id, 'ALEX')
  await expect(tablet.text('Cast your vote')).toBeVisible()
  await phone.button('Nein!').click()
  await phone.expectWaiting()
  await tablet.expectWaiting()
})

test('a game survives the server restarting', async ({ openPlayer }) => {
  const port = 8896
  const url = `ws://127.0.0.1:${port}`
  let server = launchServer({ port })
  let game: BotGame | undefined
  try {
    await expect(async () => {
      game = await BotGame.started(5, {}, url)
    }).toPass()
    await game!.playUntil(atVote)

    // Connects the page to this test's own server instead of the shared one.
    const player = await openPlayer()
    await player.page.routeWebSocket(isGameServer, page => {
      const upstream = new WebSocket(url)
      const queue: (string | Buffer)[] = []
      page.onMessage(msg => void (upstream.readyState === WebSocket.OPEN ? upstream.send(msg) : queue.push(msg)))
      upstream.on('open', () => queue.splice(0).forEach(msg => upstream.send(msg)))
      upstream.on('message', msg => page.send(msg.toString()))
      upstream.on('error', () => {})
      upstream.on('close', () => void page.close())
    })
    await player.goto(game!.id, 'ALEX')
    await expect(player.text('Cast your vote')).toBeVisible()

    // The database is flushed to disk every half second.
    await player.page.waitForTimeout(1500)
    const exited = new Promise(resolve => server.once('exit', resolve))
    server.kill()
    await exited
    await expect(player.status).toContainText('Disconnected')

    server = launchServer({ port, keepData: true })
    await expect(player.status).toContainText(/^Connected/)
    await expect(player.text('Cast your vote')).toBeVisible()
    await player.button('Ja!').click()
    await player.expectWaiting()
  } finally {
    game?.close()
    server.kill()
  }
})
