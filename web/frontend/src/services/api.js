import { getIdTokenOrNull } from './firebase'
// API Base URL configuration
export const API_BASE_URL = import.meta.env.DEV
  ? '' // Use Vite proxy in development
  : 'https://puzzleverseai.com'

// Auth headers: the signed-in player's Firebase ID token, which the backend verifies. Firebase refreshes it before it
// expires. The JWT that /auth/google returns (localStorage 'token') is not accepted by any route: sending it turned
// public reads such as /api/game-creation/browse into 401s, which the Browse page showed as "no games".
export const getAuthHeaders = async () => {
  const token = await getIdTokenOrNull()
  return {
    'Content-Type': 'application/json',
    ...(token && { Authorization: `Bearer ${token}` })
  }
}

// API service functions
export const api = {
  // Authentication
  async authenticateWithGoogle(idToken) {
    const response = await fetch(`${API_BASE_URL}/auth/google`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken })
    })
    return response.json()
  },

  // Puzzles
  // difficulty picks the pool (easy | medium | hard); without it the server answers from easy whatever level is chosen.
  async fetchNextPuzzle(puzzleType, { difficulty } = {}) {
    const params = new URLSearchParams()
    if (difficulty) params.set('difficulty', difficulty)
    const query = params.toString() ? `?${params.toString()}` : ''
    const response = await fetch(`${API_BASE_URL}/fetch-next-puzzle-ios/${encodeURIComponent(puzzleType)}${query}`, {
      method: 'GET',
      headers: await getAuthHeaders()
    })
    return response.json()
  },

  /**
   * Fetch daily puzzles for multiple types at once.
   * @param {string[]} types - e.g. ['anagram', 'trivia', 'wordsearch']
   * @param {string} difficulty - 'easy' | 'medium' | 'hard'
   * @param {string} [date] - YYYY-MM-DD (defaults to today on server)
   * @returns {{ success, date, puzzles: Record<string, Array> }}
   */
  // Image puzzle pool: one entry per distinct picture. Without index: { success, count }; with index: also puzzleData.
  async fetchImagePuzzle(difficulty, index) {
    const at = Number.isInteger(index) ? `/${index}` : ''
    const response = await fetch(`${API_BASE_URL}/api/image-puzzles/${encodeURIComponent(difficulty)}${at}`, {
      method: 'GET',
      headers: await getAuthHeaders()
    })
    if (!response.ok) throw new Error(`image puzzle pool: HTTP ${response.status}`)
    return response.json()
  },

  async fetchPuzzlePool(type, difficulty, index) {
    const at = Number.isInteger(index) ? `/${index}` : ''
    const response = await fetch(`${API_BASE_URL}/api/puzzle-pool/${encodeURIComponent(type)}/${encodeURIComponent(difficulty)}${at}`, {
      method: 'GET',
      headers: await getAuthHeaders()
    })
    if (!response.ok) throw new Error(`puzzle pool: HTTP ${response.status}`)
    return response.json()
  },

  // Music Match: a stored phone round with a fresh preview per track (Deezer, else iTunes). Metadata only; audio streams from
  // Deezer's or Apple's CDN. difficulty: easy | medium | hard.
  async fetchMusicRound(difficulty) {
    const response = await fetch(`${API_BASE_URL}/api/music-match/round/${encodeURIComponent(difficulty)}`, { method: 'GET' })
    if (!response.ok) throw new Error(`music round: HTTP ${response.status}`)
    return response.json()
  },

  // One track's clip again (expired URL or unplayable source). query: musicMatchLogic.clipQuery(). { success, clip|null }
  async fetchMusicClip(query) {
    const response = await fetch(`${API_BASE_URL}/api/music-match/clip?${query}`, { method: 'GET' })
    if (!response.ok) throw new Error(`music clip: HTTP ${response.status}`)
    return response.json()
  },

  async fetchDailyPuzzles(types, difficulty = 'easy', date) {
    const params = new URLSearchParams({
      types: types.join(','),
      difficulty,
    })
    if (date) params.set('date', date)
    const response = await fetch(
      `${API_BASE_URL}/api/puzzles/daily?${params.toString()}`,
      { method: 'GET', headers: await getAuthHeaders() }
    )
    return response.json()
  },

  async checkAnswer(question, expectedAnswer, guessedAnswer, puzzleType, modelName = 'gpt-3.5-turbo') {
    const response = await fetch(`${API_BASE_URL}/check-answer`, {
      method: 'POST',
      headers: await getAuthHeaders(),
      body: JSON.stringify({
        question,
        expected_answer: expectedAnswer,
        guessed_answer: guessedAnswer,
        puzzleType,
        modelName
      })
    })
    return response.json()
  },

  async generateAnswer(question, puzzleType, modelName = 'deepseek') {
    const response = await fetch(`${API_BASE_URL}/api/puzzles/generate-answer`, {
      method: 'POST',
      headers: await getAuthHeaders(),
      body: JSON.stringify({ question, puzzleType, modelName })
    })
    return response.json()
  },

  // Leaderboard
  async getLeaderboard() {
    const response = await fetch(`${API_BASE_URL}/leaderboard`, {
      method: 'GET',
      headers: await getAuthHeaders()
    })
    return response.json()
  },

  // User
  async resetProgress(userId) {
    const response = await fetch(`${API_BASE_URL}/reset-puzzle-progress/${userId}`, {
      method: 'POST',
      headers: await getAuthHeaders()
    })
    return response.json()
  },


  // Achievements
  async getAchievements() {
    const response = await fetch(`${API_BASE_URL}/api/user/achievements`, {
      method: 'GET',
      headers: await getAuthHeaders()
    })
    return response.json()
  },

  // Game Creation
  async browseGames(sort = 'newest', limit = 20, offset = 0) {
    const response = await fetch(`${API_BASE_URL}/api/game-creation/browse?sort=${sort}&limit=${limit}&offset=${offset}`, {
      headers: await getAuthHeaders()
    })
    const body = await response.json().catch(() => null)
    // An error body has no games: throw so the page shows its error state instead of "No games found yet".
    if (!response.ok || !body || !Array.isArray(body.games)) {
      throw new Error(body?.error || `Browse failed (HTTP ${response.status})`)
    }
    return body
  },

  async saveGame(title, bundle, creatorId, creatorName, initialPrompt) {
    const response = await fetch(`${API_BASE_URL}/api/game-creation/save`, {
      method: 'POST',
      headers: await getAuthHeaders(),
      body: JSON.stringify({ title, bundle, creatorId, creatorName, initialPrompt })
    })
    return response.json()
  },

  async getGameSuggestions() {
    const response = await fetch(`${API_BASE_URL}/api/game-creation/suggestions`, {
      headers: await getAuthHeaders()
    })
    return response.json()
  },

  async getGameLeaderboard(gameId) {
    const response = await fetch(`${API_BASE_URL}/api/game-creation/${gameId}`, {
      headers: await getAuthHeaders()
    })
    return response.json()
  },

  async shareScore(puzzleType, score) {
    // Sharing is client-side — no API call needed
    return {
      url: `https://puzzleverseai.com/puzzle/${puzzleType}?challenge=true`,
      text: `I scored ${score} on RiddleVerse! Can you beat me?`
    }
  },

  // The player's chosen "Leaderboard name": { success, name (null when none), defaultName }. Signed-in only.
  async getLeaderboardName() {
    const headers = await getAuthHeaders()
    if (!headers.Authorization) return { skipped: 'signed_out' }
    const response = await fetch(`${API_BASE_URL}/api/leaderboard/name`, { method: 'GET', headers })
    return response.json()
  },

  // Saves it ('' clears it). The server checks length (2..20) and characters: { success, name } or { error: code }.
  async setLeaderboardName(name) {
    const headers = await getAuthHeaders()
    if (!headers.Authorization) return { skipped: 'signed_out' }
    const response = await fetch(`${API_BASE_URL}/api/leaderboard/name`, { method: 'POST', headers, body: JSON.stringify({ name }) })
    return response.json()
  },

  // Adds the coins just earned (not the balance) to the signed-in player's leaderboard total. The server takes the
  // player and name from the sign-in token, so nothing is sent without one.
  async addLeaderboardPoints(amount) {
    const headers = await getAuthHeaders()
    if (!headers.Authorization) return { skipped: 'signed_out' }
    const response = await fetch(`${API_BASE_URL}/api/leaderboard/update-score`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ score: amount })
    })
    return response.json()
  },
}

export default api
