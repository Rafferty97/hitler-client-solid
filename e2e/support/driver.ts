import WebSocket from 'ws'
import { gameState, type BoardState, type GameState, type PlayerState } from '../../src/dm/state'
import type { BoardAction, PlayerAction } from '../../src/dm/action'
import type { BoardPrompt } from '../../src/dm/board-prompt'
import type { PlayerPrompt } from '../../src/dm/player-prompt'
import type { Party, Role } from '../../src/dm/role'
import { WS_URL } from './env'

/**
 * Plays the game over the WebSocket protocol, without a browser. Tests describe the situation they need, and
 * the bots (who can see everybody's cards and roles) steer a real game into it. How the game is dealt is fixed
 * by a `GameSetup`, so a test plays out the same way every time.
 */

export const NAMES = ['ALEX', 'BOB', 'CHARLIE', 'DAVID', 'EDDY', 'FRED', 'GEORGE', 'IVAN', 'JACK', 'KAREN']

const STEP_TIMEOUT = 5_000

/** Decides whatever a test's setup leaves open. Tests should pass with any seed; set E2E_SEED to try others. */
const SEED = Number(process.env.E2E_SEED ?? 1)

/** Predetermines how a game is dealt. Mirrors `GameSetup` on the server, which only has it in test builds. */
export interface GameSetup {
  seed?: number
  /** Everyone's role, in the order of `NAMES`. */
  roles?: Role[]
  /** The index of the first player to be nominated as president. */
  first_president?: number
  /** The first cards to be drawn, in order. The rest of the deck is shuffled beneath them. */
  deck?: Party[]
}

/** Spells out a deck by its initials, for example `deck('FFL LLF')`. */
export function deck(cards: string): Party[] {
  const parties: Record<string, Party> = { L: 'Liberal', F: 'Fascist' }
  return [...cards.replaceAll(' ', '')].map(card => parties[card])
}

/** Every hand has a fascist policy, until the deck is first reshuffled. */
export const FASCIST_DECK: GameSetup = { deck: deck('FFL FFL FFL FFL FFL') }

/** Every hand has a liberal policy, until the deck is first reshuffled. */
export const LIBERAL_DECK: GameSetup = { deck: deck('LFF LFF LFF LFF LFF') }

export class BotClient {
  state?: GameState
  readonly errors: string[] = []
  private listeners = new Set<() => void>()

  private constructor(readonly label: string, private ws: WebSocket) {
    ws.on('message', data => {
      const msg = JSON.parse(data.toString())
      if (msg.type === 'error') {
        this.errors.push(msg.error)
      } else {
        // Uses the client's own schema, so every bot game also checks that client and server still agree.
        this.state = gameState.parse(msg.state)
      }
      for (const listener of [...this.listeners]) listener()
    })
  }

  static async connect(label: string, url = WS_URL): Promise<BotClient> {
    const ws = new WebSocket(url)
    await new Promise<void>((resolve, reject) => {
      ws.once('open', () => resolve())
      ws.once('error', reject)
    })
    return new BotClient(label, ws)
  }

  send(msg: unknown) {
    this.ws.send(JSON.stringify(msg))
  }

  close() {
    this.ws.close()
  }

  async waitFor(what: string, predicate: (client: this) => boolean): Promise<void> {
    if (predicate(this)) return
    await new Promise<void>((resolve, reject) => {
      const done = () => {
        clearTimeout(timer)
        this.listeners.delete(check)
      }
      const check = () => {
        if (!predicate(this)) return
        done()
        resolve()
      }
      const timer = setTimeout(() => {
        done()
        const { state, errors } = this
        reject(new Error(`${this.label}: timed out waiting for ${what}\n${JSON.stringify({ state, errors })}`))
      }, STEP_TIMEOUT)
      this.listeners.add(check)
    })
  }
}

