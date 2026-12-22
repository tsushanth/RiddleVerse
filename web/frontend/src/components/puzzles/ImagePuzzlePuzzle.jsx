import { useState, useEffect, useCallback } from 'react'
import { createPortal } from 'react-dom'
import { motion } from 'framer-motion'
import { Check, RotateCcw, Move, Maximize2, X } from 'lucide-react'
import PuzzleTimer from './PuzzleTimer'
import { parseJsonField } from './puzzleUtils'
import { scaledTimeLimit } from './imagepuzzle/levelGrid.js'

/**
 * ImagePuzzlePuzzle — DB type "imagepuzzle"
 * Jigsaw-style puzzle: arrange pieces on a grid to match the original image.
 * Uses an actual image URL from the DB data.
 */
export default function ImagePuzzlePuzzle({ puzzle, onAnswer }) {
  const parsed = parseJsonField(puzzle.question)
  const answerParsed = parseJsonField(puzzle.answer)

  const theme = parsed?.theme || parsed?.description || 'Image Puzzle'
  const imageUrl = parsed?.imageUrl || ''
  // levelGridSize: the page cuts the picture finer on Expert and Master (imagepuzzle/levelGrid.js)
  const storedGrid = parsed?.gridSize || 3
  const gridSize = puzzle.levelGridSize || storedGrid
  const totalPieces = puzzle.levelGridSize ? gridSize * gridSize : (parsed?.totalPieces || gridSize * gridSize)
  const pieceSize = parsed?.pieceSize || 100
  const gameSettings = parsed?.gameSettings || {}
  const puzzleMetadata = parsed?.puzzleMetadata || {}
  const correctAssembly = answerParsed?.correctAssembly || []
  const timeLimit = puzzle.levelGridSize ? scaledTimeLimit(parsed?.timeLimit, storedGrid, gridSize) : (parsed?.timeLimit || 140000)
  const declaredAspect = Number(parsed?.imageWidth) > 0 && Number(parsed?.imageHeight) > 0
    ? Number(parsed.imageWidth) / Number(parsed.imageHeight)
    : null

  // Generate piece indices
  const pieceCount = totalPieces || gridSize * gridSize
  const initialPieces = Array.from({ length: pieceCount }, (_, i) => i)

  const [pieces, setPieces] = useState([])
  const [selectedPiece, setSelectedPiece] = useState(null)
  const [submitted, setSubmitted] = useState(false)
  const [isCorrect, setIsCorrect] = useState(null)
  const [imageLoaded, setImageLoaded] = useState(false)
  const [imageError, setImageError] = useState(false)
  const [naturalAspect, setNaturalAspect] = useState(null)
  const [showReference, setShowReference] = useState(false)

  // Close the enlarged picture with Escape
  useEffect(() => {
    if (!showReference) return
    const onKey = (e) => { if (e.key === 'Escape') setShowReference(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [showReference])

  useEffect(() => {
    // Shuffle pieces
    const shuffled = [...initialPieces]
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1))
      ;[shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]]
    }
    setPieces(shuffled)
    setSelectedPiece(null)
    setSubmitted(false)
    setIsCorrect(null)
  }, [puzzle.puzzleId, pieceCount])

  const handlePieceClick = (index) => {
    if (submitted) return
    if (selectedPiece === null) {
      setSelectedPiece(index)
    } else {
      // Swap pieces
      setPieces(prev => {
        const newPieces = [...prev]
        ;[newPieces[selectedPiece], newPieces[index]] = [newPieces[index], newPieces[selectedPiece]]
        return newPieces
      })
      setSelectedPiece(null)
    }
  }

  const handleSubmit = () => {
    if (submitted) return
    setSubmitted(true)
    const correct = pieces.every((p, i) => p === i)
    setIsCorrect(correct)
    setTimeout(() => onAnswer(correct, pieces.join(',')), 800)
  }

  const handleTimeUp = () => {
    if (!submitted) {
      setSubmitted(true)
      setIsCorrect(false)
      onAnswer(false, 'timeout')
    }
  }

  const timerStr = (!puzzle.levelGridSize && puzzle.timer) || `${Math.floor(timeLimit / 60000)}:${String((timeLimit % 60000) / 1000).padStart(2, '0')}`

  // If no image or image fails, show number-based sliding puzzle
  const useNumberMode = !imageUrl || imageError
  // Width / height of the picture: the board keeps it, so pieces are not stretched.
  const aspect = useNumberMode ? 1 : (naturalAspect || declaredAspect || 1)
  // As wide as the card allows, but never taller than the screen less what must stay visible with it (--board-reserve:
  // header, difficulty, timer, picture row and controls on phones and tablets; header and card padding on wide
  // screens, where the rest sits beside the board), so the whole board and the Check button fit without scrolling.
  // A floor keeps it playable on short landscape screens.
  const boardWidth = `min(100%, max(240px, calc((100svh - var(--board-reserve)) * ${aspect})))`

  return (
    // Phones: timer, picture to match, board, controls in one column. Wide screens: the board on the left and a side
    // column (timer, picture, controls) on the right, so the board and the Check button fit on screen without scrolling.
    <div className="flex flex-col lg:flex-row lg:items-start lg:justify-center gap-3 lg:gap-6">
      {/* Hidden image loader */}
      {imageUrl && !imageError && (
        <img
          src={imageUrl}
          onLoad={(e) => {
            const { naturalWidth: w, naturalHeight: h } = e.currentTarget
            if (w > 0 && h > 0) setNaturalAspect(w / h)
            setImageLoaded(true)
          }}
          onError={() => setImageError(true)}
          className="hidden"
          alt=""
        />
      )}

      {/* Grid */}
      <div
        className="order-3 lg:order-1 mx-auto lg:mx-0 shrink-0 [--board-reserve:430px] lg:[--board-reserve:190px]"
        style={{
          display: 'grid',
          gridTemplateColumns: `repeat(${gridSize}, 1fr)`,
          gap: '3px',
          width: boardWidth,
        }}
      >
        {pieces.map((pieceId, index) => {
          const row = Math.floor(pieceId / gridSize)
          const col = pieceId % gridSize
          const isSelected = selectedPiece === index
          const isInPlace = pieceId === index
          const showCorrect = submitted && isInPlace

          return (
            <motion.button
              key={index}
              whileTap={!submitted ? { scale: 0.95 } : {}}
              onClick={() => handlePieceClick(index)}
              disabled={submitted}
              aria-label={`Piece ${pieceId + 1}, position ${index + 1}`}
              aria-pressed={isSelected}
              className={`rounded-lg border-2 flex items-center justify-center font-bold text-lg sm:text-2xl transition-all overflow-hidden focus:outline-none focus-visible:ring-2 focus-visible:ring-white ${
                showCorrect
                  ? 'border-green-400 bg-green-500/20'
                  : submitted && !isInPlace
                  ? 'border-red-400/50 bg-red-500/10'
                  : isSelected
                  ? 'border-purple-400 bg-purple-500/30 scale-105'
                  : 'border-white/20 bg-white/10 hover:bg-white/20'
              }`}
              style={
                !useNumberMode && imageLoaded
                  ? {
                      aspectRatio: aspect,
                      backgroundImage: `url(${imageUrl})`,
                      backgroundSize: `${gridSize * 100}% ${gridSize * 100}%`,
                      backgroundPosition: `${(col / (gridSize - 1)) * 100}% ${(row / (gridSize - 1)) * 100}%`,
                    }
                  : { aspectRatio: aspect }
              }
            >
              {useNumberMode && (
                <span className={`${isInPlace && !submitted ? 'text-green-300' : 'text-white'}`}>
                  {pieceId + 1}
                </span>
              )}
              {!useNumberMode && !imageLoaded && (
                <span className="text-white/50 text-sm">{pieceId + 1}</span>
              )}
            </motion.button>
          )
        })}
      </div>

      <div className="contents lg:flex lg:flex-col lg:gap-4 lg:w-56 lg:shrink-0 lg:order-2">
        <div className="order-1">
          <PuzzleTimer timerStr={timerStr} onTimeUp={handleTimeUp} paused={submitted} />
        </div>

        {/* Picture to match (tap to enlarge), the theme and the hint. A row above the board on phones. */}
        <div
          data-testid={useNumberMode ? undefined : 'imagepuzzle-reference'}
          className="order-2 flex lg:flex-col items-center lg:items-stretch gap-3"
        >
          {!useNumberMode && (
            <button
              type="button"
              onClick={() => setShowReference(true)}
              aria-label="Enlarge the picture to match"
              className="relative shrink-0 w-20 lg:w-full rounded-lg overflow-hidden border-2 border-white/20 hover:border-white/50 focus:outline-none focus-visible:ring-2 focus-visible:ring-white/70 transition-colors"
            >
              <img
                src={imageUrl}
                alt={`Picture to match: ${theme}`}
                className="block w-full object-cover"
                style={{ aspectRatio: aspect }}
              />
              <span className="absolute bottom-1 right-1 bg-black/50 text-white rounded p-1">
                <Maximize2 size={12} />
              </span>
            </button>
          )}
          <div className="min-w-0 space-y-0.5 text-left lg:text-center">
            <p className="text-white/80 text-sm font-medium">{theme}</p>
            {!useNumberMode && (
              <p className="text-white/50 text-xs">Swap pieces to match the picture. Tap it to enlarge.</p>
            )}
            {puzzle.hint && (
              <p className="text-yellow-300/80 text-xs italic line-clamp-2">Hint: {puzzle.hint}</p>
            )}
          </div>
        </div>

        {/* Controls: below the board on phones, at the bottom of the side column on wide screens */}
        <div className="order-4 space-y-3">
        {/* Status */}
        {!submitted && (
          <div className="space-y-3">
            <div className="flex items-center justify-center gap-2 text-white/40 text-xs">
              <Move size={14} />
              <span>{selectedPiece !== null ? 'Now tap another piece to swap' : 'Tap a piece to select it'}</span>
            </div>

            <div className="flex lg:flex-col-reverse gap-3">
              <button
                onClick={() => {
                  const shuffled = [...initialPieces]
                  for (let i = shuffled.length - 1; i > 0; i--) {
                    const j = Math.floor(Math.random() * (i + 1))
                    ;[shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]]
                  }
                  setPieces(shuffled)
                  setSelectedPiece(null)
                }}
                className="flex items-center justify-center gap-2 bg-white/10 hover:bg-white/20 text-white/70 px-4 py-2.5 rounded-xl transition-colors text-sm"
              >
                <RotateCcw size={16} />
                Reshuffle
              </button>
              <button
                onClick={handleSubmit}
                className="flex-1 flex items-center justify-center gap-2 bg-green-500 hover:bg-green-600 text-white font-semibold py-2.5 rounded-xl transition-colors text-sm"
              >
                <Check size={18} />
                Check
              </button>
            </div>
          </div>
        )}

        {submitted && (
          <motion.div
            initial={{ opacity: 0, scale: 0.9 }}
            animate={{ opacity: 1, scale: 1 }}
            className={`text-center p-4 rounded-xl ${
              isCorrect ? 'bg-green-500/20 text-green-300' : 'bg-red-500/20 text-red-300'
            }`}
          >
            <p className="font-bold text-lg">
              {isCorrect ? 'Puzzle Solved!' : 'Not quite right'}
            </p>
          </motion.div>
        )}
        </div>
      </div>

      {/* Enlarged reference picture. Portaled to <body>: the puzzle card is transformed (framer-motion), which would trap
          a fixed overlay inside the card. */}
      {showReference && createPortal(
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Picture to match"
          className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
          onClick={() => setShowReference(false)}
        >
          <img
            src={imageUrl}
            alt={`Picture to match: ${theme}`}
            className="max-w-full max-h-[85svh] object-contain rounded-xl shadow-2xl"
          />
          <button
            type="button"
            autoFocus
            onClick={() => setShowReference(false)}
            aria-label="Close the picture"
            className="absolute top-4 right-4 bg-white/20 hover:bg-white/30 text-white rounded-full p-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
          >
            <X size={20} />
          </button>
        </div>,
        document.body
      )}
    </div>
  )
}
