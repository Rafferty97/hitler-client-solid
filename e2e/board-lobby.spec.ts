import QRCode from 'qrcode-generator'
import { NAMES } from './support/driver'
import { expect, test } from './support/fixtures'
import { BoardScreen } from './support/screens'

test('creates a game and puts its code in the URL', async ({ openBoard }) => {
  const board = await openBoard()
  await expect(board.status).toContainText('Connected')
  await board.createButton.click()
  await board.resume()

  await expect(board.roomCode).toHaveText(/^[A-Z]{4}$/)
  const code = await board.roomCode.innerText()
  await expect(board.page).toHaveURL(`/board?game=${code}`)
  await expect(board.status).toContainText(code)
})

test('opening a game directly asks for a click first, so that sound can play', async ({ page, bots }) => {
  const game = await bots.lobby(1)
  const board = new BoardScreen(page)
  await page.goto(`/board?game=${game.id}`)
  await expect(board.resumeButton).toBeVisible()
  await expect(board.rail).toBeHidden()
  await board.resumeButton.click()
  await expect(board.roomCode).toHaveText(game.id)
})

test('?create=true creates one game, and refreshing returns to it', async ({ openBoard }) => {
  const board = await openBoard()
  await board.page.goto('/board?create=true')
  await board.resume()
  const code = await board.roomCode.innerText()
  await expect(board.page).toHaveURL(`/board?game=${code}`)

  await board.page.reload()
  await board.resume()
  await expect(board.roomCode).toHaveText(code)
})

test('always creates a standard game, even if XL options were saved in the past', async ({ openBoard }) => {
  const board = await openBoard()
  await board.page.evaluate(() =>
    localStorage.setItem('xl_options', JSON.stringify({ communists: true, monarchist: true, centrists: true }))
  )
  const sent: string[] = []
  board.page.on('websocket', ws => ws.on('framesent', f => sent.push(String(f.payload))))
  await board.page.reload()
  await board.createButton.click()
  await board.resume()

  const create = sent.map(s => JSON.parse(s)).find(m => m.CreateGame)
  expect(create.CreateGame.options).toEqual({
    communists: false,
    monarchist: false,
    anarchist: false,
    capitalist: false,
    centrists: false,
  })
})

test('joins an existing game by its code, in any case', async ({ openBoard, bots }) => {
  const game = await bots.lobby(2)
  const board = await openBoard()
  await board.roomCodeInput.fill(game.id.toLowerCase())
  await board.joinButton.click()
  await board.resume()
  await expect(board.roomCode).toHaveText(game.id)
  await expect(board.players).toHaveCount(2)
  await expect(board.page).toHaveURL(`/board?game=${game.id}`)
})

for (const code of ['', 'ABC', 'AB1D', '    ']) {
  test(`does not accept "${code}" as a room code`, async ({ openBoard }) => {
    const board = await openBoard()
    await board.roomCodeInput.fill(code)
    await expect(board.joinButton).toHaveClass(/Button__disabled/)
    await board.joinButton.click()
    await expect(board.roomCodeInput).toBeVisible()
    await expect(board.page).toHaveURL('/board')
  })
}

test('reports an unknown game, then lets you join another', async ({ openBoard, bots }) => {
  const game = await bots.lobby(1)
  const board = await openBoard()
  await board.roomCodeInput.fill('ZZZZ')
  await board.joinButton.click()
  const error = board.page.getByText('Game ZZZZ not found')
  await expect(error).toBeVisible()
  // The message clears itself after five seconds.
  await expect(error).toBeHidden()

  await board.roomCodeInput.fill(game.id)
  await board.joinButton.click()
  await board.resume()
  await expect(board.roomCode).toHaveText(game.id)
})

test('lists players in the order that they join', async ({ openBoard, bots }) => {
  const game = await bots.lobby(0)
  const board = await openBoard(game.id)
  await expect(board.players).toHaveCount(0)
  for (const [i, name] of NAMES.slice(0, 3).entries()) {
    await game.addPlayer(name)
    await expect(board.players).toHaveCount(i + 1)
    await expect(board.players.nth(i)).toContainText(name)
  }
})

test('shows a QR code that links players to this game', async ({ openBoard, bots }) => {
  const game = await bots.lobby(0)
  const board = await openBoard(game.id)
  const expected = QRCode(4, 'L')
  expected.addData(`https://secrethitler.live/player?game=${game.id}`)
  expected.make()
  await expect(board.page.locator('.modals__QrCode')).toHaveAttribute('src', expected.createDataURL(20, 40))
})

test('several boards can show the same game', async ({ openBoard, bots }) => {
  const game = await bots.lobby(5)
  const boards = [await openBoard(game.id), await openBoard(game.id)]
  game.player('ALEX').send('StartGame')
  for (const board of boards) await expect(board.title).toHaveText('Night round')
})