/** The decisions that bots make. Anything left out uses the default. */
export interface Strategy {
  nominate(game: BotGame, options: string[]): string
  vote(game: BotGame, player: string): boolean
  /** Given a hand of cards, returns the index to discard. */
  discard(game: BotGame, cards: Party[]): number
  callVeto(game: BotGame): boolean
  approveVeto(game: BotGame): boolean
  /** Chooses who to investigate, execute, or make president. */
  target(game: BotGame, options: string[]): string
}

/** Enacts the given party's policies when possible, while avoiding anything that ends the game early. */
export function favour(party: Party, overrides: Partial<Strategy> = {}): Strategy {
  const avoidHitler = (game: BotGame, options: string[]) =>
    options.find(name => game.role(name) !== 'Hitler') ?? options[0]
  return {
    nominate: avoidHitler,
    vote: game => game.board.fascist_cards < 3 || game.role(game.nominee!) !== 'Hitler',
    discard: (_, cards) => Math.max(0, cards.findIndex(card => card !== party)),
    callVeto: () => false,
    approveVeto: () => false,
    target: avoidHitler,
    ...overrides,
  }
}

type PromptOf<P, T> = Extract<P, { type: T }>

export class BotGame {
  private constructor(
    readonly id: string,
    readonly boardClient: BotClient,
    readonly players: Map<string, BotClient>,
    private readonly url: string
  ) {}

  /** Opens a lobby. A `setup` of null creates the game as the real client does, leaving the deal to chance. */
  static async lobby(numPlayers: number, setup: GameSetup | null = {}, url = WS_URL): Promise<BotGame> {
    const board = await BotClient.connect('board', url)
    const options = { communists: false, monarchist: false, anarchist: false, capitalist: false, centrists: false }
    board.send(setup ? { CreateTestGame: { options, setup: { seed: SEED, ...setup } } } : { CreateGame: { options } })
    await board.waitFor('the lobby', c => c.state?.state.type === 'lobby')
    const game = new BotGame(board.state!.game_id, board, new Map(), url)
    for (const name of NAMES.slice(0, numPlayers)) await game.addPlayer(name)
    return game
  }

  /** Starts a game, leaving it in the night round. */
  static async started(numPlayers: number, setup: GameSetup | null = {}, url = WS_URL): Promise<BotGame> {
    const game = await BotGame.lobby(numPlayers, setup, url)
    game.player(NAMES[0]).send('StartGame')
    await game.waitForBoard('the night round', p => p.type === 'Night')
    await Promise.all(game.names.map(name => game.waitForPrompt(name, 'Night')))
    return game
  }

  async addPlayer(name: string) {
    const client = await BotClient.connect(name, this.url)
    client.send({ JoinAsPlayer: { game_id: this.id, name } })
    await client.waitFor('the lobby', c => c.state?.state.type === 'lobby')
    this.players.set(name, client)
  }

  close() {
    for (const client of [this.boardClient, ...this.players.values()]) client.close()
  }

  // ---- Inspecting the game ----

  get names(): string[] {
    return [...this.players.keys()]
  }

  get alive(): string[] {
    return this.boardClient.state!.players.filter(p => p.alive).map(p => p.name)
  }

  get board(): BoardState {
    const state = this.boardClient.state?.state
    if (state?.type !== 'board') throw new Error(`The game is not in progress: ${state?.type}`)
    return state
  }

  get prompt(): BoardPrompt {
    return this.board.prompt!
  }

  promptAs<T extends BoardPrompt['type']>(type: T): PromptOf<BoardPrompt, T> {
    if (this.prompt.type !== type) throw new Error(`Expected ${type} but the game is at ${this.prompt.type}`)
    return this.prompt as PromptOf<BoardPrompt, T>
  }

  /** The sitting president: the nominee during elections, or whoever holds office otherwise. */
  get president(): string {
    const { prompt } = this
    if (prompt.type === 'Election' || prompt.type === 'LegislativeSession') return this.nameOf(prompt.president)
    return this.nameOf(this.board.last_government!.president)
  }

