// City Geography and Country Geography (phone: GeographyCitiesSelect.kt, GeographyCountriesSelect.kt): the phone's
// continents, latitude/longitude boxes, 50 cities and 105 countries. a3 is the Natural Earth ADM0_A3 code used by
// scripts/build-geography-maps.mjs to draw the maps and work out each country's grid cells.

export const GRID_ROWS = 6
export const GRID_COLS = 8

// Order and names as on the phone. The continent picker shows them in two rows of three (CitiesContinentMap).
export const CONTINENTS = [
  { id: 'NORTH_AMERICA', name: 'North America', color: '#22c55e' },
  { id: 'SOUTH_AMERICA', name: 'South America', color: '#eab308' },
  { id: 'EUROPE', name: 'Europe', color: '#38bdf8' },
  { id: 'AFRICA', name: 'Africa', color: '#e91e63' },
  { id: 'ASIA', name: 'Asia', color: '#a855f7' },
  { id: 'OCEANIA', name: 'Oceania', color: '#0ea5e9' },
]
export const PICKER_ROWS = [['NORTH_AMERICA', 'EUROPE', 'ASIA'], ['SOUTH_AMERICA', 'AFRICA', 'OCEANIA']]

// GeographyContinentBounds. One change: Oceania runs east to 190 (that is, 170 W) instead of 180, so that Samoa and
// Tonga, which the phone asks about, are on the map; longitudes west of 100 W are read as +360 there.
export const BOUNDS = {
  NORTH_AMERICA: { north: 71, south: 7, east: -30, west: -168 },
  SOUTH_AMERICA: { north: 12, south: -55, east: -34, west: -81 },
  EUROPE: { north: 71, south: 35, east: 40, west: -25 },
  AFRICA: { north: 37, south: -35, east: 51, west: -17 },
  ASIA: { north: 81, south: -10, east: 180, west: 27 },
  OCEANIA: { north: 10, south: -55, east: 190, west: 110 },
}

/** Longitude as used on a continent's map (Oceania wraps past the date line). */
export function mapLon(continent, lon) {
  return continent === 'OCEANIA' && lon < -100 ? lon + 360 : lon
}

/** Grid cell [row, col] of a point on a continent's 6 x 8 grid (clamped to the grid). */
export function cellOf(continent, lat, lon) {
  const b = BOUNDS[continent]
  const x = (mapLon(continent, lon) - b.west) / (b.east - b.west)
  const y = (b.north - lat) / (b.north - b.south)
  const clamp = (v, n) => Math.min(n - 1, Math.max(0, Math.floor(v * n)))
  return [clamp(y, GRID_ROWS), clamp(x, GRID_COLS)]
}

const city = (id, name, country, continent, lat, lon, capital, flag) => ({ id, name, country, continent, lat, lon, capital, flag })

