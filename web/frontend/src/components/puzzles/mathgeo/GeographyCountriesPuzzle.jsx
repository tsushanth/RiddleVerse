// Country Geography (phone: GeographyCountryDragDropPuzzleScreen): continent first, then every cell the country covers.
import GeographyGame from './GeographyGame.jsx'

export default function GeographyCountriesPuzzle(props) {
  return <GeographyGame kind="countries" {...props} />
}