  get chancellor(): string {
    const { prompt } = this
    if (prompt.type === 'LegislativeSession') return this.nameOf(prompt.chancellor)
    return this.nameOf(this.board.last_government!.chancellor)
  }

  get nominee(): string | undefined {
    const { chancellor } = this.promptAs('Election')
    return chancellor == null ? undefined : this.nameOf(chancellor)
  }

  nameOf(index: number): string {
    return this.boardClient.state!.players[index].name
  }

  player(name: string): BotClient {
    return this.players.get(name)!
  }

  playerState(name: string): PlayerState {
    const state = this.player(name).state?.state
    if (state?.type !== 'player') throw new Error(`${name} is not in a running game`)
    return state
  }

  role(name: string): Role {
    return this.playerState(name).role
  }

  withRole(role: Role): string[] {
    return this.names.filter(name => this.role(name) === role)
  }

  // ---- Taking individual actions ----

  async waitForBoard(what: string, predicate: (prompt: BoardPrompt) => boolean) {
    await this.boardClient.waitFor(
      what,
      ({ state }) => state?.state.type === 'board' && state.state.prompt != null && predicate(state.state.prompt)
    )
  }

  async waitForPrompt<T extends PlayerPrompt['type']>(name: string, type: T): Promise<PromptOf<PlayerPrompt, T>> {
    const current = () => {
      const state = this.player(name).state?.state
      return state?.type === 'player' ? state.prompt : undefined
    }
    await this.player(name).waitFor(`the ${type} prompt`, () => current()?.type === type)
    return current() as PromptOf<PlayerPrompt, T>
  }

  /** Performs a player's action once they're prompted, and waits for the server to accept it. */
  async act(name: string, when: PlayerPrompt['type'], action: PlayerAction) {
    const client = this.player(name)
    await this.waitForPrompt(name, when)
    client.send({ PlayerAction: action })
    await client.waitFor(`${action.type} to be accepted`, () => this.playerState(name).prompt?.type !== when)
  }

  boardAction(type: BoardAction['type']) {
    this.boardClient.send({ BoardAction: { type } })
  }

  async endNight(except: string[] = []) {
    const names = this.names.filter(n => !except.includes(n))
    await Promise.all(names.map(name => this.act(name, 'Night', { type: 'EndNightRound' })))
    if (!except.length) await this.waitForBoard('the first election', p => p.type === 'Election')
  }

  async nominate(name: string) {
    await this.act(this.president, 'ChoosePlayer', { type: 'ChoosePlayer', name })
    await this.waitForBoard('a nominee', p => p.type === 'Election' && p.chancellor != null)
  }

  async vote(vote: boolean | ((name: string) => boolean), except: string[] = []) {
    const names = this.alive.filter(n => !except.includes(n))
    const choose = typeof vote === 'function' ? vote : () => vote
    await Promise.all(
      names.map(name => this.act(name, 'Vote', { type: 'CastVote', vote: choose(name) }))
    )
    if (!except.length) await this.waitForBoard('the result', p => p.type === 'Election' && p.outcome != null)
  }

  async endVoting() {
    this.boardAction('EndVoting')
    await this.waitForBoard('voting to end', p => p.type !== 'Election' || p.outcome == null)
  }

  /** Dismisses "Ready to continue?" */
  async confirmReveal(except: string[] = []) {
    const names = this.alive.filter(n => !except.includes(n))
    await Promise.all(names.map(name => this.act(name, 'StartElection', { type: 'EndCardReveal' })))
    if (!except.length) await this.waitForBoard('the reveal to end', p => p.type !== 'CardReveal')
  }

  // ---- Playing automatically ----

  /** Plays until `goal` is met. */
  async playUntil(goal: (game: BotGame) => boolean, strategy: Strategy = favour('Liberal')) {
    for (let i = 0; i < 1000; i++) {
      if (goal(this)) return
      if (this.prompt.type === 'GameOver') {
        throw new Error(`The game ended (${this.prompt.outcome}) before reaching the state that the test needs`)
      }
      await this.step(strategy)
    }
    throw new Error('The game is not making progress')
  }