// GeographyCityDatabase.cities
export const CITIES = [
  city('new_york', 'New York', 'United States', 'NORTH_AMERICA', 40.7128, -74.006, false, '🇺🇸'),
  city('los_angeles', 'Los Angeles', 'United States', 'NORTH_AMERICA', 34.0522, -118.2437, false, '🇺🇸'),
  city('mexico_city', 'Mexico City', 'Mexico', 'NORTH_AMERICA', 19.4326, -99.1332, true, '🇲🇽'),
  city('toronto', 'Toronto', 'Canada', 'NORTH_AMERICA', 43.6532, -79.3832, false, '🇨🇦'),
  city('chicago', 'Chicago', 'United States', 'NORTH_AMERICA', 41.8781, -87.6298, false, '🇺🇸'),
  city('washington_dc', 'Washington DC', 'United States', 'NORTH_AMERICA', 38.9072, -77.0369, true, '🇺🇸'),
  city('vancouver', 'Vancouver', 'Canada', 'NORTH_AMERICA', 49.2827, -123.1207, false, '🇨🇦'),
  city('miami', 'Miami', 'United States', 'NORTH_AMERICA', 25.7617, -80.1918, false, '🇺🇸'),
  city('montreal', 'Montreal', 'Canada', 'NORTH_AMERICA', 45.5017, -73.5673, false, '🇨🇦'),
  city('guatemala_city', 'Guatemala City', 'Guatemala', 'NORTH_AMERICA', 14.6349, -90.5069, true, '🇬🇹'),
  city('sao_paulo', 'São Paulo', 'Brazil', 'SOUTH_AMERICA', -23.5505, -46.6333, false, '🇧🇷'),
  city('rio_janeiro', 'Rio de Janeiro', 'Brazil', 'SOUTH_AMERICA', -22.9068, -43.1729, false, '🇧🇷'),
  city('buenos_aires', 'Buenos Aires', 'Argentina', 'SOUTH_AMERICA', -34.6118, -58.396, true, '🇦🇷'),
  city('lima', 'Lima', 'Peru', 'SOUTH_AMERICA', -12.0464, -77.0428, true, '🇵🇪'),
  city('bogota', 'Bogotá', 'Colombia', 'SOUTH_AMERICA', 4.711, -74.0721, true, '🇨🇴'),
  city('santiago', 'Santiago', 'Chile', 'SOUTH_AMERICA', -33.4489, -70.6693, true, '🇨🇱'),
  city('caracas', 'Caracas', 'Venezuela', 'SOUTH_AMERICA', 10.4806, -66.9036, true, '🇻🇪'),
  city('quito', 'Quito', 'Ecuador', 'SOUTH_AMERICA', -0.1807, -78.4678, true, '🇪🇨'),
  city('london', 'London', 'United Kingdom', 'EUROPE', 51.5074, -0.1278, true, '🇬🇧'),
  city('paris', 'Paris', 'France', 'EUROPE', 48.8566, 2.3522, true, '🇫🇷'),
  city('berlin', 'Berlin', 'Germany', 'EUROPE', 52.52, 13.405, true, '🇩🇪'),
  city('rome', 'Rome', 'Italy', 'EUROPE', 41.9028, 12.4964, true, '🇮🇹'),
  city('madrid', 'Madrid', 'Spain', 'EUROPE', 40.4168, -3.7038, true, '🇪🇸'),
  city('amsterdam', 'Amsterdam', 'Netherlands', 'EUROPE', 52.3702, 4.8952, true, '🇳🇱'),
  city('vienna', 'Vienna', 'Austria', 'EUROPE', 48.2082, 16.3738, true, '🇦🇹'),
  city('stockholm', 'Stockholm', 'Sweden', 'EUROPE', 59.3293, 18.0686, true, '🇸🇪'),
  city('prague', 'Prague', 'Czech Republic', 'EUROPE', 50.0755, 14.4378, true, '🇨🇿'),
  city('barcelona', 'Barcelona', 'Spain', 'EUROPE', 41.3851, 2.1734, false, '🇪🇸'),
  city('moscow', 'Moscow', 'Russia', 'EUROPE', 55.7558, 37.6173, true, '🇷🇺'),
  city('athens', 'Athens', 'Greece', 'EUROPE', 37.9755, 23.7348, true, '🇬🇷'),
  city('cairo', 'Cairo', 'Egypt', 'AFRICA', 30.0444, 31.2357, true, '🇪🇬'),
  city('lagos', 'Lagos', 'Nigeria', 'AFRICA', 6.5244, 3.3792, false, '🇳🇬'),
  city('johannesburg', 'Johannesburg', 'South Africa', 'AFRICA', -26.2041, 28.0473, false, '🇿🇦'),
  city('casablanca', 'Casablanca', 'Morocco', 'AFRICA', 33.5731, -7.5898, false, '🇲🇦'),
  city('nairobi', 'Nairobi', 'Kenya', 'AFRICA', -1.2864, 36.8172, true, '🇰🇪'),
  city('addis_ababa', 'Addis Ababa', 'Ethiopia', 'AFRICA', 9.145, 38.7451, true, '🇪🇹'),
  city('cape_town', 'Cape Town', 'South Africa', 'AFRICA', -33.9249, 18.4241, false, '🇿🇦'),
  city('algiers', 'Algiers', 'Algeria', 'AFRICA', 36.7378, 3.0869, true, '🇩🇿'),
  city('tokyo', 'Tokyo', 'Japan', 'ASIA', 35.6762, 139.6503, true, '🇯🇵'),
  city('beijing', 'Beijing', 'China', 'ASIA', 39.9042, 116.4074, true, '🇨🇳'),
  city('mumbai', 'Mumbai', 'India', 'ASIA', 19.076, 72.8777, false, '🇮🇳'),
  city('shanghai', 'Shanghai', 'China', 'ASIA', 31.2304, 121.4737, false, '🇨🇳'),
  city('delhi', 'Delhi', 'India', 'ASIA', 28.7041, 77.1025, true, '🇮🇳'),
  city('seoul', 'Seoul', 'South Korea', 'ASIA', 37.5665, 126.978, true, '🇰🇷'),
  city('bangkok', 'Bangkok', 'Thailand', 'ASIA', 13.7563, 100.5018, true, '🇹🇭'),
  city('singapore', 'Singapore', 'Singapore', 'ASIA', 1.3521, 103.8198, true, '🇸🇬'),
  city('hong_kong', 'Hong Kong', 'Hong Kong', 'ASIA', 22.3193, 114.1694, false, '🇭🇰'),
  city('kuala_lumpur', 'Kuala Lumpur', 'Malaysia', 'ASIA', 3.139, 101.6869, true, '🇲🇾'),
  city('sydney', 'Sydney', 'Australia', 'OCEANIA', -33.8688, 151.2093, false, '🇦🇺'),
  city('melbourne', 'Melbourne', 'Australia', 'OCEANIA', -37.8136, 144.9631, false, '🇦🇺'),
]

