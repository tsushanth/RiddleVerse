// City Geography (phone: GeographyDragDropPuzzleScreen): continent first, then the city's cell on the continent's grid.
import GeographyGame from './GeographyGame.jsx'

export default function GeographyCitiesPuzzle(props) {
  return <GeographyGame kind="cities" {...props} />
}
