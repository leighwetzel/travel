// The one list of country names (Leigh, Dec 16, 2026): every trip.json "country" must be one of these, spelled
// exactly so. The site groups the homepage and builds /countries/<country> from them; scripts/load-trip.mjs
// refuses any other spelling. A new country: add it under its region here, in the same change as the trip.
// Countries group under these headings, in this order.
export const REGIONS = [
  ['Europe', ['Austria', 'Belgium', 'Croatia', 'Czechia', 'Denmark', 'England', 'Finland', 'France', 'Germany', 'Greece', 'Hungary',
    'Iceland', 'Ireland', 'Italy', 'Malta', 'Monaco', 'Netherlands', 'Norway', 'Poland', 'Portugal', 'Scotland', 'Spain', 'Sweden',
    'Switzerland', 'United Kingdom', 'Wales']],
  ['North America', ['Bahamas', 'Belize', 'Canada', 'Costa Rica', 'Greenland', 'Mexico', 'United States']],
  ['South America', ['Argentina', 'Brazil', 'Chile', 'Colombia', 'Ecuador', 'Peru', 'Uruguay']],
  ['Asia', ['Cambodia', 'China', 'Hong Kong', 'India', 'Indonesia', 'Japan', 'Malaysia', 'Philippines', 'Singapore', 'South Korea',
    'Taiwan', 'Thailand', 'Vietnam']],
  ['Africa & Middle East', ['Egypt', 'Israel', 'Jordan', 'Kenya', 'Morocco', 'South Africa', 'Tanzania', 'Turkey', 'United Arab Emirates']],
  ['Oceania', ['Australia', 'Fiji', 'French Polynesia', 'New Zealand']],
];

export const COUNTRIES = REGIONS.flatMap(([, cs]) => cs);

// Other spellings people write, and the name to use instead. load-trip.mjs names the right one.
export const COUNTRY_ALIASES = {
  'USA': 'United States', 'US': 'United States', 'U.S.': 'United States', 'U.S.A.': 'United States',
  'United States of America': 'United States', 'America': 'United States',
  'UK': 'United Kingdom', 'U.K.': 'United Kingdom', 'Great Britain': 'United Kingdom', 'Britain': 'United Kingdom',
  'Holland': 'Netherlands', 'The Netherlands': 'Netherlands', 'Czech Republic': 'Czechia', 'Türkiye': 'Turkey',
  'UAE': 'United Arab Emirates', 'Korea': 'South Korea', 'Republic of Korea': 'South Korea', 'Viet Nam': 'Vietnam',
};

// Places on a ship use "At sea" (they belong to no country page).
export const AT_SEA = 'At sea';
