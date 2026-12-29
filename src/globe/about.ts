const LISTENER = 'A Soviet-designed military satellite, built to listen in on radar and radio signals.';
const COSMOS_LISTENERS = [14699, 16719, 17589, 17973, 18958, 19210, 19573, 20465, 21422, 22219, 22236, 22286, 22626, 23087, 31792];

const BY_ID: Record<number, string> = {
  ...Object.fromEntries(COSMOS_LISTENERS.map((id) => [id, LISTENER])),
  25544: 'A laboratory the size of a football field, where crews have lived and worked without a break since 2000. It is run by the US, Russia, Europe, Japan, and Canada.',
  48274: 'China’s space station, where crews of three usually stay for about six months at a time.',
  20580: 'A telescope above the blur of the air, looking at planets, stars, and distant galaxies since 1990. It is run by NASA and the European Space Agency.',
  3597: 'NASA’s first successful space telescope. It studied hot stars in ultraviolet light until 1973.',
  3669: 'A Canadian satellite that studied the upper atmosphere, where radio signals bounce and auroras glow.',
  4327: 'A NASA test of ion engines, which push gently but run for months on little fuel.',
  5560: 'A US Air Force satellite that tried out new spacecraft technology.',
  6153: 'A NASA telescope named after the astronomer Copernicus. It studied stars in ultraviolet light and X-rays until 1981.',
  10967: 'A NASA satellite that showed oceans could be studied by radar from space. It failed after about three months.',
  16908: 'A Japanese ball covered in mirrors, with no electronics inside. Lasers bounced off it measure Earth precisely, and sunlight makes it flash.',
  18187: 'A Soviet military satellite that tested a small nuclear reactor as its power source.',
  20261: 'A Soviet-led science satellite that studied radio waves and charged particles around Earth.',
  20663: 'A Soviet satellite meant to warn of missile launches. It was left in the wrong orbit.',
  21397: 'A Soviet satellite that watched oceans and sea ice by radar.',
  21574: 'The European Space Agency’s first radar satellite for watching land, ice, and oceans. It worked until 2000.',
  21819: 'A Soviet-led science satellite that studied charged particles around Earth.',
  21949: 'A secret US military satellite. Its purpose has never been made public.',
  24883: 'An American satellite that tracked ocean color, a sign of tiny plant life, until 2010.',
  25860: 'A satellite built by Russia and Ukraine to watch oceans and sea ice.',
  25977: 'A French-led military satellite that took detailed pictures of the ground.',
  25994: 'A NASA satellite built to study Earth’s land, air, oceans, and climate together.',
  27386: 'A bus-sized European satellite that studied Earth’s land, air, and oceans. It went silent in 2012 and is one of the largest dead satellites in orbit.',
  27422: 'The empty upper stage of a European Ariane 4 rocket, with a small amateur radio transmitter still attached.',
  27424: 'A NASA satellite built to study Earth’s water: oceans, clouds, rain, snow, and ice.',
  27597: 'A Japanese satellite for studying the climate. It lost power in 2003, less than a year after launch.',
  28931: 'A Japanese satellite that mapped land and surveyed disasters until 2011.',
  29228: 'A Russian satellite that photographed the ground and carried an instrument for studying cosmic rays.',
  31598: 'An Italian radar satellite that sees the ground through cloud and darkness, for civilian and military use.',
  33504: 'A Russian satellite for studying the Sun. It lost power within a year of launch.',
  39358: 'A Chinese government satellite. Little has been made public about what it does.',
  39766: 'A Japanese radar satellite that maps land and surveys disasters, through cloud and darkness.',
  41038: 'A Chinese government satellite for observing Earth, widely thought to be used by the military.',
  41337: 'A Japanese X-ray telescope that spun out of control and broke apart about a month after launch.',
  42758: 'China’s first X-ray telescope, built to study black holes and neutron stars.',
  43641: 'An Argentine radar satellite that measures moisture in soil, to help farmers and warn of floods.',
  46265: 'An Argentine radar satellite that measures moisture in soil, to help farmers and warn of floods.',
  48079: 'A Chinese government radar satellite that sees the ground through cloud and darkness.',
  48865: 'A Russian military satellite, thought to track ships at sea.',
  57800: 'A Japanese and NASA X-ray telescope that studies hot gas around black holes and between galaxies.',
  59588: 'A NASA test of a solar sail, a thin sheet that lets sunlight push a spacecraft along without fuel.',
  63772: 'A European radar satellite that measures how much wood, and so carbon, the world’s forests hold.',
};

const FAMILIES: [RegExp, string][] = [
  [/^SOYUZ/, 'A Russian ship that carries crews of three to and from the International Space Station.'],
  [/^PROGRESS/, 'A Russian cargo ship that takes supplies to the International Space Station. It burns up on the way home.'],
  [/^CREW DRAGON/, 'A SpaceX ship that carries crews to space and home again.'],
  [/^(CARGO )?DRAGON/, 'A SpaceX cargo ship that takes supplies to the International Space Station and brings experiments home.'],
  [/^CYGNUS/, 'An American cargo ship that takes supplies to the International Space Station. It burns up on the way home.'],
  [/^HTV/, 'A Japanese cargo ship that takes supplies to the International Space Station. It burns up on the way home.'],
  [/^STARLINER/, 'A Boeing ship built to carry crews to and from the International Space Station.'],
  [/^SHENZHOU/, 'A Chinese ship that carries crews of three to and from the Tiangong space station.'],
  [/^TIANZHOU/, 'A Chinese cargo ship that takes supplies to the Tiangong space station. It burns up on the way home.'],
  [/^SPACEMOBILE/, 'An AST SpaceMobile satellite that connects ordinary phones from space. Its huge flat antenna makes it bright.'],
  [/^COSMOS/, 'A Soviet or Russian satellite. Cosmos is a name given to many of them, mostly military, often without saying what they do.'],
];

/** The catalog uses Western code names for Soviet and Russian rockets. */
const ROCKETS: [RegExp, string][] = [
  [/^SL-3 /, 'a Soviet Vostok'], [/^SL-4 /, 'a Russian Soyuz'], [/^SL-6 /, 'a Soviet Molniya'], [/^SL-8 /, 'a Soviet Kosmos-3M'],
  [/^SL-12 /, 'a Soviet Proton'], [/^SL-14 /, 'a Soviet Tsyklon-3'], [/^SL-16 /, 'a Soviet-designed Zenit'],
  [/^CZ-/, 'a Chinese Long March'], [/^ARIANE 4/, 'a European Ariane 4'], [/^ARIANE 5/, 'a European Ariane 5'], [/^H-2A /, 'a Japanese H-IIA'],
  [/^GSLV /, 'an Indian GSLV'], [/^ATLAS CENTAUR/, 'an American Atlas-Centaur'], [/^THOR AGENA/, 'an American Thor-Agena'],
  [/^DELTA /, 'an American Delta'], [/^TITAN /, 'an American Titan'],
];

/** What something is, for the things bright enough to see; null when there's nothing sure to say. */
export function about(name: string, id: number): string | null {
  if (/\bDEB\b/.test(name)) return null;
  if (BY_ID[id]) return BY_ID[id];
  if (/R\/B|^ATLAS CENTAUR/.test(name)) {
    const rocket = ROCKETS.find(([pattern]) => pattern.test(name))?.[1] ?? 'a';
    return `An empty stage of ${rocket} rocket, left in orbit after its launch. If it’s tumbling, it may seem to flash.`;
  }
  return FAMILIES.find(([pattern]) => pattern.test(name))?.[1] ?? null;
}
