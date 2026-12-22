import { expect, test } from './support/fixtures'

test('joins a game, normalising the code and name', async ({ openPlayer, openBoard, bots }) => {
  const game = await bots.lobby(0)
  const board = await openBoard(game.id)
  const player = await openPlayer()
  await player.join(game.id.toLowerCase(), ' mary jane ')

  await expect(player.text('1 player has joined')).toBeVisible()
  await expect(player.headerName).toHaveText('MARY JANE')
  await expect(player.page).toHaveURL(new RegExp(`game=${game.id}&name=MARY(\\+|%20)JANE`))
  await expect(board.player('MARY JANE')).toBeVisible()
})

test('a link from the QR code fills in the room code', async ({ openPlayer, bots }) => {
  const game = await bots.lobby(0)
  const player = await openPlayer(game.id)
  await expect(player.roomCode).toHaveValue(game.id)
  await player.nameInput.fill('ALEX')
  await player.nameInput.press('Enter')
  await expect(player.text('1 player has joined')).toBeVisible()
})

for (const [why, code, name] of [
  ['a missing name', 'ABCD', ''],
  ['a blank name', 'ABCD', '   '],
  ['a name with digits', 'ABCD', 'R2D2'],
  ['a name with punctuation', 'ABCD', "O'BRIEN"],
  ['a missing code', '', 'ALEX'],
  ['a short code', 'ABC', 'ALEX'],
]) {
  test(`does not accept ${why}`, async ({ openPlayer }) => {
    const player = await openPlayer()
    await player.roomCode.fill(code)
    await player.nameInput.fill(name)
    await expect(player.joinButton).toHaveClass(/Button__disabled/)
    await player.joinButton.click()
    await expect(player.joinButton).toBeVisible()
    await expect(player.page).toHaveURL('/player?')
  })
}

test('limits the length of codes and names', async ({ openPlayer }) => {
  const player = await openPlayer()
  await player.roomCode.pressSequentially('ABCDEF')
  await expect(player.roomCode).toHaveValue('ABCD')
  await player.nameInput.pressSequentially('ABCDEFGHIJKLMNOPQRS')
  await expect(player.nameInput).toHaveValue('ABCDEFGHIJKLMNO')
})

test('reports an unknown game, then lets you correct the code', async ({ openPlayer, bots }) => {
  const game = await bots.lobby(0)
  const player = await openPlayer()
  await player.join('ZZZZ', 'ALEX')
  await expect(player.page.getByText('Game ZZZZ not found')).toBeVisible()
  await player.join(game.id, 'ALEX')
  await expect(player.text('1 player has joined')).toBeVisible()
})

test('the game can only be started once five players have joined', async ({ openPlayer, bots }) => {
  const game = await bots.lobby(3)
  const player = await openPlayer(game.id, 'ZOE')
  await expect(player.text('4 players have joined')).toBeVisible()
  await expect(player.button('Start')).toBeHidden()

  await game.addPlayer('DAVID')
  await expect(player.text('5 players have joined')).toBeVisible()
  await player.button('Start').click()
  await expect(player.text('Night round')).toBeVisible()
})

test('ten players can play, but an eleventh is turned away', async ({ openPlayer, bots }) => {
  const game = await bots.lobby(10)
  const eleventh = await openPlayer(game.id, 'ZOE')
  await expect(eleventh.page.getByText('The game has reached its maximum player count')).toBeVisible()

  const tenth = await openPlayer(game.id, 'KAREN')
  await expect(tenth.text('10 players have joined')).toBeVisible()
  await tenth.button('Start').click()
  await expect(tenth.text('Night round')).toBeVisible()
})

test('newcomers cannot join once the game has started', async ({ openPlayer, bots }) => {
  const game = await bots.started(5)
  const player = await openPlayer(game.id, 'ZOE')
  await expect(player.page.getByText('Game has already started')).toBeVisible()
  await expect(player.joinButton).toBeVisible()
})

test('refreshing keeps your seat rather than taking another', async ({ openPlayer, bots }) => {
  const game = await bots.lobby(2)
  const player = await openPlayer(game.id, 'ZOE')
  await expect(player.text('3 players have joined')).toBeVisible()
  await player.page.reload()
  await expect(player.headerName).toHaveText('ZOE')
  await expect(player.text('3 players have joined')).toBeVisible()
})