  /** Performs whatever the game is currently waiting for. */
  async step(strategy: Strategy) {
    const { prompt } = this
    switch (prompt.type) {
      case 'Night':
        return this.endNight()

      case 'Election': {
        if (prompt.outcome != null) return this.endVoting()
        if (prompt.chancellor != null) return this.vote(name => strategy.vote(this, name))
        const { options } = await this.waitForPrompt(this.president, 'ChoosePlayer')
        return this.nominate(strategy.nominate(this, options))
      }

      case 'LegislativeSession':
        return this.legislate(prompt.phase, strategy)

      case 'CardReveal':
        if (!prompt.can_end) return this.confirmReveal()
        this.boardAction('EndCardReveal')
        return this.waitForBoard('the reveal', p => p.type !== 'CardReveal' || !p.can_end)

      case 'PolicyPeak':
        await this.act(this.president, 'PolicyPeak', { type: 'EndExecutiveAction' })
        return this.waitForBoard('the peek to end', p => p.type !== 'PolicyPeak')

      case 'InvestigatePlayer':
      case 'SpecialElection':
      case 'Execution': {
        const { type } = prompt
        if (prompt.chosen_player == null) {
          const { options } = await this.waitForPrompt(this.president, 'ChoosePlayer')
          const name = strategy.target(this, options)
          await this.act(this.president, 'ChoosePlayer', { type: 'ChoosePlayer', name })
          return this.waitForBoard('a choice', p => p.type === type && p.chosen_player != null)
        }
        if (type === 'InvestigatePlayer') {
          await this.act(this.president, 'InvestigatePlayer', { type: 'EndExecutiveAction' })
        } else {
          this.boardAction('EndExecutiveAction')
        }
        return this.waitForBoard(`${type} to end`, p => p.type !== type)
      }

      default:
        throw new Error(`Bots don't know how to play ${prompt.type}`)
    }
  }

  private async legislate(phase: PromptOf<BoardPrompt, 'LegislativeSession'>['phase'], strategy: Strategy) {
    const { president, chancellor } = this
    switch (phase) {
      case 'President': {
        const { cards } = await this.waitForPrompt(president, 'PresidentDiscard')
        await this.act(president, 'PresidentDiscard', { type: 'Discard', index: strategy.discard(this, cards) })
        break
      }
      case 'Chancellor':
      case 'VetoRejected': {
        const { cards, can_veto } = await this.waitForPrompt(chancellor, 'ChancellorDiscard')
        const veto = can_veto && strategy.callVeto(this)
        await this.act(
          chancellor,
          'ChancellorDiscard',
          veto ? { type: 'VetoAgenda' } : { type: 'Discard', index: strategy.discard(this, cards) }
        )
        break
      }
      case 'VetoRequested': {
        const type = strategy.approveVeto(this) ? 'AcceptVeto' : 'RejectVeto'
        await this.act(president, 'ApproveVeto', { type })
        break
      }
      case 'VetoApproved':
        this.boardAction('EndLegislativeSession')
    }
    await this.waitForBoard(
      `the ${phase} phase to end`,
      p => p.type !== 'LegislativeSession' || p.phase !== phase
    )
  }
}

// ---- Common goals ----

export const atPrompt = (type: BoardPrompt['type']) => (game: BotGame) => game.prompt.type === type

export const atNomination = (game: BotGame) => game.prompt.type === 'Election' && game.nominee == null

export const atVote = (game: BotGame) => game.prompt.type === 'Election' && game.nominee != null

export const atPhase = (phase: PromptOf<BoardPrompt, 'LegislativeSession'>['phase']) => (game: BotGame) =>
  game.prompt.type === 'LegislativeSession' && game.prompt.phase === phase