const country = (id, name, continent, a3, flag, capital) => ({ id, name, continent, a3, flag, capital })

// GeographyCountryDatabase.countries (the phone's continent for each, e.g. Russia under Europe, Turkey under Asia)
export const COUNTRIES = [
  country('united_states', 'United States', 'NORTH_AMERICA', 'USA', '🇺🇸', 'Washington D.C.'),
  country('canada', 'Canada', 'NORTH_AMERICA', 'CAN', '🇨🇦', 'Ottawa'),
  country('mexico', 'Mexico', 'NORTH_AMERICA', 'MEX', '🇲🇽', 'Mexico City'),
  country('guatemala', 'Guatemala', 'NORTH_AMERICA', 'GTM', '🇬🇹', 'Guatemala City'),
  country('belize', 'Belize', 'NORTH_AMERICA', 'BLZ', '🇧🇿', 'Belmopan'),
  country('honduras', 'Honduras', 'NORTH_AMERICA', 'HND', '🇭🇳', 'Tegucigalpa'),
  country('el_salvador', 'El Salvador', 'NORTH_AMERICA', 'SLV', '🇸🇻', 'San Salvador'),
  country('nicaragua', 'Nicaragua', 'NORTH_AMERICA', 'NIC', '🇳🇮', 'Managua'),
  country('costa_rica', 'Costa Rica', 'NORTH_AMERICA', 'CRI', '🇨🇷', 'San José'),
  country('panama', 'Panama', 'NORTH_AMERICA', 'PAN', '🇵🇦', 'Panama City'),
  country('jamaica', 'Jamaica', 'NORTH_AMERICA', 'JAM', '🇯🇲', 'Kingston'),
  country('cuba', 'Cuba', 'NORTH_AMERICA', 'CUB', '🇨🇺', 'Havana'),
  country('haiti', 'Haiti', 'NORTH_AMERICA', 'HTI', '🇭🇹', 'Port-au-Prince'),
  country('dominican_republic', 'Dominican Republic', 'NORTH_AMERICA', 'DOM', '🇩🇴', 'Santo Domingo'),
  country('bahamas', 'Bahamas', 'NORTH_AMERICA', 'BHS', '🇧🇸', 'Nassau'),
  country('barbados', 'Barbados', 'NORTH_AMERICA', 'BRB', '🇧🇧', 'Bridgetown'),
  country('trinidad_and_tobago', 'Trinidad and Tobago', 'NORTH_AMERICA', 'TTO', '🇹🇹', 'Port of Spain'),
  country('brazil', 'Brazil', 'SOUTH_AMERICA', 'BRA', '🇧🇷', 'Brasília'),
  country('argentina', 'Argentina', 'SOUTH_AMERICA', 'ARG', '🇦🇷', 'Buenos Aires'),
  country('chile', 'Chile', 'SOUTH_AMERICA', 'CHL', '🇨🇱', 'Santiago'),
  country('peru', 'Peru', 'SOUTH_AMERICA', 'PER', '🇵🇪', 'Lima'),
  country('colombia', 'Colombia', 'SOUTH_AMERICA', 'COL', '🇨🇴', 'Bogotá'),
  country('venezuela', 'Venezuela', 'SOUTH_AMERICA', 'VEN', '🇻🇪', 'Caracas'),
  country('ecuador', 'Ecuador', 'SOUTH_AMERICA', 'ECU', '🇪🇨', 'Quito'),
  country('bolivia', 'Bolivia', 'SOUTH_AMERICA', 'BOL', '🇧🇴', 'Sucre'),
  country('paraguay', 'Paraguay', 'SOUTH_AMERICA', 'PRY', '🇵🇾', 'Asunción'),
  country('uruguay', 'Uruguay', 'SOUTH_AMERICA', 'URY', '🇺🇾', 'Montevideo'),
  country('guyana', 'Guyana', 'SOUTH_AMERICA', 'GUY', '🇬🇾', 'Georgetown'),
  country('suriname', 'Suriname', 'SOUTH_AMERICA', 'SUR', '🇸🇷', 'Paramaribo'),
  country('russia', 'Russia', 'EUROPE', 'RUS', '🇷🇺', 'Moscow'),
  country('germany', 'Germany', 'EUROPE', 'DEU', '🇩🇪', 'Berlin'),
  country('united_kingdom', 'United Kingdom', 'EUROPE', 'GBR', '🇬🇧', 'London'),
  country('france', 'France', 'EUROPE', 'FRA', '🇫🇷', 'Paris'),
  country('italy', 'Italy', 'EUROPE', 'ITA', '🇮🇹', 'Rome'),
  country('spain', 'Spain', 'EUROPE', 'ESP', '🇪🇸', 'Madrid'),
  country('poland', 'Poland', 'EUROPE', 'POL', '🇵🇱', 'Warsaw'),
  country('romania', 'Romania', 'EUROPE', 'ROU', '🇷🇴', 'Bucharest'),
  country('netherlands', 'Netherlands', 'EUROPE', 'NLD', '🇳🇱', 'Amsterdam'),
  country('belgium', 'Belgium', 'EUROPE', 'BEL', '🇧🇪', 'Brussels'),
  country('greece', 'Greece', 'EUROPE', 'GRC', '🇬🇷', 'Athens'),
  country('portugal', 'Portugal', 'EUROPE', 'PRT', '🇵🇹', 'Lisbon'),
  country('sweden', 'Sweden', 'EUROPE', 'SWE', '🇸🇪', 'Stockholm'),
  country('norway', 'Norway', 'EUROPE', 'NOR', '🇳🇴', 'Oslo'),
  country('finland', 'Finland', 'EUROPE', 'FIN', '🇫🇮', 'Helsinki'),
  country('ukraine', 'Ukraine', 'EUROPE', 'UKR', '🇺🇦', 'Kyiv'),
  country('czech_republic', 'Czech Republic', 'EUROPE', 'CZE', '🇨🇿', 'Prague'),
  country('hungary', 'Hungary', 'EUROPE', 'HUN', '🇭🇺', 'Budapest'),
  country('austria', 'Austria', 'EUROPE', 'AUT', '🇦🇹', 'Vienna'),
  country('switzerland', 'Switzerland', 'EUROPE', 'CHE', '🇨🇭', 'Bern'),
  country('bulgaria', 'Bulgaria', 'EUROPE', 'BGR', '🇧🇬', 'Sofia'),
  country('serbia', 'Serbia', 'EUROPE', 'SRB', '🇷🇸', 'Belgrade'),
  country('croatia', 'Croatia', 'EUROPE', 'HRV', '🇭🇷', 'Zagreb'),
  country('ireland', 'Ireland', 'EUROPE', 'IRL', '🇮🇪', 'Dublin'),
  country('nigeria', 'Nigeria', 'AFRICA', 'NGA', '🇳🇬', 'Abuja'),
  country('egypt', 'Egypt', 'AFRICA', 'EGY', '🇪🇬', 'Cairo'),
  country('south_africa', 'South Africa', 'AFRICA', 'ZAF', '🇿🇦', 'Cape Town'),
  country('morocco', 'Morocco', 'AFRICA', 'MAR', '🇲🇦', 'Rabat'),
  country('algeria', 'Algeria', 'AFRICA', 'DZA', '🇩🇿', 'Algiers'),
  country('kenya', 'Kenya', 'AFRICA', 'KEN', '🇰🇪', 'Nairobi'),
  country('ethiopia', 'Ethiopia', 'AFRICA', 'ETH', '🇪🇹', 'Addis Ababa'),
  country('tanzania', 'Tanzania', 'AFRICA', 'TZA', '🇹🇿', 'Dodoma'),
  country('libya', 'Libya', 'AFRICA', 'LBY', '🇱🇾', 'Tripoli'),
  country('sudan', 'Sudan', 'AFRICA', 'SDN', '🇸🇩', 'Khartoum'),
  country('ghana', 'Ghana', 'AFRICA', 'GHA', '🇬🇭', 'Accra'),
  country('madagascar', 'Madagascar', 'AFRICA', 'MDG', '🇲🇬', 'Antananarivo'),
  country('democratic_republic_of_congo', 'Democratic Republic of Congo', 'AFRICA', 'COD', '🇨🇩', 'Kinshasa'),
  country('angola', 'Angola', 'AFRICA', 'AGO', '🇦🇴', 'Luanda'),
  country('zambia', 'Zambia', 'AFRICA', 'ZMB', '🇿🇲', 'Lusaka'),
  country('mozambique', 'Mozambique', 'AFRICA', 'MOZ', '🇲🇿', 'Maputo'),
  country('cameroon', 'Cameroon', 'AFRICA', 'CMR', '🇨🇲', 'Yaoundé'),
  country('ivory_coast', 'Ivory Coast', 'AFRICA', 'CIV', '🇨🇮', 'Yamoussoukro'),
  country('mali', 'Mali', 'AFRICA', 'MLI', '🇲🇱', 'Bamako'),
  country('niger', 'Niger', 'AFRICA', 'NER', '🇳🇪', 'Niamey'),
  country('chad', 'Chad', 'AFRICA', 'TCD', '🇹🇩', "N'Djamena"),
  country('china', 'China', 'ASIA', 'CHN', '🇨🇳', 'Beijing'),
  country('india', 'India', 'ASIA', 'IND', '🇮🇳', 'New Delhi'),
  country('japan', 'Japan', 'ASIA', 'JPN', '🇯🇵', 'Tokyo'),
  country('indonesia', 'Indonesia', 'ASIA', 'IDN', '🇮🇩', 'Jakarta'),
  country('thailand', 'Thailand', 'ASIA', 'THA', '🇹🇭', 'Bangkok'),
  country('iran', 'Iran', 'ASIA', 'IRN', '🇮🇷', 'Tehran'),
  country('turkey', 'Turkey', 'ASIA', 'TUR', '🇹🇷', 'Ankara'),
  country('saudi_arabia', 'Saudi Arabia', 'ASIA', 'SAU', '🇸🇦', 'Riyadh'),
  country('pakistan', 'Pakistan', 'ASIA', 'PAK', '🇵🇰', 'Islamabad'),
  country('afghanistan', 'Afghanistan', 'ASIA', 'AFG', '🇦🇫', 'Kabul'),
  country('mongolia', 'Mongolia', 'ASIA', 'MNG', '🇲🇳', 'Ulaanbaatar'),
  country('south_korea', 'South Korea', 'ASIA', 'KOR', '🇰🇷', 'Seoul'),
  country('north_korea', 'North Korea', 'ASIA', 'PRK', '🇰🇵', 'Pyongyang'),
  country('vietnam', 'Vietnam', 'ASIA', 'VNM', '🇻🇳', 'Hanoi'),
  country('philippines', 'Philippines', 'ASIA', 'PHL', '🇵🇭', 'Manila'),
  country('malaysia', 'Malaysia', 'ASIA', 'MYS', '🇲🇾', 'Kuala Lumpur'),
  country('singapore', 'Singapore', 'ASIA', 'SGP', '🇸🇬', 'Singapore'),
  country('myanmar', 'Myanmar', 'ASIA', 'MMR', '🇲🇲', 'Naypyidaw'),
  country('bangladesh', 'Bangladesh', 'ASIA', 'BGD', '🇧🇩', 'Dhaka'),
  country('nepal', 'Nepal', 'ASIA', 'NPL', '🇳🇵', 'Kathmandu'),
  country('kazakhstan', 'Kazakhstan', 'ASIA', 'KAZ', '🇰🇿', 'Nur-Sultan'),
  country('iraq', 'Iraq', 'ASIA', 'IRQ', '🇮🇶', 'Baghdad'),
  country('israel', 'Israel', 'ASIA', 'ISR', '🇮🇱', 'Jerusalem'),
  country('australia', 'Australia', 'OCEANIA', 'AUS', '🇦🇺', 'Canberra'),
  country('new_zealand', 'New Zealand', 'OCEANIA', 'NZL', '🇳🇿', 'Wellington'),
  country('papua_new_guinea', 'Papua New Guinea', 'OCEANIA', 'PNG', '🇵🇬', 'Port Moresby'),
  country('fiji', 'Fiji', 'OCEANIA', 'FJI', '🇫🇯', 'Suva'),
  country('solomon_islands', 'Solomon Islands', 'OCEANIA', 'SLB', '🇸🇧', 'Honiara'),
  country('vanuatu', 'Vanuatu', 'OCEANIA', 'VUT', '🇻🇺', 'Port Vila'),
  country('samoa', 'Samoa', 'OCEANIA', 'WSM', '🇼🇸', 'Apia'),
  country('tonga', 'Tonga', 'OCEANIA', 'TON', '🇹🇴', "Nuku'alofa"),
]
