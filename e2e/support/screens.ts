import { expect, type Locator, type Page } from '@playwright/test'
import type { Party, Role } from '../../src/dm/role'

/** A player's phone. */
export class PlayerScreen {
  readonly roomCode: Locator
  readonly nameInput: Locator
  readonly joinButton: Locator
  readonly status: Locator
  readonly headerName: Locator
  /** The policy cards in the player's hand. */
  readonly cards: Locator
  readonly content: Locator
  readonly roleTab: Locator

  constructor(readonly page: Page) {
    this.roomCode = page.getByLabel('Room code:')
    // The "Your name" label points at the room code input, so the name input can't be found by its label.
    this.nameInput = page.locator('input[type=text]').nth(1)
    this.joinButton = page.getByRole('button', { name: 'Join game' })
    this.status = page.locator('.LiveHeader__LiveHeader')
    this.headerName = page.locator('.LiveHeader__Name')
    this.cards = page.locator('.CardSelector__PolicyCard')
    this.content = page.locator('.PlayerApp__Container')
    this.roleTab = page.locator('.PlayerApp__RoleTab')
  }

  async goto(gameId?: string, name?: string) {
    const params = new URLSearchParams()
    if (gameId) params.set('game', gameId)
    if (name) params.set('name', name)
    await this.page.goto(`/player?${params}`)
  }

  async join(gameId: string, name: string) {
    await this.roomCode.fill(gameId)
    await this.nameInput.fill(name)
    await this.joinButton.click()
  }

  button(name: string): Locator {
    return this.page.getByRole('button', { name, exact: true })
  }

  text(text: string | RegExp): Locator {
    return this.content.getByText(text)
  }

  /** The names offered when choosing a player. */
  get options(): Locator {
    // Their container has no class of its own; it's the element that follows the question.
    return this.page.locator('.PlayerApp__Message + div > button')
  }

  async expectCards(parties: Party[]) {
    await expect(this.cards).toHaveCount(parties.length)
    for (const [i, party] of parties.entries()) {
      await expect(this.cards.nth(i)).toHaveClass(new RegExp(`CardSelector__${party}`))
    }
  }

  async discard(index: number) {
    // Neighbouring cards overlap, so aim for the left-hand side.
    await this.cards.nth(index).click({ position: { x: 50, y: 112 } })
    await this.button('Confirm').click()
  }

  /** Asserts that the player isn't being asked, or told, anything. */
  async expectWaiting() {
    await expect(this.status).toContainText('Connected')
    await expect(this.roleTab).toBeVisible()
    await expect(this.content).toHaveText('')
  }

  async expectRole(role: Role) {
    await expect(this.page.locator('.PlayerApp__Role')).toHaveText(role)
  }
}

/** The shared screen that everyone can see. */
export class BoardScreen {
  readonly roomCodeInput: Locator
  readonly joinButton: Locator
  readonly createButton: Locator
  readonly resumeButton: Locator
  readonly roomCode: Locator
  readonly status: Locator
  readonly title: Locator
  readonly scene: Locator
  readonly rail: Locator
  readonly players: Locator
  readonly deck: Locator
  /** Votes that are currently on show in the player list. */
  readonly shownVotes: Locator
  readonly chaos: Locator

  constructor(readonly page: Page) {
    this.roomCodeInput = page.getByLabel('Room code:')
    this.joinButton = page.getByRole('button', { name: 'Join game' })
    this.createButton = page.getByRole('button', { name: 'Create new game' })
    this.resumeButton = page.getByRole('button', { name: 'Resume game' })
    this.roomCode = page.locator('.modals__RoomCode')
    this.status = page.locator('.LiveHeader__LiveHeader')
    // Outgoing scenes stay in the page while they slide away; the newest is last.
    this.scene = page.locator('.modals__Scene').last()
    this.title = this.scene.locator('h1').first()
    this.rail = page.locator('.PlayerRail__PlayerRail')
    this.players = page.locator('.PlayerRail__Player')
    this.deck = page.locator('.PlayerRail__Deck')
    this.shownVotes = page.locator('.PlayerRail__Vote:not(.PlayerRail__hidden)')
    this.chaos = page.getByText('CHAOS!')
  }

  async open(gameId: string) {
    await this.page.goto(`/board?game=${gameId}`)
    await this.resume()
  }

  /**
   * Gets past the "Resume game" button. The app shows it when the browser won't play sound until there's been some
   * interaction. That includes Playwright inspecting the page, and carries over when navigating within a site,
   * so the button is only certain to appear on the first page that a tab opens.
   */
  async resume() {
    await expect(this.resumeButton.or(this.rail)).toBeVisible()
    if (await this.resumeButton.isVisible()) await this.resumeButton.click()
    await expect(this.rail).toBeVisible()
  }

  player(name: string): Locator {
    return this.players.filter({ hasText: new RegExp(`^${name}`) })
  }

  /** Policies that have been enacted. A card being revealed also has a back, which tells them apart. */
  enacted(party: Party): Locator {
    return this.page
      .locator('.PolicyTracker__PolicyCard')
      .filter({ hasNot: this.page.locator('.PolicyTracker__Back') })
      .locator(`.PolicyTracker__${party}`)
  }

  revealed(party: Party): Locator {
    return this.page
      .locator('.PolicyTracker__PolicyCard')
      .filter({ has: this.page.locator('.PolicyTracker__Back') })
      .locator(`.PolicyTracker__${party}`)
  }

  /** The powers printed on a party's track, in order. */
  async track(party: Party): Promise<string[]> {
    const tiles = this.page.locator(`.PolicyTracker__PolicyTracker.PolicyTracker__${party} .PolicyTracker__Tile`)
    const classes = await tiles.evaluateAll(els => els.map(el => el.className))
    // Empty tiles have no styles, and so no class.
    return classes.map(c => /PolicyTracker__(?!Tile\b)([\w-]+)/.exec(c)?.[1] ?? 'empty')
  }

  /** Asserts how many consecutive elections have failed, according to the token's position. */
  async expectElectionTracker(count: number) {
    await expect(this.page.locator('.PlayerRail__Token')).toHaveAttribute('style', new RegExp(`left: ${25 * (count + 0.5)}%`))
  }
}
